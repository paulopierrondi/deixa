import assert from 'node:assert/strict';
import test from 'node:test';
import { laneEnvironment } from '../src/llm-lane.js';
import { createProvider } from '../src/providers/index.js';

// AGE-5667: pedidos longos, reprodutiveis e so na pista local (resumo da reuniao encerrada).

const PROMPT = { system: 's', user: 'u' };

function recorder(choice = { message: { content: 'ok' } }) {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url: String(url), init, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ choices: [choice], usage: {} }), { status: 200 });
  };
  return { seen, fetchImpl };
}

const ollama = (options) => createProvider({ provider: 'ollama', model: 'llama3.1:8b', maxTokens: 10 }, options);

test('temperature e seed so vao no corpo quando informados', async () => {
  const { seen, fetchImpl } = recorder();
  const provider = ollama({ fetchImpl });
  await provider.complete(PROMPT, { temperature: 0, seed: 7 });
  await provider.complete(PROMPT);
  await provider.complete(PROMPT, { temperature: null, seed: NaN });
  assert.equal(seen[0].body.temperature, 0);
  assert.equal(seen[0].body.seed, 7);
  assert.equal(seen[0].body.reasoning_effort, 'none');
  for (const { body } of seen.slice(1)) {
    assert.equal('temperature' in body, false);
    assert.equal('seed' in body, false);
  }
});

test('timeoutMs limita o pedido e nao e repassado ao fetch', async (t) => {
  let sent;
  // O timer de AbortSignal.timeout nao segura o processo; este segura enquanto o pedido esta pendurado.
  const alive = setInterval(() => {}, 1000);
  t.after(() => clearInterval(alive));
  const fetchImpl = (_url, init) => new Promise((_resolve, reject) => {
    sent = init;
    init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
  });
  const started = Date.now();
  await assert.rejects(ollama({ fetchImpl }).complete(PROMPT, { timeoutMs: 30 }), { name: 'TimeoutError' });
  assert.ok(Date.now() - started < 500);
  assert.equal('timeoutMs' in sent, false);
});

test('finishReason reporta o motivo do fim, ou null', async () => {
  const cut = recorder({ message: { content: 'ok' }, finish_reason: 'length' });
  assert.equal((await ollama({ fetchImpl: cut.fetchImpl }).complete(PROMPT)).finishReason, 'length');
  const silent = recorder();
  assert.equal((await ollama({ fetchImpl: silent.fetchImpl }).complete(PROMPT)).finishReason, null);
});

test('laneOnly sem pista no ar falha sem tocar o Ollama compartilhado', async () => {
  const { seen, fetchImpl } = recorder();
  for (const lane of [{ baseUrl: null }, null]) {
    const provider = ollama({ fetchImpl, lane, laneOnly: true });
    await assert.rejects(provider.complete(PROMPT), { code: 'lane_unavailable' });
    await assert.rejects(provider.stream(PROMPT, () => {}), { code: 'lane_unavailable' });
  }
  assert.equal(seen.length, 0);
});

test('laneOnly com a pista no ar fala so com ela', async () => {
  const { seen, fetchImpl } = recorder();
  await ollama({ fetchImpl, lane: { baseUrl: 'http://127.0.0.1:11435/v1' }, laneOnly: true }).complete(PROMPT);
  assert.match(seen[0].url, /127\.0\.0\.1:11435\/v1\/chat\/completions$/);
});

test('laneOnly so existe para o Ollama local', () => {
  assert.throws(() => createProvider({ provider: 'openai', model: 'x' }, { laneOnly: true }), /Provedor não permitido/);
});

test('ambiente da pista desliga a nuvem do Ollama', () => {
  assert.equal(laneEnvironment({}, {}).OLLAMA_NO_CLOUD, '1');
});

test('complete respeita o AbortSignal de quem chamou, no pedido e na reserva da pista', async (t) => {
  const alive = setInterval(() => {}, 1000);
  t.after(() => clearInterval(alive));
  const controller = new AbortController();
  const fetchImpl = (_url, init) => new Promise((_resolve, reject) => {
    if (init.signal.aborted) reject(init.signal.reason);
    init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
    controller.abort();
  });
  const reserved = [];
  const lane = { baseUrl: 'http://127.0.0.1:11435/v1', acquire: async signal => { reserved.push(signal); return () => {}; } };
  // O timeout curto so existe para o teste terminar caso o sinal seja ignorado.
  const pending = ollama({ fetchImpl, lane }).complete(PROMPT, { signal: controller.signal, timeoutMs: 300 });
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(reserved[0], controller.signal);
});
