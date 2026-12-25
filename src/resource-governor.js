import { cpus, totalmem } from 'node:os';
import { laneSlots } from './llm-lane.js';
import { meaningful, numberSentences } from './grounding.js';

const SMALL_MAC_BYTES = 16 * 1024 ** 3;
const VALID_PROFILES = new Set(['eco', 'auto', 'turbo']);

/**
 * Perfis de consumo local (AGE-5799 / Deixa v0.8.0):
 * - eco: prioriza bateria, silencio e RAM livre (idle 90s, num_ctx 4096, modelo leve, fast-path 0ms).
 * - auto: equilibra velocidade e folga do Mac (idle 3m, num_ctx 6144, downgrade automatico sob pressao).
 * - turbo: maxima qualidade/contexto para reunioes intensas (idle 10m, num_ctx 8192).
 */
export const GOVERNOR_PROFILES = Object.freeze({
  eco: Object.freeze({
    id: 'eco',
    idleMs: 90_000,
    keepAlive: '90s',
    maxParallel: 1,
    preferLightModel: true,
    radarIntervalMs: 45_000,
    radarMinSegments: 8,
    maxNumCtx: 4096,
    threadRatio: 0.45,
    maxThreads: 6,
    extractiveFastPath: true,
    maxTranslateQueue: 1,
  }),
  auto: Object.freeze({
    id: 'auto',
    idleMs: 180_000,
    keepAlive: '3m',
    maxParallel: 2,
    preferLightModel: false,
    radarIntervalMs: 25_000,
    radarMinSegments: 6,
    maxNumCtx: 6144,
    threadRatio: 0.65,
    maxThreads: 8,
    extractiveFastPath: true,
    maxTranslateQueue: 2,
  }),
  turbo: Object.freeze({
    id: 'turbo',
    idleMs: 600_000,
    keepAlive: '10m',
    maxParallel: 2,
    preferLightModel: false,
    radarIntervalMs: 25_000,
    radarMinSegments: 6,
    maxNumCtx: 8192,
    threadRatio: 0.85,
    maxThreads: 12,
    extractiveFastPath: false,
    maxTranslateQueue: 2,
  }),
});

const TASK_BASE_BUDGETS = Object.freeze({
  translate: Object.freeze({ num_ctx: 2048, maxTokens: 320 }),
  answer: Object.freeze({ num_ctx: 3072, maxTokens: 480 }),
  client_reply: Object.freeze({ num_ctx: 4096, maxTokens: 560 }),
  rebut: Object.freeze({ num_ctx: 4096, maxTokens: 600 }),
  brief: Object.freeze({ num_ctx: 3072, maxTokens: 520 }),
  steer: Object.freeze({ num_ctx: 3072, maxTokens: 480 }),
  summarize: Object.freeze({ num_ctx: 4096, maxTokens: 640 }),
  insight: Object.freeze({ num_ctx: 4096, maxTokens: 800 }),
  visual: Object.freeze({ num_ctx: 6144, maxTokens: 1100 }),
  custom: Object.freeze({ num_ctx: 4096, maxTokens: 700 }),
});

/** Normaliza o perfil do governador; entrada invalida cai no fallback seguro. */
export function normalizeGovernorProfile(raw, fallback = 'auto') {
  const value = String(raw ?? '').trim().toLowerCase();
  return VALID_PROFILES.has(value) ? value : fallback;
}

/**
 * Traduz metricas brutas do macOS (kern.memorystatus_vm_pressure_level e estado termico)
 * para um nivel discreto usado no downgrade de modelo, threads e intervalo do Radar.
 */
export function evaluatePressure({ memoryPressure = 1, thermalState = 0, totalBytes = totalmem(), cpuCount = cpus().length } = {}) {
  const mem = Number.isFinite(memoryPressure) ? memoryPressure : 1;
  const thermal = Number.isFinite(thermalState) ? thermalState : 0;
  const bytes = Number.isFinite(totalBytes) && totalBytes > 0 ? totalBytes : totalmem();
  const cores = Number.isSafeInteger(cpuCount) && cpuCount > 0 ? cpuCount : Math.max(2, cpus().length || 4);
  let level = 'normal';
  if (mem >= 4 || thermal >= 2) level = 'critical';
  else if (mem >= 2 || thermal >= 1) level = 'warn';
  return {
    level,
    memoryPressure: mem,
    thermalState: thermal,
    smallMac: bytes <= SMALL_MAC_BYTES,
    totalGb: Math.round(bytes / (1024 ** 3)),
    cpuCount: cores,
  };
}

/** Escolhe o modelo local efetivo sem quebrar a escolha manual de Modo leve. */
export function selectActiveModel({
  profile = 'auto',
  configuredModel = '',
  lightModel = 'llama3.1:8b',
  lightMode = false,
  lightInstalled = false,
  pressure = evaluatePressure(),
} = {}) {
  const safeProfile = normalizeGovernorProfile(profile);
  if (lightMode) return { model: lightModel, downgraded: false, reason: 'light_mode' };
  if (!configuredModel || configuredModel === lightModel || !lightInstalled) {
    return { model: configuredModel || lightModel, downgraded: false, reason: 'configured' };
  }
  if (safeProfile === 'eco') return { model: lightModel, downgraded: true, reason: 'eco_profile' };
  if (safeProfile === 'auto' && pressure.level !== 'normal') {
    return { model: lightModel, downgraded: true, reason: 'pressure' };
  }
  return { model: configuredModel, downgraded: false, reason: 'configured' };
}

/** Politica da pista local e do Radar conforme perfil + pressao atual do Mac. */
export function lanePolicy({
  profile = 'auto',
  pressure = evaluatePressure(),
  configuredParallel = 1,
  radar = false,
  totalBytes = totalmem(),
} = {}) {
  const spec = GOVERNOR_PROFILES[normalizeGovernorProfile(profile)];
  const baseSlots = laneSlots({ radar, configured: Math.min(configuredParallel, spec.maxParallel), totalBytes });
  let idleMs = spec.idleMs;
  let keepAlive = spec.keepAlive;
  let parallel = baseSlots;
  let radarIntervalMs = spec.radarIntervalMs;
  let radarMinSegments = spec.radarMinSegments;
  let maxTranslateQueue = spec.maxTranslateQueue;

  if (pressure.level === 'critical') {
    idleMs = Math.min(idleMs, 60_000);
    keepAlive = '60s';
    parallel = 1;
    radarIntervalMs = Math.max(radarIntervalMs, 90_000);
    radarMinSegments = Math.max(radarMinSegments, 10);
    maxTranslateQueue = 1;
  } else if (pressure.level === 'warn' && spec.id !== 'turbo') {
    idleMs = Math.min(idleMs, 90_000);
    keepAlive = '90s';
    parallel = 1;
    radarIntervalMs = Math.max(radarIntervalMs, 45_000);
    radarMinSegments = Math.max(radarMinSegments, 8);
    maxTranslateQueue = 1;
  }

  return { profile: spec.id, idleMs, keepAlive, parallel, radarIntervalMs, radarMinSegments, maxTranslateQueue };
}

/**
 * Dimensiona num_ctx, num_thread e maxTokens por tarefa para Ollama local.
 * Nunca deve ser enviado para provedores remotos (filtrado em OpenAICompatibleProvider).
 */
export function taskBudget(task = 'custom', { profile = 'auto', pressure = evaluatePressure(), cpuCount } = {}) {
  const spec = GOVERNOR_PROFILES[normalizeGovernorProfile(profile)];
  const base = TASK_BASE_BUDGETS[task] ?? TASK_BASE_BUDGETS.custom;
  const cores = Number.isSafeInteger(cpuCount) && cpuCount > 0 ? cpuCount : pressure.cpuCount;
  const pressureCapCtx = pressure.level === 'critical' ? 3072 : spec.maxNumCtx;
  const num_ctx = Math.max(2048, Math.min(base.num_ctx, spec.maxNumCtx, pressureCapCtx));

  let num_thread = Math.max(2, Math.min(spec.maxThreads, Math.round(cores * spec.threadRatio)));
  if (pressure.level === 'critical') num_thread = Math.max(2, Math.min(4, Math.floor(cores * 0.35)));
  else if (pressure.level === 'warn' && spec.id !== 'turbo') num_thread = Math.max(2, Math.min(6, Math.floor(cores * 0.45)));

  const maxTokens = pressure.level === 'critical' ? Math.min(base.maxTokens, 480) : base.maxTokens;
  return {
    num_ctx,
    num_thread,
    maxTokens,
    ollamaOptions: { num_ctx, num_thread },
  };
}

function sentenceOverlapScore(claim, asked) {
  const tokens = meaningful(claim.evidence.quote);
  let shared = 0;
  for (const token of asked) {
    if (tokens.has(token)) shared += 1;
  }
  return shared;
}

function isFastPathEligible(spec, input) {
  if (!spec.extractiveFastPath || input.action !== 'answer' || input.useRemote) return false;
  if (input.selection?.text || (input.attachments?.length ?? 0) > 0) return false;
  return Array.isArray(input.snippets) && input.snippets.length > 0 && Number(input.snippets[0]?.score ?? 0) >= 5.0;
}

/**
 * Atalho zero-LLM (0 ms) para perguntas factuais cobertas com alta confianca na base local.
 * Evita acordar o Ollama (e economiza ~5 GB de RAM + 3-5 s) quando a resposta literal ja esta
 * pronta com sobreposicao forte nas notas recuperadas.
 */
export function shouldUseExtractiveFastPath(input = {}) {
  const req = { profile: 'auto', action: 'answer', question: '', snippets: [], selection: null, attachments: [], useRemote: false, ...input };
  const spec = GOVERNOR_PROFILES[normalizeGovernorProfile(req.profile)];
  if (!isFastPathEligible(spec, req)) return { hit: false, answer: null };
  const asked = meaningful(req.question);
  if (asked.size < 2) return { hit: false, answer: null };

  const numbered = numberSentences(req.snippets.slice(0, 3), { max: 40 });
  if (numbered.sentences.length === 0) return { hit: false, answer: null };

  const minShared = Math.min(asked.size, Math.max(2, Math.ceil(asked.size * 0.6)));
  const ranked = numbered.sentences
    .map(item => ({ item, shared: sentenceOverlapScore(item.claim, asked) }))
    .filter(row => row.shared >= minShared)
    .sort((a, b) => b.shared - a.shared);

  if (ranked.length === 0) return { hit: false, answer: null };
  const picked = ranked.slice(0, 2).map(row => row.item.claim);
  return {
    hit: true,
    answer: {
      text: picked.map(claim => claim.text).join('\n'),
      sources: [...new Set(picked.map(claim => claim.evidence.source))],
      evidence: picked.map(claim => claim.evidence),
      coverage: 'extractive',
      mode: 'fast_extractive',
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      engine: 'local',
      fastPath: true,
    },
  };
}
