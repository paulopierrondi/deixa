import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from '../src/config.js';
import { createRuntime } from '../src/runtime.js';
import { Preferences } from '../src/preferences.js';
import { nativeState, unsavedArchive } from '../web/meeting-ui.js';

const CALL = [{ id: 'us.zoom.xos', input: true, output: true }];
const settle = () => new Promise((resolve) => setTimeout(resolve, 15));

function speech(ms) {
  const samples = new Int16Array((16000 * ms) / 1000);
  for (let i = 0; i < samples.length; i += 1) samples[i] = Math.round(9000 * Math.sin((2 * Math.PI * 200 * i) / 16000));
  return samples;
}
const silence = (ms) => new Int16Array((16000 * ms) / 1000);

function fixture(t, extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-auto-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const capture = Object.assign(new EventEmitter(), { starts: 0, stops: 0, start() { this.starts += 1; }, stop() { this.stops += 1; } });
  const whisper = { said: 0, async ensureRunning() { return { started: false }; }, async transcribe() { this.said += 1; return `fala ${this.said}`; }, stop() {} };
  const clock = { now: 0 };
  const world = { apps: [] };
  const file = join(dir, 'preferences.json');
  const make = () => {
    const runtime = createRuntime({ ...config, partials: { ...config.partials, intervalMs: 0 }, knowledge: { ...config.knowledge, paths: [dir] },
      copilot: { ...config.copilot, provider: 'ollama', model: 'llama3.1:8b' } },
    { capture, whisper, now: () => clock.now, preferences: new Preferences(file), probe: async () => { if (world.apps instanceof Error) throw world.apps; return world.apps; }, ...extra });
    t.after(() => runtime.close());
    return runtime;
  };
  const poll = async (runtime, seconds = 2) => { clock.now += seconds * 1000; await runtime.pollPilot(); await settle(); };
  return { make, poll, capture, whisper, world, clock, file, dir };
}

test('a chamada inicia e encerra a captura sozinha, e a escolha sobrevive ao fechar o app', async (t) => {
  const f = fixture(t);
  const first = f.make();
  await first.setPilot(true);
  await settle();
  f.world.apps = CALL;
  await f.poll(first);
  assert.equal(first.status().capturing, true);
  assert.equal(first.status().autopilot.app, 'Zoom');
  f.world.apps = [];
  await f.poll(first);
  await f.poll(first, 25);
  assert.equal(first.status().capturing, false);
  assert.equal(first.status().autopilot.enabled, true);
  await first.close();
  assert.deepEqual(JSON.parse(readFileSync(f.file, 'utf8')), { autopilot: true });
  const second = f.make();
  await second.restorePilot();
  assert.equal(second.status().autopilot.enabled, true);
});

test('sem escolha salva o automático abre desligado', async (t) => {
  const f = fixture(t);
  const runtime = f.make();
  await runtime.restorePilot();
  f.world.apps = CALL;
  await f.poll(runtime);
  assert.equal(runtime.status().autopilot.enabled, false);
  assert.equal(f.capture.starts, 0);
});

test('o que foi dito enquanto o Whisper carregava entra na transcrição', async (t) => {
  const f = fixture(t);
  let ready;
  f.whisper.ensureRunning = () => new Promise((resolve) => { ready = resolve; });
  const runtime = f.make();
  const starting = runtime.start();
  await settle();
  f.capture.emit('pcm', { source: 'remote', samples: speech(1500) });
  f.capture.emit('pcm', { source: 'remote', samples: silence(1500) });
  assert.equal(f.whisper.said, 0);
  ready({ started: true });
  await starting;
  await settle();
  assert.equal(runtime.transcript().transcript.length, 1);
});

test('no fim automático a última fala, ainda aberta, entra na transcrição', async (t) => {
  const f = fixture(t);
  const runtime = f.make();
  await runtime.setPilot(true);
  await settle();
  f.world.apps = CALL;
  await f.poll(runtime);
  f.capture.emit('pcm', { source: 'remote', samples: speech(1500) });
  assert.equal(runtime.transcript().transcript.length, 0);
  f.world.apps = [];
  await f.poll(runtime);
  await f.poll(runtime, 25);
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(runtime.status().capturing, false);
  assert.equal(runtime.transcript().transcript.length, 1);
});

test('reunião nova guarda a anterior inteira na memória e nada em disco', async (t) => {
  const f = fixture(t);
  const runtime = f.make();
  await runtime.start();
  const id = runtime.session.id;
  runtime.session.addTranscript({ id: 'a', sessionId: id, speaker: 'remote', text: 'vamos fechar o escopo', at: 1000, durationMs: 900 });
  await runtime.stop();
  await runtime.start();
  assert.equal(runtime.transcript().transcript.length, 0);
  const [saved] = runtime.status().archive;
  assert.equal(saved.id, id);
  assert.equal(saved.entries, 1);
  assert.match(runtime.minutes('ata', id).markdown, /## Transcrição[\s\S]*Eles:\*\* vamos fechar o escopo/);
  assert.throws(() => runtime.minutes('ata', 'nao-existe'), /não encontrada/);
  assert.deepEqual(readdirSync(f.dir), []);
});

test('descartar é descartar: a reunião não vai para as anteriores', async (t) => {
  const f = fixture(t);
  const runtime = f.make();
  await runtime.start();
  runtime.session.addTranscript({ id: 'a', sessionId: runtime.session.id, speaker: 'me', text: 'apaga isto', at: 1000, durationMs: 900 });
  await runtime.discard();
  await runtime.start();
  assert.deepEqual(runtime.status().archive, []);
});

test('parar na mão não desliga o automático e vale só para a chamada atual', async (t) => {
  const f = fixture(t);
  const runtime = f.make();
  await runtime.setPilot(true);
  await settle();
  f.world.apps = CALL;
  await f.poll(runtime);
  await runtime.stop();
  await f.poll(runtime);
  assert.equal(runtime.status().capturing, false);
  f.world.apps = [];
  await f.poll(runtime);
  await f.poll(runtime, 25);
  f.world.apps = CALL;
  await f.poll(runtime);
  assert.equal(runtime.status().capturing, true);
});

test('captura que cai no meio da chamada volta sozinha e guarda o que já havia', async (t) => {
  const f = fixture(t);
  const runtime = f.make();
  await runtime.setPilot(true);
  await settle();
  f.world.apps = CALL;
  await f.poll(runtime);
  runtime.session.addTranscript({ id: 'a', sessionId: runtime.session.id, speaker: 'remote', text: 'primeira parte', at: 1000, durationMs: 900 });
  f.capture.emit('exit', 1, '');
  assert.equal(runtime.status().capturing, false);
  await f.poll(runtime);
  assert.equal(runtime.status().capturing, false, 'espera antes de tentar de novo');
  await f.poll(runtime, 6);
  assert.equal(runtime.status().capturing, true);
  assert.equal(runtime.status().archive.length, 1);
});

test('helper que cai durante a preparação não deixa uma captura muda no ar', async (t) => {
  const f = fixture(t);
  let ready;
  f.whisper.ensureRunning = () => new Promise((resolve) => { ready = resolve; });
  const runtime = f.make();
  const starting = runtime.start();
  await settle();
  f.capture.emit('exit', 3, '');
  ready({});
  await assert.rejects(starting);
  assert.equal(runtime.status().capturing, false);
});

test('detector que falha avisa, mantém o automático e se recupera', async (t) => {
  const f = fixture(t);
  const runtime = f.make();
  await runtime.setPilot(true);
  await settle();
  f.world.apps = new Error('detector');
  for (let i = 0; i < 6; i += 1) await f.poll(runtime);
  assert.match(runtime.status().autopilot.message, /clique em Iniciar captura/);
  assert.equal(runtime.status().autopilot.enabled, true);
  f.world.apps = CALL;
  await f.poll(runtime);
  assert.equal(runtime.status().capturing, true);
  assert.equal(runtime.status().autopilot.message, '');
});

test('preferência ilegível abre desligada', (t) => {
  const f = fixture(t);
  writeFileSync(f.file, '{quebrado');
  assert.equal(new Preferences(f.file).autopilot, false);
});

test('fechar o app avisa enquanto houver reunião anterior não salva', () => {
  const state = { sessionId: 'b', transcriptEntries: 0, capturing: false, archive: [{ id: 'a', segments: 3, entries: 3 }] };
  assert.equal(nativeState(state, null, new Map()).entries, 3);
  assert.equal(nativeState(state, null, new Map([['a', 3]])).entries, 0);
  assert.equal(unsavedArchive(state, new Map([['a', 2]])).length, 1, 'salvou antes das últimas falas: ainda falta');
});

/** Whisper que só responde quando o teste manda. */
function slow(f) {
  const waiting = [];
  f.whisper.transcribe = () => new Promise((resolve) => { waiting.push(resolve); });
  return () => { for (const resolve of waiting.splice(0)) resolve('fala'); };
}
const say = (f) => { f.capture.emit('pcm', { source: 'remote', samples: speech(1500) }); f.capture.emit('pcm', { source: 'remote', samples: silence(1500) }); };

for (const [name, end] of [['Parar na mão', (f, runtime) => { void runtime.stop(); }], ['queda do helper', (f) => { f.capture.emit('exit', 1, ''); }]]) {
  test(`${name} fecha o microfone na hora e ainda transcreve o que já foi dito`, async (t) => {
    const f = fixture(t);
    const runtime = f.make();
    await runtime.start();
    const answer = slow(f);
    say(f);
    f.capture.emit('pcm', { source: 'remote', samples: speech(1500) });
    const before = f.capture.stops;
    end(f, runtime);
    assert.equal(f.capture.stops, before + 1);
    assert.equal(runtime.status().finishing, true);
    answer(); await settle(); answer();
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(runtime.status().capturing, false);
    assert.equal(runtime.transcript().transcript.length, 2);
  });
}

/** Reunião que parou com uma fala ainda na fila. */
async function draining(t) {
  const f = fixture(t);
  const runtime = f.make();
  await runtime.start();
  const answer = slow(f);
  say(f);
  const first = runtime.session.id;
  const stopping = runtime.stop();
  return { f, runtime, answer, first, stopping };
}

test('a próxima reunião grava na hora, enquanto a anterior termina, sem misturar falas', async (t) => {
  const { f, runtime, answer, first, stopping } = await draining(t);
  const opened = f.capture.starts;
  const starting = runtime.start();
  assert.equal(f.capture.starts, opened + 1, 'microfone aberto sem esperar a fila');
  assert.equal(runtime.status().nextCapturing, true);
  say(f);
  f.whisper.transcribe = async () => 'fala da segunda';
  answer();
  await stopping;
  await starting;
  await settle();
  assert.notEqual(runtime.session.id, first);
  assert.deepEqual(runtime.transcript().transcript.map((entry) => entry.text), ['fala da segunda']);
  assert.match(runtime.minutes('ata', first).markdown, /Eles:\*\* fala$/m);
  assert.doesNotMatch(runtime.minutes('ata', first).markdown, /segunda/);
});

for (const [name, cancel] of [['parar', (r) => r.stop()], ['descartar', (r) => r.discard()], ['fechar o app', (r) => r.close()]]) {
  test(`${name} com a próxima reunião na espera fecha o microfone e não reabre`, async (t) => {
    const { f, runtime, answer, stopping } = await draining(t);
    const starting = runtime.start();
    const rejected = assert.rejects(starting);
    const opened = f.capture.starts;
    const closed = f.capture.stops;
    void cancel(runtime);
    await rejected;
    assert.ok(f.capture.stops > closed);
    answer();
    await stopping;
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(f.capture.starts, opened);
    assert.equal(runtime.status().capturing, false);
    assert.equal(runtime.status().nextCapturing, false);
  });
}

test('desligar o automático cancela a próxima que ele abriu e mantém a que o usuário abriu', async (t) => {
  for (const manual of [false, true]) {
    const { runtime, answer, stopping } = await draining(t);
    const starting = manual ? runtime.start() : runtime.beginCapture({ auto: true });
    const outcome = starting.then(() => 'abriu', () => 'cancelou');
    await runtime.setPilot(false);
    answer();
    await stopping;
    assert.equal(await outcome, manual ? 'abriu' : 'cancelou');
    assert.equal(runtime.status().capturing, manual);
  }
});

for (const [name, end] of [['parar na mão', (f, r) => { void r.stop(); }], ['queda do helper', (f) => { f.capture.emit('exit', 1, ''); }]]) {
  test(`${name} na reunião que esperava fecha o microfone e guarda o que ela disse`, async (t) => {
    const { f, runtime, answer, first, stopping } = await draining(t);
    const starting = runtime.start();
    say(f);
    const opened = f.capture.starts;
    end(f, runtime);
    assert.equal(runtime.status().nextCapturing, false);
    f.whisper.transcribe = async () => 'fala da segunda';
    answer();
    await stopping;
    await starting;
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(f.capture.starts, opened, 'microfone não reabriu');
    assert.equal(runtime.status().phase, 'review');
    assert.deepEqual(runtime.transcript().transcript.map((entry) => entry.text), ['fala da segunda']);
    assert.equal(runtime.status().archive[0].id, first);
  });
}

test('chamada nova que acaba antes de a anterior terminar fecha o microfone na hora certa', async (t) => {
  const f = fixture(t);
  const runtime = f.make();
  await runtime.setPilot(true);
  await settle();
  f.world.apps = CALL;
  await f.poll(runtime);
  const answer = slow(f);
  say(f);
  f.world.apps = [];
  await f.poll(runtime);
  await f.poll(runtime, 25);
  assert.equal(runtime.status().finishing, true);
  f.world.apps = [{ id: 'com.microsoft.teams2', input: true, output: true }];
  await f.poll(runtime);
  assert.equal(runtime.status().nextCapturing, true);
  say(f);
  const closed = f.capture.stops;
  f.world.apps = [];
  await f.poll(runtime);
  await f.poll(runtime, 25);
  assert.ok(f.capture.stops > closed, 'não espera a fila anterior para fechar');
  assert.equal(runtime.status().nextCapturing, false);
  f.whisper.transcribe = async () => 'fala da segunda';
  answer();
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(runtime.status().capturing, false);
  assert.equal(runtime.transcript().transcript[0].text, 'fala da segunda');
  assert.equal(runtime.status().archive.length, 1);
});

test('encerrar agora com a próxima gravando encerra só a anterior', async (t) => {
  const { f, runtime, first } = await draining(t);
  const starting = runtime.start();
  const closed = f.capture.stops;
  await runtime.stop({ now: true });
  await starting;
  assert.equal(f.capture.stops, closed);
  assert.equal(runtime.status().capturing, true);
  assert.notEqual(runtime.session.id, first);
});

test('encerrar agora desiste da fila', async (t) => {
  const { runtime } = await draining(t);
  await runtime.stop({ now: true });
  assert.equal(runtime.status().capturing, false);
  assert.equal(runtime.status().finishing, false);
});

test('apagar com outra reunião já em curso apaga só a que estava na tela', async (t) => {
  const f = fixture(t);
  const runtime = f.make();
  await runtime.start();
  const old = runtime.session.id;
  runtime.session.addTranscript({ id: 'a', sessionId: old, speaker: 'me', text: 'antiga', at: 1000, durationMs: 900 });
  await runtime.stop();
  await runtime.start();
  runtime.session.addTranscript({ id: 'b', sessionId: runtime.session.id, speaker: 'me', text: 'atual', at: 2000, durationMs: 900 });
  await runtime.discard(old);
  assert.equal(runtime.status().capturing, true);
  assert.equal(runtime.transcript().transcript[0].text, 'atual');
  assert.deepEqual(runtime.status().archive, []);
});

test('religar o Whisper não queima as falas da fila', async (t) => {
  const f = fixture(t);
  let alive = false;
  let restarted;
  f.whisper.transcribe = async () => { if (!alive) throw new Error('fora'); return 'fala'; };
  f.whisper.restart = () => new Promise((resolve) => { restarted = () => { alive = true; resolve({ started: true }); }; });
  const runtime = f.make();
  await runtime.start();
  for (let i = 0; i < 3; i += 1) { say(f); await settle(); }
  for (let i = 0; i < 20; i += 1) say(f);
  await settle();
  restarted();
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(runtime.status().stats.asrErrors, 3);
  assert.equal(runtime.transcript().transcript.length + runtime.status().stats.echoSuppressed, 20);
});

test('fechar o app no meio da chamada não espera a fila e encerra o Whisper', async (t) => {
  const f = fixture(t);
  let stops = 0;
  f.whisper.stop = () => { stops += 1; };
  const runtime = f.make();
  await runtime.setPilot(true);
  await settle();
  f.world.apps = CALL;
  await f.poll(runtime);
  slow(f);
  say(f);
  const at = Date.now();
  await runtime.close();
  assert.ok(Date.now() - at < 500);
  assert.ok(stops > 0);
  assert.deepEqual(JSON.parse(readFileSync(f.file, 'utf8')), { autopilot: true });
});

test('doze falas durante uma carga lenta do Whisper entram todas, em ordem', async (t) => {
  const f = fixture(t);
  let ready;
  f.whisper.ensureRunning = () => new Promise((resolve) => { ready = resolve; });
  const runtime = f.make();
  const starting = runtime.start();
  await settle();
  for (let i = 0; i < 12; i += 1) say(f);
  ready({});
  await starting;
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(runtime.status().stats.droppedSegments, 0);
  assert.equal(runtime.transcript().transcript.length + runtime.status().stats.echoSuppressed, 12);
});

test('transcrição parada tenta religar sozinha, uma vez por minuto', async (t) => {
  const f = fixture(t);
  let restarts = 0;
  f.whisper.transcribe = async () => { throw new Error('caiu'); };
  f.whisper.restart = async () => { restarts += 1; return { started: true }; };
  const runtime = f.make();
  await runtime.start();
  for (let i = 0; i < 8; i += 1) { say(f); await settle(); }
  assert.equal(restarts, 1);
  f.clock.now += 61000;
  for (let i = 0; i < 4; i += 1) { say(f); await settle(); }
  assert.equal(restarts, 2);
});

test('apagar uma reunião anterior tira o texto da memória', async (t) => {
  const f = fixture(t);
  const runtime = f.make();
  await runtime.start();
  const id = runtime.session.id;
  runtime.session.addTranscript({ id: 'a', sessionId: id, speaker: 'me', text: 'segredo', at: 1000, durationMs: 900 });
  await runtime.stop();
  await runtime.start();
  assert.deepEqual(runtime.deleteArchived(id), { archive: [] });
  assert.throws(() => runtime.minutes('ata', id), /não encontrada/);
});

test('chamada que surge enquanto uma reunião já encerrada prepara a transcrição é gravada em seguida', async (t) => {
  const { f, runtime, answer, stopping } = await draining(t);
  await runtime.setPilot(true);
  await settle();
  const second = runtime.start();
  say(f);
  await runtime.stop();
  let ready;
  f.whisper.ensureRunning = () => new Promise((resolve) => { ready = resolve; });
  f.whisper.transcribe = async () => 'fala';
  answer();
  await stopping;
  f.clock.now += 60000;
  f.world.apps = CALL;
  await f.poll(runtime);
  f.whisper.ensureRunning = async () => ({ started: false });
  ready({});
  await second;
  await new Promise((resolve) => setTimeout(resolve, 150));
  await f.poll(runtime, 6);
  assert.equal(runtime.status().capturing, true);
  assert.equal(runtime.status().autopilot.owned, true);
});
