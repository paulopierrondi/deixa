/**
 * Backend para qualquer endpoint que fale o protocolo chat/completions da
 * OpenAI: OpenAI, DeepSeek, z.ai e Ollama local nos destinos aprovados.
 *
 * Ollama importa aqui: numa reuniao confidencial nada precisa sair da maquina,
 * ja que a transcricao tambem e local.
 */
import { EgressPolicy, networkSignal, boundedResponse } from '../policy.js';

export const OLLAMA_UNREACHABLE_CODE = 'ollama_unreachable';
export const OLLAMA_MODEL_MISSING_CODE = 'ollama_model_missing';

export function sanitizeOllamaModel(raw, fallback = 'gemma4:12b-it-qat') {
  const cleaned = String(raw ?? '').trim().replace(/[^A-Za-z0-9._:/-]/g, '').slice(0, 80);
  return cleaned || fallback;
}

export function isOllamaProviderError(error) {
  return error?.code === OLLAMA_UNREACHABLE_CODE || error?.code === OLLAMA_MODEL_MISSING_CODE;
}

function createOllamaError(code, message, model) {
  const err = new Error(message);
  err.code = code;
  if (model) err.model = model;
  return err;
}

function isConnRefused(error) {
  if (!error || error?.name === 'AbortError' || error?.name === 'TimeoutError') return false;
  const nodes = [
    error,
    error.cause,
    ...(Array.isArray(error.cause?.errors) ? error.cause.errors : []),
    ...(Array.isArray(error.errors) ? error.errors : []),
  ].filter(Boolean);
  return nodes.some(node => node.code === 'ECONNREFUSED' || node.errno === 'ECONNREFUSED' || /\bECONNREFUSED\b/.test(String(node.message ?? '')));
}

async function readErrorBody(response) {
  try {
    return (await response.text()).slice(0, 2048);
  } catch {
    return '';
  }
}

function isOllamaModelMissingBody(raw) {
  const text = String(raw ?? '').trim();
  if (!text || /\b(?:page|route|endpoint)\s+not\s+found\b/i.test(text)) return false;
  return /model[_\s-]*not[_\s-]*found|\bmodel\b[\s\S]{0,120}\bnot\s+found\b|\bnot\s+found\b[\s\S]{0,120}\bmodel\b|\btry\s+pulling\b/i.test(text);
}

export class OpenAICompatibleProvider {
  constructor(config, { policy = new EgressPolicy(), fetchImpl = fetch } = {}) {
    this.config = config;
    this.policy = policy;
    this.fetchImpl = fetchImpl;
  }

  get label() {
    return `${this.config.provider}:${this.config.model}`;
  }

  /**
   * @param {{system: string, user: string}} prompt
   * @param {(delta: string) => void} onDelta
   * @param {AbortSignal} [signal]
   * @param {{maxTokens?: number, temperature?: number, ollamaOptions?: {num_ctx?: number, num_thread?: number}}} [options]
   */
  async stream(prompt, onDelta, signal, options = {}) {
    const response = await this.request({
      method: 'POST',
      headers: this.#headers(),
      body: JSON.stringify(this.#body(prompt, options)),
      signal,
    });

    await this.#assertOk(response);
    return consumeChatStream(response.body, onDelta);
  }

  /**
   * Chamada sem streaming, usada pelas analises estruturadas.
   * @param {{system: string, user: string}} prompt
   * @param {{json?: boolean, maxTokens?: number, signal?: AbortSignal, timeoutMs?: number, temperature?: number, seed?: number}} [options]
   */
  async complete(prompt, options = {}) {
    const body = this.#body(prompt, options);
    delete body.stream;
    delete body.stream_options;
    body[this.config.tokenParam] = this.#tokenBudget(options.maxTokens);
    if (options.json) body.response_format = { type: 'json_object' };
    if (Number.isFinite(options.temperature)) body.temperature = options.temperature;
    if (Number.isFinite(options.seed)) body.seed = options.seed;

    const response = await this.request({
      method: 'POST',
      headers: this.#headers(),
      body: JSON.stringify(body),
      signal: options.signal,
      timeoutMs: options.timeoutMs,
    });
    await this.#assertOk(response);
    const payload = await response.json();
    return {
      text: payload.choices?.[0]?.message?.content ?? '',
      usage: readUsage(payload.usage ?? {}),
      finishReason: payload.choices?.[0]?.finish_reason ?? null,
    };
  }

  async request({ timeoutMs, ...options }) {
    const url = this.policy.assert('llm', `${this.config.baseUrl.replace(/\/$/, '')}/chat/completions`);
    if (url.protocol === 'http:' && this.config.apiKeyEnv) throw new Error('Credenciais remotas não podem ir para serviço local.');
    let rawResponse;
    try {
      rawResponse = await this.fetchImpl(url, { ...options, redirect: 'error', signal: networkSignal(options.signal, timeoutMs) });
    } catch (error) {
      if (this.config.provider === 'ollama' && isConnRefused(error)) {
        const model = sanitizeOllamaModel(this.config.model);
        throw createOllamaError(
          OLLAMA_UNREACHABLE_CODE,
          'Ollama local inacessível — abra o Ollama ou rode ollama serve no Terminal. Transcrição Whisper e OCR locais seguem ativos.',
          model,
        );
      }
      throw error;
    }
    return boundedResponse(rawResponse);
  }

  async #assertOk(response) {
    if (response.ok) return;
    if (this.config.provider === 'ollama' && response.status === 404) {
      const detail = await readErrorBody(response);
      if (isOllamaModelMissingBody(detail)) {
        const model = sanitizeOllamaModel(this.config.model);
        throw createOllamaError(
          OLLAMA_MODEL_MISSING_CODE,
          `Modelo local ${model} não encontrado — no Terminal, rode: ollama pull ${model}. Transcrição Whisper e OCR locais seguem ativos.`,
          model,
        );
      }
      throw new Error('Provedor respondeu 404.');
    }
    await response.body?.cancel?.();
    throw new Error(`Provedor respondeu ${response.status}.`);
  }

  #body(prompt, options = {}) {
    const userContent = prompt.images?.length
      ? [
        { type: 'text', text: prompt.user },
        ...prompt.images.map(image => ({ type: 'image_url', image_url: { url: image.dataUrl } })),
      ]
      : prompt.user;
    const body = {
      model: this.config.model,
      stream: true,
      stream_options: { include_usage: true },
      messages: [
        { role: 'system', content: prompt.system },
        { role: 'user', content: userContent },
      ],
    };
    body[this.config.tokenParam] = this.#tokenBudget(options?.maxTokens);
    if (Number.isFinite(options?.temperature)) body.temperature = options.temperature;
    if (this.config.reasoningEffort) body.reasoning_effort = this.config.reasoningEffort;
    const ollamaOpts = this.#ollamaOptions(options?.ollamaOptions);
    if (ollamaOpts) body.options = ollamaOpts;
    return body;
  }

  /** Opcoes de sizing por tarefa enviadas SOMENTE ao Ollama local (nunca a provedores remotos). */
  #ollamaOptions(raw) {
    if (this.config.provider !== 'ollama' || !raw || typeof raw !== 'object') return null;
    const out = {};
    if (Number.isSafeInteger(raw.num_ctx) && raw.num_ctx >= 512 && raw.num_ctx <= 32768) out.num_ctx = raw.num_ctx;
    if (Number.isSafeInteger(raw.num_thread) && raw.num_thread >= 1 && raw.num_thread <= 64) out.num_thread = raw.num_thread;
    return Object.keys(out).length ? out : null;
  }

  /** Modelos de raciocinio gastam parte do teto pensando; some a folga. */
  #tokenBudget(requested) {
    return (requested ?? this.config.maxTokens) + (this.config.reasoningHeadroom ?? 0);
  }

  #headers() {
    const headers = { 'content-type': 'application/json' };
    const key = this.config.apiKeyEnv ? process.env[this.config.apiKeyEnv] : null;
    if (key) headers.authorization = `Bearer ${key}`;
    return headers;
  }
}

/** Acumula os deltas de texto e o uso reportado no fim do stream. */
export async function consumeChatStream(body, onDelta) {
  let text = '';
  let usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

  for await (const event of parseSSE(body)) {
    if (event === '[DONE]') break;
    const payload = safeParse(event);
    if (!payload) continue;

    const delta = payload.choices?.[0]?.delta?.content;
    if (delta) {
      text += delta;
      onDelta(delta);
    }
    if (payload.usage) usage = readUsage(payload.usage);
  }
  return { text, usage };
}

function readUsage(raw) {
  const cacheRead = raw.prompt_tokens_details?.cached_tokens ?? raw.prompt_cache_hit_tokens ?? 0;
  return {
    input: raw.prompt_tokens ?? 0,
    output: raw.completion_tokens ?? 0,
    cacheRead,
    cacheMiss: raw.prompt_cache_miss_tokens ?? Math.max(0, (raw.prompt_tokens ?? 0) - cacheRead),
    cacheWrite: 0,
  };
}

function safeParse(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Decodifica um corpo SSE em eventos `data:`, remontando linhas partidas. */
export async function* parseSSE(stream) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let buffer = '';
  for await (const chunk of stream) {
    buffer += decoder.decode(chunk, { stream: true });
    if (buffer.length > 65536) throw new Error('Evento do serviço excedeu o limite.');
    let index;
    while ((index = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line.startsWith('data:')) yield line.slice(5).trim();
    }
  }
  const tail = buffer.trim();
  if (tail.startsWith('data:')) yield tail.slice(5).trim();
}

