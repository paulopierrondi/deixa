import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { DECISION_CUE } from '../src/insights.js';
import {
  extraKeys, loadMeetings, mergeLabels, packetOf, parseJournal, runItems, scoreItems,
} from '../docs/implementation/AGE-5667/harness/summary-score.mjs';
import { assertAppClosed, assertOutsideGit, openProvider, parseOptions, portInUse } from '../docs/implementation/AGE-5667/harness/summary-run.mjs';

const harness = name => fileURLToPath(new URL(`../docs/implementation/AGE-5667/harness/${name}`, import.meta.url));
const node = (script, args) => promisify(execFile)(process.execPath, [harness(script), ...args], { timeout: 60_000 });

const segments = Array.from({ length: 6 }, (_, i) => ({ speaker: i % 2 ? 'me' : 'remote', text: `fala ${i + 1}` }));
const gold = { decisions: ['d um'], commitments: [{ text: 'c um', owner: 'me' }, { text: 'c dois', owner: 'me' }], openQuestions: ['p um'], risks: [] };
const meetings = new Map([['a', { id: 'a', segments, gold }], ['b', { id: 'b', segments, gold }]]);
const neutral = new Map([['n', { id: 'n', segments, neutral: true, gold: { decisions: [], commitments: [], openQuestions: [] } }]]);
const item = (meeting, field, line, extra = {}) => ({ meeting, field, line, ...extra });
const verdict = (one, two) => ({ 1: one, 2: two });

test('precisao usa o pior juiz quando os juizes discordam', () => {
  const items = [item('a', 'decisions', 'G1'), item('a', 'commitments', 'G2')];
  const labels = {
    'a|decisions|G1': verdict([true, 'decisions#1'], [true, 'decisions#1']),
    'a|commitments|G2': verdict([true, 'commitments#1'], [false, null]),
  };
  const score = scoreItems(items, labels, meetings);
  assert.deepEqual(score.correct, { 1: 2, 2: 1 });
  assert.equal(score.worst, 1);
  assert.equal(score.precision, 0.5);
  assert.deepEqual(score.byKind.commitments, { items: 1, labelled: 1, correct: { 1: 1, 2: 0 }, worst: 0, precision: 0 });
});

test('cobertura do gabarito conta cada id uma vez, por reuniao', () => {
  const items = [item('a', 'decisions', 'G1'), item('a', 'decisions', 'G2'), item('b', 'decisions', 'G1')];
  const hit = verdict([true, 'decisions#1'], [true, 'decisions#1']);
  const labels = { 'a|decisions|G1': hit, 'a|decisions|G2': hit, 'b|decisions|G1': hit };
  const score = scoreItems(items, labels, meetings, ['a', 'b']);
  assert.equal(score.goldHit, 2);
  assert.equal(score.goldTotal, 8);
});

test('item sem rotulo de um dos juizes sai do denominador e e listado', () => {
  const items = [item('a', 'decisions', 'G1'), item('a', 'openQuestions', 'G3'), item('a', 'decisions', 'G4')];
  const labels = {
    'a|decisions|G1': verdict([true, 'decisions#1'], [true, 'decisions#1']),
    'a|decisions|G4': { 1: [true, null] },
  };
  const score = scoreItems(items, labels, meetings);
  assert.equal(score.items, 3);
  assert.equal(score.labelled, 1);
  assert.equal(score.precision, 1);
  assert.deepEqual(score.unlabeled, ['a|openQuestions|G3', 'a|decisions|G4']);
});

test('so um juiz nunca rotula: os juizes sao sempre 1 e 2 e o item vai para o pacote', () => {
  const items = [item('a', 'decisions', 'G1'), item('a', 'commitments', 'G2')];
  const labels = { 'a|decisions|G1': { 1: [true, null] }, 'a|commitments|G2': { 1: [true, null] } };
  const score = scoreItems(items, labels, meetings);
  assert.equal(score.labelled, 0);
  assert.equal(score.precision, null);
  assert.deepEqual(score.correct, { 1: 0, 2: 0 });
  assert.equal(score.unlabeled.length, 2);
  const [entry] = packetOf([{ meetings: [{ meeting: 'a', decisions: ['G1'], commitments: ['G2'] }] }], meetings, labels);
  assert.equal(entry.items.length, 2);
});

test('um terceiro juiz solto nao desfaz os rotulos dos outros itens', () => {
  const items = [item('a', 'decisions', 'G1'), item('a', 'decisions', 'G2')];
  const both = verdict([true, null], [true, null]);
  const labels = { 'a|decisions|G1': both, 'a|decisions|G2': { ...both, 3: [false, null] } };
  const score = scoreItems(items, labels, meetings);
  assert.equal(score.labelled, 2);
  assert.deepEqual(score.correct, { 1: 2, 2: 2 });
});

test('cobertura ignora gold_id fora do gabarito dos tres tipos', () => {
  const items = ['G1', 'G2', 'G3', 'G4'].map(line => item('a', 'decisions', line));
  const ids = ['risks#1', 'decisions#99', 'qualquer', 'decisions#1'];
  const labels = Object.fromEntries(ids.map((id, i) => [`a|decisions|G${i + 1}`, verdict([true, id], [true, id])]));
  assert.equal(scoreItems(items, labels, meetings).goldHit, 1);
});

test('visao geral da reuniao longa leva a fala citada no proprio pacote', () => {
  const long = { meetings: [{ meeting: 'a' }, { meeting: 'b' }],
    whole: { id: 'long', overview: [{ text: 'Frase longa.', from: ['b:G2'], origin: 'model' }] } };
  const packet = packetOf([long], meetings, {});
  assert.deepEqual(packet.map(entry => entry.meeting), ['long']);
  assert.deepEqual(packet[0].overview[0].cited, [{ ref: 'b:G2', speaker: 'me', text: 'fala 2' }]);
});

test('item que cita fala inexistente derruba a pontuacao', () => {
  assert.throws(() => scoreItems([item('a', 'decisions', 'G99')], {}, meetings), /G99/);
  assert.throws(() => scoreItems([item('z', 'decisions', 'G1')], {}, meetings), /z/);
});

test('dono: compara quem falou a linha citada com o dono do gabarito', () => {
  const items = [item('a', 'commitments', 'G2'), item('a', 'commitments', 'G3'), item('a', 'commitments', 'G4')];
  const labels = {
    'a|commitments|G2': verdict([true, 'commitments#1'], [true, 'commitments#1']),
    'a|commitments|G3': verdict([true, 'commitments#2'], [true, 'commitments#2']),
    'a|commitments|G4': verdict([true, null], [true, null]),
  };
  assert.deepEqual(scoreItems(items, labels, meetings).owner, { agree: 1, total: 2 });
});

test('na reuniao neutra todo item e falso, sem rotulo, por 100 falas', () => {
  const score = scoreItems([item('n', 'decisions', 'G1'), item('n', 'commitments', 'G2')], {}, neutral);
  assert.equal(score.falseItems, 2);
  assert.equal(score.labelled, 2);
  assert.deepEqual(score.unlabeled, []);
  assert.equal(score.falsePer100.toFixed(2), '33.33');
});

test('rotulos de varios arquivos se unem, inclusive juizes da mesma chave', () => {
  const merged = mergeLabels({ 'a|decisions|G1': { 1: [true, null] } },
    { 'a|decisions|G1': { 2: [false, null] }, 'a|decisions|G2': verdict([true, null], [true, null]) });
  assert.deepEqual(Object.keys(merged), ['a|decisions|G1', 'a|decisions|G2']);
  assert.deepEqual(merged['a|decisions|G1'], verdict([true, null], [false, null]));
});

test('journal dos juizes vira o mesmo formato de rotulo', () => {
  const rows = [
    { type: 'started', key: 'k1', label: 'x-j1' },
    { type: 'result', key: 'k1', result: { meetings: [{ meeting: 'a', items: [{ field: 'decisions', line: 'G1', correct: true, gold_id: 'decisions#1' }] }] } },
  ];
  assert.deepEqual(parseJournal(rows.map(row => JSON.stringify(row)).join('\n')),
    { 'a|decisions|G1': { 1: [true, 'decisions#1'] } });
});

const run = {
  run: 1,
  meetings: [{ meeting: 'a', decisions: ['G1'], commitments: [{ line: 'G2', who: 'Fulano', due: null }], openQuestions: [],
    overview: [{ text: 'Frase.', from: ['G1'], origin: 'model' }] }],
};

test('itens da rodada, chaves extras e pacote cego so com o que falta julgar', () => {
  const items = runItems(run);
  assert.deepEqual(items.map(i => [i.meeting, i.field, i.line]), [['a', 'decisions', 'G1'], ['a', 'commitments', 'G2']]);
  const extras = extraKeys([run], meetings);
  assert.equal(extras.length, 2);
  assert.equal(extras[0].key, 'a|who|G2|Fulano');
  assert.match(extras[1].key, /^a\|overview\|[0-9a-f]{40}$/);
  const packet = packetOf([run, run], meetings, { 'a|decisions|G1': verdict([true, null], [true, null]) });
  assert.equal(packet.length, 1);
  assert.deepEqual(packet[0].items, [{ field: 'commitments', line: 'G2' }]);
  assert.deepEqual(packet[0].segments[0], { line: 'G1', speaker: 'remote', text: 'fala 1' });
  assert.deepEqual(packet[0].gold.commitments[1], { id: 'commitments#2', text: 'c dois', owner: 'me' });
  assert.equal(packet[0].who.length, 1);
  assert.equal(packet[0].overview.length, 1);
});

test('fixtures: 8 reunioes sinteticas com 305 falas', () => {
  const fixtures = loadMeetings('fixtures');
  assert.deepEqual([...fixtures.keys()], ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8']);
  assert.equal([...fixtures.values()].reduce((sum, m) => sum + m.segments.length, 0), 305);
  assert.equal(loadMeetings('long').size, 8);
});

test('reuniao neutra: 120 falas, sem decisao, promessa ou pergunta sem resposta', () => {
  const [meeting] = loadMeetings('neutral').values();
  assert.equal(meeting.segments.length, 120);
  assert.equal(meeting.neutral, true);
  const promise = /(?<!\p{L})(vou|vamos|iremos|fico de|ficou de|te mando|te envio|te passo|a gente vai|preciso|precisamos|até (sexta|segunda|amanhã))(?!\p{L})/iu;
  meeting.segments.forEach((line, index) => {
    assert.doesNotMatch(line.text, DECISION_CUE);
    assert.doesNotMatch(line.text, promise);
    if (!line.text.includes('?')) return;
    const answer = meeting.segments[index + 1];
    assert.ok(answer && !answer.text.includes('?') && answer.speaker !== line.speaker, `pergunta sem resposta na fala ${index + 1}`);
  });
});

test('rodada real e recusada com o app aberto; saida dentro do git e recusada', async () => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  assert.equal(await portInUse(port), true);
  await new Promise(resolve => server.close(resolve));
  assert.equal(await portInUse(port), false);
  await assert.rejects(assertAppClosed(async asked => asked === 5289), /5289/);
  await assertAppClosed(async () => false);

  const dir = mkdtempSync(join(tmpdir(), 'deixa-harness-'));
  mkdirSync(join(dir, 'repo', '.git'), { recursive: true });
  assert.throws(() => assertOutsideGit(join(dir, 'repo', 'novo', 'x.json')), /git/);
  assertOutsideGit(join(dir, 'x.json'));
  rmSync(dir, { recursive: true, force: true });
  assertOutsideGit(parseOptions(['--mode', 'summary', '--set', 'neutral']).out);
});

test('opcoes viram limites; valores desconhecidos sao recusados', () => {
  const options = parseOptions(['--fresh', '12', '--before', '2', '--after', '0', '--temperature', '0']);
  assert.deepEqual(options.overrides, { freshLines: 12, contextBefore: 2, contextAfter: 0, temperature: 0 });
  assert.equal(options.runs, 3);
  assert.throws(() => parseOptions(['--mode', 'outro']), /mode/);
  assert.throws(() => parseOptions(['--set', 'outro']), /set/);
  assert.throws(() => parseOptions(['--fresh', 'abc']), /fresh/);
});

for (const mode of ['summary', 'radar']) {
  for (const set of ['fixtures', 'long', 'neutral']) {
    test(`dry-run ${mode}/${set} percorre o caminho todo e o placar le a saida`, async () => {
      const dir = mkdtempSync(join(tmpdir(), 'deixa-harness-'));
      const out = join(dir, 'run.json');
      try {
        await node('summary-run.mjs', ['--mode', mode, '--set', set, '--runs', '2', '--dry-run', '--out', out]);
        const output = JSON.parse(readFileSync(out, 'utf8'));
        assert.equal(output.config.dryRun, true);
        assert.equal(output.runs.length, 2);
        const [first] = output.runs;
        assert.equal(first.meetings.length, set === 'neutral' ? 1 : 8);
        assert.equal(Boolean(first.whole), set === 'long');
        // O Radar so ve uma janela de 30 falas por corte: na reuniao longa so as pontas recebem item.
        const cited = mode === 'radar' && set === 'long' ? [first.meetings[0], first.meetings.at(-1)] : first.meetings;
        for (const meeting of cited) {
          assert.ok(runItems({ meetings: [meeting] }).length > 0, `${meeting.meeting} sem item`);
        }
        const stats = first.whole ?? first.meetings[0];
        assert.ok(stats.calls > 0 && stats.ms.length === stats.calls && stats.maxInputTokens > 0);
        assert.deepEqual(stats.failures, { timeout: 0, error: 0, json: 0 });
        if (mode === 'summary') assert.equal(stats.coverage.read, stats.coverage.total);
        const { stdout } = await node('summary-score.mjs', ['--runs', out]);
        assert.match(stdout, /pooled/);
        assert.ok(JSON.parse(readFileSync(join(dir, 'run-packet.json'), 'utf8')));
        assert.ok(JSON.parse(readFileSync(join(dir, 'run-unlabeled.json'), 'utf8')).items);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }
}

test('placar sai com erro quando a rodada cita fala que nao existe', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-harness-'));
  const out = join(dir, 'ruim.json');
  writeFileSync(out, JSON.stringify({ config: { set: 'neutral' }, runs: [{ run: 1, meetings: [{ meeting: 'neutral', decisions: ['G999'] }] }] }));
  try {
    await assert.rejects(node('summary-score.mjs', ['--runs', out]), /G999/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Placar pela CLI sobre uma rodada escrita a mao. */
async function scoreFile(file, labels = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-harness-'));
  const out = join(dir, 'run.json');
  writeFileSync(out, JSON.stringify(file));
  writeFileSync(join(dir, 'labels.json'), JSON.stringify(labels));
  try {
    return (await node('summary-score.mjs', ['--runs', out, '--labels', join(dir, 'labels.json')])).stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const fixtureRun = { config: { set: 'fixtures' }, runs: [{ run: 1, meetings: [{ meeting: 't1', decisions: ['G1', 'G2'] }] }] };
const hit = verdict([true, 'decisions#1'], [true, 'decisions#1']);

test('placar com item sem julgamento diz INCOMPLETO e nao publica precisao nem falsos', async () => {
  const stdout = await scoreFile(fixtureRun, { 't1|decisions|G1': hit });
  assert.match(stdout, /INCOMPLETO: 1 sem julgamento/);
  assert.match(stdout, /pior 1 \(n\/a\)/);
  assert.match(stdout, /falsos por 100 falas n\/a/);
  assert.match(stdout, /gabarito 1\/\d+ \(parcial\)/);
  assert.match(stdout, /mediana das rodadas: 1 \(parcial\)/);
  assert.doesNotMatch(stdout, /100\.0%/);
});

test('placar completo publica os numeros e marca o agregado como uniao das rodadas', async () => {
  const stdout = await scoreFile(fixtureRun, { 't1|decisions|G1': hit, 't1|decisions|G2': hit });
  assert.doesNotMatch(stdout, /INCOMPLETO|parcial/);
  assert.match(stdout, /pior 2 \(100\.0%\)/);
  const lines = stdout.split('\n').filter(line => line.includes('gabarito 1/'));
  assert.equal(lines.length, 2);
  assert.doesNotMatch(lines[0], /uniao/);
  assert.match(lines[1], /uniao das rodadas/);
});

test('resumo sobe a pista com 1 vaga, como o app; o Radar fica com as vagas configuradas', () => {
  const calls = [];
  const app = {
    model: 'modelo', config: { llmLane: { parallel: 2 }, copilot: {} }, EgressPolicy: class {},
    laneSlots: ({ radar, configured }) => (radar ? configured : 1),
    LlmLane: class {
      configure(wanted) { calls.push(['configure', wanted.parallel]); }
      arm() { calls.push(['arm']); }
      stop() {}
    },
    createProvider: () => ({}),
  };
  for (const [mode, slots] of [['summary', 1], ['radar', 2]]) {
    calls.length = 0;
    openProvider(app, { mode, dryRun: false }).close();
    assert.deepEqual(calls, [['configure', slots], ['arm']]);
  }
});

test('--out em pasta que ainda nao existe e criada antes da rodada', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-harness-'));
  const out = join(dir, 'nao', 'existe', 'run.json');
  try {
    await node('summary-run.mjs', ['--set', 'neutral', '--runs', '1', '--dry-run', '--out', out]);
    const { config } = JSON.parse(readFileSync(out, 'utf8'));
    assert.equal(config.laneParallel, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
