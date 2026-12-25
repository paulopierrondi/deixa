// Revisao do resumo final (AGE-5667). Puro: nunca altera o que recebe, sem disco, rede ou runtime.

const LISTS = [['decisions', 'decision'], ['commitments', 'commitment'], ['questions', 'question']];
const KIND_ORDER = LISTS.map(([, kind]) => kind);
const MARKS = { wrong: { wrong: true }, unwrong: { wrong: false }, delete: { deleted: true }, restore: { deleted: false } };
const SENTENCE_ACTIONS = new Set(['wrong', 'unwrong']);
const FIELDS = [['text', 1, 600], ['ownerName', 0, 60], ['due', 0, 80]];
const MISSED = [0, 1, 2];

/** Campos editados, ja aparados; null quando nada veio ou algum passa do limite. */
function editPatch(payload) {
  const patch = {};
  for (const [field, min, max] of FIELDS) {
    const raw = payload[field];
    if (raw === undefined || raw === null) continue;
    const value = String(raw).trim();
    if (value.length < min || value.length > max) return null;
    patch[field] = value || null;
  }
  return Object.keys(patch).length ? { ...patch, edited: true } : null;
}

function patched(summary, list, id, patch) {
  const next = summary[list].map(entry => (entry.id === id ? { ...entry, ...patch } : entry));
  return { summary: { ...summary, [list]: next }, item: next.find(entry => entry.id === id) };
}

export function applyAction(summary, payload) {
  if (!summary) return null;
  const { itemId, action } = payload;
  const mark = Object.hasOwn(MARKS, action) ? MARKS[action] : null;
  if (summary.overview.some(sentence => sentence.id === itemId)) {
    return SENTENCE_ACTIONS.has(action) ? patched(summary, 'overview', itemId, mark) : null;
  }
  if (!summary.items.some(item => item.id === itemId)) return null;
  const patch = action === 'edit' ? editPatch(payload) : mark;
  return patch ? patched(summary, 'items', itemId, patch) : null;
}

export function attest(summary, missed) {
  return summary && MISSED.includes(missed) ? { ...summary, reviewed: true, missed } : null;
}

const byTime = (a, b) => a.source.at - b.source.at || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind);

/** Junta uma rodada nova ao que a pessoa ja mexeu; `produced` guarda os chips que o modelo criou. */
export function mergeRun(previous, result) {
  const kept = previous?.items ?? [];
  const known = new Set(kept.map(item => item.id));
  const added = result.items.filter(item => !known.has(item.id));
  const chips = added.map(item => [item.id, { ownerName: Boolean(item.ownerName), due: Boolean(item.due) }]);
  return {
    items: [...kept, ...added].sort(byTime),
    overview: result.overview,
    topics: result.topics,
    produced: { ...previous?.produced, ...Object.fromEntries(chips) },
    reviewed: false,
    missed: null,
  };
}

const visible = summary => (summary?.items ?? []).filter(item => !item.deleted);
const perList = (items, read) => Object.fromEntries(LISTS.map(([list, kind]) => [list, read(items.filter(item => item.kind === kind))]));

export function headOf(record) {
  return {
    state: record.state, reason: record.reason, read: record.read, total: record.lines.length + record.pruned,
    pruned: record.pruned, lost: record.lost,
    counts: perList(visible(record.summary), items => items.length),
    revision: record.revision, reviewed: Boolean(record.summary?.reviewed), model: record.model,
  };
}

const durationMinutes = lines => Math.max(0, Math.round(((lines.at(-1)?.at ?? 0) - (lines[0]?.at ?? 0)) / 60000));

/** [chips que o modelo criou em itens visiveis, quantos deles a pessoa apagou] */
function chipCount(summary, field) {
  const made = visible(summary).filter(item => summary.produced?.[item.id]?.[field]);
  return [made.length, made.filter(item => !item[field]).length];
}

/** Uma linha so com contagens: nenhuma fala, nome ou prazo sai daqui. */
export function tallyOf(record) {
  const { summary } = record;
  const items = summary?.items ?? [];
  const shown = visible(summary);
  const right = list => list.filter(item => !item.deleted && !item.wrong).length;
  const wrong = list => list.filter(item => item.wrong).length;
  const sentences = summary?.overview ?? [];
  return {
    v: 1, startedAt: record.startedAt, minutes: durationMinutes(record.lines), model: record.model,
    read: record.read, total: record.lines.length + record.pruned,
    shown: shown.length, right: right(items), wrong: wrong(items),
    deletedUnjudged: items.filter(item => item.deleted && !item.wrong).length,
    edited: items.filter(item => item.edited).length, missed: summary?.missed ?? 0,
    byKind: perList(items, list => [right(list), wrong(list)]),
    names: chipCount(summary, 'ownerName'), dues: chipCount(summary, 'due'),
    overview: [sentences.length, wrong(sentences)], activeMs: Math.round(record.activeMs),
  };
}

/**
 * Visao geral sem o que repete item apagado ou errado: a frase do modelo que o cita e a contagem do
 * texto fixo (`o-1`). Nada sai do resumo guardado, entao restaurar o item traz a frase de volta.
 */
function liveOverview(summary) {
  const hidden = new Set((summary?.items ?? []).filter(item => item.deleted || item.wrong).map(item => item.id));
  if (!hidden.size) return summary?.overview ?? [];
  return summary.overview.filter(sentence => !(sentence.origin === 'template' && sentence.id === 'o-1')
    && !sentence.items.some(id => hidden.has(id)));
}

/** Cabecalho mais as listas; apagados seguem junto para poderem voltar. */
export function publicSummary(record) {
  const { summary } = record;
  return {
    ...headOf(record),
    overview: liveOverview(summary),
    ...perList(summary?.items ?? [], items => items),
    ownerFromSpeaker: Boolean(record.ownerFromSpeaker),
    tally: summary?.reviewed ? tallyOf(record) : null,
  };
}

/** O que entra na ata: so de resumo pronto ou parcial, sem errados nem apagados. */
export function minutesView(record) {
  if (!record.summary || !['ready', 'partial'].includes(record.state)) return null;
  return {
    read: record.read,
    total: record.lines.length + record.pruned,
    ownerFromSpeaker: Boolean(record.ownerFromSpeaker),
    overview: liveOverview(record.summary).filter(sentence => !sentence.wrong),
    ...perList(visible(record.summary).filter(item => !item.wrong), items => items),
  };
}
