import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { readFileSync } from 'node:fs';
import { homedir, totalmem } from 'node:os';
import { join } from 'node:path';
import { AudioCapture } from './capture.js';
import { WhisperClient } from './asr.js';
import { LlmLane, laneSlots, modelInstalled } from './llm-lane.js';
import { buildAsrPrompt, deriveVocabulary } from './asr-vocabulary.js';
import { applyCorrections, buildCorrections, parseCorrectionPairs } from './asr-corrections.js';
import { Copilot, looksLikeQuestion } from './copilot.js';
import { classifyUtterance } from './classifier.js';
import { buildAnswersExport, buildMeetingNote, buildMinutes, meetingNoteFilename, minutesFilename } from './minutes.js';
import { extractInsights, radarIsEmpty, writeMeetingNote } from './knowledge-meeting.js';
import { previewSnippets } from './preview.js';
import { InsightEngine, publicState } from './insights.js';
import { SteeringEngine } from './steering.js';
import { SessionContext } from './session-context.js';
import { AttachmentStore } from './attachments.js';
import { VisualEngine } from './visuals.js';
import { EgressGuard } from './egress-guard.js';
import { ConfidentialText, isSharedText } from './egress-origin.js';
import { KnowledgeBase, eligibleKnowledgePaths } from './kb.js';
import { VaultService, resolveVaultConfig } from './vault-service.js';
import { LiveContext } from './live-context.js';
import { AgentService, loadAgentsConfig } from './agents.js';
import { KnowledgeFeed } from './knowledge-feed.js';
import { SpeechChunker } from './vad.js';
import { LiveDrafts } from './drafts.js';
import { AutoDriver, readActivity } from './autopilot.js';
import { MeetingArchive, transcriptSection } from './archive.js';
import { Preferences } from './preferences.js';
import { EgressPolicy, endpoint, isTrustedLocal } from './policy.js';
import { PRESETS, createProvider } from './providers/index.js';
import { isOllamaProviderError } from './providers/openai-compatible.js';
import { DualEngineProvider } from './providers/failover.js';
import { MeetingSession, abortable } from './session.js';
import { ECHO_DEFAULTS, isEcho } from './echo.js';
import { HttpError } from './http-app.js';
import { captureExitFailure, startFailure } from './failures.js';
import { defaultLocale, isEnglish, msg, normalizeLocale, ollamaErrorMessage } from './i18n.js';
import { buildDemoSession } from './demo-session.js';
import { SummaryService } from './summary-service.js';
import { evaluatePressure, lanePolicy, normalizeGovernorProfile, selectActiveModel, shouldUseExtractiveFastPath, taskBudget } from './resource-governor.js';
import { buildClientFollowup } from './client-reply.js';
import { TranslationService, normalizeTranslationLang } from './translator.js';

const execFileAsync = promisify(execFile);
const PILOT_POLL_MS = 2000;
const MAX_BACKLOG_SEGMENTS = 120; // ~30 min de fala no pior caso; so em memoria
const ASR_RESTART_GAP_MS = 60000;
const ASR_FEED = 2; // poucos em voo: se o Whisper cair, quase tudo ainda esta na fila
const PROBE_FAILURES_TO_WARN = 5;

/** Modo leve (AGE-5648): menos memoria e menos precisao; so liga por escolha de quem usa. */
export const LIGHT_MODEL = 'llama3.1:8b';
const ANSWER_BUDGET_MS = 35_000;
const LOAD_BUDGET_MS = 30_000; // Folga para o modelo carregar com o Mac disputado; normal: 3-7 s.
const PRESSURE_WARN = 2; // kern.memorystatus_vm_pressure_level: 1 normal, 2 alerta, 4 critico.

async function memoryPressure() {
  const { stdout } = await execFileAsync('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], { timeout: 2000 });
  return Number(stdout.trim());
}

/** Cada pedido interativo ao modelo local segura o resumo final ate a resposta voltar (AGE-5667). */
function holdingProvider(local, hold) {
  const held = async run => {
    const release = hold();
    try { return await run(); } finally { release(); }
  };
  return {
    get label() { return local.label; },
    apiKeyEnv: local.apiKeyEnv,
    stream: (...args) => held(() => local.stream(...args)),
    complete: (...args) => held(() => local.complete(...args)),
  };
}

/** timeout (30 s) != cancelado (trocada por outra pergunta ou parada) != erro inesperado. */
export function answerFailureReason(error, signal) {
  if (error?.name === 'TimeoutError' || signal?.reason?.name === 'TimeoutError') return 'timeout';
  return signal?.aborted ? 'cancelled' : 'error';
}

export function createRuntime(config, adapters = {}) { return new MeetingRuntime(config, adapters); }

/** Pista dedicada so para o Ollama local confiavel; provider injetado (testes) nao usa pista. */
function createLane(config, adapters, trusted) {
  if (adapters.lane) return adapters.lane;
  if (!trusted || !config.llmLane?.enabled || adapters.provider) return null;
  return new LlmLane(config.llmLane, { model: config.copilot.model || PRESETS.ollama.model });
}

class MeetingRuntime extends EventEmitter {
  constructor(config, adapters) {
    super();
    new EgressPolicy().assert('asr', config.asr.url);
    this.config = config;
    this.locale = config.locale ? normalizeLocale(config.locale, 'en') : defaultLocale(process.env);
    this.demoMode = false;
    this.policy = new EgressPolicy();
    this.session = new MeetingSession({}, { echo: config.echo });
    this.drafts = new LiveDrafts();
    this.capture = adapters.capture ?? new AudioCapture({ ...config.capture, draftLocale: () => this.draftLocale() });
    this.asrVocabulary = buildAsrPrompt(config.asr.prompt);
    this.whisper = adapters.whisper ?? new WhisperClient(config.asr, { promptProvider: () => this.asrPrompt(), languageProvider: () => this.asrLanguage() });
    const trusted = config.copilot.provider === 'ollama' && isTrustedLocal('llm', config.copilot.baseUrl || PRESETS.ollama.baseUrl);
    this.trustedLocal = trusted;
    this.savedMeetings = new Map();
    this.knowledge = new KnowledgeBase(eligibleKnowledgePaths(config.knowledge, trusted), config.knowledge.maxChunkChars, trusted);
    this.knowledge.load();
    this.publicKnowledge = new KnowledgeBase(eligibleKnowledgePaths(config.knowledge, false), config.knowledge.maxChunkChars, false);
    this.publicKnowledge.load();
    // Texto digitado que repete o Vault (indexado so para o modelo local) tambem fica fora do modo remoto.
    this.confidentialText = new ConfidentialText(() => this.knowledge.chunks, text => this.knowledge.vault?.containsRun?.(text) ?? false);
    this.feed = this.createFeed(config, adapters);
    this.vault = this.createVault(config, adapters, trusted);
    this.lane = createLane(config, adapters, trusted);
    if (this.lane) this.lane.onChange = state => this.laneChanged(state);
    this.lightMode = false;
    this.lightInstalled = adapters.lightInstalled ?? (() => modelInstalled(LIGHT_MODEL));
    this.memoryPressure = adapters.memoryPressure ?? memoryPressure;
    this.totalMemory = adapters.totalMemory ?? totalmem;
    this.governorProfile = 'auto';
    this.lastPressure = evaluatePressure({ memoryPressure: 1, totalBytes: this.totalMemory() });
    this.pressureCheckedAt = 0;
    this.fastPathHits = 0;
    this.memoryWarned = false;
    this.context = new SessionContext();
    this.attachments = new AttachmentStore({ extractBinary: config.extract?.binary, extractor: adapters.extractor });
    this.initEngines(config, adapters);
    this.initAssistants(config, adapters);
    this.bindEvents();
    this.feed?.start();
  }

  initEngines(config, adapters) {
    this.engine = this.createEngine(config, adapters);
    const getLocale = () => this.locale;
    this.copilot = new Copilot(config.copilot, this.knowledge, { policy: this.policy, provider: this.engine, lane: this.lane, getLocale });
    this.insights = new InsightEngine(config.insights, this.engine, this.knowledge, {
      getKnowledge: () => this.activeKnowledge(),
      getContext: () => this.promptContext(),
      getPromptState: state => this.promptState(state),
      getAttachments: () => this.attachments.contextItems(null, { remote: this.engine.isRemoteActive() }),
      isRichMode: () => this.engine.isRemoteActive(),
      getLocale,
    });
    this.steering = new SteeringEngine(config.steering ?? {}, this.engine, () => this.activeKnowledge(), { getLocale });
    this.visuals = new VisualEngine(this.engine, { getLocale });
  }

  initAssistants(config, adapters) {
    this.probe = adapters.probe ?? (async () => {
      const bin = process.env.MEETLY_CALL_PROBE_BIN || join(config.root, 'bin/meetly-call-probe');
      const { stdout } = await execFileAsync(bin, [], { timeout: 5000, maxBuffer: 32768 });
      return JSON.parse(stdout);
    });
    this.archive = new MeetingArchive();
    this.preferences = adapters.preferences ?? new Preferences(config.preferencesFile);
    this.governorProfile = normalizeGovernorProfile(this.preferences.governorProfile ?? config.governor?.profile ?? 'auto');
    this.translator = adapters.translator ?? new TranslationService({
      provider: this.trustedLocal ? this.engine : null,
      canUseLocalLlm: () => this.trustedLocal && !/cloud/i.test(this.localModel()),
      extractBinary: config.extract?.binary,
      getGovernor: () => this.governorSnapshot(),
    });
    this.summary = this.createSummary(config, adapters);
    this.pilot = new AutoDriver({ start: () => this.beginAutomatic(), stop: () => { if (!this.endNext()) void this.finishCapture(); },
      capturing: () => (this.session.capturing && !this.finishTask) || Boolean(this.preparation && !this.preparation.ended) || this.nextLive(), now: adapters.now, limits: adapters.pilotLimits });
    this.pilotTimer = null;
    this.pilotMessage = '';
    this.probeFailures = 0;
    this.backlog = [];
    this.finishTask = null;
    this.next = null;
    this.pilotEnds = 0;
    this.finishTimeoutMs = adapters.finishTimeoutMs ?? 20000;
    this.probeGeneration = 0;
    this.features = this.defaultFeatures();
    this.liveTranslate = false;
    this.translateLang = isEnglish(this.locale) ? 'pt-BR' : 'en';
    this.syncGovernorInsights();
    this.liveContext = new LiveContext({ knowledge: this.knowledge, sessionId: () => this.session.id, emit: payload => this.send('context', payload),
      limits: { minScore: config.liveContext?.minScore ?? 3.5 }, vocabulary: config.asr?.prompt ?? '' });
    this.agents = this.createAgents(config, adapters);
  }

  /** Motor dual: local padrao + DeepSeek V4 Flash opt-in (sessao publica + egress-guard + failover). */
  createEngine(config, adapters) {
    const local = adapters.provider ?? createProvider(config.copilot, { policy: this.policy, lane: this.lane, getModel: () => this.localModel() });
    let remote = adapters.remoteProvider ?? null;
    if (!remote && !adapters.provider && config.remote?.provider) {
      try {
        remote = createProvider(
          { ...config.copilot, provider: config.remote.provider, model: config.remote.model || 'deepseek-flash', baseUrl: '' },
          { policy: this.policy },
        );
      } catch { remote = null; }
    }
    const guard = new EgressGuard({ sensitiveFile: config.remote?.sensitiveGuardFile ?? '' });
    return new DualEngineProvider({
      local: holdingProvider(local, () => this.summary?.hold() ?? (() => {})), remote, policy: this.policy, guard, remoteVision: Boolean(config.remote?.vision),
      onEvent: (kind, detail) => this.onEngineEvent(kind, detail),
    });
  }

  /** Resumo final: provider proprio, so pela pista local e sem consentimento remoto (nunca o 11434). */
  createSummary(config, adapters) {
    let provider = null;
    if (this.trustedLocal) {
      provider = adapters.summaryProvider ?? adapters.provider ?? (this.lane
        ? createProvider(config.copilot, { policy: new EgressPolicy(), lane: this.lane, getModel: () => this.summary.activeModel, laneOnly: true })
        : null);
    }
    this.summaryLane = false;
    return new SummaryService({
      provider,
      available: () => this.trustedLocal && Boolean(provider) && !/cloud/i.test(this.localModel()),
      isCallActive: () => this.callActive(),
      getModel: () => this.localModel(),
      auto: () => this.summaryAuto(),
      modelInstalled: adapters.summaryModelInstalled ?? (model => !this.lane || modelInstalled(model)),
      memory: { pressure: this.memoryPressure, totalBytes: adapters.totalMemory ?? totalmem },
      lane: { hold: model => this.holdSummaryLane(model), drop: () => this.dropSummaryLane() },
      minLines: config.summary?.minLines ?? 8,
      onChange: () => this.sendStatus(),
    });
  }

  holdSummaryLane(model) {
    if (!this.lane) return;
    this.summaryLane = true;
    this.lane.arm?.();
    this.lane.configure?.({ model, parallel: 1 });
    this.lane.setPinned?.(false);
  }

  dropSummaryLane() {
    if (this.lane && this.summaryLane && !this.callActive()) this.lane.stop();
    this.summaryLane = false;
  }

  summaryAuto() { return this.preferences.summaryAuto ?? Boolean(this.config.summary?.auto); }

  /** Captura em curso ou prestes a comecar: o resumo nao disputa o Mac com ela. */
  callActive() {
    return this.session.capturing || this.session.phase === 'preparing' || Boolean(this.preparation) || Boolean(this.next)
      || Boolean(this.finishTask) || (this.pilot.enabled && Boolean(this.pilot.call) && !this.pilot.pilot.dismissed);
  }

  /** Guarda a reuniao encerrada para o resumo; repetir o Parar nao registra de novo. */
  registerMeeting(lostBacklog) {
    const { id, transcript, stats } = this.session;
    if (this.demoMode || !transcript.length) return;
    this.summary.register({
      id, locale: this.locale, startedAt: transcript[0].at, endedAt: transcript.at(-1).at,
      lines: transcript.map(({ id: lineId, at, speaker, text }) => ({ id: lineId, at, speaker, text })),
      pruned: stats.prunedEntries,
      lost: lostBacklog + stats.cancelledSegments + stats.droppedSegments + stats.asrErrors,
    });
  }

  /** Reunioes encerradas desta abertura, da mais antiga para a atual. */
  meetings() {
    const { id, phase, transcript, stats } = this.session;
    const past = this.archive.list().map(row => ({ ...row, current: false }));
    const current = phase === 'review' && transcript.length && !this.archive.get(id)
      ? [{ id, segments: stats.segments, entries: transcript.length, startedAt: transcript[0].at, endedAt: transcript.at(-1).at, current: true }]
      : [];
    return [...past, ...current].map(row => this.summary.row(row));
  }

  meetingRow(id) {
    const row = this.meetings().find(meeting => meeting.id === id);
    if (!row) throw new HttpError(404, 'Reunião não encontrada.');
    return row;
  }

  meetingDetail(id) { return this.summary.detailRow(this.meetingRow(id)); }

  meetingLines(id) {
    this.meetingRow(id);
    const lines = this.summary.lines(id);
    if (!lines) throw new HttpError(404, 'Reunião não encontrada.');
    return lines;
  }

  requireSummary(id) {
    if (!this.summary.head(id)) throw new HttpError(404, 'Reunião não encontrada.');
  }

  summarize(id) {
    this.requireSummary(id);
    try { return { summary: this.summary.start(id) }; } catch (error) {
      if (error.code === 'provider') throw new HttpError(409, 'O resumo só roda com o modelo local.', 'provider');
      throw error;
    }
  }

  cancelSummary(id) {
    this.requireSummary(id);
    return { summary: this.summary.cancel(id) };
  }

  summaryItem({ id, ...change }) {
    this.requireSummary(id);
    const result = this.summary.act(id, change);
    if (!result) throw new HttpError(400, 'Alteração inválida no resumo.');
    return result;
  }

  summaryReviewed(id, missed) {
    this.requireSummary(id);
    const result = this.summary.attest(id, missed);
    if (!result) throw new HttpError(400, 'Conferência inválida.');
    return result;
  }

  setSummaryAuto(enabled) {
    const saved = this.preferences.set('summaryAuto', enabled);
    if (!saved) this.log('Não consegui guardar a escolha do resumo automático; ela vale até fechar o app.');
    this.sendStatus();
    return { summaryAuto: enabled };
  }

  onEngineEvent(kind, detail) {
    if (kind !== 'fallback') return;
    const messages = {
      sensitive_term: msg(this.locale, 'fallbackSensitive'),
      confidential_source: msg(this.locale, 'fallbackConfidential'),
      guard_invalid: msg(this.locale, 'fallbackGuardInvalid'),
      vision_local: msg(this.locale, 'fallbackVision'),
      remote_error: msg(this.locale, 'fallbackRemoteError', detail.cooldownSec ?? 45),
    };
    const msgText = messages[detail?.reason];
    if (msgText) this.send('log', { level: 'info', message: msgText });
    this.sendStatus();
  }

  /** Base ativa conforme motor: DeepSeek nunca enxerga knowledge/confidencial/. */
  activeKnowledge() {
    return this.engine.isRemoteActive() ? this.publicKnowledge : this.knowledge;
  }

  readinessMetrics() {
    return {
      transcriptCount: this.session.transcript.length,
      attachmentsCount: this.attachments.items.length,
      matchedContext: this.liveContext?.recent?.length ?? 0,
    };
  }

  /** Mandar para agente: config validada (inválida cai nos padrões, com o erro no status) e lançador injetável. */
  createAgents(config, adapters) {
    const home = adapters.home ?? homedir();
    const loaded = loadAgentsConfig(config.agents?.file, { home });
    return new AgentService({ config: loaded.config, configError: loaded.error, home, workspaceRoot: config.agents?.root ?? join(config.root, '.agentes'),
      knowledgeRoot: config.knowledge.paths[0] ?? '', source: () => this.agentSource(), runner: adapters.agentRunner, launch: adapters.agentLaunch, reveal: adapters.agentReveal,
      log: message => this.send('log', { level: 'info', message }), onChange: () => this.sendStatus() });
  }

  /** O que o agente pode levar da reunião atual (só leitura; o texto dos trechos da base nunca entra). */
  agentSource() {
    const { session } = this;
    return { sessionId: session.id, capturing: session.capturing, startedAt: session.transcript[0]?.at, state: this.insights.state, answers: [...session.answers],
      transcript: [...session.transcript], contextRefs: this.liveContext.recentRefs() };
  }

  agentPreview(payload) { return this.agents.preview(payload); }
  agentLaunch(payload) { return this.agents.launch(payload); }
  agentReveal(payload) { return this.agents.reveal(payload); }

  /** Alimentação contínua da base (Vault): só existe quando há arquivo de fontes configurado. */
  createFeed(config, adapters) {
    if (!config.knowledge.sourcesFile) return null;
    return new KnowledgeFeed({ sourcesFile: config.knowledge.sourcesFile, knowledge: this.knowledge, knowledgeRoot: config.knowledge.paths[0], home: adapters.home ?? homedir(),
      onChange: () => this.sendStatus(), log: (message, level = 'info') => this.send('log', { level, message }), ...adapters.feed });
  }

  /** Vault inteiro so com modelo local e raiz configurada; falha ao abrir o indice nunca derruba o app. */
  createVault(config, adapters, trusted) {
    if (adapters.vault !== undefined) return adapters.vault;
    const resolved = trusted && config.vault ? resolveVaultConfig({ ...config.vault, sourcesFile: config.knowledge.sourcesFile }) : null;
    if (!resolved) return null;
    try {
      const service = new VaultService({ ...config.vault, ...resolved }, { knowledge: this.knowledge,
        isBusy: () => this.session.capturing || Boolean(this.preparation), log: (message, level = 'info') => this.send('log', { level, message }) });
      service.start();
      return service;
    } catch {
      this.send('log', { level: 'warn', message: 'Não consegui abrir o índice do Vault; a base local segue valendo.' });
      return null;
    }
  }

  bindEvents() {
    this.capture.on('pcm', ({ source, samples, offset }) => {
      if (this.session.capturing || this.preparation || this.nextLive()) this.chunkers?.[source]?.push(samples, offset);
    });
    this.capture.on('draft', ({ source, draft }) => this.onDraft(source, draft));
    this.capture.on('start', () => this.drafts.detach());
    this.capture.on('error', () => { this.drafts.detach(); this.captureFailed(captureExitFailure(null)); });
    this.capture.on('exit', (code, detail) => { this.drafts.detach(); this.captureFailed(captureExitFailure(code, detail)); });
    this.session.on('transcript', entry => {
      this.send('transcript', entry);
      if (this.features.liveContext && this.session.capturing) this.liveContext.onEntry(entry);
      if (this.liveTranslate && this.session.capturing) this.queueLiveTranslation(entry);
      if (entry.speaker === 'remote') this.scheduleAnswer(entry);
    });
    this.session.on('transcript:star', payload => { this.send('transcript:star', payload); this.sendStatus(); });
    this.session.on('status', () => { this.pumpBacklog(); this.sendStatus(); });
    // O aviso forte ("A transcrição parou") vem do status; aqui só a primeira falha da sequência.
    this.session.on('asr:error', () => { if (this.session.asrStreak === 1) this.log(msg(this.locale, 'asrErrorFirst')); this.recoverAsr(); });
    this.session.on('reset', data => { this.liveContext?.forget(); this.send('reset', data); });
    this.session.on('retract', data => { this.liveContext?.retract(data.ids); this.send('retract', data); });
    this.insights.on('insight', data => {
      this.session.stats.insightRuns++;
      this.send('insight', data);
      if (this.features.steering && this.session.capturing) this.maybeSteer();
      this.sendStatus();
    });
    this.insights.on('clarification', raw => {
      const proposed = this.context.proposeClarification(raw);
      if (proposed) { this.send('context:state', this.context.snapshot(this.readinessMetrics())); this.sendStatus(); }
    });
    this.insights.on('briefing', card => { this.session.stats.briefings++; this.send('briefing', card); this.sendStatus(); });
    this.insights.on('error', error => { this.session.stats.insightErrors++; this.log(error?.message || msg(this.locale, 'insightUnavailable'), 'radar'); });
    this.steering.on('steer', payload => { this.send('steer', payload); this.sendStatus(); });
    this.steering.on('error', error => { this.log(ollamaErrorMessage(this.locale, error) || msg(this.locale, 'steerUnavailable'), 'radar'); });
  }

  /** Helper de captura caiu: permissão negada vira aviso persistente com atalho para os Ajustes. */
  captureFailed(failure) {
    if (this.preparation) { this.preparation.failure = failure; return; }
    if (!this.session.capturing) return;
    this.send('alert', { id: 'capture', level: 'error', message: failure.message, code: failure.code,
      ...(failure.pane ? { pane: failure.pane } : {}) });
    this.endNext();
    // A chamada pode continuar: com o automatico ligado, a captura volta sozinha.
    this.pilot.pilot.failed(this.pilot.now());
    void this.finishCapture();
  }

  /** Liga/desliga da reunião: começam no padrão da configuração (desligados) e voltam a ele ao parar. */
  defaultFeatures() {
    return {
      autoAnswer: Boolean(this.config.copilot.autoAnswer),
      insights: Boolean(this.config.insights.enabled),
      liveContext: this.config.liveContext?.enabled ?? true,
      steering: Boolean(this.config.steering?.enabled),
    };
  }

  /** Idioma do whisper: o configurado ou, em 'interface', o da tela. Em ingles fica auto, para calls mistas. */
  asrLanguage() {
    const { language } = this.config.asr;
    if (language !== 'interface') return language;
    return isEnglish(this.locale) ? 'auto' : 'pt';
  }

  /** Idioma do rascunho nativo: segue o do Whisper; `auto` usa o da tela. Null desliga. */
  draftLocale() {
    if (!this.config.capture?.nativeDrafts) return null;
    const language = this.asrLanguage();
    if (language === 'pt') return 'pt-BR';
    if (language === 'en') return 'en-US';
    return isEnglish(this.locale) ? 'en-US' : 'pt-BR';
  }

  onDraft(speaker, draft) {
    if (draft.ready) { this.drafts.ready(speaker); return; }
    if (!this.session.capturing || this.finishTask) return;
    this.showDraft(speaker, this.drafts.update(speaker, draft));
  }

  /** Rascunho e so exibicao; o do microfone que repete o que veio da chamada (eco) nao aparece. */
  showDraft(speaker, text) {
    if (text === null || text === undefined) return;
    if (speaker === 'me' && text) {
      const now = Date.now();
      const window = { at: now - 3000, durationMs: 3000 };
      const remotes = [...this.session.transcript.slice(-12).filter(entry => entry.speaker === 'remote'),
        { speaker: 'remote', text: this.drafts.shown.remote, ...window }];
      if (isEcho({ speaker, text, ...window }, remotes, this.config.echo ?? ECHO_DEFAULTS)) text = '';
    }
    this.send('partial', { sessionId: this.session.id, speaker, text: applyCorrections(text, this.asrCorrections()).slice(-2000), native: true });
  }

  /** Tabela de grafia (vocabulario curado + termos da base + pares do usuario); refeita quando a base recarrega. */
  asrCorrections() {
    if (this.corrections) return this.corrections;
    const curated = String(this.config.asr.prompt ?? '').split(/[,;\n]+/).map(term => term.trim()).filter(Boolean);
    let pairs = [];
    try { pairs = parseCorrectionPairs(readFileSync(this.config.asr.corrections, 'utf8').slice(0, 65536)); } catch { /* arquivo opcional */ }
    this.corrections = buildCorrections({ curated, terms: deriveVocabulary(this.knowledge.chunks, { max: 200 }), pairs });
    return this.corrections;
  }

  /** Whisper do trecho terminou: depois que a linha final sai (setImmediate), o rascunho coberto sai da tela. */
  transcribeSegment(speaker, segment, samples, options) {
    const pending = this.whisper.transcribe(samples, options);
    if (this.drafts.has(speaker)) {
      const done = () => setImmediate(() => this.showDraft(speaker, this.drafts.covered(speaker, segment)));
      pending.then(done, done);
    }
    return pending.then(text => (typeof text === 'string' ? applyCorrections(text, this.asrCorrections()) : text));
  }

  /** Canal sem fala aberta: rascunho que nao virou trecho (ruido descartado pelo corte) expira. */
  expireDrafts() {
    for (const speaker of ['remote', 'me']) {
      const chunker = this.chunkers?.[speaker];
      if (!this.drafts.has(speaker) || !chunker || chunker.active) continue;
      this.showDraft(speaker, this.drafts.expire(speaker, chunker.position / 16_000));
    }
  }

  /** Modelo local em uso: respeita Modo leve manual e Eco Resource Governor (Auto/Eco/Turbo). */
  localModel() {
    const cfg = this.config.copilot;
    const configured = cfg.model || PRESETS[cfg.provider]?.model || '';
    if (!this.trustedLocal) return configured;
    return selectActiveModel({
      profile: this.governorProfile,
      configuredModel: configured,
      lightModel: LIGHT_MODEL,
      lightMode: this.lightMode,
      lightInstalled: this.lightInstalled(),
      pressure: this.lastPressure,
    }).model;
  }

  /** Estado atual do Eco Resource Governor (perfil, pressao, politica da pista e atalhos 0ms). */
  governorSnapshot() {
    const cfg = this.config.copilot;
    const configured = cfg.model || PRESETS[cfg.provider]?.model || '';
    const pick = selectActiveModel({
      profile: this.governorProfile,
      configuredModel: configured,
      lightModel: LIGHT_MODEL,
      lightMode: this.lightMode,
      lightInstalled: this.lightInstalled(),
      pressure: this.lastPressure,
    });
    const local = !this.engine.isRemoteActive();
    const policy = lanePolicy({
      profile: this.governorProfile,
      pressure: this.lastPressure,
      configuredParallel: this.config.llmLane?.parallel ?? 1,
      radar: local && this.features.insights,
      totalBytes: this.totalMemory(),
    });
    return {
      profile: this.governorProfile,
      pressure: this.lastPressure,
      policy,
      model: pick.model,
      downgraded: pick.downgraded,
      downgradeReason: pick.reason,
      fastPathHits: this.fastPathHits,
      maxTranslateQueue: policy.maxTranslateQueue,
    };
  }

  /** Aplica o perfil de consumo local (eco | auto | turbo) e persiste nas preferencias. */
  setGovernorProfile(rawProfile) {
    const profile = normalizeGovernorProfile(rawProfile, '');
    if (!profile) throw new HttpError(400, msg(this.locale, 'governorProfileInvalid'));
    this.governorProfile = profile;
    this.preferences.set('governorProfile', profile);
    this.syncGovernorInsights();
    this.syncLane();
    this.sendStatus();
    return { governor: this.governorSnapshot() };
  }

  syncGovernorInsights() {
    const gov = this.governorSnapshot();
    const useLightCue = this.lightMode || gov.downgraded;
    const baseInterval = this.config.insights.intervalMs;
    const baseSegments = this.config.insights.minSegments;
    const intervalMs = Math.max(baseInterval, gov.policy.radarIntervalMs);
    const minSegments = Math.max(baseSegments, gov.policy.radarMinSegments);
    this.insights.config = {
      ...this.config.insights,
      intervalMs,
      minSegments,
      ...(useLightCue ? { localDecisionCue: true } : {}),
    };
  }

  /** Descarrega o modelo local da RAM imediatamente (1 clique), mantendo a pista armada. */
  async unloadModel() {
    if (this.session.currentAnswer !== null) throw new HttpError(409, msg(this.locale, 'unloadBusyError'), 'busy');
    let unloaded = false;
    if (this.lane) {
      const outcome = this.lane.unloadNow?.() ?? { unloaded: false, busy: false };
      if (outcome.busy) throw new HttpError(409, msg(this.locale, 'unloadBusyError'), 'busy');
      unloaded = Boolean(outcome.unloaded);
    } else if (this.trustedLocal) {
      unloaded = await this.unloadSharedOllama();
    }
    this.sendStatus();
    return { unloaded, modelState: this.lane?.state ?? 'idle', governor: this.governorSnapshot() };
  }

  async unloadSharedOllama() {
    const base = (this.config.copilot.baseUrl || PRESETS.ollama.baseUrl).replace(/\/$/, '');
    try {
      const url = this.policy.assert('llm', `${base}/chat/completions`);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: this.localModel(), messages: [{ role: 'user', content: 'ok' }], max_tokens: 1, keep_alive: 0 }),
        redirect: 'error',
        signal: AbortSignal.timeout(3000),
      });
      await res.body?.cancel?.();
      return res.ok;
    } catch { return false; }
  }

  async refreshPressure({ force = false } = {}) {
    const now = Date.now();
    if (!force && now - this.pressureCheckedAt < 30_000) return this.lastPressure;
    this.pressureCheckedAt = now;
    try {
      const level = await this.memoryPressure();
      const prev = this.lastPressure.level;
      this.lastPressure = evaluatePressure({ memoryPressure: level, totalBytes: this.totalMemory() });
      if (this.lastPressure.level !== prev && this.session.capturing) {
        this.syncGovernorInsights();
        this.syncLane();
        this.sendStatus();
      }
    } catch { /* sem leitura de pressao mantem o estado anterior */ }
    return this.lastPressure;
  }

  /** Alinha a pista ao que esta ligado: Radar, Responder sozinho e Conduzir seguram o modelo carregado. */
  syncLane() {
    if (!this.lane || !this.session.capturing) return;
    const { insights, autoAnswer, steering } = this.features;
    const local = !this.engine.isRemoteActive();
    const pinned = local && (insights || autoAnswer || steering);
    const gov = this.governorSnapshot();
    const parallel = local ? gov.policy.parallel : 1;
    this.lane.configure?.({ model: this.localModel(), parallel, idleMs: gov.policy.idleMs, keepAlive: gov.policy.keepAlive });
    this.lane.setPinned?.(pinned);
    if (pinned) this.lane.prewarm?.();
  }

  /** Campo de pergunta em foco: comeca a carregar o modelo enquanto a pessoa digita. */
  prewarmModel() {
    if (this.session.capturing && !this.engine.isRemoteActive()) this.lane?.prewarm?.();
    return { accepted: true };
  }

  /** A primeira pergunta tambem paga a carga do modelo; sem folga, ela viraria timeout sem trecho da base. */
  answerBudgetMs(useRemote = this.engine.isRemoteActive()) {
    const mayLoad = this.lane && this.lane.state !== 'ready' && this.session.capturing && !useRemote;
    return ANSWER_BUDGET_MS + (mayLoad ? LOAD_BUDGET_MS : 0);
  }

  laneChanged(state) {
    this.sendStatus();
    if (state === 'ready') void this.suggestLightMode();
  }

  /** Com o modelo carregado e o Mac sem folga, sugere o Modo leve uma vez por reuniao; nunca troca sozinho. */
  async suggestLightMode() {
    if (this.lightMode || this.memoryWarned || !this.lightInstalled()) return;
    let level;
    try { level = await this.memoryPressure(); } catch { return; } // Sem leitura nao ha o que sugerir.
    if (!(level >= PRESSURE_WARN) || this.memoryWarned || this.lightMode || !this.session.capturing) return;
    this.memoryWarned = true;
    this.send('log', { level: 'info', message: msg(this.locale, 'lowMemorySuggestion') });
  }

  setLightMode(enabled) {
    if (enabled && !this.trustedLocal) throw new HttpError(409, msg(this.locale, 'lightModeLocalOnly'));
    if (enabled && !this.lightInstalled()) throw new HttpError(409, msg(this.locale, 'lightModeMissing', LIGHT_MODEL));
    this.lightMode = enabled;
    // O llama precisa do filtro de linguagem de decisao; o gemma perde acerto com ele (config.js).
    this.syncGovernorInsights();
  }

  /** Interruptores da sessão (Responder sozinho, Radar, Contexto, Conduzir, Tradução ao vivo, Modo): só em memória. */
  setFeatures({ autoAnswer, insights, liveContext, steering, mode, lightMode, liveTranslate, translateLang } = {}) {
    if (typeof lightMode === 'boolean') this.setLightMode(lightMode);
    if (typeof liveTranslate === 'boolean') this.liveTranslate = liveTranslate;
    if (typeof translateLang === 'string') this.translateLang = normalizeTranslationLang(translateLang, this.translateLang);
    if (typeof liveContext === 'boolean') {
      this.features.liveContext = liveContext;
      if (!liveContext) this.liveContext.forget();
    }
    if (typeof autoAnswer === 'boolean') {
      this.features.autoAnswer = autoAnswer;
      if (!autoAnswer) clearTimeout(this.session.pendingAuto);
    }
    if (typeof steering === 'boolean') {
      this.features.steering = steering;
      if (!steering) this.steering.stop();
    }
    if (typeof mode === 'string') {
      this.context.update({ mode });
      this.send('context:state', this.context.snapshot(this.readinessMetrics()));
    }
    if (typeof insights === 'boolean' && insights !== this.features.insights) {
      this.features.insights = insights;
      if (insights) {
        this.context.ensureOpeningQuestion(this.readinessMetrics(), this.locale);
        this.send('context:state', this.context.snapshot(this.readinessMetrics()));
      }
      if (this.session.capturing) {
        if (insights) this.insights.start(() => this.session.transcript);
        else this.insights.stop();
      }
    }
    this.syncLane();
    this.sendStatus();
    return { features: { ...this.features, lightMode: this.lightMode }, mode: this.context.mode, liveTranslate: this.liveTranslate, translateLang: this.translateLang };
  }

  send(event, data) { this.emit('event', event, data); }
  sendStatus() { this.send('status', this.status()); }
  log(message, scope) { this.send('log', { level: 'error', message, ...(scope ? { scope } : {}) }); }

  status() {
    const cfg = this.config;
    return { sessionId: this.session.id, phase: this.session.phase, capturing: this.session.capturing,
      locale: this.locale, demo: this.demoMode,
      autopilot: { enabled: this.pilot.enabled, message: this.pilotMessage,
        app: this.pilot.call?.name ?? '', inCall: Boolean(this.pilot.call), owned: this.pilot.pilot.owned, ends: this.pilotEnds },
      finishing: Boolean(this.finishTask), nextCapturing: this.nextLive(),
      archive: this.archive.list(), meetings: this.meetings(), summaryAuto: this.summaryAuto(),
      asr: { vocabulary: { curated: this.asrVocabulary.curated, automatic: this.asrVocabulary.automatic, chars: this.asrVocabulary.chars } },
      liveContext: { enabled: this.features.liveContext, minScore: this.liveContext.limits.minScore },
      agents: this.agents.status(),
      asrPending: this.session.asrPending + this.backlog.length, asrStalled: this.session.asrStalled, answering: this.session.currentAnswer !== null,
      knowledgeChunks: this.knowledge.chunks.length, knowledgeSync: this.feed?.status() ?? { enabled: false }, vault: this.vault?.status() ?? { enabled: false }, confidentialAllowed: this.knowledge.allowConfidential,
      confidentialSkipped: this.knowledge.skippedConfidential, insights: publicState(this.insights.state), briefings: this.insights.briefings,
      transcriptEntries: this.session.transcript.length, answerEntries: this.session.answers.length, stats: this.session.stats,
      privacy: { remotePublic: this.policy.remotePublic, storage: 'ephemeral' },
      engine: this.engine.status(),
      meetingContext: this.context.snapshot(this.readinessMetrics()),
      steering: this.steering.state(),
      attachments: this.attachments.list(),
      visualCount: this.visuals.items.length,
      startedAt: this.session.transcript[0]?.at ?? null,
      sessionEpoch: this.session.epoch,
      starredCount: this.session.transcript.reduce((acc, item) => acc + (item.starred ? 1 : 0), 0),
      governor: this.governorSnapshot(),
      config: { provider: cfg.copilot.provider, model: this.localModel() || 'não definido', lightMode: this.lightMode, modelState: this.lane?.state ?? null,
        effort: cfg.copilot.effort, fast: cfg.copilot.fast, language: this.asrLanguage(), insights: this.features.insights, autoAnswer: this.features.autoAnswer, liveContext: this.features.liveContext, steering: this.features.steering, liveTranslate: this.liveTranslate, translateLang: this.translateLang, mode: this.context.mode,
        captureSystem: cfg.capture.system, captureMic: cfg.capture.mic } };
  }

  setLocale(raw) {
    const next = normalizeLocale(raw, this.locale);
    if (next !== this.locale) {
      this.locale = next;
      this.sendStatus();
    }
    return { locale: this.locale };
  }

  /**
   * Loads a synthetic, zero-PII sample call strictly in RAM (`capturing=false`, `phase='review'`).
   * Never touches disk or audio capture; lets users inspect Transcript, Cmd+K, Radar,
   * Topic Cards, Cited Answers, Clean SVG Stage, and Markdown export without Ollama.
   */
  loadDemoSession(requestedLocale) {
    if (this.session.capturing || this.preparation) {
      throw new HttpError(409, msg(this.locale, 'demoActiveCaptureError'), 'capture_active');
    }
    if (requestedLocale) this.locale = normalizeLocale(requestedLocale, this.locale);
    if (this.demoMode) this.summary.remove(this.session.id);
    this.archiveCurrent();
    this.stopCapture({ discard: true });
    this.session.begin();
    this.session.phase = 'review';
    this.demoMode = true;
    const demo = buildDemoSession(this.locale, Date.now(), this.session.id);
    this.context.update({ theme: demo.theme, goal: demo.goal });
    this.send('context:state', this.context.snapshot(this.readinessMetrics()));
    this.send('status', { ...this.status(), startedAt: demo.transcript[0]?.at ?? null });
    for (const entry of demo.transcript) this.session.addTranscript(entry);
    this.summary.register({ id: this.session.id, lines: demo.transcript.map(({ id, at, speaker, text }) => ({ id, at, speaker, text })),
      locale: this.locale, startedAt: demo.transcript[0].at, endedAt: demo.transcript.at(-1).at, preset: demo.summary });
    this.insights.state = demo.state;
    this.insights.briefings = demo.briefings;
    this.insights.consumedId = this.session.transcript.at(-1)?.id ?? null; // o exemplo ja vem lido
    this.session.stats.insightRuns = 1;
    this.session.stats.briefings = demo.briefings.length;
    this.send('insight', { state: publicState(this.insights.state) });
    for (const card of demo.briefings) this.send('briefing', card);
    this.visuals.items = [demo.visual];
    this.send('visual', demo.visual);
    this.session.recordAnswer(demo.answer);
    this.send('answer:start', {
      id: demo.answer.id,
      question: demo.answer.question,
      trigger: 'manual',
      action: demo.answer.action,
      sessionId: this.session.id,
      segmentId: demo.answer.segmentId,
      segmentAt: demo.answer.segmentAt,
      preview: [],
    });
    this.send('answer:delta', { id: demo.answer.id, delta: demo.answer.text });
    this.send('answer:end', {
      id: demo.answer.id,
      action: demo.answer.action,
      sources: demo.answer.sources,
      evidence: [],
      coverage: demo.answer.coverage,
      usage: {},
      engine: demo.answer.engine,
    });
    this.sendStatus();
    return { demo: true, locale: this.locale, sessionId: this.session.id, transcriptEntries: demo.transcript.length };
  }

  transcript() { return { sessionId: this.session.id, transcript: [...this.session.transcript], answers: [...this.session.answers] }; }
  /**
   * Ata e export de respostas: Markdown montado em memoria e devolvido ao
   * navegador por pedido do usuario. O servidor nunca grava isto em disco.
   */
  minutes(kind = 'ata', archiveId = '') {
    // O id da reuniao atual pede a ata inteira dela, que ainda nao foi para o arquivo.
    if (archiveId === this.session.id) return this.minutes('completa');
    if (archiveId) {
      const saved = this.archive.render(archiveId, this.summary.minutesView(archiveId));
      if (!saved) throw new HttpError(404, 'Reunião não encontrada.');
      return saved;
    }
    const { transcript, answers } = this.session;
    const steering = [this.steering.current, ...this.steering.history].filter(Boolean);
    const markdown = kind === 'respostas'
      ? buildAnswersExport({ answers, transcript, locale: this.locale })
      : buildMinutes({ state: this.insights.state, transcript, answers, briefings: this.insights.briefings, steering, locale: this.locale,
        summary: this.summary.minutesView(this.session.id) });
    // "completa" e o arquivo baixado: leva as falas. A copiada ("ata") vai para e-mail, sem elas.
    const full = kind === 'completa' && transcript.length ? `${markdown.trimEnd()}\n\n${transcriptSection(transcript, this.locale)}` : markdown;
    const filename = minutesFilename(transcript[0]?.at ?? Date.now(), { locale: this.locale, kind });
    return { markdown: full, filename };
  }

  getInsights() { return { state: publicState(this.insights.state), briefings: this.insights.briefings }; }
  getSteering() { return this.steering.state(); }
  listAttachments() { return this.attachments.list(); }
  listVisuals() { return this.visuals.list(); }
  getAttachment(id) {
    const item = this.attachments.get(id);
    if (!item) throw new HttpError(404, 'Anexo não encontrado.');
    return item;
  }

  /** Atualiza tema, objetivo, pauta, foco ou responde/dispensa pergunta de calibracao do Radar. */
  updateRadarContext(payload = {}) {
    if (payload.answerClarification) {
      this.context.answerClarification(payload.answerClarification);
    } else if (payload.dismissClarification) {
      this.context.dismissClarification(payload.dismissClarification);
    } else {
      this.context.update(payload);
    }
    const snap = this.context.snapshot(this.readinessMetrics());
    this.send('context:state', snap);
    this.sendStatus();
    return { meetingContext: snap };
  }

  /** Edicao direta de itens do Radar pelo usuario (adicionar assunto, fixar, editar, resolver, dispensar). */
  mutateRadarItem({ selectedText = '', ...payload }) {
    if (payload.action === 'add' && this.keepLocal({ selection: { free: selectedText } })) throw new HttpError(409, msg(this.locale, 'radarRestrictedText'));
    const state = this.insights.mutate(payload);
    if (!state) throw new HttpError(400, 'Alteração inválida no Radar.');
    if (payload.action === 'add' && payload.field === 'topics' && payload.focus) {
      this.context.update({ focusTopic: payload.text });
      this.send('context:state', this.context.snapshot(this.readinessMetrics()));
    }
    this.sendStatus();
    return { state };
  }

  /** Adiciona print ou arquivo em RAM ancorado na fala (ou global) com extracao OCR/PDF local. */
  async addAttachment(payload) {
    if (this.next) throw new HttpError(409, 'A reunião anterior ainda está terminando. Anexe de novo em alguns segundos.');
    const epoch = this.session.epoch;
    const anchor = payload.anchorSegmentId
      ? this.session.transcript.find(entry => entry.id === payload.anchorSegmentId)
      : this.session.transcript.at(-1);
    try {
      const summary = await this.attachments.add({
        name: payload.name,
        dataBase64: payload.dataBase64,
        text: payload.text,
        note: payload.note,
        anchorSegmentId: payload.global ? null : (payload.anchorSegmentId ?? anchor?.id ?? null),
        at: anchor?.at ?? Date.now(),
      });
      if (epoch !== this.session.epoch) {
        this.attachments.remove(summary.id);
        throw new HttpError(409, 'A reunião mudou enquanto o anexo era processado.', 'session_changed');
      }
      this.send('attachment:add', summary);
      this.sendStatus();
      return { attachment: summary };
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, error?.message || 'Não consegui anexar este arquivo.');
    }
  }

  removeAttachment(id) {
    if (!this.attachments.remove(id)) throw new HttpError(404, 'Anexo não encontrado.');
    this.send('attachment:remove', { id });
    this.sendStatus();
    return { removed: true };
  }

  /** Gera ou refina diagrama/quadro visual rapido pronto para mostrar na call. */
  async generateVisual(payload) {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, this.session.controller.signal, AbortSignal.timeout(45_000)]);
    const selection = this.resolveSelection(payload.selectedIds, payload.selectedText);
    const attachments = this.attachments.contextItems(payload.attachmentIds, { remote: this.engine.isRemoteActive() });
    if (!this.engine.isRemoteActive() && this.trustedLocal) this.insights.yieldToAnswer();
    try {
      const visual = await this.visuals.generate({
        promptText: payload.prompt ?? '',
        kind: payload.kind ?? 'auto',
        context: this.promptContext(),
        window: this.session.transcript.slice(-20),
        selection,
        attachments,
        refineId: payload.refineId ?? null,
        signal,
        localOnly: this.keepLocal({ typed: payload.prompt, selection, visual: payload.refineId ? this.visuals.get(payload.refineId) : null }),
      });
      this.send('visual', visual);
      this.sendStatus();
      return { visual };
    } catch (error) {
      const hint = ollamaErrorMessage(this.locale, error);
      throw new HttpError(502, hint || error?.message || 'Não consegui gerar o diagrama.');
    } finally {
      if (!this.engine.isRemoteActive() && this.trustedLocal) this.insights.resumeAfterAnswer();
    }
  }

  /** Dispara movimento tatico "Conduzir" (automatico apos ciclo do Radar ou forcado pelo usuario). */
  maybeSteer({ selection = null, force = false } = {}) {
    const readiness = this.context.snapshot(this.readinessMetrics()).readiness;
    if (!force && readiness.level === 'cold') {
      this.context.ensureOpeningQuestion(this.readinessMetrics());
      this.send('context:state', this.context.snapshot(this.readinessMetrics()));
      return Promise.resolve(null);
    }
    return this.steering.run({
      state: this.promptState(this.insights.state),
      context: this.promptContext(),
      window: this.session.transcript.slice(-16),
      selection,
      attachments: this.attachments.contextItems(null, { remote: this.engine.isRemoteActive() }),
      force,
      ...(this.keepLocal({ selection }) ? { engine: 'local' } : {}),
    });
  }

  async steerNow(payload = {}) {
    const selection = this.resolveSelection(payload.selectedIds, payload.selectedText);
    const move = await this.maybeSteer({ selection, force: true });
    if (!move) {
      const hint = ollamaErrorMessage(this.locale, this.steering.lastError);
      throw new HttpError(502, hint || 'Não consegui sugerir um movimento agora. Tente com mais contexto ou tema.');
    }
    return { move };
  }

  /**
   * Com IA remota ativa, texto que pode ter vindo da base confidencial fica no modelo local, com aviso.
   * Selecao: so segue se foi falada na reuniao ou escrita pelo motor remoto. Digitado: nao pode repetir nota.
   */
  keepLocal({ typed = '', selection = null, visual = null }) {
    if (!this.engine.isRemoteActive()) return false;
    const answers = this.session.answers.filter(answer => answer.engine === 'deepseek').map(answer => answer.text);
    const shared = [...this.session.transcript.map(entry => entry.text), ...answers];
    const selected = selection?.free ?? selection?.text ?? ''; // Sem a parte livre separada, confere tudo.
    const restricted = !isSharedText(selected, shared) || this.confidentialText.includes(typed)
      || Boolean(visual && visual.engine !== 'deepseek');
    if (restricted) this.onEngineEvent('fallback', { reason: 'confidential_source' });
    return restricted;
  }

  /** Tema, objetivo, pauta e calibracao para o prompt; com IA remota ativa, sem o que repete nota confidencial. */
  promptContext() {
    const context = this.context.snapshot();
    if (!this.engine.isRemoteActive()) return context;
    const open = value => !this.confidentialText.includes(value);
    const keep = value => (open(value) ? value : '');
    return { ...context, theme: keep(context.theme), goal: keep(context.goal), focusTopic: keep(context.focusTopic),
      agenda: (context.agenda ?? []).filter(open),
      clarifications: (context.clarifications ?? []).filter(item => open(item.question) && open(item.answer)) };
  }

  /** Radar para o prompt: item digitado a mao pode repetir nota confidencial, e nao segue para a IA remota. */
  promptState(state) {
    if (!this.engine.isRemoteActive()) return state;
    return Object.fromEntries(Object.entries(state).map(([field, items]) => [field,
      Array.isArray(items) ? items.filter(item => !this.confidentialText.includes(item.label ?? item.text)) : items]));
  }

  resolveSelection(selectedIds = [], selectedText = '') {
    const ids = Array.isArray(selectedIds) ? selectedIds.slice(0, 20) : [];
    const byId = ids.length ? new Map(this.session.transcript.map(e => [e.id, e])) : null;
    const entries = ids.map(id => byId.get(id)).filter(Boolean);
    const parts = entries.map(e => `${e.speaker === 'me' ? 'eu' : 'eles'}: ${e.text}`);
    const free = typeof selectedText === 'string' ? selectedText.trim().slice(0, 2000) : '';
    if (free && !parts.some(line => line.includes(free))) parts.push(free);
    if (parts.length === 0) return null;
    const first = entries[0] ?? null;
    return { text: parts.join('\n'), free, ids, segmentId: first?.id ?? null, segmentAt: first?.at ?? null };
  }
  /** Prompt do whisper-server: vocabulario curado + termos da base (se ligado). Sem os termos no status. */
  asrPrompt() {
    const auto = this.config.asr.autoVocabulary ? deriveVocabulary(this.knowledge.chunks) : [];
    this.asrVocabulary = buildAsrPrompt(this.config.asr.prompt, auto);
    return this.asrVocabulary.prompt;
  }

  reloadKnowledge() {
    const count = this.knowledge.load();
    this.publicKnowledge.load();
    this.corrections = null;
    this.sendStatus();
    return count;
  }

  /** "Recarregar base" com o Vault ligado: sincroniza e recarrega; sem Vault, recarrega só a pasta. */
  async syncKnowledge() {
    if (!this.feed || !this.feed.status().enabled) return { synced: false, chunks: this.reloadKnowledge() };
    return { synced: true, ...await this.feed.run({ force: true }) };
  }

  /**
   * "Salvar na base": grava decisões e compromissos da reunião (nunca a
   * transcrição) em confidencial/reunioes/. Com o Radar vazio e modelo local,
   * extrai uma vez antes; qualquer falha na extração salva o que houver.
   */
  async saveMeeting(sessionId) {
    const { session } = this;
    if (session.phase !== 'review') throw new HttpError(409, 'A reunião ainda não terminou. Pare a captura para salvar na base.', 'not_review');
    if (sessionId !== session.id) throw new HttpError(409, 'Esta reunião não é mais a atual.', 'session_changed');
    if (session.transcript.length === 0) throw new HttpError(409, 'Não há falas nesta reunião para resumir.', 'empty_meeting');
    if (this.savingMeeting) throw new HttpError(409, 'Já estou salvando esta reunião. Espere terminar.', 'busy');
    this.savingMeeting = true;
    const epoch = session.epoch;
    try {
      const extraction = await this.extractForSave();
      if (epoch !== session.epoch || sessionId !== session.id) throw new HttpError(409, 'A reunião mudou enquanto eu salvava. Nada foi gravado.', 'session_changed');
      return this.writeMeeting(sessionId, extraction);
    } finally { this.savingMeeting = false; }
  }

  /** `extracted:false` sempre traz o motivo: radar (já havia), provider (modelo não confiável), timeout, error, incomplete. */
  async extractForSave() {
    // Falas que o Radar nao leu (ciclo cortado no Parar) entram mesmo com o Radar ja preenchido.
    const unread = this.insights.consumedCount(this.session.transcript) < this.session.transcript.length;
    if (!unread && !radarIsEmpty(this.insights)) return { extracted: false, reason: 'radar' };
    if (!this.trustedLocal || this.engine.isRemoteActive()) return { extracted: false, reason: 'provider' };
    const result = await extractInsights(this.insights, this.session.transcript);
    return result.ok ? { extracted: true } : { extracted: false, reason: result.reason };
  }

  writeMeeting(sessionId, extraction) {
    const { transcript, answers } = this.session;
    const at = transcript[0]?.at ?? Date.now();
    const note = buildMeetingNote({ state: this.insights.state, answers, briefings: this.insights.briefings, at });
    if (note.sections === 0) throw new HttpError(409, 'Nada para guardar: o Radar não registrou decisões, compromissos nem assuntos. Baixe a ata se quiser o resto.', 'nothing_to_save');
    // A raiz vem da configuração: com modelo não confiável o índice nem lista a raiz, mas a nota ainda é gravada.
    // Re-salvar a mesma reunião sobrescreve o mesmo arquivo, mesmo que o assunto principal mude.
    const filename = this.savedMeetings.get(sessionId) ?? meetingNoteFilename(at, this.insights.state);
    let file;
    try { file = writeMeetingNote(this.config.knowledge.paths[0], filename, note.markdown); }
    catch { throw new HttpError(500, 'Não consegui gravar na pasta da base. Confira a pasta e tente de novo.', 'write_failed'); }
    this.savedMeetings.set(sessionId, filename);
    if (this.savedMeetings.size > 20) this.savedMeetings.delete(this.savedMeetings.keys().next().value);
    const chunks = this.knowledge.load();
    this.feed?.markLoaded();
    this.sendStatus();
    // Com modelo local a nota confidencial precisa estar no indice; se o limite de arquivos a cortou, avisa em vez de "Salvo".
    const indexed = this.trustedLocal ? this.knowledge.chunks.some(chunk => chunk.source === file) : undefined;
    return { file, chunks, ...extraction, ...(indexed === false ? { indexed: false, indexReason: 'limit' } : {}) };
  }

  consent(value) {
    if (value.engine === 'local') {
      this.engine.setMode('local');
      this.policy.reset();
      this.syncLane();
      this.sendStatus();
      return { engine: this.engine.status() };
    }
    if (this.session.phase === 'idle') throw new HttpError(409, 'Inicie uma sessão antes de autorizar IA remota.');
    if (value.sessionId !== this.session.id || value.sessionEpoch !== this.session.epoch) throw new HttpError(409, 'Autorização de outra sessão ou etapa.');
    try { this.policy.consent(value); } catch { throw new HttpError(400, 'Confirme explicitamente uma sessão pública.'); }
    if (value.engine === 'deepseek') {
      try { this.engine.setMode('deepseek'); } catch (error) { throw new HttpError(400, error.message); }
    }
    this.syncLane();
    this.sendStatus();
    return { engine: this.engine.status() };
  }

  async start() {
    const result = await this.beginCapture();
    this.pilot.pilot.adopt(this.pilot.now());
    return result;
  }

  /** Reuniao nova nunca apaga a anterior: a ata fica na memoria ate o app fechar. */
  archiveCurrent() {
    if (this.demoMode || !this.session.transcript.length) return;
    const { id, transcript, answers, stats } = this.session;
    const inputs = { state: this.insights.state, answers: [...answers], briefings: this.insights.briefings,
      steering: [this.steering.current, ...this.steering.history].filter(Boolean) };
    const filename = minutesFilename(transcript[0].at, { locale: this.locale, kind: 'ata' });
    const evicted = this.archive.add({ id, segments: stats.segments, transcript, locale: this.locale, filename, inputs });
    for (const gone of evicted) this.summary.remove(gone);
  }

  beginCapture({ auto = false } = {}) {
    if (this.finishTask) return this.queueNext(auto);
    if (this.session.capturing) return Promise.resolve({ started: false });
    if (this.preparation?.ended) throw new HttpError(409, 'Ainda estou terminando as reuniões anteriores.');
    if (this.preparation) return this.preparation.promise;
    return this.openSession();
  }

  /**
   * Reuniao nova enquanto a anterior ainda termina de transcrever: o microfone abre ja e as falas
   * esperam em fila propria. Parar, descartar, fechar ou desligar cancela esta espera na hora.
   */
  queueNext(auto) {
    // Terceira reuniao com duas ainda na fila: o automatico tenta de novo em segundos.
    if (this.next?.ended) throw new HttpError(409, 'Ainda estou terminando as reuniões anteriores.');
    if (this.next) {
      this.next.auto &&= auto;
      return this.next.promise;
    }
    const { promise, resolve, reject } = Promise.withResolvers();
    const next = { auto, promise, resolve, reject, backlog: [], chunkers: null, ended: false };
    next.chunkers = this.createChunkers(next.backlog);
    this.next = next;
    this.chunkers = next.chunkers;
    try { this.capture.start(); } catch (error) {
      const failure = startFailure(error);
      this.cancelNext(new HttpError(503, failure.message, failure.code));
    }
    this.sendStatus();
    return promise;
  }

  nextLive() { return Boolean(this.next && !this.next.ended); }

  /** Inicio automatico: nao espera a reuniao anterior, para o detector continuar vendo quando esta acaba. */
  beginAutomatic() {
    const started = this.beginCapture({ auto: true });
    if (!this.next) return started;
    started.catch((error) => {
      if (error.code === 'cancelled') return;
      this.pilot.pilot.failed(this.pilot.now());
      this.pilotMessage = this.startFailedMessage(error);
      this.sendStatus();
    });
    return undefined;
  }

  /** A reuniao na espera acabou: fecha o microfone e guarda o que ela ja disse para transcrever na vez dela. */
  endNext() {
    const { next } = this;
    if (!this.nextLive()) return false;
    this.capture.stop();
    for (const chunker of Object.values(next.chunkers)) chunker.flush();
    this.chunkers = null;
    if (!next.backlog.length) return this.cancelNext();
    next.ended = true;
    this.sendStatus();
    return true;
  }

  cancelNext(error = new HttpError(409, startFailure({ code: 'cancelled' }).message, 'cancelled')) {
    const { next } = this;
    if (!next) return false;
    this.next = null;
    this.chunkers = null;
    this.capture.stop();
    next.reject(error);
    this.sendStatus();
    return true;
  }

  createChunkers(backlog) {
    return Object.fromEntries(['remote', 'me'].map(speaker => [speaker,
      new SpeechChunker(this.config.vad, segment => {
        if (this.drafts.has(speaker)) {
          // Rascunho nativo fica na tela ate o final do Whisper cobrir o trecho.
          this.drafts.begin(speaker, segment);
        } else {
          // Trecho fechou: parcial em voo perde a vez (o final tem prioridade no
          // whisper-server serial) e o rascunho sai da tela mesmo sem final.
          this.partialController?.abort();
          this.send('partial', { sessionId: this.session.id, speaker, text: '' });
        }
        this.enqueueSegment(speaker, segment, backlog);
      })]));
  }

  openSession({ backlog = [], chunkers = this.createChunkers(backlog), ended = false } = {}) {
    const preconfigured = this.session.phase === 'idle' && !this.demoMode
      ? {
          mode: this.context.mode,
          theme: this.context.theme,
          goal: this.context.goal,
          agenda: [...this.context.agenda],
          focusTopic: this.context.focusTopic,
          mutedClarifications: this.context.mutedClarifications,
        }
      : null;
    this.archiveCurrent();
    if (this.demoMode) this.summary.remove(this.session.id);
    this.session.begin();
    // Antes do prepare(): o resumo sai da frente e a pista dele cai antes de a captura armar de novo.
    this.summary.sync();
    if (this.summaryLane) { this.lane?.stop(); this.summaryLane = false; }
    this.demoMode = false;
    this.manualBrief = false;
    this.policy.reset();
    this.engine.resetSession();
    this.copilot.reset?.();
    this.insights.reset();
    this.steering.reset();
    this.attachments.reset();
    this.visuals.reset();
    this.translator.reset();
    this.context.reset();
    if (preconfigured) this.context.update(preconfigured);
    this.backlog = backlog;
    this.chunkers = chunkers;
    this.corrections = null; // a base pode ter mudado pelo sync desde a ultima reuniao
    const heard = this.capture.positions ?? {};
    this.drafts.reset({ remote: (heard.remote ?? 0) / 16_000, me: (heard.me ?? 0) / 16_000 });
    const task = { epoch: this.session.epoch, failure: null, ended };
    this.preparation = task;
    task.promise = this.prepare(task.epoch).finally(() => { if (this.preparation === task) this.preparation = null; });
    return task.promise;
  }

  /** Falas esperam aqui enquanto o Whisper carrega ou esta atrasado: nem o comeco nem o pico se perdem. */
  enqueueSegment(speaker, segment, backlog) {
    if (backlog.length >= MAX_BACKLOG_SEGMENTS) {
      this.session.stats.droppedSegments += 1;
      this.log('Fila de transcrição cheia; um segmento foi descartado.');
      this.showDraft(speaker, this.drafts.covered(speaker, segment));
      return;
    }
    backlog.push([speaker, segment]);
    this.pumpBacklog();
  }

  pumpBacklog() {
    while (this.session.capturing && !this.asrRestarting && this.backlog.length && this.session.asrPending < ASR_FEED) {
      const [speaker, segment] = this.backlog.shift();
      const queued = this.session.enqueue(speaker, segment, (samples, options) => this.transcribeSegment(speaker, segment, samples, options));
      if (!queued) this.showDraft(speaker, this.drafts.covered(speaker, segment));
    }
  }

  /** Transcricao parada no meio da reuniao: tenta religar sozinho, sem insistir a cada fala. */
  recoverAsr() {
    if (!this.session.asrStalled || !this.session.capturing || this.asrRestarting) return;
    const now = this.pilot.now();
    if (now - (this.asrRecoveredAt ?? -Infinity) < ASR_RESTART_GAP_MS) return;
    this.asrRecoveredAt = now;
    this.restartAsr().catch(() => { /* o aviso de transcricao parada continua na tela */ });
  }

  async prepare(epoch) {
    const signal = this.session.controller.signal;
    const task = this.preparation;
    this.sendStatus();
    try {
      if (!task.ended) this.capture.start();
      const result = await abortable(this.whisper.ensureRunning({ signal }), signal);
      signal.throwIfAborted();
      if (epoch !== this.session.epoch) throw new Error('Sessão encerrada.');
      if (task.failure) throw Object.assign(new Error(task.failure.message), { failure: task.failure });
      this.session.activate();
      this.preparation = null;
      this.pumpBacklog();
      // So arma: o modelo carrega no primeiro uso de IA. Quem so transcreve nao paga a memoria dele.
      this.memoryWarned = false;
      this.syncGovernorInsights();
      this.lane?.arm?.();
      this.syncLane();
      this.startPartials();
      if (this.features.insights) this.insights.start(() => this.session.transcript);
      this.sendStatus();
      if (task.ended) void this.finishCapture();
      return result;
    } catch (error) {
      // Parar/cancelar durante a preparação não é falha: quem pediu já sabe.
      if (epoch !== this.session.epoch) throw new HttpError(409, startFailure({ code: 'cancelled' }).message, 'cancelled');
      this.stopCapture();
      const failure = error.failure ?? startFailure(error);
      if (error.failure) this.send('alert', { id: 'capture', level: 'error', message: failure.message, code: failure.code, ...(failure.pane ? { pane: failure.pane } : {}) });
      throw new HttpError(503, failure.message, failure.code);
    }
  }

  /** Reinicia o whisper com a captura e a sessão intactas (as falas já feitas ficam). */
  async restartAsr() {
    if (!this.session.capturing) throw new HttpError(409, 'A reunião não está em captura.');
    if (this.asrRestarting) throw new HttpError(409, 'Já estou reiniciando a transcrição.');
    const epoch = this.session.epoch;
    this.asrRestarting = true;
    let restarted = false;
    try {
      const result = await this.whisper.restart({ signal: this.session.controller.signal });
      // Whisper externo não é da Deixa: nada foi reiniciado, então o aviso de falhas continua valendo.
      restarted = result?.started === true;
      if (restarted && epoch === this.session.epoch) this.session.asrStreak = 0;
    } catch (error) {
      if (epoch !== this.session.epoch) throw new HttpError(409, startFailure({ code: 'cancelled' }).message, 'cancelled');
      const failure = startFailure(error);
      throw new HttpError(503, failure.message, failure.code);
    } finally {
      this.asrRestarting = false;
      this.pumpBacklog();
      this.sendStatus();
    }
    if (!restarted) throw new HttpError(409, 'A transcrição local não é gerenciada pela Deixa. Reinicie o serviço de transcrição por fora.');
    return { restarted: true };
  }

  /**
   * Fim da reuniao: fecha o microfone na hora, transcreve o que ja foi dito e so entao encerra.
   * Durante a preparacao nao ha o que esperar; um segundo pedido usa a mesma espera.
   */
  finishCapture() {
    if (this.finishTask) return this.finishTask;
    if (!this.session.capturing) { this.stopCapture(); return Promise.resolve(); }
    const { epoch } = this.session;
    this.capture.stop();
    this.stopPartials();
    this.partialController?.abort();
    for (const chunker of Object.values(this.chunkers ?? {})) chunker.flush();
    this.chunkers = null;
    this.features = { ...this.features, autoAnswer: false };
    clearTimeout(this.session.pendingAuto);
    if (!this.pendingSpeech()) { this.stopCapture(); return Promise.resolve(); }
    this.finishTask = this.drain(epoch).then(() => { if (epoch === this.session.epoch) this.closeFinished(); })
      .catch(() => { this.stopCapture(); this.log('Não consegui terminar a transcrição. O que já apareceu na tela foi mantido.'); });
    this.sendStatus();
    return this.finishTask;
  }

  /** Fecha a reuniao que terminou e entrega o microfone, ja aberto, para a seguinte. */
  closeFinished() {
    const { next } = this;
    this.next = null;
    this.stopCapture({ handover: Boolean(next) });
    if (next) this.openSession(next).then(next.resolve, next.reject);
  }

  pendingSpeech() { return this.session.asrPending + this.backlog.length; }

  /** Espera a fila esvaziar; desiste so se ela parar de andar (religar o Whisper conta como andar). */
  async drain(epoch) {
    let left = this.pendingSpeech();
    let movedAt = Date.now();
    while (epoch === this.session.epoch && this.pendingSpeech() > 0 && Date.now() - movedAt < this.finishTimeoutMs) {
      await delay(50);
      if (this.pendingSpeech() < left || this.asrRestarting) { left = this.pendingSpeech(); movedAt = Date.now(); }
    }
  }

  stopCapture({ discard = false, handover = false } = {}) {
    this.cancelNext();
    this.finishTask = null;
    const lostBacklog = this.backlog.length;
    this.backlog = [];
    this.stopPartials();
    this.session.stop({ discard });
    if (!discard) this.registerMeeting(lostBacklog);
    this.manualBrief = false;
    this.preparation = null;
    this.policy.reset();
    this.engine.setMode('local');
    this.insights.stop();
    this.steering.stop();
    clearTimeout(this.session.pendingAuto);
    this.features = this.defaultFeatures();
    this.liveTranslate = false;
    this.liveContext.reset();
    this.chunkers = null; // Never flush a segment into the next meeting.
    if (handover) this.drafts.reset();
    else this.drafts.detach(); // o helper para junto; o proximo avisa de novo quando o reconhecedor ligar
    if (!handover) {
      this.capture.stop();
      this.whisper.stop(); // Only an owned whisper process is terminated.
      // Fim da reuniao: o modelo dedicado sai da memoria. Na mao do resumo, quem solta a pista e a fila.
      if (!this.summaryLane) this.lane?.stop();
    }
    if (discard) {
      this.demoMode = false;
      this.engine.resetSession();
      this.copilot.reset?.();
      this.insights.reset();
      this.steering.reset();
      this.attachments.reset();
      this.visuals.reset();
      this.translator.reset();
      this.context.reset();
      this.liveContext.forget();
      this.send('reset', { sessionId: this.session.id });
    }
    if (!handover) this.summary.sync();
    this.sendStatus();
  }

  startPartials() {
    this.stopPartials();
    // Rascunho nativo que nao virou trecho expira mesmo com o parcial do Whisper desligado.
    this.draftTimer = setInterval(() => this.expireDrafts(), 1000);
    this.draftTimer.unref?.();
    const { intervalMs } = this.config.partials ?? {};
    if (!intervalMs) return;
    this.partialTimer = setInterval(() => { void this.pollPartials(); }, intervalMs);
    this.partialTimer.unref?.();
  }

  stopPartials() {
    clearInterval(this.partialTimer);
    this.partialTimer = null;
    clearInterval(this.draftTimer);
    this.draftTimer = null;
  }

  /**
   * Texto parcial: retranscreve o trecho aberto de cada canal. So roda com a
   * fila de finais vazia (o final sempre tem prioridade) e um de cada vez.
   * Nao entra na transcricao, no radar nem no copiloto: e so exibicao.
   */
  async pollPartials() {
    if (this.partialBusy || !this.session.capturing || this.session.asrPending > 0) return;
    const epoch = this.session.epoch;
    this.partialController = new AbortController();
    const signal = AbortSignal.any([this.session.controller.signal, this.partialController.signal]);
    this.partialBusy = true;
    try {
      const remotes = this.session.transcript.slice(-12).filter(entry => entry.speaker === 'remote');
      for (const speaker of ['remote', 'me']) {
        if (this.session.asrPending > 0 || signal.aborted) break;
        // Canal com rascunho nativo nao gasta o whisper-server com parcial: o final chega antes.
        if (this.drafts.has(speaker)) continue;
        const chunker = this.chunkers?.[speaker];
        const snap = chunker?.snapshot(this.config.partials.minSpeechMs);
        if (!snap) continue;
        const text = await abortable(this.whisper.transcribe(snap.samples, { signal }), signal);
        const stillOpen = chunker.active?.startedAt === snap.startedAt;
        if (epoch !== this.session.epoch || !this.session.capturing || !stillOpen || !text) continue;
        const draft = { speaker, text, at: snap.startedAt, durationMs: snap.durationMs };
        if (speaker === 'remote') remotes.push(draft);
        else if (isEcho(draft, remotes, this.config.echo ?? ECHO_DEFAULTS)) continue;
        this.send('partial', { sessionId: this.session.id, speaker, text: text.slice(0, 2000), at: snap.startedAt });
      }
    } catch {
      // Parcial e descartavel: falha nunca vira erro de ASR nem para a captura.
    } finally {
      this.partialBusy = false;
    }
  }

  // Parar na mao vale ate a chamada atual acabar; o automatico segue ligado para a proxima.
  async stop({ now = false } = {}) {
    // "Encerrar agora" fala da reuniao que esta terminando; a proxima, se houver, segue.
    if (now && this.next) { this.closeFinished(); return; }
    this.pilot.pilot.dismiss(this.pilot.now());
    if (this.endNext()) return;
    if (now) this.stopCapture();
    else await this.finishCapture();
  }

  /** Apaga a reuniao da tela. Se ela ja nao for a atual, apaga so ela e nao encosta na captura em curso. */
  async discard(sessionId = this.session.id) {
    if (sessionId !== this.session.id) { this.deleteArchived(sessionId); return; }
    this.discardCurrent();
  }

  discardCurrent() {
    this.pilot.pilot.dismiss(this.pilot.now());
    this.summary.remove(this.session.id);
    this.stopCapture({ discard: true });
  }

  /** Apaga uma reuniao da memoria; a atual, ja encerrada, leva junto a transcricao da tela. */
  deleteArchived(id) {
    if (id === this.session.id && !this.session.capturing && this.session.phase !== 'preparing') this.discardCurrent();
    else {
      this.archive.remove(id);
      this.summary.remove(id);
      this.translator.cache?.clear?.();
      this.sendStatus();
    }
    return { archive: this.archive.list() };
  }
  async close() {
    this.summary.close();
    this.dropSummaryLane(); // A fila fechou: o stopCapture abaixo volta a ser dono da pista.
    this.feed?.close();
    this.vault?.close();
    // Fechando: nada de esperar a fila; o app nativo mata o servidor em 3 s e o Whisper ficaria orfao.
    this.probeGeneration++;
    clearInterval(this.pilotTimer);
    this.pilot.pilot.disable();
    this.stopCapture({ discard: true });
    this.archive.clear();
  }

  /** Volta a escolha salva ao abrir o app. */
  restorePilot() { return this.preferences.autopilot ? this.switchPilot(true) : undefined; }

  async setPilot(enabled) {
    const saved = this.preferences.set('autopilot', enabled);
    if (!saved) this.log('Não consegui guardar a escolha do automático; ela vale até fechar o app.');
    await this.switchPilot(enabled);
  }

  async switchPilot(enabled) {
    clearInterval(this.pilotTimer);
    this.pilotTimer = null;
    this.probeGeneration++;
    this.probeFailures = 0;
    this.pilotMessage = '';
    if (enabled) {
      this.pilot.enable();
      this.pilotTimer = setInterval(() => { void this.pollPilot(); }, PILOT_POLL_MS);
      this.pilotTimer.unref();
      void this.pollPilot();
    } else {
      if (this.next?.auto) this.endNext();
      await this.pilot.disable();
    }
    this.summary.sync(); // Sem o automatico, a chamada detectada deixa de segurar o resumo.
    this.sendStatus();
  }

  async pollPilot() {
    if (this.probing || !this.pilot.enabled) return;
    this.probing = true;
    const generation = this.probeGeneration;
    const before = this.pilotKey();
    try {
      let activity = null;
      try { activity = readActivity(await this.probe()); } catch { /* leitura perdida: o piloto decide quanto tolera */ }
      if (generation !== this.probeGeneration || !this.pilot.enabled) return;
      this.probeFailures = activity === null ? this.probeFailures + 1 : 0;
      this.pilotMessage = this.probeFailures >= PROBE_FAILURES_TO_WARN ? 'Não consigo ver se há reunião agora. Se começar uma, clique em Iniciar captura.' : '';
      const outcome = await this.pilot.tick(activity);
      if (outcome === 'started') this.pilotMessage = '';
      if (outcome === 'stopped') this.pilotEnds += 1;
    } catch (error) {
      this.pilotMessage = this.startFailedMessage(error);
    } finally {
      this.probing = false;
      if (this.pilotKey() !== before) {
        this.summary.sync();
        this.sendStatus();
      }
    }
  }

  startFailedMessage(error) {
    return `Reunião detectada, mas a captura não iniciou: ${error instanceof HttpError ? error.message : 'erro inesperado.'} Vou tentar de novo.`;
  }

  pilotKey() { return JSON.stringify([this.pilot.enabled, this.pilotMessage, this.pilot.call?.id, this.pilot.pilot.owned, this.pilotEnds]); }

  scheduleAnswer(entry) {
    const cfg = this.config.copilot;
    const classified = classifyUtterance(entry.text);
    const actionable = classified.kind !== 'none' || looksLikeQuestion(entry.text);
    if (!this.features.autoAnswer || this.session.currentAnswer || !actionable || Date.now() - this.session.lastAutoAnswerAt < cfg.autoAnswerCooldownMs) return;
    clearTimeout(this.session.pendingAuto);
    const epoch = this.session.epoch;
    this.session.pendingAuto = setTimeout(() => {
      if (epoch === this.session.epoch && this.session.capturing && this.features.autoAnswer && !this.session.currentAnswer) {
        const action = classified.kind === 'objection' && this.engine.isRemoteActive() ? 'rebut' : 'answer';
        void this.runAnswer({ question: entry.text, trigger: 'auto', action, segmentId: entry.id, segmentAt: entry.at });
      }
    }, cfg.autoAnswerDebounceMs);
  }

  /** Destaca (★) ou remove destaque de uma fala da reuniao atual (so em RAM). */
  toggleTranscriptStar(id, starred) {
    const result = this.session.toggleStar(id, starred);
    if (!result) throw new HttpError(404, msg(this.locale, 'starNotFoundError'));
    return result;
  }

  /** Gera follow-up instantaneo (0 ms) para WhatsApp/Slack ou E-mail em PT-BR/EN/ES. */
  clientFollowup({ channel = 'whatsapp', lang, id } = {}) {
    const targetId = id || this.session.id;
    const isCurrent = targetId === this.session.id;
    const archived = !isCurrent ? this.archive.get(targetId) : null;
    if (!isCurrent && !archived) throw new HttpError(404, 'Reunião não encontrada.');
    const transcript = isCurrent ? this.session.transcript : (archived.transcript ?? []);
    const state = isCurrent ? this.insights.state : (archived.inputs?.state ?? {});
    const summary = this.summary.minutesView(targetId);
    const context = isCurrent ? this.context.snapshot() : null;
    return buildClientFollowup({ channel, lang: lang || this.locale, transcript, state, summary, context });
  }

  /** Traducao hibrida local-first (Apple Neural Engine -> Ollama local leve, 0 vazamento). */
  async translateText({ text = '', targetLang, sourceLang = 'auto', segmentId = '' } = {}) {
    const epoch = this.session.epoch;
    const sessionId = this.session.id;
    const entry = segmentId ? this.session.transcript.find(item => item.id === segmentId) : null;
    const sourceText = String(text || entry?.text || '').trim();
    if (!sourceText) throw new HttpError(400, msg(this.locale, 'translateEmptyError'));
    let result;
    try {
      result = await this.translator.translate({
        text: sourceText,
        targetLang,
        sourceLang,
        signal: this.session.controller.signal,
      });
    } catch (error) {
      const hint = ollamaErrorMessage(this.locale, error);
      if (hint) throw new HttpError(502, hint, error.code);
      throw error;
    }
    if (entry && epoch === this.session.epoch && sessionId === this.session.id && result.text && result.engine !== 'same_language') {
      this.send('transcript:translation', { sessionId, id: entry.id, ...result });
    }
    return result;
  }

  queueLiveTranslation(entry) {
    const canApple = Boolean(this.config.extract?.binary);
    const canLocal = this.trustedLocal && !/cloud/i.test(this.localModel());
    if (!canApple && !canLocal) return;
    const epoch = this.session.epoch;
    const sessionId = this.session.id;
    this.translator.enqueueLive({
      id: entry.id,
      text: entry.text,
      targetLang: this.translateLang,
      isBusy: () => this.session.currentAnswer !== null,
      signal: this.session.controller.signal,
      onResult: data => {
        if (epoch === this.session.epoch && sessionId === this.session.id) {
          this.send('transcript:translation', { sessionId, ...data });
        }
      },
    });
  }

  async ask(input, options = {}) {
    const raw = typeof input === 'string' ? input : String(input?.question ?? '');
    const opts = typeof input === 'object' && input !== null ? input : options;
    const selection = this.resolveSelection(opts.selectedIds, opts.selectedText);
    const action = ['answer', 'client_reply', 'insight', 'rebut', 'summarize', 'custom'].includes(opts.action) ? opts.action : 'answer';
    const lastRemote = [...this.session.transcript].reverse().find(entry => entry.speaker === 'remote');
    const defaults = {
      insight: msg(this.locale, 'defaultAskInsight'),
      rebut: msg(this.locale, 'defaultAskRebut'),
      summarize: msg(this.locale, 'defaultAskSummarize'),
      client_reply: msg(this.locale, 'defaultAskClientReply'),
    };
    const question = raw.trim() || selection?.text?.split('\n')[0]?.slice(0, 240) || defaults[action] || lastRemote?.text;
    if (!question) throw new HttpError(400, msg(this.locale, 'askEmptyError'));
    void this.runAnswer({
      question,
      trigger: 'manual',
      action,
      selection,
      attachmentIds: Array.isArray(opts.attachmentIds) ? opts.attachmentIds : [],
      engine: opts.engine === 'local' || opts.engine === 'deepseek' ? opts.engine : undefined,
      segmentId: selection?.segmentId ?? lastRemote?.id ?? null,
      segmentAt: selection?.segmentAt ?? lastRemote?.at ?? null,
    });
    return { accepted: true };
  }

  /** Cancela a resposta do copiloto em streaming, mantendo a sessão e o histórico intactos. */
  cancelAnswer() {
    if (!this.session.currentAnswer || this.session.currentAnswer.signal.aborted) return { cancelled: false };
    this.session.currentAnswer.abort();
    return { cancelled: true };
  }

  async runAnswer(input, legacyTrigger) {
    const req = typeof input === 'string' ? { question: input, trigger: legacyTrigger ?? 'manual', action: 'answer' } : input;
    const { question, trigger = 'manual', action = 'answer', selection = null, attachmentIds = [], engine, segmentId = null, segmentAt = null } = req;
    clearTimeout(this.session.pendingAuto);
    this.session.pendingAuto = null;
    this.session.currentAnswer?.abort();
    const controller = new AbortController();
    this.session.currentAnswer = controller;
    this.session.lastAutoAnswerAt = Date.now();
    const epoch = this.session.epoch;
    const id = randomUUID();
    let started = false;
    // A pergunta automatica e a propria fala da reuniao; so texto do usuario precisa de conferencia.
    const restricted = engine !== 'local' && this.keepLocal({ typed: trigger === 'auto' ? '' : question, selection });
    const useRemote = engine !== 'local' && !restricted && this.engine.isRemoteActive();
    const signal = AbortSignal.any([controller.signal, this.session.controller.signal, AbortSignal.timeout(this.answerBudgetMs(useRemote))]);
    const active = () => epoch === this.session.epoch && !signal.aborted && this.session.currentAnswer === controller;
    // Modelo local atende 1 pedido por vez: a resposta passa na frente do ciclo do Radar e do resumo final.
    if (!useRemote && this.trustedLocal) this.insights.yieldToAnswer();
    const releaseSummary = !useRemote && this.trustedLocal && this.summary ? this.summary.hold() : () => {};
    try {
      const kb = useRemote ? this.publicKnowledge : this.knowledge;
      const query = selection?.text ? `${question} ${selection.text.slice(0, 400)}` : question;
      // Vault hibrido: embeda a pergunta (ate 250 ms, local) antes da busca; sem embedding segue BM25.
      if (kb === this.knowledge && kb.warmQuery) await abortable(kb.warmQuery(query, 250), signal);
      signal.throwIfAborted();
      const snippets = this.copilot.retrieve(query, kb);
      started = true;
      this.send('answer:start', { id, question, trigger, action, sessionId: this.session.id, segmentId, segmentAt,
        selectionPreview: selection?.text?.slice(0, 180) ?? null, preview: previewSnippets(snippets) });
      const attachCtx = this.attachments.contextItems(attachmentIds.length ? attachmentIds : null, { remote: useRemote });
      const extractiveOnly = action === 'answer' && !useRemote && !selection?.text && attachmentIds.length === 0;
      const budget = taskBudget(action, { profile: this.governorProfile, pressure: this.lastPressure });
      const providerOptions = useRemote ? { maxTokens: budget.maxTokens } : { maxTokens: budget.maxTokens, ollamaOptions: budget.ollamaOptions };
      let result;
      const fast = extractiveOnly
        ? shouldUseExtractiveFastPath({ profile: this.governorProfile, action, question, snippets, selection, attachments: attachCtx, useRemote })
        : { hit: false, answer: null };
      if (fast.hit) {
        this.fastPathHits += 1;
        result = fast.answer;
        if (active()) this.send('answer:delta', { id, delta: result.text });
      } else if (extractiveOnly) {
        result = await abortable(this.copilot.answer({ question, transcript: this.session.transcript, snippets, engine: 'local', providerOptions },
          delta => { if (active()) this.send('answer:delta', { id, delta }); }, signal), signal);
      } else {
        const images = !useRemote && this.config.extract?.localVision && attachmentIds.length
          ? this.attachments.imagePayloads(attachmentIds) : [];
        const intent = action === 'client_reply' ? classifyUtterance(selection?.text || question).intent : null;
        result = await abortable(this.copilot.askAction({
          question, action: action === 'answer' ? 'custom' : action, transcript: this.session.transcript,
          snippets, context: this.promptContext(), selection, attachments: attachCtx, images,
          engine: useRemote ? engine : 'local', intent, providerOptions,
        }, delta => { if (active()) this.send('answer:delta', { id, delta }); }, signal), signal);
      }
      if (!active()) return;
      if (restricted) result = { ...result, fallbackReason: 'confidential_source' };
      const resolvedEngine = result.engine ?? (useRemote ? 'deepseek' : 'local');
      this.session.recordAnswer({ id, question, action, text: result.text, sources: result.sources, coverage: result.coverage,
        engine: resolvedEngine, fallbackReason: result.fallbackReason ?? null, segmentId, segmentAt, at: Date.now(),
        ...(result.intent ? { intent: result.intent } : {}), ...(result.fastPath ? { fastPath: true } : {}) });
      this.send('answer:end', { id, action, sources: result.sources, evidence: result.evidence, coverage: result.coverage,
        usage: result.usage, engine: resolvedEngine, ...(result.intent ? { intent: result.intent } : {}),
        ...(result.fastPath ? { fastPath: true } : {}),
        ...(result.fallbackReason ? { fallbackReason: result.fallbackReason } : {}),
        ...(result.degraded ? { degraded: result.degraded } : {}),
        ...(result.errorCode ? { errorCode: result.errorCode } : {}),
        ...(result.errorModel ? { errorModel: result.errorModel } : {}) });
      void this.refreshPressure();
    } catch (error) {
      if (started && epoch === this.session.epoch) {
        const reason = answerFailureReason(error, signal);
        const ollama = reason === 'error' && isOllamaProviderError(error);
        this.send('answer:end', {
          id,
          aborted: true,
          reason,
          ...(ollama ? { errorCode: error.code, ...(error.model ? { errorModel: error.model } : {}) } : {}),
        });
      }
    } finally {
      releaseSummary();
      if (this.session.currentAnswer === controller) {
        this.session.currentAnswer = null;
        this.insights.resumeAfterAnswer();
      }
      this.sendStatus();
    }
  }

  async brief(input, { selectedText = '' } = {}) {
    const topic = input.trim();
    if (!topic) throw new HttpError(400, msg(this.locale, 'briefEmptyError'));
    if (this.manualBrief) throw new HttpError(409, msg(this.locale, 'briefBusyError'), 'busy');
    const epoch = this.session.epoch;
    this.manualBrief = true;
    let card = null;
    try { card = await this.insights.brief({ label: topic, kind: 'tecnico' }, this.session.transcript.slice(-this.config.insights.windowSegments),
      { force: true, localOnly: this.keepLocal({ typed: topic, selection: { free: selectedText } }) }); }
    finally { if (epoch === this.session.epoch) this.manualBrief = false; }
    // Sem cartão (modelo fora do ar, cancelado ou fila cheia): o cliente precisa saber para não apagar o assunto digitado.
    if (!card) {
      const hint = ollamaErrorMessage(this.locale, this.insights.lastBriefError);
      throw new HttpError(502, hint || msg(this.locale, 'briefFailedError'), 'brief_failed');
    }
    return { prepared: true };
  }
}
