import {
  ASK_SHORTCUT_HINT, AGENT_INCLUDE_KEYS, AGENT_STORAGE_KEY, CONTEXT_VISIBLE, actionTagLabel, activeSwitchesCount, agentButtonView, agentChoices, agentChoicesSignature, dropRetractedContext, engineTagLabel, formatClock, formatElapsedTimer, formatPanelTabLabels, isFocusAskKey, isPreviewCurrent, isShortcutsKey, agentErrorView, agentFormKey, agentIncludeView, agentPayload, agentPreviewButtonView, agentPreviewNotes, agentPrimaryView, agentSuccessText, clampMinutes, egressWarning, instructionCounter, isAgentShortcut, NEW_MEETING_CONFIRM, RADAR_NOTE_MS, addToast, anchoredScrollTop, answerOutcome, asrStalledAlert, collapseLabel, connectionAlert, contextItemView, contextMoreLabel, contextSectionView, mergeContextItems,
  createBridge, copyText, answerPlaceholder, answerWaitLabel, briefFormView, errorMessage, exportMark, exportView, featureView, footerLine, panelViewShortcut, reloadMessage,
  ignoreToggle, insightsSummary, createDownloadLedger, unsavedEntries, isNearEnd, isReview, kbEmptyView, nativeState, needsStartConfirm, previousAnswer, pruneToasts, radarMetaLine,
  radarPlaceholders, resumeLabel, saveBaseView, saveErrorMessage, savedMessage, shortcutAction, showNewCardNotice, splitAnswer, statusLine, stripCitations, toggleView, transcriptEmptyText, answerDoneLabel,
} from './meeting-ui.js';
import { initDeixaFeatures } from './features-ui.js';
import { initReviewScreen } from './review-screen.js';
import { initClientUi } from './client-ui.js';
import {
  EN_SNIPPETS, applyDomLocale, formatActionTagUi, formatAgentButtonTitleUi, formatAgentNotesUi, formatAgentPersistenceUi, formatAgentPreviewBtnUi, formatAgentPrimaryUi,
  formatAnswerDoneUi, formatAnswerOutcomeUi, formatAnswerPlaceholderUi, formatAnswerWaitUi,
  formatArchiveUi, formatAsrStalledUi, formatContextItemUi, formatContextMoreUi, formatEgressWarningUi, formatEngineTagUi,
  formatEraseConfirmUi, formatAutopilotUi, formatHeaderMoreUi, formatPilotConfirmUi, formatPilotNoticeUi,
  formatCollapseUi, formatContextSectionUi, formatExportHintsUi, formatFooterUi,
  formatInsightGroupsUi, formatInsightsSummaryUi, formatKbEmptyUi, formatOwnerUi, formatRadarMetaUi,
  formatRadarPlaceholdersUi, formatResumeUi, formatSaveBaseUi, formatStatusUi, formatToggleUi, formatTranscriptLeftOutUi,
  formatTranscriptEmptyUi, formatWhoUi, normalizeUiLocale, reLocalizeDynamicNodes,
} from './i18n.js';

const bridge = createBridge();

const elements = {
  header: document.querySelector('header'),
  headerMore: document.getElementById('header-more'),
  callTimer: document.getElementById('call-timer'),
  panelTabs: document.getElementById('panel-tabs'),
  shortcutsOpen: document.getElementById('shortcuts-open'),
  shortcutsDialog: document.getElementById('shortcuts-dialog'),
  shortcutsClose: document.getElementById('shortcuts-close'),
  answerStop: document.getElementById('answer-stop'),
  toggle: document.getElementById('toggle'),
  cancelPrepare: document.getElementById('cancel-prepare'),
  alerts: document.getElementById('alerts'),
  toastsInfo: document.getElementById('toasts-info'),
  toastsError: document.getElementById('toasts-error'),
  kbEmpty: document.getElementById('kb-empty'),
  kbEmptyTitle: document.getElementById('kb-empty-title'),
  kbEmptyText: document.getElementById('kb-empty-text'),
  kbOpen: document.getElementById('kb-open'),
  kbReload: document.getElementById('kb-reload'),
  radarNote: document.getElementById('radar-note'),
  autopilot: document.getElementById('autopilot'),
  archive: document.getElementById('archive'),
  archiveSummary: document.getElementById('archive-summary'),
  archiveNote: document.getElementById('archive-note'),
  archiveList: document.getElementById('archive-list'),
  copyTranscript: document.getElementById('copy-transcript'),
  copyAnswer: document.getElementById('copy-answer'),
  copyMinutes: document.getElementById('copy-minutes'),
  downloadMinutes: document.getElementById('download-minutes'),
  exportAnswers: document.getElementById('export-answers'),
  radarBody: document.getElementById('radar-body'),
  newCard: document.getElementById('new-card'),
  insightsSummary: document.getElementById('insights-summary'),
  insightsSection: document.getElementById('insights-section'),
  collapseCards: document.getElementById('collapse-cards'),
  transcriptEmpty: document.getElementById('transcript-empty'),
  demoEmpty: document.getElementById('demo-empty'),
  demoLoad: document.getElementById('demo-load'),
  localeToggle: document.getElementById('locale-toggle'),
  resumeFollow: document.getElementById('resume-follow'),
  reviewBanner: document.getElementById('review-banner'),
  reviewCopy: document.getElementById('review-copy'),
  reviewDownload: document.getElementById('review-download'),
  reviewNew: document.getElementById('review-new'),
  reviewDiscard: document.getElementById('review-discard'),
  reviewSave: document.getElementById('review-save'),
  status: document.getElementById('status'),
  liveDot: document.getElementById('live-dot'),
  transcript: document.getElementById('transcript'),
  autoscroll: document.getElementById('autoscroll'),
  answer: document.getElementById('answer'),
  answerMeta: document.getElementById('answer-meta'),
  askForm: document.getElementById('ask-form'),
  askInput: document.getElementById('ask-input'),
  askSubmit: document.getElementById('ask-submit'),
  toggleAutoAnswer: document.getElementById('toggle-auto-answer'),
  toggleRadar: document.getElementById('toggle-radar'),
  toggleContext: document.getElementById('toggle-context'),
  toggleLight: document.getElementById('toggle-light'),
  contextText: document.getElementById('context-text'),
  contextList: document.getElementById('context-list'),
  contextMore: document.getElementById('context-more'),
  briefSubmit: document.getElementById('brief-submit'),
  briefStatus: document.getElementById('brief-status'),
  configLine: document.getElementById('config-line'),
  briefings: document.getElementById('briefings'),
  insights: document.getElementById('insights'),
  radarMeta: document.getElementById('radar-meta'),
  briefForm: document.getElementById('brief-form'),
  briefInput: document.getElementById('brief-input'),
};

let briefingCount = 0;
// Falas que chegaram enquanto o acompanhamento estava pausado (aparece em "Ir para recentes").
let unread = 0;

let capturing = false;
let autopilotEnabled = false;
let lastPilot = null;
let lastArchiveKey = '';
// Reuniões anteriores já exportadas: sessão -> número de trechos na hora em que foi salva.
const savedMarks = new Map();
const downloads = createDownloadLedger();
let activeAnswerId = null;
let activeSessionId = null;
let answerBody = null;
let answerRaw = '';
const TOGGLE_SETTLE_MS = 4000;
let startedAt = 0;
let lastState = null;
let uiLocale = 'pt-BR';
const isEn = () => uiLocale === 'en';
let demoPending = false;
let stoppedAt = -Infinity;
// Marca da última exportação da transcrição (cópia dela ou download da ata): o app nativo só avisa ao fechar o que não foi salvo.
let exported = null;
// "Salvar na base": pedido em andamento e a reunião (id) já salva, para o rótulo voltar sozinho numa reunião nova.
let savePending = false;
let savedSession = null;
let lastNativeState = '';
let lastPilotMessage = '';
let lastQuestion = '';
let asrRestarting = false;
let answerTimer = null;
let callStartedClientAt = 0;
let callClockTimer = null;
let settingsOpen = false;
let panelView = 'all';
let answerUnread = false;
let shortcutsOpener = null;
let previousBox = null;
let briefPending = false;
let briefError = '';
let askPending = false;
let featuresPending = false;
let features = null;
let reviewScreen = null;
let clientUi = null;
let answerBadges = null;
let radarText = radarPlaceholders({});
// "Contexto agora": só na memória da janela; sai com a reunião (reset) e nunca vai para ata ou disco.
let contextItems = [];
let contextExpanded = false;
const contextOpen = new Set();
const contextNodes = new Map();

function post(path, payload) {
  return fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload ?? {}),
  }).catch((error) => { throw new Error(errorMessage(error)); }).then(async (response) => {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.error || `HTTP ${response.status}`), { code: data.code });
    return data;
  });
}

/** Informa ao app nativo se fechar a janela perderia uma reunião (sem efeito no navegador). */
function syncNative(state) {
  const payload = nativeState(state, exported, savedMarks);
  const key = JSON.stringify(payload);
  if (key === lastNativeState) return;
  lastNativeState = key;
  bridge.send('state', payload);
}

/** A transcrição saiu do app até `segments`; um download antigo que termina depois não recua a marca. */
function applyMark({ sessionId, segments }) {
  const saved = Math.max(segments, savedMarks.get(sessionId) ?? 0);
  savedMarks.set(sessionId, saved);
  if (sessionId === lastState?.sessionId) exported = { sessionId, segments: saved };
  if (lastState) syncNative(lastState);
}

function markExported() {
  if (lastState) applyMark(exportMark(lastState));
}

/** Depois de um envio sem as falas (cópia da ata, nota na base). */
function transcriptLeftOut(sessionId = lastState?.sessionId) {
  const unsaved = sessionId !== lastState?.sessionId || unsavedEntries(lastState, exported) > 0;
  return formatTranscriptLeftOutUi(unsaved, uiLocale);
}

/** Avisa uma vez por mudança: começou, terminando, terminou. */
function announcePilot(pilot, finishing) {
  const before = lastPilot;
  lastPilot = { owned: Boolean(pilot?.owned), finishing, ends: pilot?.ends ?? 0 };
  if (!before || !pilot?.enabled) return;
  const kind = pilotNotice(before, lastPilot);
  if (kind) notify({ level: 'info', message: formatPilotNoticeUi(kind, pilot.app, uiLocale) });
}

function pilotNotice(before, after) {
  if (after.ends > before.ends) return 'ended';
  if (after.finishing && !before.finishing) return 'finishing';
  return after.owned && !before.owned ? 'started' : '';
}


/** O id é lido antes da pergunta: se outra reunião começar enquanto ela está aberta, só esta é apagada. */
async function eraseMeeting(path, body) {
  if (!window.confirm(formatEraseConfirmUi(uiLocale))) return;
  try { await post(path, body); } catch (error) { notify({ level: 'error', message: errorMessage(error) }); }
}

function renderArchive(items) {
  const key = JSON.stringify([uiLocale, items]);
  if (key === lastArchiveKey) return;
  lastArchiveKey = key;
  const view = formatArchiveUi([...items].reverse(), uiLocale);
  elements.archive.hidden = items.length === 0;
  elements.archiveSummary.textContent = view.summary;
  elements.archiveNote.textContent = view.note;
  elements.archiveList.replaceChildren(...view.items.map((item) => {
    const row = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = item.label;
    const link = document.createElement('a');
    link.className = 'ghost';
    link.href = `/api/ata/${encodeURIComponent(item.id)}`;
    link.download = '';
    link.textContent = item.action;
    link.setAttribute('aria-label', `${item.action} ${item.label}`);
    link.addEventListener('click', () => {
      if (bridge.available) downloads.archived(item.id, item.segments);
      else applyMark({ sessionId: item.id, segments: item.segments });
    });
    const reviewBtn = document.createElement('button');
    reviewBtn.type = 'button';
    reviewBtn.className = 'ghost';
    reviewBtn.textContent = isEn() ? 'Review' : 'Revisar';
    reviewBtn.setAttribute('aria-label', `${reviewBtn.textContent} ${item.label}`);
    reviewBtn.addEventListener('click', () => reviewScreen?.open(item.id, reviewBtn));
    const erase = document.createElement('button');
    erase.type = 'button';
    erase.className = 'ghost';
    erase.textContent = item.erase;
    erase.setAttribute('aria-label', `${item.erase} ${item.label}`);
    erase.addEventListener('click', () => eraseMeeting('/api/archive/delete', { id: item.id }));
    const actions = document.createElement('span');
    actions.className = 'archive-actions';
    actions.append(link, reviewBtn, erase);
    row.append(label, actions);
    return row;
  }));
}

/** Botão principal e [Cancelar] seguem a fase do servidor (preparando, capturando, parado). */
function renderControls(state) {
  const view = formatToggleUi(toggleView(state), uiLocale);
  elements.toggle.textContent = view.label;
  elements.toggle.disabled = view.disabled;
  elements.toggle.classList.toggle('active', view.active);
  elements.cancelPrepare.hidden = !view.cancel;
}

/** Avisos que dependem só do estado do servidor: somem sozinhos quando a causa some. */
function syncStateAlerts(state) {
  if (state.phase === 'preparing') clearAlert('capture');
  const stalled = asrStalledAlert(state);
  if (!stalled) { clearAlert('asr'); return; }
  const copy = formatAsrStalledUi(stalled, asrRestarting, uiLocale);
  setAlert('asr', { message: copy.message, tone: 'error', actions: [{ label: copy.action,
    disabled: asrRestarting, run: restartAsr }] });
}

function setAnswerStreaming(on) {
  elements.answer.classList.toggle('streaming', on);
  if (elements.answerStop) {
    elements.answerStop.hidden = !on;
    elements.answerStop.disabled = false;
  }
}

function clearAnswerMeta() {
  elements.answerMeta.textContent = '';
  elements.answerMeta.title = '';
  delete elements.answerMeta.dataset.i18nRole;
  delete elements.answerMeta.dataset.elapsedSec;
  delete elements.answerMeta.dataset.metaPt;
}

/** Uma resposta que ficou "gerando" sem o servidor responder mais não pode travar a tela. */
function closeStaleAnswer(state) {
  if (state.answering || !activeAnswerId || !elements.answer.classList.contains('streaming')) return;
  setAnswerStreaming(false);
  clearAnswerMeta();
  elements.answerMeta.textContent = isEn() ? 'interrupted' : 'interrompida';
  stopAnswerTimer();
  activeAnswerId = null;
}

function renderFeatures(state) {
  const view = featureView(state);
  // Durante o pedido a caixa fica como o usuário a deixou; depois volta a refletir o servidor.
  if (!featuresPending) {
    elements.toggleAutoAnswer.checked = view.autoAnswer;
    elements.toggleRadar.checked = view.insights;
    elements.toggleContext.checked = view.liveContext;
    elements.toggleLight.checked = view.lightMode;
  }
  elements.toggleAutoAnswer.disabled = featuresPending;
  elements.toggleRadar.disabled = featuresPending;
  elements.toggleContext.disabled = featuresPending;
  elements.toggleLight.disabled = featuresPending;
}

/** Espaço de resposta vazio: diz a verdade sobre a resposta automática (ligada ou não). */
function answerPlaceholderNode(state) {
  const note = document.createElement('p');
  note.className = 'placeholder';
  note.dataset.mode = `${featureView(state).autoAnswer ? 'on' : 'off'}:${uiLocale}`;
  const keys = [document.createElement('kbd'), document.createElement('kbd')];
  [keys[0].textContent, keys[1].textContent] = ['⌘', '↵'];
  const copy = formatAnswerPlaceholderUi(state, answerPlaceholder(state), uiLocale);
  note.append(`${copy.lead} `, ...keys, ` ${isEn() ? copy.hint : ASK_SHORTCUT_HINT}`);
  return note;
}

function renderAnswerPlaceholder(state) {
  if (activeAnswerId || elements.answer.querySelector('.body')) return;
  const mode = `${featureView(state).autoAnswer ? 'on' : 'off'}:${uiLocale}`;
  if (elements.answer.querySelector('.placeholder')?.dataset.mode === mode) return;
  elements.answer.replaceChildren(answerPlaceholderNode(state));
}

function briefingsPlaceholder() {
  const note = document.createElement('p');
  note.className = 'placeholder';
  note.textContent = radarText.briefings;
  return note;
}

/** Textos vazios do radar seguem o interruptor: ligado promete cartões, desligado diz como ligar. */
function renderRadarPlaceholders(state) {
  radarText = formatRadarPlaceholdersUi(state, radarPlaceholders(state), uiLocale);
  if (briefingCount === 0) elements.briefings.querySelector('.placeholder')?.replaceChildren(radarText.briefings);
  elements.insights.querySelector(':scope > .placeholder')?.replaceChildren(radarText.insights);
}

function renderKbEmpty(state) {
  const empty = state?.demo ? null : formatKbEmptyUi(kbEmptyView(state, { native: bridge.available }), { native: bridge.available }, uiLocale);
  elements.kbEmpty.hidden = !empty;
  if (!empty) return;
  elements.kbEmptyTitle.textContent = empty.title;
  elements.kbEmptyText.textContent = empty.text;
  elements.kbEmpty.setAttribute('aria-busy', String(Boolean(empty.syncing)));
  elements.kbOpen.hidden = !bridge.available;
}

function renderHeaderMore() {
  if (!elements.headerMore || !elements.header) return;
  elements.header.classList.toggle('settings-open', settingsOpen);
  elements.headerMore.setAttribute('aria-expanded', String(settingsOpen));
  elements.headerMore.textContent = formatHeaderMoreUi(activeSwitchesCount(lastState), settingsOpen, uiLocale);
}

function syncPanelTabs() {
  if (!elements.panelTabs) return;
  const turns = elements.transcript.querySelectorAll('.line:not(.draft)').length;
  const ins = lastState?.insights ?? {};
  const produced = ['decisions', 'commitments', 'openQuestions', 'risks']
    .reduce((sum, k) => sum + (ins[k]?.length ?? 0), 0);
  const radarCount = produced + briefingCount;
  const labels = formatPanelTabLabels({ turns, hasUnreadAnswer: answerUnread, radarCount }, uiLocale);
  for (const btn of elements.panelTabs.querySelectorAll('[data-panel-view]')) {
    const view = btn.dataset.panelView;
    btn.setAttribute('aria-pressed', String(view === panelView));
    if (labels[view]) btn.textContent = labels[view];
    btn.classList.toggle('has-unread', view === 'answer' && answerUnread);
  }
}

function setPanelView(next) {
  const prev = panelView;
  panelView = ['all', 'transcript', 'answer', 'radar'].includes(next) ? next : 'all';
  if (panelView === 'all' || panelView === 'answer') answerUnread = false;
  if (document.body?.dataset) document.body.dataset.panelView = panelView;
  if (panelView !== 'all' && panelView !== prev && window.matchMedia?.('(max-width: 900px)').matches) window.scrollTo?.(0, 0);
  syncPanelTabs();
}

function syncCallTimer(state) {
  if (!elements.callTimer) return;
  const live = Boolean(state?.capturing);
  elements.callTimer.hidden = !live;
  if (!live) {
    clearInterval(callClockTimer);
    callClockTimer = null;
    callStartedClientAt = 0;
    return;
  }
  const anchor = callStartedClientAt || Number(state?.startedAt) || Date.now();
  if (!callStartedClientAt) callStartedClientAt = anchor;
  const tick = () => {
    elements.callTimer.textContent = formatElapsedTimer(callStartedClientAt, Date.now());
  };
  tick();
  if (!callClockTimer) callClockTimer = setInterval(tick, 1000);
}

function syncLocale(nextRaw) {
  const next = normalizeUiLocale(nextRaw);
  if (next === uiLocale) return;
  uiLocale = next;
  applyDomLocale(document, uiLocale);
  for (const line of elements.transcript.querySelectorAll('.line')) {
    const label = line.querySelector('.who-label') ?? line.querySelector('.who');
    if (label) label.textContent = formatWhoUi(line.classList.contains('me') ? 'me' : 'remote', uiLocale);
  }
  if (!elements.autoscroll.checked) elements.resumeFollow.textContent = formatResumeUi(unread, resumeLabel(unread), uiLocale);
  renderHeaderMore();
  syncPanelTabs();
  syncCollapse();
  syncExports();
  renderAgentChrome();
  reLocalizeDynamicNodes(document, uiLocale);
  contextNodes.clear();
  renderContext();
  if (lastState) {
    syncStateAlerts(lastState);
    if (agentEls.dialog.open) { renderAgentChoices(agentSelected()); applyIncludeView(false); renderPreview(); renderAgentActions(); }
  }
  if (lastState?.insights) renderInsights(lastState.insights);
  features?.onLocaleChange?.(uiLocale);
  reviewScreen?.onLocaleChange?.(uiLocale);
  clientUi?.onLocaleChange?.(uiLocale);
}

function renderStatus(state) {
  if (activeSessionId && state.sessionId && state.sessionId !== activeSessionId) resetSessionView(state.sessionId);
  else if (state.sessionId) activeSessionId = state.sessionId;
  if (capturing && !state.capturing) stoppedAt = performance.now();
  lastState = state;
  if (state.locale) syncLocale(state.locale);
  capturing = state.capturing;
  elements.reviewBanner.hidden = !isReview(state);
  syncNative(state);
  autopilotEnabled = Boolean(state.autopilot?.enabled);
  elements.autopilot.textContent = formatAutopilotUi(autopilotEnabled, uiLocale);
  elements.autopilot.setAttribute('aria-pressed', String(autopilotEnabled));
  const pilotMessage = state.autopilot?.message ?? '';
  if (pilotMessage && pilotMessage !== lastPilotMessage) notify({ level: 'error', message: pilotMessage });
  lastPilotMessage = pilotMessage;
  announcePilot(state.autopilot, Boolean(state.finishing));
  renderArchive(state.archive ?? []);
  syncTranscriptEmpty();
  renderControls(state);
  elements.liveDot.classList.toggle('live', capturing);
  syncCallTimer(state);
  renderHeaderMore();
  elements.status.textContent = formatStatusUi(state, statusLine(state), uiLocale);
  elements.status.title = elements.status.textContent;
  syncStateAlerts(state);
  closeStaleAnswer(state);
  elements.radarMeta.textContent = formatRadarMetaUi(state, radarMetaLine(state), uiLocale);
  renderKbEmpty(state);
  syncExports();
  renderFeatures(state);
  renderContext();
  renderAgentChrome();
  renderAnswerPlaceholder(state);
  renderRadarPlaceholders(state);
  elements.configLine.textContent = formatFooterUi(state, footerLine(state), uiLocale);
  renderSave();
  syncPanelTabs();
  features?.onStatus(state);
  reviewScreen?.onStatus(state);
  clientUi?.onStatus(state);
}

/** Rótulo e estado do "Salvar na base" saem do estado do servidor; aria-disabled mantém o foco no botão. */
function renderSave() {
  const view = formatSaveBaseUi(saveBaseView(lastState, { pending: savePending, savedSession }), uiLocale);
  elements.reviewSave.textContent = view.label;
  elements.reviewSave.setAttribute('aria-busy', String(view.busy));
  if (view.busy) elements.reviewSave.setAttribute('aria-disabled', 'true');
  else elements.reviewSave.removeAttribute('aria-disabled');
}

elements.reviewSave.addEventListener('click', async () => {
  if (savePending || !lastState) return;
  const sessionId = lastState.sessionId;
  savePending = true;
  renderSave();
  try {
    const result = await post('/api/knowledge/save-meeting', { sessionId });
    savedSession = sessionId;
    // A nota não leva as falas: a reunião continua contando como não salva.
    notify({ level: 'info', message: `${savedMessage(result)} · ${transcriptLeftOut(sessionId)}` });
  } catch (error) { notify({ level: 'error', message: saveErrorMessage(error) }); }
  finally { savePending = false; renderSave(); }
});

// "Vault atualizado há X min" envelhece sozinho entre um status e outro.
setInterval(() => { if (lastState) elements.configLine.textContent = formatFooterUi(lastState, footerLine(lastState), uiLocale); }, 30000);

const transcriptIds = new Set();
// Texto parcial por canal: rascunho visual, fora de copiar/limite/ata.
const drafts = new Map();
function clearDrafts() {
  for (const draft of drafts.values()) draft.remove();
  drafts.clear();
}
function keepDraftsLast() {
  for (const draft of drafts.values()) elements.transcript.append(draft);
}
/** Rascunhos ficam no fim do log; so mexe no DOM quando um deles saiu do fim (evita relayout a cada palavra). */
function draftsAreLast() {
  const tail = [...elements.transcript.children].slice(-drafts.size);
  return [...drafts.values()].every(draft => tail.includes(draft));
}
function showPartial(partial) {
  if (!partial.text) {
    drafts.get(partial.speaker)?.remove();
    drafts.delete(partial.speaker);
    return;
  }
  let draft = drafts.get(partial.speaker);
  if (!draft) {
    draft = document.createElement('div');
    draft.className = `line draft ${partial.speaker}`;
    draft.setAttribute('aria-hidden', 'true');
    const who = document.createElement('span');
    who.className = 'who';
    const whoLabel = document.createElement('span');
    whoLabel.className = 'who-label';
    whoLabel.textContent = formatWhoUi(partial.speaker, uiLocale);
    who.append(whoLabel);
    const text = document.createElement('span');
    text.className = 'text';
    draft.append(who, text);
    drafts.set(partial.speaker, draft);
  }
  // Rascunho nativo continua na tela depois do final do trecho (so o que o final cobriu sai).
  if (partial.native) draft.dataset.native = '1';
  else delete draft.dataset.native;
  draft.querySelector('.text').textContent = `${partial.text} …`;
  elements.transcriptEmpty.hidden = true;
  if (!draft.isConnected || !draftsAreLast()) elements.transcript.append(draft);
  if (elements.autoscroll.checked) elements.transcript.scrollTop = elements.transcript.scrollHeight;
}

/** O texto vazio fica fora do log (nunca é movido para dentro dele) e some quando há qualquer fala. */
function syncTranscriptEmpty() {
  const hasLines = elements.transcript.querySelector('.line') !== null;
  elements.transcriptEmpty.hidden = hasLines;
  elements.demoEmpty.hidden = hasLines || capturing || lastState?.phase === 'preparing';
  if (!hasLines && lastState) {
    elements.transcriptEmpty.textContent = formatTranscriptEmptyUi(lastState, transcriptEmptyText(lastState), uiLocale);
  }
}

/** Estado único do acompanhamento: caixa, botão [Ir para recentes (N)] e contador andam juntos. */
function setFollow(on, { scroll = on } = {}) {
  elements.autoscroll.checked = on;
  elements.resumeFollow.hidden = on;
  if (on) {
    unread = 0;
    for (const line of elements.transcript.querySelectorAll('[data-unread]')) delete line.dataset.unread;
    if (scroll) elements.transcript.scrollTop = elements.transcript.scrollHeight;
  }
  elements.resumeFollow.textContent = formatResumeUi(unread, resumeLabel(unread), uiLocale);
}
function retractLines(ids) {
  for (const id of ids) {
    for (const line of elements.transcript.querySelectorAll('.line')) {
      if (line.dataset.id !== id) continue;
      // Fala retratada que ainda contava como "nova" sai também do contador de [Ir para recentes].
      if (line.dataset.unread && unread > 0) unread -= 1;
      while (line.nextElementSibling?.classList.contains('att-inline')) line.nextElementSibling.remove();
      line.remove();
    }
    transcriptIds.delete(id);
    features?.dropLineId?.(id);
  }
  if (!elements.autoscroll.checked) elements.resumeFollow.textContent = formatResumeUi(unread, resumeLabel(unread), uiLocale);
  features?.syncFilterCounts?.();
  syncPanelTabs();
  syncTranscriptEmpty();
}
let transcriptSyncQueued = false;
let transcriptSyncRaf = 0;
function scheduleTranscriptSync() {
  if (transcriptSyncQueued) return;
  transcriptSyncQueued = true;
  transcriptSyncRaf = requestAnimationFrame(() => {
    transcriptSyncQueued = false;
    transcriptSyncRaf = 0;
    features?.syncFilterCounts?.();
    syncPanelTabs();
    if (elements.autoscroll.checked) elements.transcript.scrollTop = elements.transcript.scrollHeight;
  });
}

function pruneTranscriptHead() {
  const old = elements.transcript.querySelector('.line:not(.draft)');
  if (!old) return;
  const beforeH = elements.autoscroll.checked ? 0 : elements.transcript.scrollHeight;
  const oldId = old.dataset.id;
  if (old.dataset.unread && unread > 0) unread -= 1;
  while (old.nextElementSibling?.classList.contains('att-inline')) old.nextElementSibling.remove();
  old.remove();
  if (oldId) { transcriptIds.delete(oldId); features?.dropLineId?.(oldId); }
  else transcriptIds.delete(transcriptIds.values().next().value);
  if (!elements.autoscroll.checked) {
    const delta = beforeH - elements.transcript.scrollHeight;
    if (delta > 0) elements.transcript.scrollTop = Math.max(0, elements.transcript.scrollTop - delta);
    elements.resumeFollow.textContent = formatResumeUi(unread, resumeLabel(unread), uiLocale);
  }
}

function addTranscript(entry) {
  if (transcriptIds.has(entry.id)) return;
  transcriptIds.add(entry.id);
  const replaced = drafts.get(entry.speaker);
  // Rascunho do Whisper some com o final; o nativo fica e o proximo `partial` tira so o que o final cobriu.
  if (!replaced?.dataset.native) {
    replaced?.remove();
    drafts.delete(entry.speaker);
  }
  elements.transcriptEmpty.hidden = true;
  const line = document.createElement('div');
  // Fala que ja estava em rascunho "firma" (cinza para a cor do texto); fala nova entra com o fade de sempre.
  line.className = `line ${entry.speaker} ${replaced ? 'firm' : 'fresh'}`;
  line.dataset.id = entry.id;
  const who = document.createElement('span');
  who.className = 'who';
  const whoLabel = document.createElement('span');
  whoLabel.className = 'who-label';
  whoLabel.textContent = formatWhoUi(entry.speaker, uiLocale);
  who.append(whoLabel);
  const text = document.createElement('span');
  text.className = 'text';
  text.textContent = entry.text;
  line.append(who, text);
  elements.transcript.append(line);
  keepDraftsLast();
  features?.enhanceTranscriptLine(line, entry);
  if (transcriptIds.size > 2000) pruneTranscriptHead();
  if (!elements.autoscroll.checked) {
    unread += 1;
    line.dataset.unread = '1';
    elements.resumeFollow.textContent = formatResumeUi(unread, resumeLabel(unread), uiLocale);
  }
  scheduleTranscriptSync();
}

elements.autopilot.addEventListener('click', async () => {
  if (!autopilotEnabled && !window.confirm(formatPilotConfirmUi(uiLocale))) return;
  elements.autopilot.disabled = true;
  try { await post('/api/autopilot', { enabled: !autopilotEnabled }); }
  catch (error) { notify({ level: 'error', message: error.message }); }
  finally { elements.autopilot.disabled = false; }
});

// As falas vêm do servidor: depois de recarregar ou reconectar, a tela só tem as últimas.
elements.copyTranscript.addEventListener('click', async () => {
  const mark = lastState ? exportMark(lastState) : null;
  try {
    const response = await fetch('/api/transcript', { cache: 'no-store' });
    if (!response.ok) throw new Error('falha');
    const { sessionId, transcript } = await response.json();
    const text = transcript.map((entry) => `${formatWhoUi(entry.speaker, uiLocale)}: ${entry.text}`).join('\n');
    if (!text) { notify({ level: 'info', message: isEn() ? 'No transcript to copy yet.' : 'Ainda não há transcrição para copiar.' }); return; }
    await copyText(text, { bridge, clipboard: navigator.clipboard });
    if (sessionId === mark?.sessionId) applyMark(mark);
    notify({ level: 'info', message: isEn() ? 'Transcript copied.' : 'Transcrição copiada.' });
  } catch { notify({ level: 'error', message: isEn() ? 'Could not copy. Please try again.' : 'Não foi possível copiar. Tente de novo.' }); }
});

/** Copia sem o enfeite: o texto que ele FALA, nao o selo nem o rotulo da tela. */
async function copiar(texto, botao, rotulo) {
  const restaurar = typeof rotulo === 'function' ? rotulo : () => rotulo;
  let copiado = false;
  try {
    await copyText(texto, { bridge, clipboard: navigator.clipboard });
    botao.setAttribute('aria-live', 'polite');
    botao.textContent = '✓ copiado';
    if (isEn()) botao.textContent = EN_SNIPPETS.copied;
    copiado = true;
  } catch {
    notify({ level: 'error', message: isEn() ? 'Could not copy to clipboard.' : 'Não foi possível copiar.' });
  }
  setTimeout(() => { botao.textContent = restaurar(); }, 1400);
  return copiado;
}

elements.copyAnswer.addEventListener('click', () => {
  const body = elements.answer.querySelector('.body');
  // Copia o que ele FALA: sem as marcas [arquivo.md], que continuam na ata.
  const texto = stripCitations(body?.dataset.full || body?.textContent || '');
  if (!texto) { notify({ level: 'info', message: isEn() ? 'No answer to copy yet.' : 'Ainda não há resposta para copiar.' }); return; }
  void copiar(texto, elements.copyAnswer, () => (isEn() ? EN_SNIPPETS.copy : 'copiar'));
});

// A ata e montada pelo servidor em memoria e so sai por pedido explicito aqui.
async function copiarAta(botao, rotulo) {
  if (botao.getAttribute('aria-disabled') === 'true') { notify({ level: 'info', message: formatExportHintsUi(uiLocale, EXPORT_HINTS).minutes }); return; }
  try {
    const response = await fetch('/api/ata', { cache: 'no-store' });
    if (!response.ok) throw new Error('falha');
    if (await copiar(await response.text(), botao, rotulo)) notify({ level: 'info', message: transcriptLeftOut() });
  } catch { notify({ level: 'error', message: isEn() ? 'Could not generate minutes.' : 'Não foi possível gerar a ata.' }); }
}
elements.copyMinutes.addEventListener('click', () => copiarAta(elements.copyMinutes, () => (isEn() ? EN_SNIPPETS.copyMinutes : 'copiar ata')));
elements.reviewCopy.addEventListener('click', () => copiarAta(elements.reviewCopy, () => (isEn() ? EN_SNIPPETS.reviewCopyMinutes : 'Copiar ata')));

// No app nativo o "Salvar como" avisa quando o arquivo foi gravado; no navegador o clique já basta.
// Só a ata baixada leva a transcrição: respostas e diagrama nunca marcam a reunião.
for (const link of [elements.downloadMinutes, elements.reviewDownload, elements.exportAnswers]) {
  link.addEventListener('click', (event) => {
    if (link.getAttribute('aria-disabled') === 'true') {
      event.preventDefault();
      notify({ level: 'info', message: link === elements.exportAnswers
        ? (isEn() ? formatExportHintsUi(uiLocale, EXPORT_HINTS).answers : EXPORT_HINTS.answers)
        : (isEn() ? formatExportHintsUi(uiLocale, EXPORT_HINTS).minutes : EXPORT_HINTS.minutes) });
      return;
    }
    if (link === elements.exportAnswers || !lastState) return;
    if (bridge.available) {
      link.href = downloads.current(exportMark(lastState));
      setTimeout(() => { link.href = '/api/ata-completa'; }); // o numero vale so para este clique
    }
    else markExported();
  });
}
window.addEventListener('deixa:saved', (event) => {
  const mark = downloads.take(event.detail?.path);
  if (mark) applyMark(mark);
  notify({ level: 'info', message: `Salvo: ${event.detail?.name ?? 'arquivo'}` });
});

const cards = () => [...elements.briefings.querySelectorAll('.card')];

/** Recolher é estado do cartão e do seu botão de cabeçalho (aria-expanded) ao mesmo tempo. */
function setCollapsed(article, collapsed) {
  article.classList.toggle('encolhido', collapsed);
  article.querySelector('.topic-toggle')?.setAttribute('aria-expanded', String(!collapsed));
}

/** O rótulo de "encolher tudo" sempre sai do estado real dos cartões. */
function syncCollapse() {
  const list = cards();
  elements.collapseCards.textContent = formatCollapseUi(
    list.map((card) => card.classList.contains('encolhido')),
    collapseLabel(list.map((card) => card.classList.contains('encolhido'))),
    uiLocale,
  );
  elements.collapseCards.disabled = list.length === 0;
}

/** Encolher deixa só o tópico e a primeira linha; o cabeçalho de cada cartão alterna um só. */
elements.collapseCards.addEventListener('click', () => {
  const list = cards();
  if (list.length === 0) return;
  const collapse = list.some((card) => !card.classList.contains('encolhido'));
  for (const card of list) setCollapsed(card, collapse);
  syncCollapse();
  syncPanelTabs();
});

// Acompanhar o fim da transcrição vale só perto do fim: rolar para cima pausa, voltar ao fim retoma.
elements.transcript.addEventListener('scroll', () => {
  const near = isNearEnd(elements.transcript);
  if (near && !elements.autoscroll.checked) setFollow(true, { scroll: false });
  else if (!near && elements.autoscroll.checked) setFollow(false);
});
elements.autoscroll.addEventListener('change', () => setFollow(elements.autoscroll.checked));
elements.resumeFollow.addEventListener('click', () => setFollow(true));

// Exportar ou copiar sem nada para exportar fica desabilitado (aria-disabled) com a razão no title.
const EXPORT_HINTS = {
  transcript: 'Ainda não há transcrição para copiar.',
  answers: 'Ainda não há respostas para exportar.',
  answer: 'Ainda não há resposta para copiar.',
  minutes: 'Ainda não há o que salvar: a reunião não tem falas, respostas nem cartões.',
};
const ALL_EXPORT_HINTS = new Set([
  ...Object.values(EXPORT_HINTS),
  ...Object.values(formatExportHintsUi('en', EXPORT_HINTS)),
]);
function setAvailable(node, available, hint) {
  const key = isEn() ? 'titleEn' : 'titlePt';
  if (node.getAttribute('aria-disabled') !== 'true' && node.title && !ALL_EXPORT_HINTS.has(node.title)) {
    node.dataset[key] = node.title;
  } else if (!(key in node.dataset)) {
    node.dataset[key] = ALL_EXPORT_HINTS.has(node.title) ? '' : (node.title || '');
  }
  node.title = available ? (node.dataset[key] || '') : hint;
  if (available) node.removeAttribute('aria-disabled');
  else node.setAttribute('aria-disabled', 'true');
}
function syncExports() {
  const view = exportView(lastState);
  const hints = formatExportHintsUi(uiLocale, EXPORT_HINTS);
  const hasAnswer = Boolean(elements.answer.querySelector('.body')?.textContent.trim());
  setAvailable(elements.copyTranscript, view.transcript, hints.transcript);
  setAvailable(elements.copyAnswer, view.answers || hasAnswer, hints.answer);
  setAvailable(elements.exportAnswers, view.answers, hints.answers);
  for (const node of [elements.copyMinutes, elements.downloadMinutes, elements.reviewCopy, elements.reviewDownload]) {
    setAvailable(node, view.minutes, hints.minutes);
  }
}

/** Trecho da base na tela antes do modelo responder (busca local, instantanea). */
function previewBlock(preview) {
  const box = document.createElement('div');
  box.className = 'preview';
  const label = document.createElement('div');
  label.className = 'preview-label';
  label.dataset.i18nRole = 'preview-now';
  label.textContent = isEn() ? EN_SNIPPETS.previewNow : 'da sua base, agora:';
  box.append(label);
  for (const trecho of preview) {
    const item = document.createElement('div');
    item.className = 'preview-item';
    const origem = document.createElement('span');
    origem.className = 'preview-source';
    origem.textContent = trecho.heading ? `${trecho.heading} · ${trecho.source}` : trecho.source;
    const texto = document.createElement('div');
    texto.textContent = trecho.text;
    item.append(origem, texto);
    box.append(item);
  }
  return box;
}

function stopAnswerTimer() {
  clearInterval(answerTimer);
  answerTimer = null;
}

/** A resposta anterior some da frente, mas não da tela: um nível, recolhida, no fim da área. */
function previousBlock({ question, text }) {
  const box = document.createElement('details');
  box.className = 'previous';
  const summary = document.createElement('summary');
  summary.dataset.i18nRole = 'prev-answer';
  summary.textContent = isEn() ? EN_SNIPPETS.previousAnswer : 'Resposta anterior';
  const body = document.createElement('div');
  body.className = 'previous-body';
  if (question) {
    const asked = document.createElement('div');
    asked.className = 'previous-question';
    asked.textContent = question;
    body.append(asked);
  }
  body.append(text);
  box.append(summary, body);
  return box;
}

/** Peças que chegam depois (fontes, erro) entram antes da "Resposta anterior", que fica por último. */
function appendAnswerPart(node) {
  if (previousBox?.isConnected) previousBox.before(node);
  else elements.answer.append(node);
}

function startAnswer({ id, question, trigger, action, preview, segmentId, segmentAt }) {
  const before = elements.answer.querySelector('.body');
  const previous = previousAnswer({ question: elements.answer.querySelector('.question')?.textContent,
    text: before?.dataset.full || before?.textContent });
  activeAnswerId = id;
  lastQuestion = question;
  startedAt = performance.now();
  elements.answer.replaceChildren();
  elements.answer.scrollTop = 0;
  setAnswerStreaming(true);
  if (panelView !== 'all' && panelView !== 'answer') answerUnread = true;
  syncPanelTabs();
  features?.onAnswerChanged?.();
  clientUi?.onAnswerChanged?.();

  const heading = document.createElement('div');
  heading.className = 'question';
  const ptTag = actionTagLabel(action);
  const tag = formatActionTagUi(ptTag, uiLocale);
  const prefix = trigger === 'auto' ? (isEn() ? EN_SNIPPETS.detected : 'Detectado') : (tag || (isEn() ? EN_SNIPPETS.youAsked : 'Você perguntou'));
  heading.dataset.i18nRole = 'question-head';
  heading.dataset.question = question;
  heading.dataset.trigger = trigger || 'manual';
  if (ptTag) heading.dataset.actionPt = ptTag;
  heading.textContent = `${prefix}: ${question}`;
  heading.title = question;
  answerBadges = document.createElement('div');
  answerBadges.className = 'answer-badges';
  if (tag) {
    const pill = document.createElement('span');
    pill.className = 'pill';
    pill.dataset.i18nRole = 'action-tag';
    pill.dataset.actionPt = ptTag;
    pill.textContent = tag;
    answerBadges.append(pill);
  }
  const clock = formatClock(segmentAt, lastState?.startedAt);
  if (segmentId && clock) {
    const jump = document.createElement('button');
    jump.type = 'button';
    jump.className = 'ghost';
    jump.textContent = clock;
    jump.title = isEn() ? 'Jump to turn in transcript' : 'Ir para a fala na transcrição';
    jump.addEventListener('click', () => features?.jumpToSegment(segmentId));
    answerBadges.append(jump);
  }
  answerBody = document.createElement('div');
  answerBody.className = 'body';
  answerRaw = '';
  elements.answer.append(heading, answerBadges, answerBody);
  if (preview?.length) elements.answer.append(previewBlock(preview));
  previousBox = previous ? previousBlock(previous) : null;
  if (previousBox) elements.answer.append(previousBox);
  stopAnswerTimer();
  clearAnswerMeta();
  const waitText = (sec) => formatAnswerWaitUi(sec, lastState?.config?.modelState, answerWaitLabel(sec, lastState?.config?.modelState), uiLocale);
  elements.answerMeta.textContent = waitText(0);
  answerTimer = setInterval(() => { elements.answerMeta.textContent = waitText((performance.now() - startedAt) / 1000); }, 1000);
}

function appendDelta(delta) {
  if (!answerBody) return;
  // O texto cru fica em answerRaw: ler de volta do DOM perderia a quebra de linha entre manchete e detalhe.
  answerRaw += delta;
  const { headline, remainder, full } = splitAnswer(answerRaw);
  // A primeira linha é a resposta falável: já nasce com o estilo de manchete, mesmo em resposta de uma linha só.
  const first = document.createElement('div');
  first.className = 'headline';
  first.textContent = headline;
  answerBody.replaceChildren(first);
  if (remainder !== null) {
    const rest = document.createElement('div');
    rest.textContent = remainder;
    answerBody.append(rest);
  }
  answerBody.dataset.full = full;
  // Sem rolagem automática: a primeira linha (o que falar) fica no topo, onde ele a vê.
}

/** Aviso dentro da resposta (modelo fora do ar, tempo esgotado, erro) com [Tentar de novo]. */
function answerNotice({ tone, message, retry }, noticePt = '') {
  const box = document.createElement('div');
  box.className = `notice ${tone === 'error' ? 'error' : 'warn'}`;
  box.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  const text = document.createElement('span');
  if (noticePt) { text.dataset.i18nRole = 'answer-notice'; text.dataset.noticePt = noticePt; }
  text.textContent = message;
  box.append(text);
  if (retry && lastQuestion) {
    const again = document.createElement('button');
    again.type = 'button';
    again.dataset.i18nRole = 'retry';
    again.textContent = isEn() ? EN_SNIPPETS.retry : 'Tentar de novo';
    again.addEventListener('click', async () => {
      again.disabled = true;
      try { await post('/api/ask', { question: lastQuestion.slice(0, 4000) }); }
      catch (error) { again.disabled = false; notify({ level: 'error', message: error.message }); }
    });
    box.append(again);
  }
  return box;
}

function appendAnswerFooter(sourcesList) {
  const bar = document.createElement('div');
  bar.className = 'sources-bar';
  if (sourcesList?.length) {
    const sources = document.createElement('div');
    sources.className = 'sources';
    const joined = [...new Set(sourcesList)].join(', ');
    sources.dataset.i18nRole = 'sources';
    sources.dataset.sources = joined;
    sources.textContent = `${isEn() ? 'source' : 'base'}: ${joined}`;
    bar.append(sources);
  }
  const follow = document.createElement('button');
  follow.type = 'button';
  follow.className = 'ghost';
  follow.dataset.i18nRole = 'follow-up';
  follow.textContent = isEn() ? EN_SNIPPETS.followUp : 'Aprofundar…';
  follow.addEventListener('click', () => {
    const prefix = isEn() ? 'Dig deeper on: ' : 'Aprofunde: ';
    if (!elements.askInput.value.trim()) elements.askInput.value = prefix;
    elements.askInput.focus();
  });
  bar.append(follow);
  appendAnswerPart(bar);
}

function collapseAnswerPreview(degraded) {
  const prev = elements.answer.querySelector('.preview');
  if (!prev) return;
  if (degraded) { prev.remove(); return; }
  const items = prev.querySelectorAll('.preview-item').length;
  const det = document.createElement('details');
  det.className = 'previous preview-collapsed';
  const sum = document.createElement('summary');
  sum.dataset.i18nRole = 'consulted';
  sum.dataset.count = String(items);
  sum.textContent = isEn() ? `Consulted notes (${items})` : `Trechos consultados (${items})`;
  prev.replaceWith(det);
  det.append(sum, prev);
}

function endAnswer(payload) {
  if (payload.id !== activeAnswerId) return;
  stopAnswerTimer();
  setAnswerStreaming(false);
  activeAnswerId = null;
  const rawOutcome = answerOutcome(payload);
  const outcome = formatAnswerOutcomeUi(rawOutcome, uiLocale);
  clearAnswerMeta();
  if (outcome.message) { const notice = answerNotice(outcome, rawOutcome.message || ''); if (answerBody) answerBody.after(notice); else appendAnswerPart(notice); }
  syncExports();
  if (payload.aborted) {
    if (rawOutcome.meta) { elements.answerMeta.dataset.i18nRole = 'answer-meta-status'; elements.answerMeta.dataset.metaPt = rawOutcome.meta; }
    elements.answerMeta.textContent = outcome.meta;
    return;
  }
  if (answerBody?.textContent?.trim()) collapseAnswerPreview(Boolean(payload.degraded));
  if (panelView !== 'all' && panelView !== 'answer') answerUnread = true;
  syncPanelTabs();
  const elapsedSec = (performance.now() - startedAt) / 1000;
  elements.answerMeta.dataset.i18nRole = 'answer-done';
  elements.answerMeta.dataset.elapsedSec = String(elapsedSec);
  elements.answerMeta.textContent = formatAnswerDoneUi(elapsedSec, answerDoneLabel(elapsedSec), uiLocale);
  const output = payload.usage?.output;
  if (output) {
    elements.answerMeta.title = isEn()
      ? `${output} output tokens${payload.usage.cacheRead ? `, ${payload.usage.cacheRead} cached` : ''}`
      : `${output} tokens de saída${payload.usage.cacheRead ? `, ${payload.usage.cacheRead} reaproveitados` : ''}`;
  }
  if (answerBadges?.isConnected) {
    const ptEngineTag = engineTagLabel(payload.engine, payload.fallbackReason);
    const eng = document.createElement('span');
    eng.className = payload.engine === 'deepseek' ? 'pill engine-remote' : 'pill';
    eng.dataset.i18nRole = 'engine-tag';
    eng.dataset.engine = payload.engine || 'local';
    eng.dataset.fallbackReason = payload.fallbackReason || '';
    eng.dataset.ptLabel = ptEngineTag;
    eng.textContent = formatEngineTagUi(payload.engine, payload.fallbackReason, ptEngineTag, uiLocale);
    const prov = document.createElement('span');
    prov.className = 'pill';
    prov.dataset.i18nRole = payload.sources?.length ? 'prov-base' : 'prov-ai';
    prov.textContent = payload.sources?.length
      ? (isEn() ? EN_SNIPPETS.fromBase : 'Da sua base')
      : (isEn() ? EN_SNIPPETS.aiAnalysis : 'Análise IA');
    answerBadges.append(eng, prov);
  }
  appendAnswerFooter(payload.sources);
  clientUi?.onStatus?.(lastState);
}

const INSIGHT_GROUPS = [
  ['decisions', 'Decisões'],
  ['commitments', 'Compromissos'],
  ['openQuestions', 'Em aberto'],
  ['risks', 'Riscos e objeções'],
];

function topicChips(topics) {
  const group = document.createElement('div');
  group.className = 'insight-group';
  const label = document.createElement('div');
  label.className = 'label';
  label.textContent = isEn() ? EN_SNIPPETS.topicsInPlay : 'Assuntos em jogo';
  const chips = document.createElement('div');
  chips.className = 'chips';
  for (const topic of topics) {
    const wrap = document.createElement('span');
    wrap.className = 'chip-wrap';
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `chip ${topic.kind}`;
    chip.textContent = topic.pinned || topic.focus ? `★ ${topic.label}` : topic.label;
    chip.title = isEn() ? 'Prepare topic card' : 'preparar cartão de assunto';
    chip.disabled = briefPending;
    chip.addEventListener('click', () => requestBriefing(topic.label));
    wrap.append(chip);
    if (topic.id) {
      const pin = document.createElement('button');
      pin.type = 'button';
      pin.className = 'ghost chip-action';
      pin.textContent = '★';
      pin.title = isEn() ? 'Pin or unpin topic in Radar' : 'Fixar ou desafixar tema no Radar';
      pin.setAttribute('aria-pressed', String(Boolean(topic.pinned || topic.focus)));
      pin.addEventListener('click', () => void features?.mutateRadar({ action: 'pin', field: 'topics', id: topic.id }));
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'ghost chip-action';
      del.textContent = '×';
      del.title = isEn() ? 'Dismiss topic' : 'Dispensar assunto';
      del.addEventListener('click', () => void features?.mutateRadar({ action: 'dismiss', field: 'topics', id: topic.id }));
      wrap.append(pin, del);
    }
    chips.append(wrap);
  }
  group.append(label, chips);
  return group;
}

function insightItemTools(item, field) {
  const tools = document.createElement('span');
  tools.className = 'insight-item-tools';
  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'ghost';
  const resetCopy = () => (isEn() ? EN_SNIPPETS.copy : 'copiar');
  copyBtn.textContent = resetCopy();
  copyBtn.title = isEn() ? 'Copy note' : 'Copiar anotação';
  copyBtn.addEventListener('click', () => { void copiar(item.text, copyBtn, resetCopy); });
  tools.append(copyBtn);
  const clock = formatClock(item.segmentAt, lastState?.startedAt);
  if (item.segmentId && clock) {
    const jump = document.createElement('button');
    jump.type = 'button';
    jump.className = 'ghost';
    jump.textContent = clock;
    jump.title = isEn() ? 'Jump to turn in transcript' : 'Ir para a fala na transcrição';
    jump.addEventListener('click', () => features?.jumpToSegment(item.segmentId));
    tools.append(jump);
  }
  if (item.id && field === 'openQuestions') {
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'ghost';
    done.textContent = '✓';
    done.setAttribute('aria-pressed', String(Boolean(item.resolved)));
    done.title = item.resolved
      ? (isEn() ? 'Reopen question' : 'Reabrir pergunta')
      : (isEn() ? 'Mark as resolved' : 'Marcar como resolvida');
    done.addEventListener('click', () => void features?.mutateRadar({ action: 'resolve', field, id: item.id }));
    tools.append(done);
  }
  if (item.id) {
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'ghost';
    del.textContent = '×';
    del.title = isEn() ? 'Dismiss item' : 'Dispensar item';
    del.addEventListener('click', () => void features?.mutateRadar({ action: 'dismiss', field, id: item.id }));
    tools.append(del);
  }
  return tools;
}

function insightGroup(title, items, field) {
  const group = document.createElement('div');
  group.className = 'insight-group';
  const label = document.createElement('div');
  label.className = 'label';
  label.textContent = title;
  const list = document.createElement('ul');
  for (const item of items) {
    const li = document.createElement('li');
    if (item.resolved) li.classList.add('resolved');
    li.textContent = item.text;
    if (item.owner) {
      const owner = document.createElement('span');
      owner.className = 'owner';
      const due = item.due ? `, ${item.due}` : '';
      owner.textContent = ` — ${formatOwnerUi(item.owner, uiLocale)}${due}`;
      li.append(owner);
    }
    li.append(' ', insightItemTools(item, field));
    list.append(li);
  }
  group.append(label, list);
  return group;
}

function renderInsights(state) {
  const blocks = [];
  if (state.topics?.length) blocks.push(topicChips(state.topics));
  for (const [field, title] of formatInsightGroupsUi(uiLocale, INSIGHT_GROUPS)) {
    const items = state[field] ?? [];
    if (items.length > 0) blocks.push(insightGroup(title, items, field));
  }

  if (blocks.length === 0) {
    const placeholder = document.createElement('p');
    placeholder.className = 'placeholder';
    placeholder.textContent = radarText.insights;
    blocks.push(placeholder);
  }
  elements.insights.replaceChildren(...blocks);
  const summary = formatInsightsSummaryUi(state, insightsSummary(state), uiLocale);
  elements.insightsSummary.hidden = !summary;
  elements.insightsSummary.textContent = summary
    ? `${isEn() ? 'What this meeting produced' : 'O que a reunião já produziu'}: ${summary} ↓`
    : '';
  features?.onInsightsRendered(state);
  syncPanelTabs();
}

/**
 * Cartão novo entra no topo; se o usuário já rolou, a leitura não pula: compensa a posição
 * de um cartão à vista (ou a altura total) e avisa com "novo cartão ↑".
 */
function withRadarAnchor(mutate) {
  const body = elements.radarBody;
  if (body.scrollTop <= 0) { mutate(); return; }
  const top = body.getBoundingClientRect().top;
  const anchor = [...body.querySelectorAll('.ctx-item'), ...cards()].find((card) => card.getBoundingClientRect().bottom > top);
  const anchorTop = anchor?.getBoundingClientRect().top;
  const height = body.scrollHeight;
  mutate();
  const moved = anchor?.isConnected
    ? { before: anchorTop, after: anchor.getBoundingClientRect().top }
    : { before: height, after: body.scrollHeight };
  body.scrollTop = anchoredScrollTop({ scrollTop: body.scrollTop, ...moved });
  elements.newCard.hidden = !showNewCardNotice(body.scrollTop);
}
elements.radarBody.addEventListener('scroll', () => { if (!showNewCardNotice(elements.radarBody.scrollTop)) elements.newCard.hidden = true; });
elements.newCard.addEventListener('click', () => { elements.radarBody.scrollTop = 0; elements.newCard.hidden = true; });
elements.insightsSummary.addEventListener('click', () => {
  const offset = elements.insightsSection.getBoundingClientRect().top - elements.radarBody.getBoundingClientRect().top;
  elements.radarBody.scrollTop += offset - 12;
});

function syncContextNodes(shown) {
  const nodes = shown.map((item) => {
    let node = contextNodes.get(item.id);
    if (!node) { node = contextNode(item); contextNodes.set(item.id, node); }
    const open = contextOpen.has(item.id);
    node.classList.toggle('aberto', open);
    node.querySelector('.ctx-toggle').setAttribute('aria-expanded', String(open));
    return node;
  });
  const keep = new Set(contextItems.map((item) => item.id));
  for (const id of [...contextNodes.keys()]) if (!keep.has(id)) contextNodes.delete(id);
  return nodes;
}

function captureContextFocus() {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || !elements.contextList.contains(focused)) return null;
  return {
    id: focused.closest('.ctx-item')?.dataset.id,
    selector: focused.classList.contains('ctx-toggle') ? '.ctx-toggle' : '.ghost',
  };
}

/** Seção "Contexto agora": estados (desligado, base vazia, aguardando) e a lista; itens reaproveitam o nó para a rolagem não pular. */
function renderContext() {
  let view = formatContextSectionUi(contextSectionView(lastState, contextItems.length), uiLocale);
  if (view.mode === 'off' && contextItems.length > 0) {
    // Interruptor desligado: os itens antigos não voltam como se fossem atuais nem vão para o agente.
    contextItems = [];
    contextOpen.clear();
    contextExpanded = false;
    view = formatContextSectionUi(contextSectionView(lastState, 0), uiLocale);
  }
  elements.contextText.hidden = view.mode === 'items';
  elements.contextText.textContent = view.text;
  const shown = view.mode === 'items' ? (contextExpanded ? contextItems : contextItems.slice(0, CONTEXT_VISIBLE)) : [];
  const refocus = captureContextFocus();
  elements.contextList.replaceChildren(...syncContextNodes(shown));
  // replaceChildren tira o foco de quem estava focado: devolve ao mesmo botão do mesmo item.
  if (refocus?.id) [...elements.contextList.children].find((node) => node.dataset.id === refocus.id)?.querySelector(refocus.selector)?.focus();
  const count = view.mode === 'items' ? contextItems.length : 0;
  const more = formatContextMoreUi(count, contextExpanded, contextMoreLabel(count, contextExpanded), uiLocale);
  elements.contextMore.hidden = !more;
  elements.contextMore.textContent = more;
  elements.contextMore.setAttribute('aria-expanded', String(contextExpanded));
  features?.syncRadarTabs?.();
}

function contextNode(item) {
  const view = contextItemView(item);
  const copy = formatContextItemUi(view, uiLocale);
  const article = document.createElement('article');
  article.className = 'ctx-item';
  article.dataset.id = view.id;
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'ctx-toggle';
  toggle.title = copy.toggleTitle;
  toggle.textContent = view.title;
  toggle.addEventListener('click', () => {
    if (contextOpen.has(view.id)) contextOpen.delete(view.id); else contextOpen.add(view.id);
    renderContext();
  });
  const meta = document.createElement('div');
  meta.className = 'ctx-meta';
  meta.append(view.source);
  if (view.confidential) {
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = copy.confidential;
    meta.append(badge);
  }
  article.append(toggle, meta);
  if (view.snippet) {
    const snippet = document.createElement('p');
    snippet.className = 'ctx-snippet';
    snippet.textContent = view.snippet;
    article.append(snippet);
  }
  const foot = document.createElement('div');
  foot.className = 'ctx-foot';
  const why = document.createElement('span');
  why.className = 'ctx-why';
  why.textContent = copy.why;
  const ask = document.createElement('button');
  ask.type = 'button';
  ask.className = 'ghost';
  ask.textContent = copy.ask;
  ask.title = copy.askTitle;
  ask.addEventListener('click', () => {
    elements.askInput.value = view.question;
    elements.askInput.focus();
    elements.askInput.setSelectionRange?.(view.question.length, view.question.length);
  });
  foot.append(why, ask);
  article.append(foot);
  return article;
}

function addContext(payload) {
  if (lastState?.sessionId && payload.sessionId && payload.sessionId !== lastState.sessionId) return;
  const items = (payload.items ?? []).map((item) => ({ ...item, entryId: payload.entryId }));
  withRadarAnchor(() => { contextItems = mergeContextItems(contextItems, items); renderContext(); });
}

/** Fala retratada (eco): os itens que ela gerou saem da tela. */
function retractContext(ids) {
  const kept = dropRetractedContext(contextItems, ids);
  if (kept.length === contextItems.length) return;
  contextItems = kept;
  renderContext();
}

function resetContext() {
  contextItems = [];
  contextExpanded = false;
  contextOpen.clear();
  contextNodes.clear();
  renderContext();
}

elements.contextMore.addEventListener('click', () => { contextExpanded = !contextExpanded; renderContext(); });

/** Cartão de assunto em texto corrido, na ordem em que ele usaria falando. */
function textoDoCartao(card) {
  const linhas = [card.headline, ...(card.points ?? []).map((ponto) => `- ${ponto}`)];
  if (card.authority) linhas.push(`Autoridade: ${card.authority}`);
  return linhas.filter(Boolean).join('\n');
}

function addBriefing(card) {
  // Regerar o mesmo assunto troca o cartão (sem duplicata) e preserva se ele estava recolhido.
  const previous = elements.briefings.querySelector(`[data-topic="${CSS.escape(card.topic)}"]`);
  // Reconexão do SSE reenvia os cartões: o idêntico (mesmo assunto e mesmo instante) não reordena nem avisa de novo.
  if (previous && card.at != null && previous.dataset.at === String(card.at)) return;
  const collapsed = previous?.classList.contains('encolhido') ?? false;
  withRadarAnchor(() => {
    if (briefingCount === 0) elements.briefings.replaceChildren();
    previous?.remove();
    elements.briefings.prepend(briefingNode(card, collapsed));
    briefingCount = elements.briefings.querySelectorAll('.card').length;
  });
  syncCollapse();
  features?.syncRadarTabs?.();
  syncPanelTabs();
}

function briefingNode(card, collapsed) {
  const article = document.createElement('article');
  article.className = `card ${card.kind ?? 'tecnico'}`;
  article.dataset.topic = card.topic;
  if (card.at != null) article.dataset.at = String(card.at);

  const topic = document.createElement('div');
  topic.className = 'topic';
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'topic-toggle';
  toggle.title = isEn() ? 'Collapse or expand this card' : 'Encolher ou expandir este cartão';
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = card.topic;
  toggle.append(name);
  if (!card.grounded) {
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.dataset.i18nRole = 'ungrounded';
    badge.textContent = 'sem fonte na sua base';
    if (isEn()) badge.textContent = EN_SNIPPETS.ungrounded;
    toggle.append(badge);
  }
  toggle.addEventListener('click', () => { setCollapsed(article, !article.classList.contains('encolhido')); syncCollapse(); });
  const copiarCartao = document.createElement('button');
  copiarCartao.type = 'button';
  copiarCartao.className = 'copy';
  copiarCartao.dataset.i18nRole = 'copy-card';
  copiarCartao.textContent = isEn() ? EN_SNIPPETS.copy : 'copiar';
  copiarCartao.title = isEn() ? 'Copy card text (without badges or file tags)' : 'Copiar o texto do cartão (sem selo, rótulo nem marca de arquivo)';
  copiarCartao.addEventListener('click', () => { void copiar(stripCitations(textoDoCartao(card)), copiarCartao, () => (isEn() ? EN_SNIPPETS.copy : 'copiar')); });
  topic.append(toggle, copiarCartao);
  article.append(topic);

  if (card.headline) {
    const headline = document.createElement('div');
    headline.className = 'headline';
    headline.textContent = card.headline;
    article.append(headline);
  }

  if (card.points?.length) {
    const list = document.createElement('ul');
    for (const point of card.points) {
      const li = document.createElement('li');
      li.textContent = point;
      list.append(li);
    }
    article.append(list);
  }

  for (const [field, tag, cls] of [['authority', isEn() ? 'Authority:' : 'Autoridade:', 'authority']]) {
    if (!card[field]) continue;
    const row = document.createElement('div');
    row.className = `row ${cls}`;
    const label = document.createElement('span');
    label.className = 'tag';
    label.dataset.i18nRole = 'authority';
    label.textContent = `${tag} `;
    row.append(label, document.createTextNode(card[field]));
    article.append(row);
  }

  if (card.sources?.length) {
    const sources = document.createElement('div');
    sources.className = 'sources';
    const joined = card.sources.join(', ');
    sources.dataset.i18nRole = 'sources';
    sources.dataset.sources = joined;
    sources.textContent = `${isEn() ? 'source' : 'base'}: ${joined}`;
    article.append(sources);
  }

  setCollapsed(article, collapsed);
  return article;
}

/** Botão, chips e mensagem do "Preparar assunto" seguem o pedido em andamento. */
function renderBriefForm() {
  const view = briefFormView({ pending: briefPending, error: briefError });
  elements.briefSubmit.textContent = isEn() ? (briefPending ? 'Preparing…' : 'Prepare') : view.label;
  elements.briefSubmit.disabled = view.disabled;
  elements.briefStatus.textContent = view.message;
  elements.briefStatus.hidden = !view.message;
  for (const chip of elements.insights.querySelectorAll('.chip')) chip.disabled = briefPending;
}

/** true só quando o cartão foi preparado; senão o texto digitado fica e o motivo aparece junto ao formulário. */
async function requestBriefing(topic, selectedText = '') {
  if (briefPending) return false;
  briefPending = true;
  briefError = '';
  renderBriefForm();
  try {
    await post('/api/brief', { topic, ...(selectedText ? { selectedText } : {}) });
    return true;
  } catch (error) {
    briefError = errorMessage(error);
    if (error.code === 'brief_failed') elements.radarNote.hidden = true; // o mesmo aviso já está aqui embaixo
    return false;
  } finally {
    briefPending = false;
    renderBriefForm();
  }
}

// Mensagens passageiras (toasts): info em role=status, erro em role=alert; somem sozinhas e podem ser dispensadas.
let toasts = [];
let toastTimer = null;
const toastNodes = new Map();
const toastKey = (toast) => `${toast.level}|${toast.text}`;

function syncToasts() {
  const live = new Set(toasts.map(toastKey));
  for (const [key, node] of toastNodes) {
    if (!live.has(key)) { node.remove(); toastNodes.delete(key); }
  }
  for (const toast of toasts) {
    const key = toastKey(toast);
    // A mesma mensagem pode chegar antes pelo log do servidor, sem a ação "Abrir pasta": nesse caso o nó é refeito.
    if (toastNodes.has(key)) {
      if (!toast.action || toastNodes.get(key).dataset.action) continue;
      toastNodes.get(key).remove();
      toastNodes.delete(key);
    }
    const node = document.createElement('div');
    node.className = `toast ${toast.level}`;
    const text = document.createElement('span');
    text.className = 'toast-text';
    text.textContent = toast.text;
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'ghost';
    dismiss.textContent = '×';
    dismiss.setAttribute('aria-label', isEn() ? 'Dismiss message' : 'Dispensar mensagem');
    dismiss.addEventListener('click', () => { toasts = toasts.filter((item) => toastKey(item) !== key); syncToasts(); });
    if (toast.action) {
      const act = document.createElement('button');
      act.type = 'button';
      act.className = 'ghost';
      act.textContent = toast.action.label;
      act.addEventListener('click', () => { toast.action.run(); toasts = toasts.filter((item) => toastKey(item) !== key); syncToasts(); });
      node.dataset.action = '1';
      node.append(text, act, dismiss);
    } else node.append(text, dismiss);
    toastNodes.set(key, node);
    (toast.level === 'error' ? elements.toastsError : elements.toastsInfo).append(node);
  }
  clearTimeout(toastTimer);
  if (toasts.length) {
    const next = Math.min(...toasts.map((toast) => toast.until)) - Date.now();
    toastTimer = setTimeout(() => { toasts = pruneToasts(toasts, Date.now()); syncToasts(); }, Math.max(next, 0) + 20);
  }
}

let radarNoteTimer = null;
/** Erro do radar fica no próprio painel do radar, não só na mensagem passageira. */
function showRadarNote(message) {
  elements.radarNote.textContent = message;
  elements.radarNote.hidden = false;
  clearTimeout(radarNoteTimer);
  radarNoteTimer = setTimeout(() => { elements.radarNote.hidden = true; }, RADAR_NOTE_MS);
}

function notify({ level, message, scope, action }) {
  if (!message) return;
  if (scope === 'radar') { showRadarNote(message); return; }
  toasts = addToast(pruneToasts(toasts, Date.now()), { level, text: message, action }, Date.now());
  syncToasts();
}

// Avisos persistentes (faixa sob o cabeçalho): ficam até a causa sumir ou o usuário dispensar.
const alerts = new Map();
let alertsKey = '';

function setAlert(id, alert) { alerts.set(id, alert); renderAlerts(); }
function clearAlert(id) { if (alerts.delete(id)) renderAlerts(); }

function renderAlerts() {
  const key = JSON.stringify([...alerts].map(([id, alert]) => [id, alert.message, alert.tone, alert.detail,
    (alert.actions ?? []).map((action) => [action.label, action.disabled]), alert.dismissible]));
  if (key === alertsKey) return;
  alertsKey = key;
  elements.alerts.hidden = alerts.size === 0;
  elements.alerts.replaceChildren(...[...alerts].map(([id, alert]) => {
    const box = document.createElement('div');
    box.className = `alert ${alert.tone === 'warn' ? 'warn' : ''}`.trim();
    box.setAttribute('role', 'alert');
    const text = document.createElement('span');
    text.className = 'alert-text';
    text.textContent = alert.message;
    if (alert.detail) text.title = alert.detail;
    const actions = document.createElement('span');
    actions.className = 'alert-actions';
    for (const action of alert.actions ?? []) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = action.label;
      button.disabled = Boolean(action.disabled);
      button.addEventListener('click', () => action.run());
      actions.append(button);
    }
    if (alert.dismissible) {
      const dismiss = document.createElement('button');
      dismiss.type = 'button';
      dismiss.className = 'ghost';
      dismiss.textContent = isEn() ? 'Dismiss' : 'Dispensar';
      dismiss.addEventListener('click', () => clearAlert(id));
      actions.append(dismiss);
    }
    box.append(text, actions);
    return box;
  }));
}

async function restartAsr() {
  asrRestarting = true;
  if (lastState) renderStatus(lastState);
  try {
    await post('/api/asr/restart');
    notify({ level: 'info', message: isEn() ? 'Transcription restarted.' : 'Transcrição reiniciada.' });
  } catch (error) { notify({ level: 'error', message: errorMessage(error) }); }
  finally { asrRestarting = false; if (lastState) renderStatus(lastState); }
}

/** Permissão negada ou helper caído: aviso persistente com atalho para os Ajustes (app nativo). */
function showCaptureAlert({ message, pane, detail }) {
  const actions = pane && bridge.available ? [{ label: isEn() ? 'Open Settings' : 'Abrir Ajustes', run: () => bridge.send('openSettings', { pane }) }] : [];
  setAlert('capture', { message, tone: 'error', detail, actions, dismissible: true });
}

function resetSessionView(nextSessionId = null) {
  if (nextSessionId !== null) activeSessionId = nextSessionId;
  if (transcriptSyncRaf) { cancelAnimationFrame(transcriptSyncRaf); transcriptSyncRaf = 0; transcriptSyncQueued = false; }
  transcriptIds.clear();
  drafts.clear();
  elements.transcript.replaceChildren();
  setFollow(true, { scroll: false });
  syncCallTimer({ capturing: false });
  syncTranscriptEmpty();
  stopAnswerTimer();
  elements.answer.replaceChildren();
  setAnswerStreaming(false);
  clearAnswerMeta();
  activeAnswerId = null;
  answerBody = null;
  answerRaw = '';
  lastQuestion = '';
  delete elements.briefInput.dataset.selectedText;
  previousBox = null;
  briefingCount = 0;
  answerUnread = false;
  elements.briefings.replaceChildren(briefingsPlaceholder());
  elements.newCard.hidden = true;
  resetContext();
  toasts = toasts.filter((item) => item.level === 'error');
  syncToasts();
  features?.onReset();
  clientUi?.onReset?.();
  renderInsights({});
  syncCollapse();
  syncExports();
  if (lastState) renderAnswerPlaceholder(lastState);
}

const source = new EventSource('/events');
source.addEventListener('reset', (event) => {
  let payload = null;
  try { payload = event.data ? JSON.parse(event.data) : null; } catch { payload = null; }
  resetSessionView(payload?.sessionId ?? null);
});
source.addEventListener('status', (event) => {
  const state = JSON.parse(event.data);
  if (!state.capturing) clearDrafts();
  renderStatus(state);
});
source.addEventListener('transcript', (event) => addTranscript(JSON.parse(event.data)));
source.addEventListener('transcript:star', (event) => clientUi?.onStarEvent?.(JSON.parse(event.data)));
source.addEventListener('transcript:translation', (event) => clientUi?.onTranslationEvent?.(JSON.parse(event.data)));
source.addEventListener('partial', (event) => showPartial(JSON.parse(event.data)));
source.addEventListener('retract', (event) => { const ids = JSON.parse(event.data).ids || []; retractLines(ids); retractContext(ids); });
source.addEventListener('answer:start', (event) => startAnswer(JSON.parse(event.data)));
source.addEventListener('answer:delta', (event) => {
  const payload = JSON.parse(event.data);
  if (payload.id === activeAnswerId) appendDelta(payload.delta);
});
source.addEventListener('answer:end', (event) => endAnswer(JSON.parse(event.data)));
source.addEventListener('answer:error', (event) => {
  const payload = JSON.parse(event.data);
  if (payload.id !== activeAnswerId) return;
  stopAnswerTimer();
  setAnswerStreaming(false);
  activeAnswerId = null;
  clearAnswerMeta();
  elements.answerMeta.dataset.i18nRole = 'answer-meta-status';
  elements.answerMeta.dataset.metaPt = 'erro';
  elements.answerMeta.textContent = isEn() ? 'error' : 'erro';
  const error = document.createElement('div');
  error.className = 'error';
  error.textContent = payload.message;
  appendAnswerPart(error);
});
source.addEventListener('insight', (event) => renderInsights(JSON.parse(event.data).state));
source.addEventListener('context', (event) => addContext(JSON.parse(event.data)));
source.addEventListener('context:state', (event) => features?.onContextState(JSON.parse(event.data)));
source.addEventListener('steer', (event) => features?.onSteer(JSON.parse(event.data)));
source.addEventListener('attachment:add', (event) => features?.onAttachmentAdd(JSON.parse(event.data)));
source.addEventListener('attachment:remove', (event) => features?.onAttachmentRemove(JSON.parse(event.data).id));
source.addEventListener('visual', (event) => features?.onVisual(JSON.parse(event.data)));
source.addEventListener('briefing', (event) => addBriefing(JSON.parse(event.data)));
source.addEventListener('log', (event) => notify(JSON.parse(event.data)));
source.addEventListener('alert', (event) => showCaptureAlert(JSON.parse(event.data)));
// EventSource reconecta sozinho; só fechado (401/429) pede recarga. Ao reabrir, o servidor reenvia o estado.
source.onopen = () => clearAlert('connection');
source.onerror = () => {
  const closed = source.readyState === EventSource.CLOSED;
  setAlert('connection', { message: connectionAlert(source.readyState, EventSource.CLOSED), tone: 'warn',
    actions: closed ? [{ label: isEn() ? 'Reload' : 'Recarregar', run: () => location.reload() }] : [] });
};

elements.reviewDiscard.addEventListener('click', () => { if (!capturing) void eraseMeeting('/api/session/discard', { sessionId: lastState?.sessionId }); });

/** Iniciar por cima de uma reunião existente limpa a tela: confirma antes. */
function confirmStart() {
  return !needsStartConfirm(lastState) || window.confirm(isEn() ? EN_SNIPPETS.newMeetingConfirm : NEW_MEETING_CONFIRM);
}

elements.reviewNew.addEventListener('click', async () => {
  if (capturing || !confirmStart()) return;
  try { await post('/api/start'); } catch (error) { if (error.code !== 'cancelled') notify({ level: 'error', message: error.message }); }
});

async function stopFinishingNow() {
  stoppedAt = performance.now();
  try { await post('/api/stop', { now: true }); }
  catch (error) { notify({ level: 'error', message: errorMessage(error) }); }
}

function toggleTransitionLabel() {
  if (capturing) return isEn() ? 'Stopping…' : 'Parando…';
  return isEn() ? 'Preparing…' : 'Preparando…';
}

elements.toggle.addEventListener('click', async (event) => {
  if (ignoreToggle({ now: performance.now(), stoppedAt, detail: event.detail })) return;
  if (lastState?.finishing && !lastState.nextCapturing) { await stopFinishingNow(); return; }
  if (!capturing && !confirmStart()) return;
  if (capturing) stoppedAt = performance.now();
  elements.toggle.disabled = true;
  elements.toggle.textContent = toggleTransitionLabel();
  let sent = false;
  try {
    await post(capturing ? '/api/stop' : '/api/start');
    sent = true;
  } catch (error) {
    if (error.code !== 'cancelled') notify({ level: 'error', message: errorMessage(error) });
  } finally {
    // Pedido aceito: o próximo status redesenha o botão (sem voltar ao estado antigo); o prazo só evita travar se ele não vier.
    if (sent) setTimeout(() => renderControls(lastState), TOGGLE_SETTLE_MS);
    else renderControls(lastState);
  }
});

elements.cancelPrepare.addEventListener('click', async () => {
  elements.cancelPrepare.disabled = true;
  try { await post('/api/stop'); } catch (error) { notify({ level: 'error', message: errorMessage(error) }); }
  finally { elements.cancelPrepare.disabled = false; }
});

elements.kbOpen.addEventListener('click', () => bridge.send('openKnowledgeFolder'));
elements.kbReload.addEventListener('click', async () => {
  elements.kbReload.disabled = true;
  try {
    const synced = Boolean(lastState?.knowledgeSync?.enabled);
    const result = await post(synced ? '/api/knowledge/sync' : '/api/knowledge/reload');
    notify({ level: 'info', message: reloadMessage(result, synced) });
  } catch (error) { notify({ level: 'error', message: errorMessage(error) }); }
  finally { elements.kbReload.disabled = false; }
});

elements.askForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (askPending) return;
  const question = elements.askInput.value.trim();
  const sel = features?.getAskSelection() ?? {};
  askPending = true;
  elements.askSubmit.disabled = true;
  try {
    await post('/api/ask', {
      question,
      ...(sel.selectedIds?.length ? { selectedIds: sel.selectedIds } : {}),
      ...(sel.selectedText ? { selectedText: sel.selectedText } : {}),
      ...(sel.attachmentIds?.length ? { attachmentIds: sel.attachmentIds } : {}),
    });
    if (elements.askInput.value.trim() === question) elements.askInput.value = '';
    features?.clearAttachedSelection();
  } catch (error) {
    notify({ level: 'error', message: errorMessage(error) });
  } finally {
    askPending = false;
    elements.askSubmit.disabled = false;
  }
});

elements.briefForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const topic = elements.briefInput.value.trim();
  if (!topic) return;
  // Só limpa o campo se o cartão foi preparado e o texto não mudou enquanto esperava.
  if (await requestBriefing(topic, elements.briefInput.dataset.selectedText) && elements.briefInput.value.trim() === topic) elements.briefInput.value = '';
});
elements.briefInput.addEventListener('input', () => { delete elements.briefInput.dataset.selectedText; if (briefError) { briefError = ''; renderBriefForm(); } });

async function changeFeature(input, key) {
  const value = input.checked;
  featuresPending = true;
  renderFeatures(lastState);
  try {
    const result = await post('/api/session/features', { [key]: value });
    // O valor confirmado pelo servidor vale já, sem esperar o próximo status.
    if (result?.features && lastState) lastState = { ...lastState, config: { ...lastState.config, ...result.features } };
  } catch (error) { notify({ level: 'error', message: errorMessage(error) }); }
  finally { featuresPending = false; renderFeatures(lastState); }
}
elements.toggleAutoAnswer.addEventListener('change', () => changeFeature(elements.toggleAutoAnswer, 'autoAnswer'));
elements.toggleRadar.addEventListener('change', () => changeFeature(elements.toggleRadar, 'insights'));
elements.toggleContext.addEventListener('change', () => changeFeature(elements.toggleContext, 'liveContext'));
elements.toggleLight.addEventListener('change', () => changeFeature(elements.toggleLight, 'lightMode'));

// Foco num campo de IA adianta a carga do modelo local; se falhar, o pedido carrega sozinho.
for (const input of [elements.askInput, elements.briefInput]) {
  input.addEventListener('focus', () => { if (capturing) post('/api/model/prewarm').catch(() => {}); });
}

// --- Mandar para agente: diálogo nativo (modal, foco preso, Esc fecha). Nada sai sem prévia, aceite e clique. ---
const agentEls = {
  dialog: document.getElementById('agent-dialog'),
  form: document.getElementById('agent-form'),
  open: document.getElementById('agent-open'),
  reviewOpen: document.getElementById('review-agent'),
  close: document.getElementById('agent-close'),
  cancel: document.getElementById('agent-cancel'),
  configError: document.getElementById('agent-config-error'),
  choices: document.getElementById('agent-choices'),
  workspaces: document.getElementById('agent-workspaces'),
  instruction: document.getElementById('agent-instruction'),
  counter: document.getElementById('agent-counter'),
  minutes: document.getElementById('agent-minutes'),
  previewButton: document.getElementById('agent-preview-button'),
  preview: document.getElementById('agent-preview'),
  notes: document.getElementById('agent-notes'),
  persistence: document.getElementById('agent-persistence'),
  prompt: document.getElementById('agent-prompt'),
  contextBlock: document.getElementById('agent-context-block'),
  context: document.getElementById('agent-context'),
  egress: document.getElementById('agent-egress'),
  egressText: document.getElementById('agent-egress-text'),
  accept: document.getElementById('agent-accept'),
  error: document.getElementById('agent-error'),
  launch: document.getElementById('agent-launch'),
  include: Object.fromEntries(AGENT_INCLUDE_KEYS.map((key) => [key, document.getElementById(`agent-inc-${key}`)])),
};
const agentState = { stage: 'form', preview: null, key: '', opener: null, savedChoice: null, generation: 0, choicesSig: '' };
try { agentState.savedChoice = localStorage.getItem(AGENT_STORAGE_KEY); } catch { /* sem armazenamento: usa o primeiro disponível */ }

function agentSelected() { return agentEls.choices.querySelector('input:checked')?.value ?? ''; }
function agentWorkspace() {
  const value = agentEls.workspaces.querySelector('input:checked')?.value ?? 'new';
  return value === 'new' ? 'new' : Number(value);
}
function agentForm() {
  return { agentId: agentSelected(), instruction: agentEls.instruction.value, minutes: agentEls.minutes.value, workspace: agentWorkspace(),
    include: Object.fromEntries(AGENT_INCLUDE_KEYS.map((key) => [key, agentEls.include[key].checked])) };
}

function radioNode(name, value, label, { checked, disabled, title }) {
  const node = document.createElement('label');
  node.className = 'seg';
  if (title) node.title = title;
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = name;
  input.value = value;
  input.checked = checked;
  input.disabled = disabled;
  const text = document.createElement('span');
  text.textContent = label;
  node.append(input, text);
  return node;
}

function captureAgentRadioFocus() {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLInputElement)) return null;
  if (!agentEls.choices.contains(focused) && !agentEls.workspaces.contains(focused)) return null;
  return { name: focused.name, value: focused.value };
}

function renderAgentWorkspaces(spaces) {
  const current = agentEls.workspaces.querySelector('input:checked')?.value ?? 'new';
  const kept = current === 'new' || spaces.some((item) => String(item.index) === current) ? current : 'new';
  agentEls.workspaces.replaceChildren(
    radioNode('agent-ws', 'new', isEn() ? 'New folder' : 'Nova pasta', { checked: kept === 'new' }),
    ...spaces.map((item) => radioNode('agent-ws', String(item.index), item.label, { checked: String(item.index) === kept })),
  );
}

/** Agentes e pastas a partir do status; mantém a escolha atual enquanto o diálogo está aberto. */
function renderAgentChoices(keep) {
  agentState.choicesSig = agentChoicesSignature(lastState?.agents);
  const view = agentChoices(lastState?.agents, keep ?? agentState.savedChoice);
  const refocus = captureAgentRadioFocus();
  agentEls.choices.replaceChildren(...view.items.map((item) => radioNode('agent-id', item.id, item.label,
    { checked: item.id === view.selected, disabled: !item.available, title: item.title })));
  renderAgentWorkspaces(lastState?.agents?.workspaces ?? []);
  if (refocus) agentEls.form.querySelector(`input[name="${refocus.name}"][value="${refocus.value}"]`)?.focus();
  agentEls.configError.hidden = !view.error;
  agentEls.configError.textContent = view.error ? `${isEn() ? 'Agents config' : 'Configuração dos agentes'}: ${view.error}` : '';
}

function applyIncludeView(defaults) {
  const view = agentIncludeView(lastState, contextItems.length);
  for (const key of AGENT_INCLUDE_KEYS) {
    const input = agentEls.include[key];
    input.disabled = view[key].empty;
    if (defaults || view[key].empty) input.checked = view[key].checked;
    const rawLabel = view[key].label;
    input.closest('label').querySelector('em').textContent = isEn() && rawLabel === '(vazio)' ? '(empty)' : rawLabel;
  }
  agentEls.minutes.disabled = !agentEls.include.transcript.checked;
}

function setAgentError(message) {
  agentEls.error.hidden = !message;
  agentEls.error.textContent = message ?? '';
}

function invalidatePreview() {
  agentState.preview = null;
  agentState.key = '';
  agentEls.preview.hidden = true;
  agentEls.persistence.hidden = true;
  agentEls.persistence.textContent = '';
  agentEls.egress.hidden = true;
  agentEls.accept.checked = false;
}

function renderPreview() {
  const preview = agentState.preview;
  agentEls.preview.hidden = !preview;
  agentEls.egress.hidden = !preview?.egress?.meetingContent;
  if (!preview) return;
  const wsLabel = isEn() && preview.workspaceLabel === 'Nova pasta' ? 'New folder' : preview.workspaceLabel;
  agentEls.notes.textContent = `${preview.agent.label} · ${wsLabel} · ${formatAgentNotesUi(preview, agentPreviewNotes(preview), uiLocale).join(' · ')}`;
  const persistenceNote = formatAgentPersistenceUi(preview.persistence, uiLocale) || (preview.persistence?.note ?? '');
  agentEls.persistence.hidden = !persistenceNote;
  agentEls.persistence.textContent = persistenceNote;
  agentEls.prompt.textContent = preview.prompt;
  agentEls.contextBlock.hidden = !preview.context;
  agentEls.context.textContent = preview.context;
  agentEls.egressText.textContent = formatEgressWarningUi(preview.agent.label, egressWarning(preview.agent.label), uiLocale);
}

function renderAgentActions() {
  const form = agentForm();
  agentEls.counter.textContent = instructionCounter(form.instruction).label;
  agentEls.counter.classList.toggle('over', instructionCounter(form.instruction).over);
  agentEls.minutes.disabled = !agentEls.include.transcript.checked;
  const previewView = formatAgentPreviewBtnUi(agentPreviewButtonView({ stage: agentState.stage, agentId: form.agentId, instruction: form.instruction }), uiLocale);
  agentEls.previewButton.textContent = previewView.label;
  agentEls.previewButton.disabled = previewView.disabled;
  const primary = formatAgentPrimaryUi(agentPrimaryView({ stage: agentState.stage, preview: agentState.preview, accepted: agentEls.accept.checked }), uiLocale);
  agentEls.launch.textContent = primary.label;
  agentEls.launch.disabled = primary.disabled;
  agentEls.launch.setAttribute('aria-busy', String(primary.busy));
  agentEls.cancel.disabled = agentState.stage === 'launching';
  agentEls.close.disabled = agentState.stage === 'launching';
}

/** O botão do cabeçalho só avisa o estado; o motivo de cada agente indisponível aparece no diálogo. */
function renderAgentChrome() {
  const view = agentButtonView(lastState);
  agentEls.open.title = formatAgentButtonTitleUi(view, uiLocale);
  if (!agentEls.dialog.open || agentState.stage === 'launching') return;
  // Só redesenha os rádios quando agentes ou pastas mudaram de fato (senão o foco do teclado se perde a cada status).
  if (agentChoicesSignature(lastState?.agents) !== agentState.choicesSig) renderAgentChoices(agentSelected());
  applyIncludeView(false);
  // Agente que ficou indisponível ou seção que esvaziou muda o formulário: a prévia antiga deixa de valer.
  if (agentState.preview && agentFormKey(agentForm()) !== agentState.key) invalidatePreview();
  renderAgentActions();
}

function onAgentFormChange() {
  if (agentState.preview && agentFormKey(agentForm()) !== agentState.key) invalidatePreview();
  setAgentError('');
  renderAgentActions();
}

function openAgentDialog(opener) {
  if (agentEls.dialog.open) return;
  agentState.opener = opener;
  agentState.generation += 1;
  agentState.stage = 'form';
  invalidatePreview();
  setAgentError('');
  renderAgentChoices(agentState.savedChoice);
  applyIncludeView(true);
  renderAgentActions();
  agentEls.dialog.showModal();
  agentEls.instruction.focus();
}

async function previewAgent({ quiet = false } = {}) {
  const form = agentForm();
  const sent = { generation: agentState.generation, key: agentFormKey(form) };
  agentState.stage = 'previewing';
  invalidatePreview();
  if (!quiet) setAgentError('');
  renderAgentActions();
  try {
    const preview = await post('/api/agent/preview', agentPayload(form));
    // O usuário pode ter editado o formulário ou fechado e reaberto o diálogo enquanto a prévia vinha: descarta.
    if (!isPreviewCurrent(sent, { generation: agentState.generation, key: agentFormKey(agentForm()) })) return;
    agentState.preview = preview;
    agentState.key = sent.key;
    renderPreview();
    agentEls.preview.scrollIntoView?.({ block: 'nearest' });
  } catch (error) { if (sent.generation === agentState.generation) setAgentError(agentErrorView(error).text); }
  finally { if (sent.generation === agentState.generation) { agentState.stage = 'form'; renderAgentActions(); } }
}

async function launchAgent() {
  const preview = agentState.preview;
  if (!preview || agentState.stage === 'launching') return;
  agentState.stage = 'launching';
  setAgentError('');
  renderAgentActions();
  try {
    const result = await post('/api/agent/launch', { previewId: preview.previewId, confirmEgress: agentEls.accept.checked });
    try { localStorage.setItem(AGENT_STORAGE_KEY, preview.agent.id); agentState.savedChoice = preview.agent.id; } catch { /* sem armazenamento */ }
    agentState.stage = 'form';
    agentEls.instruction.value = '';
    invalidatePreview();
    agentEls.dialog.close();
    notify({ level: 'info', message: agentSuccessText(result),
      action: { label: isEn() ? 'Open folder' : 'Abrir pasta', run: () => post('/api/agent/reveal', { folderId: result.folderId }).catch((error) => notify({ level: 'error', message: errorMessage(error) })) } });
  } catch (error) {
    const view = agentErrorView(error);
    agentState.stage = 'form';
    if (view.repreview) { invalidatePreview(); await previewAgent({ quiet: true }); setAgentError(view.text); }
    else { setAgentError(view.text); renderAgentActions(); }
  }
}

agentEls.open.addEventListener('click', () => openAgentDialog(agentEls.open));
agentEls.reviewOpen.addEventListener('click', () => openAgentDialog(agentEls.reviewOpen));
agentEls.close.addEventListener('click', () => { if (agentState.stage !== 'launching') agentEls.dialog.close(); });
// Form method=dialog fecharia o diálogo com Enter no campo de minutos: aqui nada submete.
agentEls.form.addEventListener('submit', (event) => event.preventDefault());
agentEls.cancel.addEventListener('click', () => agentEls.dialog.close());
agentEls.previewButton.addEventListener('click', () => previewAgent());
agentEls.launch.addEventListener('click', launchAgent);
agentEls.accept.addEventListener('change', renderAgentActions);
agentEls.minutes.addEventListener('blur', () => { agentEls.minutes.value = String(clampMinutes(agentEls.minutes.value)); onAgentFormChange(); });
for (const node of [agentEls.instruction, agentEls.minutes, agentEls.choices, agentEls.workspaces, ...Object.values(agentEls.include)]) {
  node.addEventListener('input', onAgentFormChange);
  node.addEventListener('change', onAgentFormChange);
}
// Enquanto o pedido está sendo aberto, Esc não fecha; fora disso fecha e devolve o foco a quem abriu.
agentEls.dialog.addEventListener('cancel', (event) => { if (agentState.stage === 'launching') event.preventDefault(); });
agentEls.dialog.addEventListener('close', () => { const opener = agentState.opener; agentState.opener = null; if (opener?.isConnected && !opener.hidden) opener.focus(); else agentEls.open.focus(); });
document.addEventListener('keydown', (event) => {
  if (!isAgentShortcut(event) || document.querySelector('dialog[open]')) return;
  event.preventDefault();
  openAgentDialog(document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : agentEls.open);
});

// ⌘↵ responde à última fala, só a partir do formulário de perguntas e sem repetir com a tecla segurada.
document.addEventListener('keydown', (event) => {
  if (document.querySelector('dialog[open]')) return;
  const action = shortcutAction(event, elements.askForm);
  if (!action) return;
  event.preventDefault();
  if (action === 'submit') elements.askForm.requestSubmit();
});

features = initDeixaFeatures({
  post,
  bridge,
  notify,
  copyAction: copiar,
  elements,
  getState: () => lastState,
  getClientUi: () => clientUi,
  setPanelView,
  openAgentWithSelection: (selectedText) => {
    openAgentDialog(agentEls.open);
    if (selectedText && !agentEls.instruction.value.trim()) {
      agentEls.instruction.value = `${isEn() ? 'Focus on this meeting excerpt:' : 'Use este trecho da reunião como foco:'}\n${selectedText.slice(0, 1200)}`;
      onAgentFormChange();
    }
  },
});

clientUi = initClientUi({
  post,
  notify,
  copyAction: copiar,
  elements,
  getState: () => lastState,
  getLocale: () => uiLocale,
  getSelectedIds: () => features?.getSelectedIds?.() ?? [],
  triggerClientReply: () => features?.triggerAction?.('client_reply', { question: elements.askInput.value.trim() }),
  syncFilterCounts: () => features?.syncFilterCounts?.(),
});

reviewScreen = initReviewScreen({
  post,
  bridge,
  downloads,
  applyMark,
  exportMark,
  getState: () => lastState,
  getLocale: () => uiLocale,
  notify,
  copyText,
});

elements.localeToggle.addEventListener('click', async () => {
  const next = isEn() ? 'pt-BR' : 'en';
  elements.localeToggle.disabled = true;
  try {
    await post('/api/locale', { locale: next });
    bridge.send('setLocale', { locale: next });
    if (lastState) lastState = { ...lastState, locale: next };
    syncLocale(next);
    if (lastState?.demo) await post('/api/demo-session', { locale: next });
  } catch (error) {
    notify({ level: 'error', message: errorMessage(error) });
  } finally {
    elements.localeToggle.disabled = false;
  }
});

elements.demoLoad.addEventListener('click', async () => {
  if (demoPending || capturing) return;
  demoPending = true;
  elements.demoLoad.disabled = true;
  try {
    await post('/api/demo-session', { locale: uiLocale });
    notify({ level: 'info', message: isEn() ? EN_SNIPPETS.demoLoaded : 'Call de exemplo carregada em RAM (sem Ollama nem microfone).' });
  } catch (error) {
    notify({ level: 'error', message: errorMessage(error) });
  } finally {
    demoPending = false;
    elements.demoLoad.disabled = false;
  }
});

elements.answerStop?.addEventListener('click', async () => {
  const targetId = activeAnswerId;
  elements.answerStop.disabled = true;
  try {
    const res = await post('/api/ask/cancel');
    if (res && res.cancelled === false && activeAnswerId === targetId) {
      stopAnswerTimer();
      setAnswerStreaming(false);
      activeAnswerId = null;
    }
    elements.askInput.focus();
  } catch (error) { notify({ level: 'error', message: errorMessage(error) }); elements.answerStop.disabled = false; }
});
const openShortcuts = (opener) => {
  if (!elements.shortcutsDialog || elements.shortcutsDialog.open) return;
  shortcutsOpener = opener instanceof HTMLElement && opener !== document.body ? opener : elements.shortcutsOpen;
  elements.shortcutsDialog.showModal();
  elements.shortcutsClose?.focus();
};
elements.shortcutsOpen?.addEventListener('click', () => openShortcuts(elements.shortcutsOpen));
elements.shortcutsClose?.addEventListener('click', () => elements.shortcutsDialog?.close());
elements.shortcutsDialog?.addEventListener('close', () => {
  const opener = shortcutsOpener;
  shortcutsOpener = null;
  if (opener?.isConnected && !opener.hidden && getComputedStyle(opener).display !== 'none') opener.focus();
  else (elements.headerMore?.offsetParent ? elements.headerMore : elements.toggle)?.focus();
});
document.addEventListener('keydown', (event) => {
  if (document.querySelector('dialog[open]')) return;
  if (isShortcutsKey(event)) {
    event.preventDefault();
    openShortcuts(document.activeElement);
    return;
  }
  if (isFocusAskKey(event)) {
    event.preventDefault();
    if (panelView !== 'all' && panelView !== 'answer') setPanelView('answer');
    elements.askInput.focus();
  }
});

elements.headerMore?.addEventListener('click', () => {
  settingsOpen = !settingsOpen;
  renderHeaderMore();
});
for (const btn of elements.panelTabs?.querySelectorAll('[data-panel-view]') ?? []) {
  btn.addEventListener('click', () => setPanelView(btn.dataset.panelView));
}
document.addEventListener('keydown', (event) => {
  if (document.querySelector('dialog[open]') || !window.matchMedia?.('(max-width: 900px)').matches) return;
  const next = panelViewShortcut(event);
  if (!next) return;
  event.preventDefault();
  setPanelView(next);
});

setPanelView('all');
renderHeaderMore();
syncCollapse();
syncTranscriptEmpty();
syncExports();
