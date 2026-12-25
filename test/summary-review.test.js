import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, attest, headOf, mergeRun, minutesView, publicSummary, tallyOf } from '../src/summary-review.js';
import { buildItems } from '../src/summary-reduce.js';

const AT = new Date(2026, 11, 10, 14, 30).getTime();
const lines = [
  { id: 'line-0001', at: AT, speaker: 'remote', text: 'Decidimos migrar o cluster em janeiro deste ano.' },
  { id: 'line-0002', at: AT + 60_000, speaker: 'me', text: 'Ana vai enviar a proposta ate sexta sem falta.' },
  { id: 'line-0003', at: AT + 120_000, speaker: 'remote', text: 'Quem paga a infraestrutura do piloto agora?' },
];
const picks = [
  { kind: 'decision', lineId: 'line-0001' },
  { kind: 'commitment', lineId: 'line-0002', who: 'Ana', due: 'sexta' },
  { kind: 'question', lineId: 'line-0003' },
];
const D = 'd-line-0001';
const C = 'c-line-0002';
const Q = 'q-line-0003';
const result = (list = picks) => ({
  items: buildItems(lines, list),
  topics: [{ label: 'cluster', mentions: 2 }],
  overview: [{ id: 'o-1', text: 'Ficou decidido migrar o cluster.', origin: 'model', items: [D], wrong: false }],
});
const fresh = () => mergeRun(null, result());
const record = (summary, extra = {}) => ({
  id: 'meeting-0001', lines, startedAt: AT, endedAt: AT + 120_000, state: 'ready', reason: null, read: 3, pruned: 0, lost: 0,
  revision: 1, model: 'm', activeMs: 1234.6, ownerFromSpeaker: false, summary, ...extra,
});
const act = (summary, payload) => applyAction(summary, payload).summary;
const item = (summary, id) => summary.items.find(entry => entry.id === id);

test('edit: limites, original preservado, "" limpa os chips e nada é alterado no lugar', () => {
  const summary = fresh();
  const edited = applyAction(summary, { itemId: C, action: 'edit', text: '  Enviar a proposta  ', ownerName: '', due: 'segunda' });
  assert.equal(edited.item.text, 'Enviar a proposta');
  assert.equal(edited.item.original, lines[1].text);
  assert.equal(edited.item.ownerName, null);
  assert.equal(edited.item.due, 'segunda');
  assert.equal(edited.item.edited, true);
  assert.equal(item(summary, C).text, lines[1].text, 'o resumo de entrada não muda');
  assert.equal(applyAction(summary, { itemId: C, action: 'edit', text: '   ' }), null);
  assert.equal(applyAction(summary, { itemId: C, action: 'edit', text: 'a'.repeat(601) }), null);
  assert.equal(applyAction(summary, { itemId: C, action: 'edit', ownerName: 'a'.repeat(61) }), null);
  assert.equal(applyAction(summary, { itemId: C, action: 'edit', due: 'a'.repeat(81) }), null);
  assert.equal(applyAction(summary, { itemId: C, action: 'edit' }), null, 'editar sem campo não é edição');
});

test('wrong, unwrong, delete e restore; frase só aceita wrong e unwrong; id ou ação desconhecidos dão null', () => {
  let summary = fresh();
  summary = act(summary, { itemId: D, action: 'wrong' });
  assert.equal(item(summary, D).wrong, true);
  summary = act(summary, { itemId: D, action: 'unwrong' });
  assert.equal(item(summary, D).wrong, false);
  summary = act(summary, { itemId: D, action: 'delete' });
  assert.equal(item(summary, D).deleted, true);
  summary = act(summary, { itemId: D, action: 'restore' });
  assert.equal(item(summary, D).deleted, false);
  const sentence = applyAction(summary, { itemId: 'o-1', action: 'wrong' });
  assert.equal(sentence.item.wrong, true);
  assert.equal(act(sentence.summary, { itemId: 'o-1', action: 'unwrong' }).overview[0].wrong, false);
  for (const action of ['edit', 'delete', 'restore']) assert.equal(applyAction(summary, { itemId: 'o-1', action, text: 'x' }), null, action);
  assert.equal(applyAction(summary, { itemId: 'd-nada', action: 'wrong' }), null);
  assert.equal(applyAction(summary, { itemId: D, action: 'approve' }), null);
  assert.equal(applyAction(null, { itemId: D, action: 'wrong' }), null);
});

test('attest marca conferido só com missed 0, 1 ou 2', () => {
  const done = attest(fresh(), 1);
  assert.equal(done.reviewed, true);
  assert.equal(done.missed, 1);
  for (const missed of [3, -1, '1', undefined]) assert.equal(attest(fresh(), missed), null, String(missed));
});

test('mergeRun mantém edições e marcas, soma itens novos no tempo, troca a visão geral e zera a conferência', () => {
  let summary = mergeRun(null, result([picks[0], picks[2]]));
  summary = act(summary, { itemId: D, action: 'edit', text: 'Migrar em janeiro' });
  summary = act(summary, { itemId: Q, action: 'wrong' });
  summary = act(summary, { itemId: Q, action: 'delete' });
  const next = mergeRun(attest(summary, 0), { ...result(), overview: [{ id: 'o-1', text: 'Outra.', origin: 'template', items: [], wrong: false }] });
  assert.deepEqual(next.items.map(entry => entry.id), [D, C, Q]);
  assert.equal(item(next, D).text, 'Migrar em janeiro');
  assert.equal(item(next, Q).wrong && item(next, Q).deleted, true);
  assert.equal(next.overview[0].text, 'Outra.');
  assert.equal(next.reviewed, false);
  assert.equal(next.missed, null);
});

test('tally: errado apagado segue errado, apagado sem marca sai do denominador e os chips removidos contam', () => {
  let summary = fresh();
  summary = act(summary, { itemId: D, action: 'wrong' });
  summary = act(summary, { itemId: D, action: 'delete' });
  summary = act(summary, { itemId: Q, action: 'delete' });
  summary = act(summary, { itemId: C, action: 'edit', ownerName: '', due: '' });
  summary = act(summary, { itemId: 'o-1', action: 'wrong' });
  const tally = tallyOf(record(attest(summary, 2)));
  assert.deepEqual(tally, {
    v: 1, startedAt: AT, minutes: 2, model: 'm', read: 3, total: 3, shown: 1, right: 1, wrong: 1, deletedUnjudged: 1, edited: 1, missed: 2,
    byKind: { decisions: [0, 1], commitments: [1, 0], questions: [0, 0] },
    names: [1, 1], dues: [1, 1], overview: [1, 1], activeMs: 1235,
  });
  assert.equal(JSON.stringify(tally).includes('proposta'), false);
});

test('headOf não leva texto; publicSummary traz as listas e a conta só depois de conferido', () => {
  const summary = act(fresh(), { itemId: Q, action: 'delete' });
  const head = headOf(record(summary, { pruned: 2, lost: 1 }));
  assert.deepEqual(head, { state: 'ready', reason: null, read: 3, total: 5, pruned: 2, lost: 1,
    counts: { decisions: 1, commitments: 1, questions: 0 }, revision: 1, reviewed: false, model: 'm' });
  assert.equal(JSON.stringify(head).includes('cluster'), false);
  const open = publicSummary(record(summary));
  assert.equal(open.tally, null);
  assert.equal(open.ownerFromSpeaker, false);
  assert.equal(open.questions[0].deleted, true, 'apagados seguem na lista para restaurar');
  assert.equal(open.decisions[0].id, D);
  assert.equal(publicSummary(record(attest(summary, 0))).tally.v, 1);
});

test('minutesView só em ready ou partial e sem errados nem apagados', () => {
  let summary = act(fresh(), { itemId: D, action: 'wrong' });
  summary = act(summary, { itemId: Q, action: 'delete' });
  summary = act(summary, { itemId: 'o-1', action: 'wrong' });
  const view = minutesView(record(summary));
  assert.deepEqual([view.decisions.length, view.commitments.length, view.questions.length, view.overview.length], [0, 1, 0, 0]);
  assert.equal(view.read, 3);
  assert.equal(view.total, 3);
  assert.ok(minutesView(record(summary, { state: 'partial' })));
  for (const state of ['none', 'queued', 'running', 'failed']) assert.equal(minutesView(record(summary, { state })), null, state);
});

test('frase do modelo que repete item apagado ou errado sai da tela e da ata, e volta se o item voltar', () => {
  for (const [hide, show] of [['delete', 'restore'], ['wrong', 'unwrong']]) {
    const hidden = act(fresh(), { itemId: D, action: hide });
    assert.deepEqual(minutesView(record(hidden)).overview, [], hide);
    assert.deepEqual(publicSummary(record(hidden)).overview, [], hide);
    const back = act(hidden, { itemId: D, action: show });
    assert.equal(minutesView(record(back)).overview.length, 1, show);
    assert.equal(publicSummary(record(back)).overview.length, 1, show);
  }
});

test('a contagem do texto fixo sai quando um item é removido; os assuntos ficam', () => {
  const template = (id, text) => ({ id, text, origin: 'template', items: [], wrong: false });
  const summary = mergeRun(null, { ...result(), overview: [template('o-1', 'Reunião de 2 min com 1 decisão.'), template('o-2', 'Assuntos: cluster.')] });
  assert.equal(minutesView(record(summary)).overview.length, 2);
  for (const action of ['delete', 'wrong']) {
    const hidden = act(summary, { itemId: D, action });
    assert.deepEqual(minutesView(record(hidden)).overview.map(sentence => sentence.id), ['o-2'], action);
    assert.deepEqual(publicSummary(record(hidden)).overview.map(sentence => sentence.id), ['o-2'], action);
  }
});
