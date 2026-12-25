import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { config } from '../src/config.js';
import { createRuntime } from '../src/runtime.js';
import { Preferences } from '../src/preferences.js';

const AT = new Date(2026, 11, 10, 14, 30).getTime();
const tick = () => new Promise(resolve => setImmediate(resolve));
const flush = async () => { for (let i = 0; i < 60; i += 1) await tick(); };
const speech = tag => Array.from({ length: 10 }, (_, i) => `Decidimos seguir com o plano ${tag} numero ${i} da equipe.`);

function setup(t, { trusted = true, auto = true, preferences } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'deixa-summary-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'facts.md'), '# Fixture\nO limite fixture é 12 eventos por segundo.');
  const order = [];
  const calls = [];
  let held = false;
  const inFlight = new Set();
  const configured = [];
  const offline = () => Object.assign(new Error('Pista fora.'), { code: 'lane_unavailable' });
  const provider = {
    label: 'fake',
    async stream(_prompt, delta) { delta('NENHUMA'); return { text: 'NENHUMA', usage: {} }; },
    complete(prompt, options) {
      const { promise, resolve, reject } = Promise.withResolvers();
      options?.signal?.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')), { once: true });
      if (!lane.armed) { reject(offline()); return promise; }
      inFlight.add(reject);
      const answer = () => resolve({ text: JSON.stringify(/C<numero>/.test(prompt.system) ? { overview: [] } : { decisions: ['G1'] }), usage: {} });
      calls.push({ prompt, options, answer });
      if (!held) answer();
      return promise;
    },
  };
  // Como a LlmLane: so atende armada, e parar derruba o que esta em voo.
  const lane = { baseUrl: null, state: 'idle', armed: false, arm() { this.armed = true; order.push('arm'); },
    configure(options) { configured.push(options); }, setPinned() {}, prewarm() {},
    stop() { this.armed = false; order.push('stop'); for (const reject of inFlight) reject(offline()); inFlight.clear(); },
    async acquire() { return () => {}; } };
  const capture = Object.assign(new EventEmitter(), { start() {}, stop() {} });
  let asr;
  const whisper = { async ensureRunning() { return { started: false }; }, async transcribe() { return asr ? new Promise(() => {}) : ''; }, stop() {} };
  const events = [];
  const runtime = createRuntime({ ...config, summary: { auto, minLines: 8 }, partials: { ...config.partials, intervalMs: 0 },
    knowledge: { ...config.knowledge, paths: [root], sourcesFile: '' },
    copilot: { ...config.copilot, provider: trusted ? 'ollama' : 'anthropic', model: 'm' } },
  { capture, whisper, provider, lane, preferences: preferences ?? new Preferences(''), summaryModelInstalled: () => true,
    memoryPressure: async () => 1, totalMemory: () => 48 * 1024 ** 3 });
  runtime.on('event', (event, data) => events.push([event, data]));
  t.after(() => runtime.close());
  return { runtime, root, calls, configured, order, events, hold: value => { held = value; }, stall: () => { asr = true; } };
}

/** Falas fixas numa sessao ja ativa, sem audio. */
function say(runtime, lines, tag = 'a') {
  const { session } = runtime;
  lines.forEach((text, i) => session.addTranscript({ id: `${tag}-segment-${i}`, sessionId: session.id, speaker: 'remote', text, at: AT + i * 1000, durationMs: 900 }));
  return session.id;
}
async function meeting(f, tag = 'a', lines = speech(tag)) {
  await f.runtime.start();
  const id = say(f.runtime, lines, tag);
  await f.runtime.stop();
  await flush();
  return id;
}
const headOf = (runtime, id) => runtime.status().meetings.find(row => row.id === id)?.summary;

test('Parar registra uma vez, o resumo fica pronto e um segundo Parar não registra de novo', async (t) => {
  const f = setup(t);
  const id = await meeting(f);
  const [row] = f.runtime.status().meetings;
  assert.deepEqual([row.id, row.current, row.entries, row.segments, row.summary.state], [id, true, 10, 10, 'ready']);
  assert.equal(f.runtime.status().summaryAuto, true);
  const used = f.calls.length;
  await f.runtime.stop();
  await flush();
  assert.equal(f.calls.length, used);
  assert.equal(f.runtime.meetingDetail(id).summary.revision, 1);
  assert.equal(f.runtime.meetingDetail(id).summary.decisions.length, 1);
  assert.equal(f.runtime.meetingLines(id).lines.length, 10);
  assert.throws(() => f.runtime.meetingDetail('nao-existe'), { status: 404 });
  assert.throws(() => f.runtime.meetingLines('nao-existe'), { status: 404 });
  assert.ok(f.order.lastIndexOf('stop') > f.order.lastIndexOf('arm'), 'a pista sai quando a fila esvazia');
});

test('duas reuniões seguidas: nada roda no intervalo e as duas são resumidas em ordem depois da última', async (t) => {
  const f = setup(t);
  await f.runtime.start();
  const first = say(f.runtime, speech('um'), 'um');
  f.runtime.stopCapture({ handover: true });
  const opened = f.runtime.openSession();
  assert.equal(f.runtime.callActive(), true);
  await opened;
  await flush();
  assert.equal(f.calls.length, 0);
  const second = say(f.runtime, speech('dois'), 'dois');
  await f.runtime.stop();
  await flush();
  assert.match(f.calls[0].prompt.user, /plano um numero/);
  assert.deepEqual([headOf(f.runtime, first).state, headOf(f.runtime, second).state], ['ready', 'ready']);
});

test('captura aberta durante um resumo aborta o pedido e a pista para antes de armar de novo', async (t) => {
  const f = setup(t);
  f.hold(true);
  const id = await meeting(f);
  assert.equal(headOf(f.runtime, id).state, 'running');
  f.order.length = 0;
  await f.runtime.start();
  assert.equal(f.calls[0].options.signal.aborted, true);
  assert.deepEqual(f.order.slice(0, 2), ['stop', 'arm']);
  assert.deepEqual([headOf(f.runtime, id).state, headOf(f.runtime, id).reason], ['queued', 'call']);
});

test('chamada detectada e não dispensada conta como captura; dispensada não', (t) => {
  const f = setup(t);
  f.runtime.pilot.enable();
  f.runtime.pilot.pilot.call = { id: 'x', name: 'Zoom' };
  assert.equal(f.runtime.callActive(), true);
  f.runtime.pilot.pilot.dismiss(0);
  assert.equal(f.runtime.callActive(), false);
  f.runtime.pilot.pilot.dismissed = false;
  f.runtime.pilot.disable();
  assert.equal(f.runtime.callActive(), false);
});

test('call de exemplo: resumo pronto sem provider, reunião real preservada e exemplo some na próxima captura', async (t) => {
  const f = setup(t);
  const id = await meeting(f);
  const [decision] = f.runtime.meetingDetail(id).summary.decisions;
  f.runtime.summaryItem({ id, itemId: decision.id, action: 'wrong' });
  const used = f.calls.length;
  f.runtime.loadDemoSession('pt-BR');
  await flush();
  const demo = f.runtime.session.id;
  assert.equal(headOf(f.runtime, demo).state, 'ready');
  assert.deepEqual(headOf(f.runtime, demo).counts, { decisions: 1, commitments: 1, questions: 1 });
  assert.equal(f.calls.length, used);
  assert.equal(f.runtime.meetingDetail(id).summary.decisions[0].wrong, true);
  f.runtime.loadDemoSession('pt-BR');
  const again = f.runtime.session.id;
  assert.equal(f.runtime.summary.head(demo), null, 'carregar de novo leva o exemplo anterior');
  await f.runtime.start();
  assert.equal(f.runtime.summary.head(again), null, 'a captura seguinte leva o exemplo');
  assert.deepEqual(f.runtime.status().meetings.map(row => row.id), [id]);
});

/** Uma reuniao anterior com o resumo parado no pedido ao modelo. */
async function running(t) {
  const f = setup(t);
  f.hold(true);
  const id = await meeting(f, 'um');
  assert.equal(headOf(f.runtime, id).state, 'running');
  return { f, id };
}

async function finishes(f, id) {
  assert.equal(f.order.includes('stop'), false, 'a pista segue com o resumo');
  f.hold(false);
  for (const call of f.calls) call.answer();
  await flush();
  assert.equal(headOf(f.runtime, id).state, 'ready');
}

test('um segundo Parar na revisão não derruba a pista do resumo em andamento', async (t) => {
  const { f, id } = await running(t);
  f.order.length = 0;
  await f.runtime.stop();
  await finishes(f, id);
});

test('carregar a call de exemplo não derruba a pista do resumo em andamento', async (t) => {
  const { f, id } = await running(t);
  f.order.length = 0;
  f.runtime.loadDemoSession('pt-BR');
  await finishes(f, id);
});

test('descartar a reunião atual não derruba a pista do resumo de outra', async (t) => {
  const { f, id } = await running(t);
  const current = await meeting(f, 'dois');
  assert.equal(headOf(f.runtime, id).state, 'running');
  f.order.length = 0;
  await f.runtime.discard(current);
  await finishes(f, id);
});

test('o resumo arma a pista com o modelo do trabalho e uma vaga antes de pedir', async (t) => {
  const f = setup(t);
  f.hold(true);
  await meeting(f);
  assert.ok(f.order.includes('arm'));
  assert.deepEqual(f.configured.at(-1), { model: f.runtime.summary.activeModel, parallel: 1 });
});

test('apagar pelo arquivo a reunião atual em revisão descarta a transcrição', async (t) => {
  const f = setup(t);
  const id = await meeting(f);
  const used = f.calls.length;
  f.runtime.deleteArchived(id);
  assert.deepEqual(f.runtime.status().meetings, []);
  assert.equal(f.runtime.session.transcript.length, 0);
  await f.runtime.stop();
  await flush();
  assert.equal(f.runtime.summary.head(id), null);
  assert.equal(f.calls.length, used);
});

test('apagar pelo arquivo o id da captura em curso não encosta nela', async (t) => {
  const f = setup(t);
  await f.runtime.start();
  const id = say(f.runtime, speech('a'));
  f.runtime.deleteArchived(id);
  assert.equal(f.runtime.session.capturing, true);
  assert.equal(f.runtime.session.transcript.length, 10);
});

const CALL = { id: 'us.zoom.xos', name: 'Zoom', micGoneAt: 0, silentAt: 0 };

/** Resumo pedido na mao com uma chamada detectada: fica na fila esperando por ela. */
async function waitingForCall(t) {
  const f = setup(t, { auto: false });
  const id = await meeting(f);
  f.runtime.pilot.enable();
  f.runtime.pilot.pilot.call = { ...CALL };
  f.runtime.pilot.pilot.dismissed = false;
  f.runtime.summarize(id);
  await flush();
  assert.deepEqual([headOf(f.runtime, id).state, headOf(f.runtime, id).reason], ['queued', 'call']);
  return { f, id };
}

test('desligar o automático com chamada detectada libera o resumo', async (t) => {
  const { f, id } = await waitingForCall(t);
  await f.runtime.switchPilot(false);
  await flush();
  assert.equal(headOf(f.runtime, id).state, 'ready');
});

test('a chamada que o detector vê acabar libera o resumo', async (t) => {
  const { f, id } = await waitingForCall(t);
  f.runtime.probe = async () => [];
  await f.runtime.pollPilot();
  await flush();
  assert.equal(headOf(f.runtime, id).state, 'ready');
});

test('cancelar durante uma chamada detectada não para a pista', async (t) => {
  const { f, id } = await running(t);
  f.runtime.pilot.enable();
  f.runtime.pilot.pilot.call = { ...CALL };
  f.runtime.pilot.pilot.dismissed = false;
  f.order.length = 0;
  f.runtime.cancelSummary(id);
  assert.equal(f.order.includes('stop'), false);
});

test('apagar a reunião atual ou uma anterior leva o resumo junto', async (t) => {
  const f = setup(t);
  const first = await meeting(f, 'um');
  const second = await meeting(f, 'dois');
  f.runtime.deleteArchived(first);
  assert.equal(f.runtime.summary.head(first), null);
  await f.runtime.discard(second);
  assert.equal(f.runtime.summary.head(second), null);
  assert.deepEqual(f.runtime.status().meetings, []);
});

test('a 51ª reunião arquivada tira a mais antiga também do resumo', async (t) => {
  const f = setup(t, { auto: false });
  const ids = [];
  for (let i = 0; i < 52; i += 1) ids.push(await meeting(f, `r${i}`, [`Fala unica da reuniao ${i}.`]));
  assert.equal(f.runtime.summary.head(ids[0]), null);
  assert.ok(f.runtime.summary.head(ids[1]));
});

test('close aborta o pedido e para a pista', async (t) => {
  const f = setup(t);
  f.hold(true);
  await meeting(f);
  f.order.length = 0;
  await f.runtime.close();
  assert.equal(f.calls[0].options.signal.aborted, true);
  assert.ok(f.order.includes('stop'));
  assert.equal(f.runtime.summary.pending(), false);
});

test('pergunta na revisão aborta o resumo, que volta depois', async (t) => {
  const f = setup(t);
  f.hold(true);
  const id = await meeting(f);
  f.runtime.summary.resumeDelayMs = 5;
  await f.runtime.ask('qual o limite de eventos?');
  assert.equal(f.calls[0].options.signal.aborted, true);
  f.hold(false);
  await new Promise(resolve => setTimeout(resolve, 40));
  await flush();
  assert.equal(headOf(f.runtime, id).state, 'ready');
});

test('a ata da reunião atual sai completa e a arquivada inclui o resumo que acabou depois', async (t) => {
  const f = setup(t);
  f.hold(true);
  const first = await meeting(f, 'um');
  assert.match(f.runtime.minutes('ata', first).markdown, /## Transcrição/);
  await f.runtime.start();
  assert.doesNotMatch(f.runtime.minutes('ata', first).markdown, /## Resumo/);
  f.hold(false);
  await f.runtime.stop();
  await flush();
  assert.equal(headOf(f.runtime, first).state, 'ready');
  const saved = f.runtime.minutes('ata', first);
  assert.match(saved.markdown, /## Resumo \(modelo local\)/);
  assert.match(saved.markdown, /## Transcrição\n\n\*\*/);
  assert.match(saved.filename, /^ata-/);
  const second = await meeting(f, 'dois');
  assert.match(f.runtime.minutes('ata').markdown, /## Resumo \(modelo local\)/);
  assert.match(f.runtime.minutes('ata', second).markdown, /## Resumo \(modelo local\)/);
  assert.throws(() => f.runtime.minutes('ata', 'nao-existe'), { status: 404 });
});

test('provedor remoto: none/provider, zero chamadas e 409 no pedido manual', async (t) => {
  const f = setup(t, { trusted: false });
  const id = await meeting(f);
  assert.deepEqual([headOf(f.runtime, id).state, headOf(f.runtime, id).reason], ['none', 'provider']);
  assert.throws(() => f.runtime.summarize(id), { status: 409, code: 'provider' });
  assert.equal(f.calls.length, 0);
});

test('automático desligado: nenhuma chamada; ligar grava a escolha; pedir na mão resume', async (t) => {
  const saved = new Preferences('');
  const f = setup(t, { auto: false, preferences: saved });
  const id = await meeting(f);
  assert.equal(f.calls.length, 0);
  assert.equal(f.runtime.status().summaryAuto, false);
  assert.deepEqual(f.runtime.setSummaryAuto(true), { summaryAuto: true });
  assert.equal(saved.summaryAuto, true);
  assert.equal(f.runtime.summarize(id).summary.state, 'queued');
  await flush();
  assert.equal(headOf(f.runtime, id).state, 'ready');
  assert.equal(f.runtime.cancelSummary(id).summary.state, 'ready');
  assert.throws(() => f.runtime.summarize('nao-existe'), { status: 404 });
  assert.throws(() => f.runtime.cancelSummary('nao-existe'), { status: 404 });
  assert.throws(() => f.runtime.summaryItem({ id: 'nao-existe', itemId: 'x', action: 'wrong' }), { status: 404 });
  assert.throws(() => f.runtime.summaryItem({ id, itemId: 'x', action: 'wrong' }), { status: 400 });
  assert.throws(() => f.runtime.summaryReviewed(id, 9), { status: 400 });
  assert.equal(f.runtime.summaryReviewed(id, 0).tally.v, 1);
});

test('trechos pendentes ao parar aparecem como perdidos', async (t) => {
  const f = setup(t);
  f.stall();
  await f.runtime.start();
  const id = say(f.runtime, speech('a'));
  const segment = { samples: new Int16Array(160), startedAt: AT, durationMs: 10 };
  for (let i = 0; i < 4; i += 1) f.runtime.enqueueSegment('remote', segment, f.runtime.backlog);
  await f.runtime.stop({ now: true });
  await flush();
  assert.equal(headOf(f.runtime, id).lost, 4);
});

test('o resumo não grava nada em disco e nenhum log leva fala', async (t) => {
  const f = setup(t);
  const before = readdirSync(f.root, { recursive: true }).sort();
  await meeting(f);
  assert.deepEqual(readdirSync(f.root, { recursive: true }).sort(), before);
  assert.equal(f.events.filter(([event]) => event === 'log').some(([, data]) => /plano|Decidimos/.test(data.message)), false);
});
