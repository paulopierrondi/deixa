// Resumo final de uma reuniao encerrada (AGE-5667): um pedido por vez ao provider injetado.
// Nao conhece runtime, HTTP nem disco; so lanca AbortError.
import { extractJson } from './insights.js';
import { SUMMARY_LIMITS, planChunks } from './summary-plan.js';
import { mapPrompt, overviewPrompt } from './summary-prompts.js';
import { buildItems, chunkCandidates, coverageOf, groundOverview, mergeTopics, numberItems, templateOverview } from './summary-reduce.js';

const emptyStats = () => ({
  calls: 0, retries: 0, inputTokens: 0, outputTokens: 0, maxInputTokens: 0, invalidIds: 0, contextPicks: 0,
  failures: { timeout: 0, error: 0, json: 0 }, activeMs: 0,
});
const abortError = () => new DOMException('Resumo cancelado.', 'AbortError');
const throwIfAborted = signal => { if (signal?.aborted) throw abortError(); };

/** Um pedido ao modelo, contado nas estatisticas da rodada. */
async function ask(run, prompt, maxTokens, temperature) {
  const { provider, signal, limits, stats } = run;
  throwIfAborted(signal);
  const options = { json: true, maxTokens, signal, timeoutMs: limits.callTimeoutMs };
  if (temperature !== null && temperature !== undefined) options.temperature = temperature;
  stats.calls += 1;
  const startedAt = performance.now();
  try {
    const result = await provider.complete(prompt, options);
    stats.inputTokens += result.usage?.input ?? 0;
    stats.outputTokens += result.usage?.output ?? 0;
    stats.maxInputTokens = Math.max(stats.maxInputTokens, result.usage?.input ?? 0);
    throwIfAborted(signal);
    return extractJson(result.text);
  } catch (error) {
    if (signal?.aborted) throw abortError();
    throw error;
  } finally {
    stats.activeMs += performance.now() - startedAt;
  }
}

function failureReason(error) {
  if (error?.code === 'lane_unavailable') return 'lane_unavailable';
  return error?.name === 'TimeoutError' ? 'timeout' : 'error';
}

const CHUNK_KEYS = ['decisions', 'commitments', 'openQuestions', 'topics'];

/** Sem nenhuma chave pedida (`{}`, `{"error": ...}`) nao e resposta sobre o trecho; listas vazias sao. */
function answersChunk(parsed) {
  return Boolean(parsed) && CHUNK_KEYS.some(key => Object.hasOwn(parsed, key));
}

/** JSON invalido ganha uma nova tentativa; erro do pedido nao. */
async function readChunk(run, chunk) {
  const { limits, stats } = run;
  const prompt = mapPrompt(chunk, { locale: run.locale });
  try {
    let parsed = await ask(run, prompt, limits.mapMaxTokens, limits.temperature);
    if (!answersChunk(parsed)) {
      stats.retries += 1;
      parsed = await ask(run, prompt, limits.mapMaxTokens, limits.retryTemperature);
    }
    if (!answersChunk(parsed)) return { reason: 'error', counter: 'json' };
    const found = chunkCandidates(parsed, chunk, { decisionCue: run.decisionCue });
    stats.invalidIds += found.invalidIds;
    stats.contextPicks += found.contextPicks;
    return { entry: { index: chunk.index, status: 'done', picks: found.picks, topics: found.topics } };
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    const reason = failureReason(error);
    return { reason, counter: reason };
  }
}

const doneChunks = entries => entries.filter(entry => entry.status === 'done');

/** Le os trechos pendentes em ordem; devolve o checkpoint novo e o ultimo motivo de falha. */
async function readPending(run, plan, previous, report) {
  const entries = new Map((previous?.chunks ?? []).map(entry => [entry.index, entry]));
  const snapshot = () => [...entries.values()].sort((a, b) => a.index - b.index);
  let reason = null;
  let consecutive = 0;
  for (const chunk of plan) {
    if (entries.get(chunk.index)?.status === 'done') continue;
    const outcome = await readChunk(run, chunk);
    if (outcome.reason === 'lane_unavailable') return { chunks: snapshot(), reason: outcome.reason };
    if (outcome.entry) {
      entries.set(chunk.index, outcome.entry);
      consecutive = 0;
    } else {
      entries.set(chunk.index, { index: chunk.index, status: 'failed', picks: [], topics: [] });
      run.stats.failures[outcome.counter] += 1;
      reason = outcome.reason;
      consecutive += 1;
    }
    report(snapshot());
    if (consecutive >= run.limits.maxConsecutiveFailures) break;
  }
  return { chunks: snapshot(), reason };
}

/** Uma unica chamada; qualquer falha ou frase sem lastro cai no texto fixo. */
async function writeOverview(run, items, topics, minutes) {
  if (items.length > 0) {
    const { limits, locale } = run;
    try {
      const numbered = numberItems(items, limits);
      const parsed = await ask(run, overviewPrompt(numbered, topics, { locale }), limits.overviewMaxTokens, limits.temperature);
      const overview = groundOverview(parsed, numbered, { locale });
      if (overview.length > 0) return { overview, overviewOrigin: 'model' };
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
    }
  }
  const count = kind => items.filter(item => item.kind === kind).length;
  const counts = { decisions: count('decision'), commitments: count('commitment'), questions: count('question') };
  return { overview: templateOverview({ counts, topics, minutes, locale: run.locale }), overviewOrigin: 'template' };
}

function statusOf(plan, done) {
  if (done.length === 0) return 'failed';
  return done.length === plan.length ? 'ready' : 'partial';
}

export async function summarizeMeeting(job) {
  const { lines, locale, model, provider, signal, checkpoint, onChunk } = job;
  const { limits = {}, pruned = 0, lost = 0, minutes = 0 } = job;
  const run = {
    locale, provider, signal, stats: emptyStats(),
    limits: { ...SUMMARY_LIMITS, ...limits },
    decisionCue: !/gemma/i.test(model ?? ''),
  };
  const plan = planChunks(lines, run.limits);
  const coverage = chunks => coverageOf(lines, plan, doneChunks(chunks).map(entry => entry.index), { pruned, lost });
  const report = chunks => onChunk?.({ checkpoint: { chunks }, coverage: coverage(chunks) });
  const { chunks, reason } = await readPending(run, plan, checkpoint, report);
  const done = doneChunks(chunks).filter(entry => entry.index < plan.length);
  const items = buildItems(lines, done.flatMap(entry => entry.picks), run.limits);
  const topics = mergeTopics(done.map(entry => entry.topics));
  const written = await writeOverview(run, items, topics, minutes);
  const status = statusOf(plan, done);
  return {
    status, reason: status === 'ready' ? null : reason, items, ...written, topics,
    coverage: coverage(chunks), checkpoint: { chunks }, stats: run.stats,
  };
}
