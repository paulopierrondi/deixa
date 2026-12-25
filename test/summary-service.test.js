import assert from 'node:assert/strict';
import test from 'node:test';
import { SummaryService } from '../src/summary-service.js';
import { summarizeMeeting } from '../src/summary-engine.js';
import { SUMMARY_LIMITS } from '../src/summary-plan.js';

const GB = 1024 ** 3;
const AT = 1_700_000_000_000;
const tick = () => new Promise(resolve => setImmediate(resolve));
const flush = async () => { for (let i = 0; i < 40; i += 1) await tick(); };
const linesOf = (count = 10, tag = 'a') => Array.from({ length: count }, (_, i) => ({
  id: `${tag}-line-${String(i).padStart(4, '0')}`, at: AT + i * 1000, speaker: 'remote', text: `Decidimos seguir com o plano numero ${i} da equipe.`,
}));
const meeting = (id, extra = {}) => ({ id, lines: linesOf(10, id), locale: 'pt-BR', startedAt: AT, endedAt: AT + 9000, pruned: 0, lost: 0, ...extra });

/** Provider que fica parado em cada pedido ate o teste responder. */
function gate() {
  const calls = [];
  const provider = {
    complete(prompt, options) {
      const { promise, resolve, reject } = Promise.withResolvers();
      options.signal?.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')), { once: true });
      calls.push({ prompt, options, resolve: value => resolve({ text: JSON.stringify(value ?? { decisions: ['G1'] }), usage: {} }), reject });
      return promise;
    },
  };
  return { provider, calls };
}

function setup(t, extra = {}) {
  const state = { call: false, available: true, auto: true, installed: true, model: 'gemma4:x', pressure: 1, total: 48 * GB };
  const log = [];
  const { provider, calls } = gate();
  const service = new SummaryService({
    provider, available: () => state.available, isCallActive: () => state.call, getModel: () => state.model, auto: () => state.auto,
    modelInstalled: () => state.installed,
    memory: { pressure: async () => { if (state.pressure instanceof Error) throw state.pressure; return state.pressure; }, totalBytes: () => state.total },
    lane: { hold: model => log.push(`hold:${model}`), drop: () => log.push('drop') },
    limits: { freshLines: 5, contextBefore: 0, contextAfter: 0 }, minLines: 8, resumeDelayMs: 20, summarize: summarizeMeeting,
    onChange: () => {}, ...extra,
  });
  t.after(() => service.close());
  const add = (id, more) => { service.register(meeting(id, more)); service.sync(); };
  /** Responde os dois trechos e a visao geral. */
  const finish = async () => {
    for (let i = 0; i < 3; i += 1) { await flush(); const call = calls.at(-1); call.resolve(i === 2 ? { overview: [] } : undefined); }
    await flush();
  };
  return { service, state, log, calls, add, finish };
}

test('registro repetido mantém o checkpoint e as edições', async (t) => {
  const f = setup(t);
  f.add('meet-aaaa');
  await f.finish();
  const [first] = f.service.detail('meet-aaaa').decisions;
  f.service.act('meet-aaaa', { itemId: first.id, action: 'wrong' });
  const before = f.service.head('meet-aaaa');
  f.add('meet-aaaa');
  await flush();
  assert.deepEqual(f.service.head('meet-aaaa'), before);
  assert.equal(f.service.detail('meet-aaaa').decisions[0].wrong, true);
  assert.equal(f.calls.length, 3);
});

test('resumo pronto: leitura, contagem, revisão, modelo, tópicos e falas lidas', async (t) => {
  const f = setup(t);
  f.add('meet-aaaa');
  await flush();
  assert.equal(f.service.head('meet-aaaa').state, 'running');
  assert.equal(f.service.activeModel, 'gemma4:x');
  f.calls[0].resolve({ decisions: ['G1'], topics: ['plano'] });
  await flush();
  assert.equal(f.service.head('meet-aaaa').read, 5);
  assert.equal(f.service.lines('meet-aaaa').lines.filter(line => line.read).length, 5);
  f.calls[1].resolve({ decisions: [] });
  await flush();
  f.calls[2].resolve({ overview: [] });
  await flush();
  assert.deepEqual(f.service.head('meet-aaaa'), { state: 'ready', reason: null, read: 10, total: 10, pruned: 0, lost: 0,
    counts: { decisions: 1, commitments: 0, questions: 0 }, revision: 1, reviewed: false, model: 'gemma4:x' });
  assert.deepEqual(f.service.topics('meet-aaaa'), ['plano']);
  assert.equal(f.service.activeModel, null);
  assert.equal(f.service.pending(), false);
  assert.equal(f.service.minutesView('meet-aaaa').decisions.length, 1);
  const done = f.service.attest('meet-aaaa', 0);
  assert.equal(done.summary.reviewed, true);
  assert.equal(done.tally.shown, 1);
  assert.equal(f.service.attest('meet-aaaa', 7), null);
});

test('preset já nasce pronto sem pedir nada ao provider', async (t) => {
  const f = setup(t);
  f.add('meet-demo', { preset: { items: [], overview: [], topics: [{ label: 'x', mentions: 1 }], read: 10, total: 10, model: null } });
  await flush();
  const head = f.service.head('meet-demo');
  assert.deepEqual([head.state, head.read, head.total, head.model], ['ready', 10, 10, null]);
  assert.ok(f.service.lines('meet-demo').lines.every(line => line.read));
  assert.equal(f.calls.length, 0);
  assert.equal(f.log.length, 0);
});

test('curta, automático desligado e indisponível caem em none com o motivo', async (t) => {
  const f = setup(t);
  f.add('meet-curta', { lines: linesOf(7) });
  f.state.auto = false;
  f.add('meet-manual');
  f.state.available = false;
  f.add('meet-nuvem');
  await flush();
  const of = id => { const { state, reason } = f.service.head(id); return [state, reason]; };
  assert.deepEqual(of('meet-curta'), ['none', 'short']);
  assert.deepEqual(of('meet-manual'), ['none', 'auto_off']);
  assert.deepEqual(of('meet-nuvem'), ['none', 'provider']);
  assert.throws(() => f.service.start('meet-manual'), { code: 'provider' });
  assert.equal(f.service.start('nao-existe'), null);
  assert.equal(f.service.head('nao-existe'), null);
  assert.equal(f.calls.length, 0);
  f.state.available = true;
  assert.equal(f.service.start('meet-curta').state, 'queued', '"resumir mesmo assim"');
});

test('fila em ordem de entrada, um trabalho por vez, um hold por trabalho e um drop no fim', async (t) => {
  const f = setup(t);
  f.add('meet-aaaa');
  f.add('meet-bbbb');
  await flush();
  assert.equal(f.service.head('meet-bbbb').state, 'queued');
  assert.equal(f.calls.length, 1);
  await f.finish();
  assert.equal(f.service.head('meet-aaaa').state, 'ready');
  assert.equal(f.service.head('meet-bbbb').state, 'running');
  await f.finish();
  assert.equal(f.service.head('meet-bbbb').state, 'ready');
  assert.deepEqual(f.log, ['hold:gemma4:x', 'hold:gemma4:x', 'drop']);
});

test('captura aberta aborta, não chama nada até acabar e retoma sem refazer trecho pronto', async (t) => {
  const f = setup(t);
  f.add('meet-aaaa');
  await flush();
  f.calls[0].resolve();
  await flush();
  f.state.call = true;
  f.service.sync();
  f.add('meet-bbbb');
  await flush();
  assert.equal(f.calls[1].options.signal.aborted, true);
  for (const id of ['meet-aaaa', 'meet-bbbb']) assert.deepEqual([f.service.head(id).state, f.service.head(id).reason], ['queued', 'call'], id);
  assert.equal(f.calls.length, 2);
  f.state.call = false;
  f.service.sync();
  await flush();
  assert.equal(f.calls.length, 3);
  assert.match(f.calls[2].prompt.user, /numero 5 /, 'retoma no segundo trecho');
  assert.doesNotMatch(f.calls[2].prompt.user, /numero 0 /);
});

test('a captura que abre entre o agendamento e o início segura o trabalho', async (t) => {
  const f = setup(t);
  f.add('meet-aaaa');
  f.state.call = true;
  await flush();
  assert.equal(f.calls.length, 0);
  assert.equal(f.service.head('meet-aaaa').reason, 'call');
  assert.deepEqual(f.log, []);
});

test('hold aborta, holds aninhados seguram e a retomada espera resumeDelayMs', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = setup(t, { resumeDelayMs: 1500 });
  f.add('meet-aaaa');
  await flush();
  const first = f.service.hold();
  const second = f.service.hold();
  assert.equal(f.calls[0].options.signal.aborted, true);
  assert.deepEqual([f.service.head('meet-aaaa').state, f.service.head('meet-aaaa').reason], ['queued', 'busy']);
  first();
  first();
  f.service.sync();
  await flush();
  assert.equal(f.calls.length, 1, 'ainda há um hold');
  second();
  t.mock.timers.tick(1499);
  f.service.sync();
  await flush();
  assert.equal(f.calls.length, 1, 'ainda dentro da folga');
  t.mock.timers.tick(1);
  await flush();
  assert.equal(f.calls.length, 2);
  assert.equal(f.service.head('meet-aaaa').state, 'running');
  assert.equal(f.log.includes('drop'), false, 'o modelo segue carregado entre pedidos interativos');
});

test('cancelar com trecho lido vira parcial com itens; sem nada lido vira none/cancelled; continuar lê só o resto', async (t) => {
  const f = setup(t);
  f.add('meet-aaaa');
  await flush();
  f.calls[0].resolve();
  await flush();
  const head = f.service.cancel('meet-aaaa');
  assert.deepEqual([head.state, head.reason, head.read, head.counts.decisions, head.revision], ['partial', null, 5, 1, 1]);
  assert.equal(f.service.detail('meet-aaaa').overview[0].origin, 'template');
  assert.deepEqual(f.log, ['hold:gemma4:x', 'drop']);
  const [kept] = f.service.detail('meet-aaaa').decisions;
  f.service.act('meet-aaaa', { itemId: kept.id, action: 'edit', text: 'texto meu' });
  assert.equal(f.service.start('meet-aaaa').state, 'queued');
  await flush();
  assert.match(f.calls.at(-1).prompt.user, /numero 5 /);
  f.calls.at(-1).resolve();
  await flush();
  f.calls.at(-1).resolve({ overview: [] });
  await flush();
  assert.equal(f.calls.length, 4);
  assert.equal(f.service.head('meet-aaaa').state, 'ready');
  assert.deepEqual(f.service.detail('meet-aaaa').decisions.map(entry => entry.text)[0], 'texto meu');
  f.add('meet-bbbb');
  await flush();
  const none = f.service.cancel('meet-bbbb');
  assert.deepEqual([none.state, none.reason], ['none', 'cancelled']);
});

test('resultado atrasado de uma rodada abortada não muda nada', async (t) => {
  const runs = [];
  const f = setup(t, { summarize: job => { const run = Promise.withResolvers(); runs.push({ job, ...run }); return run.promise; } });
  f.add('meet-aaaa');
  await flush();
  f.service.cancel('meet-aaaa');
  const before = f.service.head('meet-aaaa');
  runs[0].job.onChunk({ checkpoint: { chunks: [{ index: 0, status: 'done', picks: [], topics: [] }] }, coverage: { read: 5 } });
  runs[0].resolve({ status: 'ready', reason: null, items: [], overview: [], topics: [], coverage: { read: 10 }, checkpoint: { chunks: [] }, stats: { activeMs: 1 } });
  await flush();
  assert.deepEqual(f.service.head('meet-aaaa'), before);
});

test('modelo ausente falha todos sem carregar a pista', async (t) => {
  const f = setup(t);
  f.state.installed = false;
  f.add('meet-aaaa');
  f.add('meet-bbbb');
  await flush();
  for (const id of ['meet-aaaa', 'meet-bbbb']) assert.deepEqual([f.service.head(id).state, f.service.head(id).reason], ['failed', 'model_missing']);
  assert.deepEqual(f.log, []);
  assert.equal(f.calls.length, 0);
});

test('pista que não sobe falha a fila inteira', async (t) => {
  const f = setup(t);
  f.add('meet-aaaa');
  f.add('meet-bbbb');
  await flush();
  f.calls[0].reject(Object.assign(new Error('fora'), { code: 'lane_unavailable' }));
  await flush();
  for (const id of ['meet-aaaa', 'meet-bbbb']) assert.deepEqual([f.service.head(id).state, f.service.head(id).reason], ['failed', 'lane_unavailable']);
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.log, ['hold:gemma4:x', 'drop']);
});

test('memória: crítico sempre bloqueia, alerta só bloqueia automático em Mac de até 16 GB, erro de leitura passa', async (t) => {
  const cases = [
    [1, 16, false, 'running'], [2, 16, false, 'none'], [2, 16, true, 'running'], [2, 48, false, 'running'],
    [4, 48, false, 'none'], [4, 48, true, 'none'], [new Error('sem sysctl'), 16, false, 'running'],
  ];
  for (const [pressure, gb, manual, expected] of cases) {
    const f = setup(t);
    Object.assign(f.state, { pressure, total: gb * GB, auto: !manual });
    f.add('meet-aaaa');
    if (manual) f.service.start('meet-aaaa');
    await flush();
    const head = f.service.head('meet-aaaa');
    assert.equal(head.state, expected, `${pressure} ${gb} ${manual}`);
    if (expected === 'none') assert.equal(head.reason, 'memory');
    f.service.close();
  }
});

test('o modelo do trabalho não muda no meio mesmo com getModel diferente', async (t) => {
  const f = setup(t);
  f.add('meet-aaaa');
  await flush();
  f.state.model = 'llama3.1:8b';
  f.calls[0].resolve();
  await flush();
  assert.equal(f.service.activeModel, 'gemma4:x');
  f.state.call = true;
  f.service.sync();
  f.state.call = false;
  f.service.sync();
  await flush();
  assert.equal(f.service.activeModel, 'gemma4:x');
  assert.deepEqual(f.log, ['hold:gemma4:x', 'hold:gemma4:x']);
});

test('remover o trabalho em andamento libera a fila; close não deixa timer nem reage depois', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = setup(t);
  f.add('meet-aaaa');
  f.add('meet-bbbb');
  await flush();
  f.service.remove('meet-aaaa');
  await flush();
  assert.equal(f.calls[0].options.signal.aborted, true);
  assert.equal(f.service.head('meet-aaaa'), null);
  assert.equal(f.service.head('meet-bbbb').state, 'running');
  f.service.hold()();
  f.service.close();
  assert.equal(f.calls[1].options.signal.aborted, true);
  t.mock.timers.tick(60_000);
  f.service.sync();
  f.service.register(meeting('meet-cccc'));
  await flush();
  assert.equal(f.calls.length, 2);
  assert.equal(f.service.head('meet-cccc'), null);
  assert.equal(f.service.pending(), false);
});

test('limites incompletos herdam os de SUMMARY_LIMITS', async (t) => {
  const f = setup(t);
  f.add('meet-aaaa');
  await flush();
  assert.equal(f.calls[0].options.maxTokens, SUMMARY_LIMITS.mapMaxTokens);
});

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Um trecho lido e a captura interrompendo o segundo. */
async function interrupted(t) {
  const f = setup(t);
  f.add('meet-aaaa');
  await flush();
  f.calls[0].resolve();
  await flush();
  f.state.call = true;
  f.service.sync();
  f.state.call = false;
  return f;
}

const readKept = (f, state, reason) => {
  const rest = f.service.detail('meet-aaaa');
  assert.deepEqual([rest.state, rest.reason, rest.read, rest.revision], [state, reason, 5, 1]);
  assert.equal(rest.decisions.length, 1);
  assert.equal(rest.overview[0].origin, 'template');
};

test('memória bloqueando a retomada mostra o que já foi lido', async (t) => {
  const f = await interrupted(t);
  f.state.pressure = 4;
  f.service.sync();
  await flush();
  readKept(f, 'partial', 'memory');
  assert.equal(f.service.minutesView('meet-aaaa').decisions.length, 1);
});

test('falha da fila na retomada mostra o que já foi lido', async (t) => {
  const f = await interrupted(t);
  f.state.installed = false;
  f.service.sync();
  await flush();
  readKept(f, 'failed', 'model_missing');
});

test('captura que pega o trabalho já interrompido também refaz a checagem de memória', async (t) => {
  const f = setup(t);
  f.add('meet-aaaa');
  await flush();
  const release = f.service.hold();
  f.state.call = true;
  f.service.sync();
  release();
  f.state.call = false;
  f.state.pressure = 4;
  await wait(40);
  f.service.sync();
  await flush();
  assert.equal(f.calls.length, 1);
  assert.deepEqual([f.service.head('meet-aaaa').state, f.service.head('meet-aaaa').reason], ['none', 'memory']);
});

test('pedir de novo um trabalho sem trecho lido usa o modelo de agora', async (t) => {
  const f = setup(t);
  f.state.installed = false;
  f.add('meet-aaaa');
  await flush();
  Object.assign(f.state, { installed: true, model: 'gemma4:y' });
  f.service.start('meet-aaaa');
  await flush();
  assert.deepEqual(f.log, ['hold:gemma4:y']);
  assert.equal(f.service.head('meet-aaaa').model, 'gemma4:y');
});
