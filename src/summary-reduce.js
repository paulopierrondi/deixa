// Reducao deterministica do resumo final (AGE-5667): o modelo so aponta falas; o codigo confere tudo.
import { DECISION_CUE, dedupeKey, pointedSegment, sameTopic } from './insights.js';
import { isEnglish } from './i18n.js';
import { SUMMARY_LIMITS } from './summary-plan.js';

const LISTS = [['decisions', 'decision'], ['commitments', 'commitment'], ['openQuestions', 'question']];
const KIND_ORDER = LISTS.map(([, kind]) => kind);
const MAX_ENTRIES = 60;
const PRONOUNS = new Set(['eu', 'a gente', 'nos', 'nós', 'voce', 'você', 'voces', 'vocês', 'ele', 'ela', 'eles', 'elas',
  'me', 'i', 'we', 'you', 'he', 'she', 'they', 'them', 'us']);

const asList = value => (Array.isArray(value) ? value : []);
const collapse = text => text.replace(/\s+/g, ' ').trim();
const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Borda de palavra em Unicode; "1.500", "3,5" e "10:30" tambem sao uma palavra so. */
const WORD_START = '(?<![\\p{L}\\p{N}]|\\p{N}[.,:/])';
const WORD_END = '(?![\\p{L}\\p{N}]|[.,:/]\\p{N})';

/** O trecho como esta escrito na fala (palavras inteiras, sem diferenciar caixa), ou null. */
function literalIn(value, text) {
  const found = new RegExp(`${WORD_START}${escapeRegex(collapse(value))}${WORD_END}`, 'iu').exec(collapse(text));
  return found ? found[0] : null;
}

function literalField(value, text, max) {
  if (typeof value !== 'string') return null;
  const clean = value.trim();
  if (clean.length < 2 || clean.length > max || !/[\p{L}\p{N}]/u.test(clean)) return null;
  return literalIn(clean, text);
}

function pickOf(kind, line, raw) {
  const fields = kind === 'commitment' && raw && typeof raw === 'object' ? raw : {};
  const who = literalField(fields.who, line.text, 60);
  return {
    kind,
    lineId: line.id,
    who: who && !PRONOUNS.has(who.toLowerCase()) ? who : null,
    due: literalField(fields.due, line.text, 80),
  };
}

function listPicks(kind, entries, chunk, decisionCue) {
  const picks = new Map();
  let invalidIds = 0;
  let contextPicks = 0;
  for (const raw of asList(entries).slice(0, MAX_ENTRIES)) {
    const line = pointedSegment(raw, chunk.shown);
    if (!line) { invalidIds += 1; continue; }
    const index = chunk.shown.indexOf(line);
    if (index < chunk.ownedFrom || index >= chunk.ownedTo) { contextPicks += 1; continue; }
    if (line.text.trim().length < SUMMARY_LIMITS.minLineChars) { invalidIds += 1; continue; }
    if (picks.has(line.id) || (kind === 'decision' && decisionCue && !DECISION_CUE.test(line.text))) continue;
    picks.set(line.id, pickOf(kind, line, raw));
  }
  return { picks: [...picks.values()], invalidIds, contextPicks };
}

function literalTopics(entries, shown) {
  const topics = [];
  for (const entry of asList(entries)) {
    if (topics.length === 3) break;
    if (typeof entry !== 'string' || !entry.trim() || entry.trim().length > 120) continue;
    const written = shown.map(line => literalIn(entry, line.text)).find(Boolean);
    if (written) topics.push(written);
  }
  return topics;
}

/** Candidatos de um trecho. `risks` e ignorado de proposito. */
export function chunkCandidates(parsed, chunk, { decisionCue = false } = {}) {
  const lists = LISTS.map(([field, kind]) => listPicks(kind, parsed?.[field], chunk, decisionCue));
  return {
    picks: lists.flatMap(list => list.picks),
    topics: literalTopics(parsed?.topics, chunk.shown),
    invalidIds: lists.reduce((sum, list) => sum + list.invalidIds, 0),
    contextPicks: lists.reduce((sum, list) => sum + list.contextPicks, 0),
  };
}

function itemOf(lines, index, pick, limits) {
  const line = lines[index];
  const short = line.text.trim().split(/\s+/).length < limits.shortLineWords;
  const before = short && index > 0 ? lines[index - 1] : null;
  return {
    id: `${pick.kind[0]}-${line.id}`,
    kind: pick.kind,
    text: line.text,
    original: line.text,
    source: { id: line.id, at: line.at, speaker: line.speaker },
    context: before ? { id: before.id, at: before.at, speaker: before.speaker, text: before.text } : null,
    ownerName: pick.who ?? null,
    due: pick.due ?? null,
    wrong: false,
    edited: false,
    deleted: false,
  };
}

const byTime = (a, b) => a.source.at - b.source.at || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind);

export function buildItems(lines, picks, limits = SUMMARY_LIMITS) {
  const positions = new Map(lines.map((line, index) => [line.id, index]));
  return picks
    .filter(pick => positions.has(pick.lineId))
    .map(pick => itemOf(lines, positions.get(pick.lineId), pick, limits))
    .sort(byTime);
}

export function mergeTopics(topicLists) {
  let groups = [];
  for (const label of topicLists.flat()) {
    const key = dedupeKey(label);
    if (!key) continue;
    const found = groups.findIndex(group => sameTopic(group.key, key));
    groups = found < 0
      ? [...groups, { key, label, mentions: 1 }]
      : groups.map((group, index) => (index === found ? { ...group, mentions: group.mentions + 1 } : group));
  }
  return groups.sort((a, b) => b.mentions - a.mentions).map(({ label, mentions }) => ({ label, mentions }));
}

/** Decisoes, compromissos e perguntas, cada grupo no tempo, com as referencias C1..Cn. */
export function numberItems(items, limits = SUMMARY_LIMITS) {
  return KIND_ORDER
    .flatMap(kind => items.filter(item => item.kind === kind).sort(byTime))
    .slice(0, limits.overviewMaxItems)
    .map((item, index) => ({ ref: `C${index + 1}`, item }));
}

const TOKEN = /[\p{L}\p{N}]+(?:[.,:/'’-][\p{L}\p{N}]+)*/gu;
// Alem da lista do contrato: ninguem, nem, nada, jamais e tampouco tambem invertem a frase.
const NEGATIONS = ['nao', 'não', 'nunca', 'sem', 'nenhum', 'nenhuma', 'ninguem', 'ninguém', 'nem', 'nada', 'jamais', 'tampouco',
  'not', 'never', 'without', 'none', 'cannot'];

/** "no" e negacao em ingles e preposicao em portugues ("no sabado"): so conta em `en`. */
function negates(text, english) {
  const spoken = text.normalize('NFC').toLowerCase().replaceAll('antes de mais nada', '');
  if (english && /n['’]t\b/.test(spoken)) return true;
  const words = spoken.match(/\p{L}+/gu) ?? [];
  return words.some(word => NEGATIONS.includes(word) || (english && word === 'no'));
}

// Lista fechada: so estes podem abrir a frase com maiuscula sem estar na fala. Na duvida, a frase cai.
const SENTENCE_STARTERS = new Set(['o', 'a', 'os', 'as', 'um', 'uma', 'no', 'na', 'em', 'para', 'sobre', 'como', 'também', 'tambem',
  'ainda', 'além', 'alem', 'houve', 'ficou', 'ficaram', 'foi', 'foram',
  'it', 'the', 'an', 'there', 'also']);

/** Numero, sigla e nome proprio precisam existir, inteiros, no que foi citado. */
function supported(text, evidence) {
  const tokens = text.normalize('NFC').match(TOKEN) ?? [];
  const cited = new Set(evidence.toLowerCase().match(TOKEN));
  return tokens.every((token, index) => {
    const spoken = token.toLowerCase();
    const coded = /\p{N}/u.test(token) || /^\p{Lu}{2,}$/u.test(token);
    const named = /^\p{Lu}/u.test(token) && !(index === 0 && SENTENCE_STARTERS.has(spoken));
    return !(coded || named) || cited.has(spoken);
  });
}

function citedItems(from, numbered) {
  const found = asList(from).map(ref => {
    const match = /^\s*C\s?(\d{1,3})\b/i.exec(String(ref));
    return match ? numbered.find(entry => entry.ref === `C${Number(match[1])}`)?.item : null;
  });
  return [...new Set(found.filter(Boolean))];
}

function groundSentence(raw, numbered, english) {
  const text = typeof raw?.text === 'string' ? raw.text.trim() : '';
  if (text.length < 12 || text.length > 240) return null;
  const items = citedItems(raw.from, numbered);
  if (items.length === 0) return null;
  const evidence = items.flatMap(item => [item.text, item.ownerName, item.due]).filter(Boolean).join('\n').normalize('NFC');
  if (!supported(text, evidence)) return null;
  if (negates(text, english) !== items.some(item => negates(item.text, english))) return null;
  return { text, items: items.map(item => item.id) };
}

export function groundOverview(parsed, numbered, { locale } = {}) {
  const english = isEnglish(locale);
  return asList(parsed?.overview)
    .map(raw => groundSentence(raw, numbered, english))
    .filter(Boolean)
    .slice(0, 3)
    .map(({ text, items }, index) => ({ id: `o-${index + 1}`, text, origin: 'model', items, wrong: false }));
}

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

function templateTexts({ counts, topics, minutes, locale }) {
  const en = isEnglish(locale);
  const { decisions, commitments, questions } = counts;
  if (decisions + commitments + questions === 0) {
    return [en ? 'No decisions, commitments or open questions found in the lines read.'
      : 'Nenhuma decisão, compromisso ou pergunta em aberto encontrada nas falas lidas.'];
  }
  const head = en
    ? `${minutes}-minute meeting with ${plural(decisions, 'decision', 'decisions')}, ${plural(commitments, 'commitment', 'commitments')} and ${plural(questions, 'open question', 'open questions')}.`
    : `Reunião de ${minutes} min com ${plural(decisions, 'decisão', 'decisões')}, ${plural(commitments, 'compromisso', 'compromissos')} e ${plural(questions, 'pergunta em aberto', 'perguntas em aberto')}.`;
  const labels = topics.slice(0, 3).map(topic => topic.label ?? topic).join(', ');
  return labels ? [head, `${en ? 'Topics' : 'Assuntos'}: ${labels}.`] : [head];
}

export function templateOverview(input) {
  return templateTexts(input).map((text, index) => ({ id: `o-${index + 1}`, text, origin: 'template', items: [], wrong: false }));
}

/** `read` conta as falas proprias dos trechos concluidos; `total` inclui as que sairam da memoria. */
export function coverageOf(lines, plan, doneIndexes, { pruned = 0, lost = 0 } = {}) {
  const done = new Set(doneIndexes);
  const readIds = plan
    .filter(chunk => done.has(chunk.index))
    .flatMap(chunk => chunk.shown.slice(chunk.ownedFrom, chunk.ownedTo).map(line => line.id));
  return { read: readIds.length, total: lines.length + pruned, pruned, lost, readIds };
}
