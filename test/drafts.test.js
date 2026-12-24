import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DraftTrack, LiveDrafts, DRAFT_STALE_S } from '../src/drafts.js';
import { FrameDecoder } from '../src/capture.js';
import { SpeechChunker } from '../src/vad.js';
import { config } from '../src/config.js';
import { createRuntime } from '../src/runtime.js';

const runs = (...words) => words.map(([w, s, e]) => [w, s, e]);
/** Espera a condicao sem depender de tempo fixo (a suite inteira roda em paralelo). */
async function until(check, timeoutMs = 2000) {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('condicao nao chegou a tempo');
    await new Promise(resolve => setTimeout(resolve, 2));
  }
}

test('rascunho: volatil troca a hipotese, final fica ate o Whisper cobrir', () => {
  const track = new DraftTrack();
  track.update({ final: false, runs: runs(['Quem', 0.5, 0.8], [' fica', 0.8, 1.1]) });
  assert.equal(track.text(), 'Quem fica');
  track.update({ final: false, runs: runs(['Quem', 0.5, 0.8], [' fica', 0.8, 1.1], [' responsável', 1.1, 1.8]) });
  assert.equal(track.text(), 'Quem fica responsável');
  track.update({ final: true, runs: runs(['Quem', 0.5, 0.8], [' fica', 0.8, 1.1], [' responsável', 1.1, 1.8], ['?', 1.8, 1.9]) });
  track.update({ final: false, runs: runs([' Precisamos', 2.4, 3.0]) });
  assert.equal(track.text(), 'Quem fica responsável? Precisamos');
  assert.equal(track.cut(2.0), true, 'final do Whisper ate 2,0 s');
  assert.equal(track.text(), 'Precisamos');
  assert.equal(track.cut(1.0), false, 'corte nunca anda para tras');
});

test('rascunho: pedaco invalido e ignorado e o texto nunca comeca com pontuacao', () => {
  const track = new DraftTrack();
  assert.equal(track.update({ final: true, runs: [['x', NaN, 1], ['y', 2, 1], 'z'] }), false);
  track.update({ final: false, runs: runs(['.', 1.0, 1.05], [' Depois', 1.1, 1.5], [' ,', 1.5, 1.55], [' eu', 1.6, 1.8]) });
  assert.equal(track.text(), 'Depois, eu');
});

test('rascunho ao vivo: so canal com reconhecedor; trecho do Whisper limpa o que cobriu', () => {
  const drafts = new LiveDrafts();
  assert.equal(drafts.update('remote', { runs: runs(['oi', 0, 1]) }), null, 'sem ready nao ha rascunho nativo');
  drafts.ready('remote');
  assert.equal(drafts.has('remote'), true);
  assert.equal(drafts.has('me'), false);
  assert.equal(drafts.update('remote', { runs: runs(['bom', 1, 1.3], [' dia', 1.3, 1.6], [' pessoal', 2.2, 2.6]) }), 'bom dia pessoal');
  assert.equal(drafts.update('remote', { runs: runs(['bom', 1, 1.3], [' dia', 1.3, 1.6], [' pessoal', 2.2, 2.6]) }), null, 'texto igual nao reenvia');
  const segment = { startSample: 0.8 * 16000, endSample: 1.9 * 16000 };
  drafts.begin('remote', segment);
  assert.equal(drafts.covered('remote', segment), 'pessoal');
  assert.deepEqual(drafts.pending.remote, []);
});

test('rascunho ao vivo: ruido que nao virou trecho expira; trecho esperando o Whisper segura', () => {
  const drafts = new LiveDrafts();
  drafts.ready('me');
  drafts.update('me', { runs: runs(['tec', 1, 1.2], [' la', 5, 5.3]) });
  drafts.begin('me', { startSample: 4.8 * 16000 });
  assert.equal(drafts.expire('me', 1.2 + DRAFT_STALE_S + 10), 'la', 'o trecho de 4,8 s ainda espera o final');
  drafts.covered('me', { startSample: 4.8 * 16000, endSample: 5.5 * 16000 });
  assert.equal(drafts.shown.me, '');
  drafts.detach();
  assert.equal(drafts.has('me'), false);
});

test('framing: rascunho (MTLT) chega junto do PCM e o PCM leva a posicao absoluta', () => {
  const pcm = (source, count) => {
    const header = Buffer.alloc(9); Buffer.from('MTLY').copy(header); header.writeUInt8(source, 4); header.writeUInt32LE(count * 2, 5);
    return Buffer.concat([header, Buffer.alloc(count * 2)]);
  };
  const text = (source, value) => {
    const body = Buffer.from(JSON.stringify(value)); const header = Buffer.alloc(9);
    Buffer.from('MTLT').copy(header); header.writeUInt8(source, 4); header.writeUInt32LE(body.length, 5);
    return Buffer.concat([header, body]);
  };
  const stream = Buffer.concat([pcm(0, 160), text(0, { ready: true }), pcm(0, 320), pcm(1, 100), text(1, { final: false, runs: [['oi', 0, 0.2]] }), Buffer.from('lixo'), text(0, { final: true, runs: [] })]);
  const decoder = new FrameDecoder();
  const frames = [];
  for (let i = 0; i < stream.length; i += 7) frames.push(...decoder.push(stream.subarray(i, i + 7)));
  assert.deepEqual(frames.map(f => f.draft ? `${f.source}:draft` : `${f.source}:${f.offset}+${f.samples.length}`),
    ['remote:0+160', 'remote:draft', 'remote:160+320', 'me:0+100', 'me:draft', 'remote:draft']);
  assert.deepEqual(frames[4].draft, { final: false, runs: [['oi', 0, 0.2]] });
});

test('framing: texto corrompido ou grande demais nao derruba o fluxo', () => {
  const body = Buffer.from('{nao json');
  const header = Buffer.alloc(9); Buffer.from('MTLT').copy(header); header.writeUInt32LE(body.length, 5);
  const huge = Buffer.alloc(9); Buffer.from('MTLT').copy(huge); huge.writeUInt32LE(70000, 5);
  const ok = Buffer.alloc(9 + 4); Buffer.from('MTLY').copy(ok); ok.writeUInt32LE(4, 5);
  const frames = new FrameDecoder().push(Buffer.concat([header, body, huge, ok]));
  assert.deepEqual(frames.map(f => f.samples?.length), [2]);
});

test('corte de fala: trecho traz amostra absoluta de inicio e fim (alinha com o rascunho)', () => {
  const segments = [];
  const chunker = new SpeechChunker({ ...config.vad, minVoicedMs: 0 }, segment => segments.push(segment));
  const tone = n => Int16Array.from({ length: n }, (_, i) => Math.round(Math.sin(i / 3) * 8000));
  chunker.push(new Int16Array(16000), 48000); // 1 s de silencio comecando em 3 s de captura
  chunker.push(tone(16000));
  chunker.push(new Int16Array(16000));
  assert.equal(segments.length, 1);
  const { startSample, endSample, samples } = segments[0];
  assert.equal(endSample - startSample, samples.length);
  assert.ok(Math.abs(startSample / 16000 - (4 - config.vad.preRollMs / 1000)) < 0.03, `inicio ${startSample / 16000}`);
  assert.equal(chunker.position, 48000 + 48000 - (48000 % 320));
});

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-drafts-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'facts.md'), '# Fixture\nTexto.');
  const capture = new EventEmitter();
  Object.assign(capture, { start() {}, stop() {} });
  const calls = [];
  let release;
  const whisper = { async ensureRunning() { return { started: false }; }, stop() {},
    transcribe(samples) { calls.push(samples.length); return new Promise(resolve => { release = resolve; }); } };
  const runtime = createRuntime({ ...config, partials: { intervalMs: 0, minSpeechMs: 1 },
    knowledge: { ...config.knowledge, paths: [dir] }, copilot: { ...config.copilot, provider: 'ollama', model: 'llama3.1:8b' } }, { capture, whisper });
  t.after(() => runtime.close());
  const events = [];
  runtime.on('event', (event, data) => events.push({ event, data }));
  return { runtime, capture, calls, events, release: text => release(text) };
}

test('runtime: com rascunho nativo o parcial do Whisper fica de fora e o final limpa o rascunho', async (t) => {
  const f = fixture(t);
  await f.runtime.start();
  f.capture.emit('draft', { source: 'remote', draft: { ready: true } });
  f.capture.emit('draft', { source: 'remote', draft: { final: false, runs: [['Bom', 0.4, 0.7], [' dia', 0.7, 1.0]] } });
  const partials = () => f.events.filter(e => e.event === 'partial').map(e => e.data.text);
  assert.deepEqual(partials(), ['Bom dia']);
  assert.equal(f.events.at(-1).data.native, true);

  // Fala real pelo PCM: o parcial do Whisper nao roda para o canal com rascunho nativo.
  const tone = Int16Array.from({ length: 16000 }, (_, i) => Math.round(Math.sin(i / 3) * 8000));
  f.capture.emit('pcm', { source: 'remote', samples: tone, offset: 0 });
  await f.runtime.pollPartials();
  assert.equal(f.calls.length, 0, 'whisper-server livre para o final');

  f.capture.emit('pcm', { source: 'remote', samples: new Int16Array(16000), offset: 16000 });
  assert.equal(f.calls.length, 1, 'o trecho fechado foi para o Whisper');
  assert.deepEqual(partials(), ['Bom dia'], 'o rascunho segue na tela enquanto o final nao chega');
  f.release('Bom dia.');
  await until(() => partials().length === 2);
  assert.equal(f.events.filter(e => e.event === 'transcript').length, 1);
  assert.deepEqual(partials(), ['Bom dia', ''], 'final saiu e o rascunho coberto sumiu depois dele');
  const order = f.events.map(e => e.event).filter(e => e === 'transcript' || e === 'partial');
  assert.deepEqual(order.slice(-2), ['transcript', 'partial']);
});

test('runtime: rascunho do microfone que repete a chamada (eco) nao aparece', async (t) => {
  const f = fixture(t);
  await f.runtime.start();
  f.capture.emit('draft', { source: 'remote', draft: { ready: true } });
  f.capture.emit('draft', { source: 'me', draft: { ready: true } });
  f.capture.emit('draft', { source: 'remote', draft: { final: false, runs: [['quanto custa manter esse processo', 0, 2]] } });
  f.capture.emit('draft', { source: 'me', draft: { final: false, runs: [['quanto custa manter esse processo', 0.1, 2.1]] } });
  const mine = f.events.filter(e => e.event === 'partial' && e.data.speaker === 'me').map(e => e.data.text);
  assert.deepEqual(mine, ['']);
});

test('runtime: idioma do rascunho segue o do Whisper e pode ser desligado', (t) => {
  const f = fixture(t);
  f.runtime.config = { ...f.runtime.config, asr: { ...f.runtime.config.asr, language: 'pt' } };
  assert.equal(f.runtime.draftLocale(), 'pt-BR');
  f.runtime.config = { ...f.runtime.config, asr: { ...f.runtime.config.asr, language: 'en' } };
  assert.equal(f.runtime.draftLocale(), 'en-US');
  f.runtime.config = { ...f.runtime.config, capture: { ...f.runtime.config.capture, nativeDrafts: false } };
  assert.equal(f.runtime.draftLocale(), null);
});

test('rascunho: trecho de outro helper (reuniao anterior) nao corta o rascunho do helper novo', () => {
  const drafts = new LiveDrafts();
  drafts.ready('remote');
  // Final atrasado da reuniao anterior: amostra 1800 s, nunca comecou neste helper.
  assert.equal(drafts.covered('remote', { startSample: 1790 * 16000, endSample: 1800 * 16000 }), null);
  assert.equal(drafts.update('remote', { runs: [['oi', 0.5, 0.8]] }), 'oi');
});

test('rascunho: reuniao nova no mesmo helper esconde o que cada canal ja ouviu', () => {
  const drafts = new LiveDrafts();
  drafts.ready('remote'); drafts.ready('me');
  drafts.reset({ remote: 30, me: 12 });
  assert.equal(drafts.update('remote', { runs: [['antes', 20, 21], [' depois', 31, 32]] }), 'depois');
  assert.equal(drafts.update('me', { runs: [['eu', 13, 14]] }), 'eu');
});

test('runtime: helper novo sem rascunho volta ao parcial do Whisper (nao fica sem texto ao vivo)', async (t) => {
  const f = fixture(t);
  await f.runtime.start();
  f.capture.emit('draft', { source: 'remote', draft: { ready: true } });
  assert.equal(f.runtime.drafts.has('remote'), true);
  f.capture.emit('start');
  assert.equal(f.runtime.drafts.has('remote'), false);
});
