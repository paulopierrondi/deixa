// Fila do resumo final (AGE-5667): um trabalho por vez, em memoria, e nunca disputando com uma captura.
// Nao registra nem emite fala: quem escuta `onChange` le o estado pelos cabecalhos.
import { summarizeMeeting } from './summary-engine.js';
import { SUMMARY_LIMITS, planChunks } from './summary-plan.js';
import { buildItems, coverageOf, mergeTopics, templateOverview } from './summary-reduce.js';
import { applyAction, attest, headOf, mergeRun, minutesView, publicSummary, tallyOf } from './summary-review.js';

const RESUME_DELAY_MS = 1500;
const SMALL_MAC_BYTES = 16 * 1024 ** 3;
const PRESSURE_WARN = 2;
const PRESSURE_CRITICAL = 4;
const RESTARTABLE = new Set(['none', 'partial', 'failed']);
const EMPTY_HEAD = Object.freeze({ state: 'none', reason: null, read: 0, pruned: 0, lost: 0, revision: 0, reviewed: false, model: null });
const emptyCounts = () => ({ decisions: 0, commitments: 0, questions: 0 });
const emptyHead = entries => ({ ...EMPTY_HEAD, total: entries, counts: emptyCounts() });

const doneChunks = record => (record.checkpoint?.chunks ?? []).filter(chunk => chunk.status === 'done');
const hasContent = record => record.read > 0 || Boolean(record.summary?.items.length);
const durationMinutes = lines => Math.max(0, Math.round((lines.at(-1).at - lines[0].at) / 60000));

/** Estado de uma reuniao que acabou de chegar; `preset` e o resumo pronto da call de exemplo. */
function newRecord({ preset, ...meeting }, ownerFromSpeaker) {
  const base = {
    ...meeting, pruned: meeting.pruned ?? 0, lost: meeting.lost ?? 0, ownerFromSpeaker,
    state: 'none', reason: null, manual: false, seq: 0, model: null, read: 0, revision: 0,
    checkpoint: null, unmerged: false, summary: null, activeMs: 0,
  };
  if (!preset) return base;
  return { ...base, state: 'ready', read: preset.read, model: preset.model, readAll: true, summary: mergeRun(null, preset) };
}

export class SummaryService {
  constructor(deps) {
    this.deps = { summarize: summarizeMeeting, onChange: () => {}, ...deps };
    this.limits = { ...SUMMARY_LIMITS, ...deps.limits };
    this.resumeDelayMs = deps.resumeDelayMs ?? RESUME_DELAY_MS;
    this.records = new Map();
    this.sequence = 0;
    this.running = null;
    this.holds = 0;
    this.batch = false; // memoria ja conferida para a leva em andamento
    this.laneHeld = false;
    this.resumeTimer = null;
    this.scheduled = null;
    this.closed = false;
  }

  get activeModel() { return this.running?.record.model ?? null; }

  register(meeting) {
    if (this.closed || this.records.has(meeting.id)) return;
    const record = newRecord(meeting, this.limits.ownerFromSpeaker);
    this.records.set(record.id, record);
    if (record.state === 'ready') return;
    if (record.lines.length < this.deps.minLines) record.reason = 'short';
    else if (!this.deps.available()) record.reason = 'provider';
    else if (this.deps.auto()) this.#enqueue(record);
    else record.reason = 'auto_off';
  }

  start(id) {
    const record = this.records.get(id);
    if (!record) return null;
    if (!this.deps.available()) throw Object.assign(new Error('Resumo indisponível.'), { code: 'provider' });
    if (RESTARTABLE.has(record.state)) {
      if (!doneChunks(record).length) record.model = null; // nada lido: vale o modelo de agora
      record.manual = true;
      this.#enqueue(record);
      this.deps.onChange();
      this.sync();
    }
    return headOf(record);
  }

  cancel(id) {
    const record = this.records.get(id);
    if (!record) return null;
    if (!['queued', 'running'].includes(record.state)) return headOf(record);
    this.#abort(record);
    this.#keepRead(record);
    this.#settle();
    this.deps.onChange();
    this.#schedule();
    return headOf(record);
  }

  remove(id) {
    const record = this.records.get(id);
    if (!record) return;
    this.#abort(record);
    this.records.delete(id);
    this.#schedule();
    this.#settle();
  }

  /** Alinha a fila ao mundo: captura aberta para tudo; sem ela, o proximo trabalho e agendado. */
  sync() {
    if (this.closed) return;
    const busy = this.deps.isCallActive();
    let changed = false;
    if (busy) this.batch = false; // a captura tira o modelo da memoria: a proxima leva confere de novo
    if (busy && this.running) {
      this.#interrupt('call');
      changed = true;
    }
    for (const record of this.#queued()) {
      const reason = busy ? 'call' : record.reason === 'call' ? null : record.reason;
      changed ||= reason !== record.reason;
      record.reason = reason;
    }
    if (!busy) {
      this.#schedule();
      this.#settle();
    }
    if (changed) this.deps.onChange();
  }

  /** Pedido interativo ao modelo local: o resumo cede a vez ate a devolucao. */
  hold() {
    this.holds += 1;
    clearTimeout(this.resumeTimer);
    this.resumeTimer = null;
    if (this.running) {
      this.#interrupt('busy');
      this.deps.onChange();
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.holds -= 1;
      if (this.holds === 0) this.#resumeLater();
    };
  }

  pending() { return Boolean(this.running) || this.#queued().length > 0; }

  close() {
    this.closed = true;
    this.running?.controller.abort();
    this.running = null;
    clearTimeout(this.resumeTimer);
    clearImmediate(this.scheduled);
    this.resumeTimer = null;
    this.scheduled = null;
    this.records.clear();
  }

  head(id) {
    const record = this.records.get(id);
    return record ? headOf(record) : null;
  }

  topics(id) { return (this.records.get(id)?.summary?.topics ?? []).slice(0, 3).map(topic => topic.label); }

  detail(id) {
    const record = this.records.get(id);
    return record ? publicSummary(record) : null;
  }

  /** Linha da lista de reunioes: os dados da reuniao mais topicos e cabecalho. */
  row(meeting) {
    return { ...meeting, topics: this.topics(meeting.id), summary: this.head(meeting.id) ?? emptyHead(meeting.entries) };
  }

  detailRow(meeting) {
    const empty = { ...emptyHead(meeting.entries), overview: [], decisions: [], commitments: [], questions: [], ownerFromSpeaker: false, tally: null };
    return { ...this.row(meeting), summary: this.detail(meeting.id) ?? empty };
  }

  lines(id) {
    const record = this.records.get(id);
    if (!record) return null;
    const done = doneChunks(record).map(chunk => chunk.index);
    const read = new Set(record.readAll ? record.lines.map(line => line.id)
      : coverageOf(record.lines, planChunks(record.lines, this.limits), done).readIds);
    return { id, startedAt: record.startedAt, lines: record.lines.map(line => ({ ...line, read: read.has(line.id) })) };
  }

  minutesView(id) {
    const record = this.records.get(id);
    return record ? minutesView(record) : null;
  }

  act(id, payload) {
    const record = this.records.get(id);
    const result = record && applyAction(record.summary, payload);
    if (!result) return null;
    record.summary = result.summary;
    record.revision += 1;
    this.deps.onChange();
    return { item: result.item, summary: headOf(record) };
  }

  attest(id, missed) {
    const record = this.records.get(id);
    const summary = record && attest(record.summary, missed);
    if (!summary) return null;
    record.summary = summary;
    this.deps.onChange();
    return { summary: headOf(record), tally: tallyOf(record) };
  }

  #queued() {
    return [...this.records.values()].filter(record => record.state === 'queued').sort((a, b) => a.seq - b.seq);
  }

  #enqueue(record) {
    this.sequence += 1;
    Object.assign(record, { state: 'queued', reason: null, seq: this.sequence });
  }

  #abort(record) {
    if (this.running?.record !== record) return;
    this.running.controller.abort();
    this.running = null;
  }

  /** Devolve o trabalho em andamento a fila, no mesmo lugar e com o que ja leu. */
  #interrupt(reason) {
    const { record, controller } = this.running;
    this.running = null;
    Object.assign(record, { state: 'queued', reason });
    controller.abort();
  }

  /** Cancelado: o que ja foi lido vira resumo parcial com o texto fixo. */
  #keepRead(record) {
    if (!hasContent(record)) {
      Object.assign(record, { state: 'none', reason: 'cancelled' });
      return;
    }
    Object.assign(record, { state: 'partial', reason: null });
    this.#mergeRead(record);
  }

  /** Trechos concluidos que ainda nao entraram no resumo viram itens com o texto fixo. */
  #mergeRead(record) {
    if (!record.unmerged) return;
    const done = doneChunks(record);
    const items = buildItems(record.lines, done.flatMap(chunk => chunk.picks), this.limits);
    const topics = mergeTopics(done.map(chunk => chunk.topics));
    const count = kind => items.filter(item => item.kind === kind).length;
    const counts = { decisions: count('decision'), commitments: count('commitment'), questions: count('question') };
    const overview = templateOverview({ counts, topics, minutes: durationMinutes(record.lines), locale: record.locale });
    this.#merge(record, { items, overview, topics });
  }

  #merge(record, result) {
    record.summary = mergeRun(record.summary, result);
    record.unmerged = false;
    record.revision += 1;
  }

  #resumeLater() {
    if (this.closed) return;
    if (!this.pending()) {
      this.#settle();
      return;
    }
    this.resumeTimer = setTimeout(() => {
      this.resumeTimer = null;
      for (const record of this.#queued()) if (record.reason === 'busy') record.reason = null;
      this.sync();
    }, this.resumeDelayMs);
    this.resumeTimer.unref?.();
  }

  #schedule() {
    if (this.closed || this.scheduled || this.running || !this.#queued().length) return;
    this.scheduled = setImmediate(() => {
      this.scheduled = null;
      this.#begin();
    });
  }

  /** Fila vazia e ninguem segurando: o modelo do resumo sai da memoria, uma vez. */
  #settle() {
    if (this.closed || this.holds > 0 || this.pending()) return;
    this.batch = false;
    if (!this.laneHeld) return;
    this.laneHeld = false;
    this.deps.lane.drop();
  }

  #begin() {
    if (this.closed || this.running || this.holds > 0 || this.resumeTimer) return;
    const [record] = this.#queued();
    if (!record) return;
    if (this.deps.isCallActive()) {
      this.sync();
      return;
    }
    record.model ??= this.deps.getModel();
    if (!this.deps.modelInstalled(record.model)) {
      this.#failQueued('model_missing');
      this.#settle();
      this.deps.onChange();
      return;
    }
    const run = { record, controller: new AbortController() };
    this.running = run;
    this.#run(run).catch(() => this.#crashed(run));
  }

  #failQueued(reason) {
    for (const record of this.#queued()) {
      this.#mergeRead(record);
      Object.assign(record, { state: 'failed', reason });
    }
  }

  /** Uma vez por leva, antes de carregar o modelo; sem leitura de memoria, segue. */
  async #lowMemory(record) {
    let level;
    try { level = await this.deps.memory.pressure(); } catch { return false; }
    if (level >= PRESSURE_CRITICAL) return true;
    return level >= PRESSURE_WARN && !record.manual && this.deps.memory.totalBytes() <= SMALL_MAC_BYTES;
  }

  async #run(run) {
    const { record, controller } = run;
    if (!this.batch) {
      const blocked = await this.#lowMemory(record);
      if (this.running !== run) return;
      if (blocked) {
        this.#mergeRead(record);
        Object.assign(record, { state: hasContent(record) ? 'partial' : 'none', reason: 'memory' });
        this.#finishRun();
        return;
      }
      this.batch = true;
    }
    this.deps.lane.hold(record.model);
    this.laneHeld = true;
    Object.assign(record, { state: 'running', reason: null });
    this.deps.onChange();
    const result = await this.deps.summarize({
      lines: record.lines, locale: record.locale, model: record.model, provider: this.deps.provider, signal: controller.signal,
      limits: this.limits, checkpoint: record.checkpoint, onChunk: progress => this.#progress(run, progress),
      pruned: record.pruned, lost: record.lost, minutes: durationMinutes(record.lines),
    });
    if (this.running !== run) return; // rodada abandonada: quem abortou ja decidiu o estado
    this.#merge(record, result);
    Object.assign(record, { state: result.status, reason: result.reason, checkpoint: result.checkpoint, read: result.coverage.read });
    record.activeMs += result.stats.activeMs;
    if (result.reason === 'lane_unavailable') this.#failQueued('lane_unavailable');
    this.#finishRun();
  }

  #progress(run, { checkpoint, coverage }) {
    if (this.running !== run) return;
    const { record } = run;
    const before = doneChunks(record).length;
    record.checkpoint = checkpoint;
    record.unmerged ||= doneChunks(record).length > before;
    record.read = coverage.read;
    this.deps.onChange();
  }

  #crashed(run) {
    if (this.running !== run) return;
    Object.assign(run.record, { state: 'failed', reason: 'error' });
    run.record.revision += 1;
    this.#finishRun();
  }

  #finishRun() {
    this.running = null;
    this.#settle();
    this.deps.onChange();
    this.#schedule();
  }
}
