import assert from 'node:assert/strict';
import test from 'node:test';

import { SpeechChunker, rms } from '../src/vad.js';

const options = {
  sampleRate: 16_000,
  frameMs: 20,
  silenceMs: 200,
  minSpeechMs: 100,
  maxSegmentMs: 1000,
  preRollMs: 40,
  noiseFloorMultiplier: 3,
  absoluteFloor: 0.006,
};

function tone(durationMs, amplitude = 8000, sampleRate = 16_000) {
  const count = Math.round((durationMs / 1000) * sampleRate);
  const samples = new Int16Array(count);
  for (let index = 0; index < count; index += 1) {
    samples[index] = Math.round(amplitude * Math.sin((2 * Math.PI * 220 * index) / sampleRate));
  }
  return samples;
}

function silence(durationMs, sampleRate = 16_000) {
  return new Int16Array(Math.round((durationMs / 1000) * sampleRate));
}

test('rms distingue silencio de fala', () => {
  assert.ok(rms(silence(20)) < 0.001);
  assert.ok(rms(tone(20)) > 0.1);
});

test('silencio puro nao gera segmento', () => {
  const segments = [];
  const chunker = new SpeechChunker(options, (segment) => segments.push(segment));
  for (let index = 0; index < 50; index += 1) chunker.push(silence(20));
  chunker.flush();
  assert.equal(segments.length, 0);
});

test('uma rajada de fala vira um segmento com a duracao aproximada', () => {
  const segments = [];
  const chunker = new SpeechChunker(options, (segment) => segments.push(segment));
  chunker.push(silence(200));
  chunker.push(tone(400));
  chunker.push(silence(400));
  chunker.flush();

  assert.equal(segments.length, 1);
  // Inclui pre-roll e a cauda de silencio ate o corte.
  assert.ok(segments[0].durationMs >= 400, `duracao ${segments[0].durationMs}`);
  assert.ok(segments[0].durationMs <= 700, `duracao ${segments[0].durationMs}`);
});

test('duas rajadas separadas por silencio viram dois segmentos', () => {
  const segments = [];
  const chunker = new SpeechChunker(options, (segment) => segments.push(segment));
  chunker.push(tone(300));
  chunker.push(silence(400));
  chunker.push(tone(300));
  chunker.push(silence(400));
  chunker.flush();
  assert.equal(segments.length, 2);
});

test('fala continua e cortada no teto de duracao', () => {
  const segments = [];
  const chunker = new SpeechChunker(options, (segment) => segments.push(segment));
  chunker.push(tone(3000));
  chunker.flush();
  assert.ok(segments.length >= 2, `esperava multiplos cortes, veio ${segments.length}`);
  for (const segment of segments) {
    assert.ok(segment.durationMs <= options.maxSegmentMs + 60, `segmento longo demais: ${segment.durationMs}`);
  }
});

test('rajada curta demais e descartada', () => {
  const segments = [];
  const chunker = new SpeechChunker(options, (segment) => segments.push(segment));
  chunker.push(silence(100));
  chunker.push(tone(40));
  chunker.push(silence(400));
  chunker.flush();
  assert.equal(segments.length, 0);
});

test('corte suave: depois do limite suave uma pausa curta fecha o trecho', () => {
  const opts = { sampleRate: 16_000, frameMs: 20, silenceMs: 700, minSpeechMs: 100, maxSegmentMs: 15_000,
    softSegmentMs: 4000, softSilenceMs: 200, preRollMs: 0, noiseFloorMultiplier: 3, absoluteFloor: 0.006 };
  const tone = ms => Int16Array.from({ length: (16_000 * ms) / 1000 }, (_, i) => (i % 2 ? 8000 : -8000));
  const quiet = ms => new Int16Array((16_000 * ms) / 1000);
  const segments = [];
  const chunker = new SpeechChunker(opts, segment => segments.push(segment));
  chunker.push(tone(2000)); chunker.push(quiet(300)); // pausa curta antes do limite: continua
  assert.equal(segments.length, 0);
  chunker.push(tone(2500)); chunker.push(quiet(300)); // pausa curta depois do limite: corta
  assert.equal(segments.length, 1);
  assert.ok(segments[0].durationMs >= 4800 && segments[0].durationMs <= 5200);
});

// 0.4.3: corte na pausa, voz baixa e filtro de ruido.
import { config } from '../src/config.js';
import { voicedMs } from '../src/voice.js';

/** Vogal sintetica: fundamental + harmonicos, como a voz. */
function vowel(ms, { pitch = 120, amplitude = 8000 } = {}) {
  return Int16Array.from({ length: ms * 16 }, (_, i) => amplitude / 3 * [1, 2, 3].reduce((sum, h) => sum + Math.sin((2 * Math.PI * pitch * h * i) / 16_000) / h, 0));
}
/** Ruido deterministico; `burst` imita tecla. */
function noise(ms, amplitude, burst = 0) {
  let seed = 7;
  return Int16Array.from({ length: ms * 16 }, (_, i) => {
    seed = (seed * 16_807) % 2_147_483_647;
    const decay = burst ? Math.exp(-(i % (burst * 16)) / 140) : 1;
    return amplitude * decay * ((seed / 2_147_483_647) * 2 - 1);
  });
}
function cut(parts, overrides = {}) {
  const segments = [];
  const chunker = new SpeechChunker({ ...config.vad, ...overrides }, segment => segments.push(segment));
  for (const part of parts) for (let i = 0; i < part.length; i += 1600) chunker.push(part.subarray(i, i + 1600));
  chunker.flush();
  return segments;
}

test('0.4.3: voz grave e aguda contam como voz; ruido, tecla e silencio nao', () => {
  for (const pitch of [75, 120, 220, 330]) assert.ok(voicedMs(vowel(400, { pitch })) >= 200, `${pitch} Hz`);
  assert.equal(voicedMs(silence(500)), 0);
  assert.ok(voicedMs(noise(2000, 6000)) < 100);
  for (const gap of [80, 130, 180, 230]) for (const amplitude of [600, 3000, 12000]) assert.ok(voicedMs(noise(2000, amplitude, gap)) < config.vad.minVoicedMs, `tecla a cada ${gap} ms, ${amplitude}`);
  assert.equal(voicedMs(vowel(5000), 100), 100, 'para de contar quando ja basta');
});

test('0.4.3: fala corrida fecha na pausa curta depois de 6 s, nunca no meio da palavra aos 6 s', () => {
  const segments = cut([silence(500), vowel(5000), silence(300), vowel(3500), silence(300), vowel(3000), silence(1000)]);
  assert.equal(segments.length, 2);
  assert.ok(segments[0].durationMs > 8500 && segments[0].durationMs < 9600, String(segments[0].durationMs));
});

test('0.4.3: voz muito baixa e palavra curta chegam ao ASR; tecla e respiracao nao', () => {
  assert.equal(cut([silence(500), vowel(1500, { amplitude: 260 }), silence(1000)]).length, 1);
  assert.equal(cut([silence(500), vowel(180), silence(1000)]).length, 1);
  assert.equal(cut([silence(500), noise(1500, 9000, 180), silence(1000)]).length, 0);
  assert.equal(cut([silence(500), noise(1000, 700), silence(1000)]).length, 0);
  assert.equal(cut([silence(500), noise(1000, 700), silence(1000)], { minVoicedMs: 0 }).length, 1, 'sem o filtro o ruido passaria');
});

test('0.4.3: texto parcial tambem ignora ruido', () => {
  const chunker = new SpeechChunker(config.vad, () => {});
  chunker.push(silence(500));
  chunker.push(noise(1500, 9000, 180));
  assert.equal(chunker.snapshot(1000), null);
});
