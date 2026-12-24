import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';

const MAGIC = Buffer.from([0x4d, 0x54, 0x4c, 0x59]); // "MTLY": PCM int16
const TEXT_MAGIC = Buffer.from([0x4d, 0x54, 0x4c, 0x54]); // "MTLT": rascunho do reconhecedor nativo (JSON utf-8)
const PREFIX = MAGIC.subarray(0, 3);
const HEADER_BYTES = 9; // magic(4) + source(1) + length(4)
const MAX_FRAME_BYTES = 1048576;
const MAX_TEXT_BYTES = 65536;
export const SOURCE_NAMES = { 0: 'remote', 1: 'me' };

/** Rascunho do helper: { ready } anuncia o reconhecedor ligado; { final, runs } traz texto com tempo. */
function parseDraft(payload) {
  try {
    const value = JSON.parse(payload.toString('utf8'));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch { /* frame corrompido: descarta */ }
  return null;
}

/**
 * Decodifica o framing binario do helper Swift.
 *
 * Separado do processo porque o stdout chega picotado em fronteiras
 * arbitrarias: o decodificador precisa remontar frames entre chunks e
 * ressincronizar se algo corromper o fluxo.
 */
export class FrameDecoder {
  constructor() {
    this.buffer = Buffer.alloc(0);
    // Amostras ja entregues por canal desde o inicio da captura: o tempo do rascunho conta nesta escala.
    this.positions = { remote: 0, me: 0 };
  }

  /**
   * @param {Buffer} chunk
   * @returns {Array<{source: string, samples: Int16Array, offset: number} | {source: string, draft: object}>}
   */
  push(chunk) {
    if (this.buffer.length + chunk.length > MAX_FRAME_BYTES * 2) {
      this.buffer = Buffer.alloc(0);
      return [];
    }
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
    const frames = [];
    while (this.buffer.length >= HEADER_BYTES) {
      const step = this.#next();
      if (step === 'wait') break;
      if (step) frames.push(step);
    }
    return frames;
  }

  /** Um passo do decodificador: frame pronto, null (descartou/ressincronizou) ou 'wait' (falta byte). */
  #next() {
    const head = this.buffer.subarray(0, 4);
    const text = head.equals(TEXT_MAGIC);
    if (!text && !head.equals(MAGIC)) return this.#resync();
    const source = this.buffer.readUInt8(4);
    const byteLength = this.buffer.readUInt32LE(5);
    const invalid = text ? byteLength > MAX_TEXT_BYTES : (byteLength > MAX_FRAME_BYTES || byteLength % 2 !== 0);
    if (invalid || !Object.hasOwn(SOURCE_NAMES, source)) {
      this.buffer = this.buffer.subarray(1);
      return null;
    }
    if (this.buffer.length < HEADER_BYTES + byteLength) return 'wait';
    const payload = this.buffer.subarray(HEADER_BYTES, HEADER_BYTES + byteLength);
    this.buffer = this.buffer.subarray(HEADER_BYTES + byteLength);
    const name = SOURCE_NAMES[source];
    if (text) {
      const draft = parseDraft(payload);
      return draft ? { source: name, draft } : null;
    }
    const samples = readSamples(payload);
    const frame = { source: name, samples, offset: this.positions[name] };
    this.positions[name] += samples.length;
    return frame;
  }

  #resync() {
    const next = this.buffer.indexOf(PREFIX, 1);
    if (next === -1) {
      // Guarda os ultimos 3 bytes: o magic pode estar partido no chunk.
      this.buffer = this.buffer.subarray(Math.max(0, this.buffer.length - 3));
      return 'wait';
    }
    this.buffer = this.buffer.subarray(next);
    return null;
  }
}

/**
 * Copia amostra a amostra: subarray de Buffer nao garante offset par,
 * entao um new Int16Array sobre o mesmo ArrayBuffer pode desalinhar.
 */
function readSamples(payload) {
  const samples = new Int16Array(payload.length / 2);
  for (let index = 0; index < samples.length; index += 1) samples[index] = payload.readInt16LE(index * 2);
  return samples;
}

/**
 * Executa o helper Swift e emite blocos de PCM rotulados por origem.
 * Eventos: 'pcm' ({ source, samples }), 'log' (string), 'exit' (code, ultima linha do stderr), 'error'.
 */
export class AudioCapture extends EventEmitter {
  constructor(config, { spawnProcess = spawn, fileExists = existsSync } = {}) {
    super();
    this.config = config;
    this.child = null;
    this.lastLog = '';
    this.decoder = new FrameDecoder();
    this.spawnProcess = spawnProcess;
    this.fileExists = fileExists;
  }

  start() {
    if (this.child) return;
    if (!this.fileExists(this.config.binary)) {
      throw Object.assign(new Error(`helper de captura ausente: ${this.config.binary} (rode "make build")`), { code: 'capture_missing' });
    }
    const args = [];
    if (!this.config.system) args.push('--no-system');
    if (!this.config.mic) args.push('--no-mic');
    // Rascunho nativo (macOS 26+): o helper ignora sozinho quando o sistema ou o idioma nao suportam.
    const locale = typeof this.config.draftLocale === 'function' ? this.config.draftLocale() : this.config.draftLocale;
    if (locale && /^[a-z]{2}(-[A-Z]{2})?$/.test(locale)) args.push('--drafts', locale);

    this.decoder = new FrameDecoder();
    this.lastLog = '';
    const child = this.spawnProcess(this.config.binary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    this.child = child;
    // Helper novo: amostras e rascunho recomecam do zero (quem ouvia o anterior precisa saber).
    this.emit('start');
    child.stdout.on('data', (chunk) => {
      if (this.child !== child) return;
      for (const frame of this.decoder.push(chunk)) this.emit(frame.draft ? 'draft' : 'pcm', frame);
    });
    child.stderr.on('data', (chunk) => {
      if (this.child !== child) return;
      const text = chunk.toString().trim();
      this.lastLog = text.split('\n').filter(Boolean).at(-1) ?? this.lastLog;
      this.emit('log', text);
    });
    child.on('error', (error) => { if (this.child === child) this.emit('error', error); });
    child.on('exit', (code) => {
      if (this.child !== child) return;
      this.child = null;
      this.emit('exit', code, this.lastLog);
    });
  }

  stop() {
    if (!this.child) return;
    this.child.kill('SIGTERM');
    this.child = null;
  }

  /** Amostras entregues por canal desde o inicio deste helper. */
  get positions() {
    return { ...this.decoder.positions };
  }

  get running() {
    return this.child !== null;
  }
}
