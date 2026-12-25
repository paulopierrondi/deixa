import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { SUMMARY_LIMITS, planChunks } from '../src/summary-plan.js';
import { mapPrompt, overviewPrompt } from '../src/summary-prompts.js';
import {
  buildItems, chunkCandidates, coverageOf, groundOverview, mergeTopics, numberItems, templateOverview,
} from '../src/summary-reduce.js';

const line = (n, text = `fala sintetica numero ${n} do teste`, speaker = n % 2 ? 'me' : 'remote') =>
  ({ id: `linha-${String(n).padStart(4, '0')}`, at: 1000 * n, speaker, text });
const lines = count => Array.from({ length: count }, (_, i) => line(i + 1));
const owned = chunk => chunk.shown.slice(chunk.ownedFrom, chunk.ownedTo);
const cost = shown => shown.reduce((sum, item) => sum + item.text.length + 16, 0);
const sha = text => createHash('sha256').update(text).digest('hex');

/** Gerador deterministico: o mesmo sorteio em toda rodada. */
function seeded(seed) {
  let state = seed;
  return max => { state = (state * 48271) % 2147483647; return state % max; };
}

test('planChunks: cada fala tem um unico dono, em ordem, dentro do contexto e do orcamento', () => {
  const random = seeded(7);
  for (let round = 0; round < 60; round += 1) {
    const input = Array.from({ length: 1 + random(140) }, (_, i) => line(i + 1, 'x'.repeat(1 + random(900))));
    const limits = { ...SUMMARY_LIMITS, freshLines: 1 + random(30), contextBefore: random(5), contextAfter: random(5), maxPromptChars: 500 + random(12000) };
    const chunks = planChunks(input, limits);
    assert.deepEqual(chunks.flatMap(owned), input);
    for (const [index, chunk] of chunks.entries()) {
      assert.equal(chunk.index, index);
      const size = chunk.ownedTo - chunk.ownedFrom;
      assert.ok(size >= 1 && size <= limits.freshLines);
      assert.ok(chunk.ownedFrom <= limits.contextBefore);
      assert.ok(chunk.shown.length - chunk.ownedTo <= limits.contextAfter);
      const first = input.indexOf(chunk.shown[0]);
      assert.deepEqual(chunk.shown, input.slice(first, first + chunk.shown.length));
      if (cost(chunk.shown) > limits.maxPromptChars) assert.equal(chunk.shown.length, 1);
    }
  }
});

test('planChunks: contexto completo quando cabe, sem mutar a entrada', () => {
  const input = lines(70);
  const copy = structuredClone(input);
  const chunks = planChunks(input);
  assert.deepEqual(chunks.map(chunk => owned(chunk).length), [30, 30, 10]);
  assert.deepEqual([chunks[1].ownedFrom, chunks[1].shown.length], [4, 38]);
  assert.deepEqual(input, copy);
  assert.deepEqual(planChunks([]), []);
});

test('planChunks: o contexto sai antes das falas proprias', () => {
  const input = Array.from({ length: 12 }, (_, i) => line(i + 1, 'y'.repeat(84)));
  const chunks = planChunks(input, { ...SUMMARY_LIMITS, freshLines: 5, maxPromptChars: 600 });
  assert.equal(owned(chunks[0]).length, 5);
  assert.equal(cost(chunks[0].shown), 600);
});

test('planChunks: fala de 8000 caracteres fica sozinha no trecho, sem corte', () => {
  const long = line(2, 'z'.repeat(8000));
  const chunks = planChunks([line(1), long, line(3)], { ...SUMMARY_LIMITS, maxPromptChars: 8000 });
  const chunk = chunks.find(item => owned(item).includes(long));
  assert.deepEqual(chunk.shown, [long]);
  assert.equal(chunk.shown[0].text.length, 8000);
});

const chunkOf = (input, ownedFrom = 0, ownedTo = input.length) => ({ index: 0, shown: input, ownedFrom, ownedTo });

test('mapPrompt: o sistema nao tem ID concreto, nao muda por trecho e o usuario numera de G1', () => {
  const first = chunkOf([line(1, 'primeira fala'), line(2, 'segunda fala')]);
  const second = chunkOf([line(3, 'outra conversa')]);
  for (const locale of ['pt-BR', 'en']) {
    const a = mapPrompt(first, { locale });
    const b = mapPrompt(second, { locale });
    assert.doesNotMatch(a.system, /[GC]\d/);
    assert.equal(a.system, b.system);
    assert.equal(a.system.includes('risks'), false);
    const [mine, theirs] = locale === 'en' ? ['me', 'them'] : ['eu', 'eles'];
    assert.ok(a.user.includes(`G1 (${mine}): primeira fala\nG2 (${theirs}): segunda fala`));
  }
});

test('prompts: textos identicos aos do contrato §7', () => {
  const chunk = chunkOf([line(1, 'oi')]);
  assert.equal(sha(mapPrompt(chunk, { locale: 'pt-BR' }).system), '833c46cbc8653817aa4f76238591177ff1becb0e6ac418a9532d0491beb0f5b3');
  assert.equal(sha(mapPrompt(chunk, { locale: 'en' }).system), 'e8c9b84ae959167ec3efd69d439d1c21fb87e12cd91bff8cc12286ff8d19abce');
  assert.equal(sha(overviewPrompt([], [], { locale: 'pt-BR' }).system), '8efca0ee060b03acddf220237b6f810a853516d42cc4e05047f8806282d294e9');
  assert.equal(sha(overviewPrompt([], [], { locale: 'en' }).system), '205c29d2f454315c1348115138706a354930f94605adefb9acd8045105516adb');
  assert.equal(mapPrompt(chunk, { locale: 'pt-BR' }).user,
    '## TRECHO DA REUNIAO\nG1 (eu): oi\n\n## TAREFA\nAponte as falas pelo ID (G<numero>). Responda so com o JSON.');
  assert.equal(mapPrompt(chunk, { locale: 'en' }).user,
    '## MEETING EXCERPT\nG1 (me): oi\n\n## TASK\nCite the turns by ID (G<number>). Reply with JSON only.');
});

test('SUMMARY_LIMITS: configuracao fixada pela medicao da 0.5.0', () => {
  const { freshLines, contextBefore, contextAfter, temperature, ownerFromSpeaker } = SUMMARY_LIMITS;
  assert.deepEqual({ freshLines, contextBefore, contextAfter, temperature, ownerFromSpeaker },
    { freshLines: 30, contextBefore: 4, contextAfter: 4, temperature: 0, ownerFromSpeaker: false });
});

test('overviewPrompt: itens numerados com o tipo, sem quem falou', () => {
  const numbered = [
    { ref: 'C1', item: { kind: 'decision', text: 'fechamos o plano' } },
    { ref: 'C2', item: { kind: 'commitment', text: 'mando a lista' } },
    { ref: 'C3', item: { kind: 'question', text: 'quem revisa?' } },
  ];
  const topics = [{ label: 'plano', mentions: 2 }, { label: 'lista', mentions: 1 }];
  assert.equal(overviewPrompt(numbered, topics, { locale: 'pt-BR' }).user,
    '## ITENS\nC1 [decisao]: fechamos o plano\nC2 [compromisso]: mando a lista\nC3 [pergunta]: quem revisa?\n\n## ASSUNTOS\nplano, lista\n\n## TAREFA\nEscreva a visao geral citando os itens pelo ID (C<numero>). Responda so com o JSON.');
  assert.equal(overviewPrompt(numbered, topics, { locale: 'en' }).user,
    '## ITEMS\nC1 [decision]: fechamos o plano\nC2 [commitment]: mando a lista\nC3 [question]: quem revisa?\n\n## TOPICS\nplano, lista\n\n## TASK\nWrite the overview citing the items by ID (C<number>). Reply with JSON only.');
});

const talk = [
  line(1, 'Contexto anterior ao trecho'),
  line(2, 'Ficou decidido usar o banco azul'),
  line(3, 'A Ana   manda o relatorio ate sexta feira'),
  line(4, 'eu fico de revisar depois'),
  line(5, 'Contexto posterior ao trecho'),
];
const talkChunk = chunkOf(talk, 1, 4);
const ids = picks => picks.map(pick => `${pick.kind}:${pick.lineId}`);

test('chunkCandidates: aceita os formatos de ID e separa invalido de contexto', () => {
  for (const raw of ['G3', 'G3: texto do modelo', 3, { id: 'G3' }]) {
    assert.deepEqual(ids(chunkCandidates({ decisions: [raw] }, talkChunk).picks), [`decision:${talk[2].id}`]);
  }
  const result = chunkCandidates({ decisions: ['G9', 'nada', null, 'G1', 'G5', 'G2', 'G2'] }, talkChunk);
  assert.deepEqual(ids(result.picks), [`decision:${talk[1].id}`]);
  assert.equal(result.invalidIds, 3);
  assert.equal(result.contextPicks, 2);
});

test('chunkCandidates: a mesma fala em duas listas vale duas; riscos e nao-arrays ignorados', () => {
  const result = chunkCandidates({ decisions: ['G2'], commitments: ['G2'], openQuestions: 'G3', risks: ['G4'] }, talkChunk);
  assert.deepEqual(ids(result.picks), [`decision:${talk[1].id}`, `commitment:${talk[1].id}`]);
  assert.deepEqual(chunkCandidates(null, talkChunk), { picks: [], topics: [], invalidIds: 0, contextPicks: 0 });
});

test('chunkCandidates: teto de 60 entradas e fala curta demais', () => {
  const many = chunkCandidates({ decisions: Array.from({ length: 80 }, () => 'G99') }, talkChunk);
  assert.equal(many.invalidIds, 60);
  const short = chunkCandidates({ decisions: ['G1'] }, chunkOf([line(1, ' a ')]));
  assert.deepEqual([short.picks.length, short.invalidIds], [0, 1]);
});

test('chunkCandidates: dono e prazo so quando literais, como escritos na fala', () => {
  const commit = extra => chunkCandidates({ commitments: [{ id: 'G3', ...extra }] }, talkChunk).picks[0];
  assert.deepEqual([commit({ who: 'ana', due: 'ATE SEXTA feira' }).who, commit({ who: 'ana', due: 'ATE SEXTA feira' }).due], ['Ana', 'ate sexta feira']);
  assert.equal(commit({ who: 'Ana manda' }).who, 'Ana   manda'.replace(/\s+/g, ' '));
  assert.equal(commit({ who: 'Bruno', due: 'segunda' }).who, null);
  assert.equal(commit({ who: 'Bruno', due: 'segunda' }).due, null);
  assert.equal(commit({ who: 'a', due: 7 }).who, null);
  const pronoun = chunkCandidates({ commitments: [{ id: 'G4', who: 'Eu' }] }, talkChunk).picks[0];
  assert.equal(pronoun.who, null);
  const other = chunkCandidates({ decisions: [{ id: 'G3', who: 'Ana' }] }, talkChunk).picks[0];
  assert.equal(other.who, null);
});

test('chunkCandidates: o corte de decisao vale so quando ligado; assuntos literais, ate 3', () => {
  const parsed = { decisions: ['G2', 'G3'], topics: ['banco azul', 'inventado', 'RELATORIO', 9, 'x'.repeat(121), 'sexta', 'trecho'] };
  assert.equal(chunkCandidates(parsed, talkChunk).picks.length, 2);
  assert.deepEqual(ids(chunkCandidates(parsed, talkChunk, { decisionCue: true }).picks), [`decision:${talk[1].id}`]);
  assert.deepEqual(chunkCandidates(parsed, talkChunk).topics, ['banco azul', 'relatorio', 'sexta']);
});

test('buildItems: texto original, contexto so em fala curta e ordem por hora e tipo', () => {
  const input = [line(1, 'voce pode enviar o arquivo amanha?'), line(2, 'pode deixar sim'), line(3, 'fechamos o desenho da tela inicial hoje')];
  const picks = [
    { kind: 'decision', lineId: input[2].id, who: null, due: null },
    { kind: 'question', lineId: input[1].id, who: null, due: null },
    { kind: 'commitment', lineId: input[1].id, who: 'Ana', due: 'amanha' },
    { kind: 'decision', lineId: 'linha-inexistente', who: null, due: null },
  ];
  const items = buildItems(input, picks);
  assert.deepEqual(items.map(item => item.id), [`c-${input[1].id}`, `q-${input[1].id}`, `d-${input[2].id}`]);
  assert.deepEqual(items[0], {
    id: `c-${input[1].id}`, kind: 'commitment', text: 'pode deixar sim', original: 'pode deixar sim',
    source: { id: input[1].id, at: 2000, speaker: 'remote' },
    context: { id: input[0].id, at: 1000, speaker: 'me', text: input[0].text },
    ownerName: 'Ana', due: 'amanha', wrong: false, edited: false, deleted: false,
  });
  assert.equal(items[2].context, null);
  assert.equal(buildItems([line(1, 'ok')], [{ kind: 'decision', lineId: line(1).id }])[0].context, null);
});

test('mergeTopics: funde variacoes, ordena por mencoes e depois por chegada', () => {
  assert.deepEqual(mergeTopics([['custo', 'streaming'], ['streaming de dados'], ['prazo', '!!'], ['Prazo']]), [
    { label: 'streaming', mentions: 2 }, { label: 'prazo', mentions: 2 }, { label: 'custo', mentions: 1 },
  ]);
});

const item = (kind, n, text, extra = {}) => ({ id: `${kind[0]}-linha-${n}`, kind, text, source: { at: n }, ownerName: null, due: null, ...extra });

test('numberItems: decisoes, compromissos e perguntas, cada um no tempo, com teto', () => {
  const items = [item('question', 1, 'p'), item('commitment', 3, 'c2'), item('commitment', 2, 'c1'), item('decision', 9, 'd')];
  assert.deepEqual(numberItems(items).map(entry => [entry.ref, entry.item.text]), [['C1', 'd'], ['C2', 'c1'], ['C3', 'c2'], ['C4', 'p']]);
  assert.equal(numberItems(items, { overviewMaxItems: 2 }).length, 2);
});

const numbered = numberItems([
  item('decision', 1, 'Ficou decidido usar o Postgres com 3 replicas'),
  item('commitment', 2, 'mando o relatorio da API', { ownerName: 'Ana', due: 'sexta' }),
  item('decision', 3, 'nao vamos lancar no sabado'),
]);
const ground = (text, from, locale) => groundOverview({ overview: [{ text, from }] }, numbered, { locale });

test('groundOverview: mantem a frase fiel com os itens citados', () => {
  const [sentence] = ground('Ficou decidido usar o Postgres com 3 replicas.', ['C1']);
  assert.deepEqual(sentence, { id: 'o-1', text: 'Ficou decidido usar o Postgres com 3 replicas.', origin: 'model', items: ['d-linha-1'], wrong: false });
  assert.equal(ground('Ficou combinado que Ana envia o relatorio da API ate sexta.', ['C3']).length, 1);
  assert.equal(ground('Ficou decidido que nao havera lancamento.', ['C2']).length, 1);
});

test('groundOverview: recusa o que nao esta nos itens citados', () => {
  assert.deepEqual(ground('Ficou decidido usar o Postgres.', []), []);
  assert.deepEqual(ground('Ficou decidido usar o Postgres.', ['C9', 'G1']), []);
  assert.deepEqual(ground(`Ficou decidido ${'x'.repeat(226)}`, ['C1']), []);
  assert.deepEqual(ground('curta', ['C1']), []);
  assert.deepEqual(ground('Ficou decidido usar 5 replicas no banco.', ['C1']), []);
  assert.deepEqual(ground('Ficou combinado que Bruno envia o relatorio.', ['C3']), []);
  assert.deepEqual(ground('Ficou decidido usar a API nova.', ['C1']), []);
  assert.deepEqual(ground('Ficou decidido lancar no sabado.', ['C2']), []);
  assert.deepEqual(ground('Ficou decidido nao usar o Postgres.', ['C1']), []);
  assert.deepEqual(groundOverview(null, numbered), []);
});

test('groundOverview: "no" so conta como negacao em ingles; no maximo 3 frases', () => {
  const english = numberItems([item('decision', 1, 'we will ship the report')]);
  assert.deepEqual(groundOverview({ overview: [{ text: 'It was decided to ship no report.', from: ['C1'] }] }, english, { locale: 'en' }), []);
  const four = Array.from({ length: 4 }, () => ({ text: 'Ficou decidido usar o Postgres.', from: ['C1'] }));
  assert.deepEqual(groundOverview({ overview: four }, numbered).map(s => s.id), ['o-1', 'o-2', 'o-3']);
});

test('templateOverview: singular e plural nos dois idiomas', () => {
  const one = { counts: { decisions: 1, commitments: 1, questions: 1 }, topics: [{ label: 'a', mentions: 1 }], minutes: 12 };
  const many = { counts: { decisions: 2, commitments: 0, questions: 3 }, topics: ['a', 'b', 'c', 'd'], minutes: 30 };
  const texts = (input, locale) => templateOverview({ ...input, locale }).map(s => s.text);
  assert.deepEqual(texts(one, 'pt-BR'), ['Reunião de 12 min com 1 decisão, 1 compromisso e 1 pergunta em aberto.', 'Assuntos: a.']);
  assert.deepEqual(texts(many, 'pt-BR'), ['Reunião de 30 min com 2 decisões, 0 compromissos e 3 perguntas em aberto.', 'Assuntos: a, b, c.']);
  assert.deepEqual(texts(one, 'en'), ['12-minute meeting with 1 decision, 1 commitment and 1 open question.', 'Topics: a.']);
  assert.deepEqual(texts(many, 'en'), ['30-minute meeting with 2 decisions, 0 commitments and 3 open questions.', 'Topics: a, b, c.']);
  const none = { counts: { decisions: 0, commitments: 0, questions: 0 }, topics: ['a'], minutes: 3 };
  assert.deepEqual(templateOverview({ ...none, locale: 'pt-BR' }), [{ id: 'o-1', origin: 'template', items: [], wrong: false,
    text: 'Nenhuma decisão, compromisso ou pergunta em aberto encontrada nas falas lidas.' }]);
  assert.deepEqual(texts(none, 'en'), ['No decisions, commitments or open questions found in the lines read.']);
});

test('coverageOf: trecho que falhou no meio aparece como buraco', () => {
  const input = lines(70);
  const coverage = coverageOf(input, planChunks(input), [0, 2], { pruned: 5, lost: 2 });
  assert.deepEqual([coverage.read, coverage.total, coverage.pruned, coverage.lost], [40, 75, 5, 2]);
  assert.ok(coverage.readIds.includes(input[29].id));
  assert.ok(!coverage.readIds.includes(input[30].id));
  assert.ok(coverage.readIds.includes(input[60].id));
});

/** A visao geral de uma unica fala citada. */
const against = (itemText, sentence, locale = 'pt-BR', extra = {}) => groundOverview(
  { overview: [{ text: sentence, from: ['C1'] }] }, numberItems([item('decision', 1, itemText, extra)]), { locale },
).length;

test('groundOverview: contracoes inglesas e "cannot" contam como negacao, nos dois sentidos', () => {
  for (const spoken of ["we won't ship on Friday", 'we won’t ship on Friday', "we can't ship on Friday",
    "we don't ship on Friday", "it isn't shipping on Friday", 'we cannot ship on Friday']) {
    assert.equal(against(spoken, 'It was decided to ship on Friday.', 'en'), 0, spoken);
    assert.equal(against(spoken, 'It was decided not to ship on Friday.', 'en'), 1, spoken);
  }
  assert.equal(against('we will ship on Friday', "It was decided we won't ship on Friday.", 'en'), 0);
});

test('groundOverview: ninguem, nem, nada, jamais e tampouco tambem negam', () => {
  for (const spoken of ['ninguem vai revisar o plano', 'ninguém vai revisar o plano', 'nem vale revisar o plano',
    'jamais vamos revisar o plano', 'tampouco vamos revisar o plano', 'nada de revisar o plano']) {
    assert.equal(against(spoken, 'Ficou decidido revisar o plano.'), 0, spoken);
    assert.equal(against(spoken, 'Ficou decidido nao revisar o plano.'), 1, spoken);
  }
  assert.equal(against('antes de mais nada vamos revisar o plano', 'Ficou decidido revisar o plano.'), 1);
});

test('groundOverview: numero e horario so inteiros, nunca um pedaco de outro', () => {
  const wrong = [
    ['o teto fica em 1.500 mil', '500 mil'],
    ['o teto fica em 500 mil', '1.500 mil'],
    ['o desconto fica em 3,5 por cento', '5 por cento'],
    ['o desconto fica em 15 por cento', '5 por cento'],
    ['a chamada fica as 10:30', 'as 30'],
    ['a chamada fica as 10:30', 'as 10'],
  ];
  for (const [spoken, said] of wrong) assert.equal(against(spoken, `Ficou decidido ${said} agora.`), 0, `${spoken} / ${said}`);
  assert.equal(against('o teto fica em 1.500 mil.', 'Ficou decidido 1.500 mil agora.'), 1);
  assert.equal(against('usar o PIX', 'Ficou decidido usar o Pix.'), 1);
});

test('chunkCandidates: dono, prazo e assunto nunca saem de um pedaco de palavra ou de numero', () => {
  const spoken = chunkOf([line(1, 'a gente fecha isso na semana que vem, faz o diagnostico de 1.500 mil as 10:30')]);
  const pick = (who, due) => chunkCandidates({ commitments: [{ id: 'G1', who, due }] }, spoken).picks[0];
  assert.deepEqual([pick('Ana', 'dia').who, pick('Ana', 'dia').due], [null, null]);
  assert.deepEqual([pick('500 mil', '30').who, pick('500 mil', '30').due], [null, null]);
  assert.equal(pick(null, '10:30').due, '10:30');
  assert.equal(pick(null, 'semana que vem').due, 'semana que vem');
  assert.deepEqual(chunkCandidates({ topics: ['diag', 'mana', 'diagnostico'] }, spoken).topics, ['diagnostico']);
});

test('groundOverview: sigla na primeira posicao precisa estar na fala, mesmo parecendo inicio comum', () => {
  assert.equal(against('o contrato ficou para revisao', 'API ficou para revisao.'), 0);
  assert.equal(against('o contrato ficou para revisao', 'OS ficou para revisao.'), 0);
  assert.equal(against('a OS ficou para revisao', 'OS ficou para revisao.'), 1);
});

test('groundOverview: nome inventado como primeira palavra derruba a frase', () => {
  assert.equal(against('mando o relatorio sexta', 'Bruno vai mandar o relatorio na sexta.'), 0);
  assert.equal(against('o Bruno manda o relatorio sexta', 'Bruno vai mandar o relatorio na sexta.'), 1);
  assert.equal(against('relatorio sai na sexta', 'Relatorio previsto para sexta.'), 1);
});

test('groundOverview: inicios comuns de frase nao precisam estar na fala, nos dois idiomas', () => {
  for (const said of ['Ficou combinado o envio.', 'Foi decidido o envio.', 'O envio ficou combinado.', 'Também ficou combinado o envio.']) {
    assert.equal(against('mando na sexta', said), 1, said);
  }
  for (const said of ['It was agreed to send it.', 'The sending was agreed.', 'There was agreement to send it.']) {
    assert.equal(against('sending on Friday', said, 'en'), 1, said);
  }
});
