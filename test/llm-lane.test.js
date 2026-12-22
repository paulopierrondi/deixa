import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { LANE_PORT, LlmLane, laneEnvironment, laneSlots, modelInstalled, pidRecord } from '../src/llm-lane.js';
import { createProvider } from '../src/providers/index.js';
import { isTrustedLocal } from '../src/policy.js';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from '../src/config.js';
import { createRuntime } from '../src/runtime.js';

// 0.2.9: ollama proprio da Deixa durante a reuniao, longe das automacoes.

function fakeChild() {
  return Object.assign(new EventEmitter(), {
    exitCode: null, killed: false,
    kill() { this.killed = true; this.exitCode = 0; setImmediate(() => this.emit('exit')); },
  });
}

function lane({ open = [false, true], exists = true, status = 200 } = {}) {
  const seen = { spawns: [], fetches: [] };
  const answers = [...open];
  const value = new LlmLane({ binary: '/x/ollama', contextLength: 8192 }, {
    model: 'llama3.1:8b',
    exists: () => exists,
    probe: async () => (answers.length > 1 ? answers.shift() : answers[0]),
    wait: async () => {},
    spawnImpl: (bin, args, options) => { const child = fakeChild(); seen.spawns.push({ bin, args, options, child }); setImmediate(() => child.emit('spawn')); return child; },
    fetchImpl: async (url, options) => { seen.fetches.push({ url: String(url), body: JSON.parse(options.body) }); return new Response('{}', { status }); },
  });
  return { value, seen };
}

test('ambiente da pista: porta 11435, contexto 8k, sem GGML_* do app e sem apagar blob alheio', () => {
  const env = laneEnvironment({ contextLength: 8192 }, { HOME: '/h', PATH: '/p', GGML_BACKEND_PATH: '/app/Frameworks', GGML_METAL_PATH_RESOURCES: '/r', SECRET_TOKEN: 'x' });
  assert.equal(env.OLLAMA_HOST, `127.0.0.1:${LANE_PORT}`);
  assert.equal(env.OLLAMA_CONTEXT_LENGTH, '8192');
  assert.equal(env.OLLAMA_NOPRUNE, '1');
  assert.equal(env.OLLAMA_MAX_LOADED_MODELS, '1');
  assert.equal(env.OLLAMA_NUM_PARALLEL, '1', 'padrao 1; o app nativo pede 2');
  assert.equal(laneEnvironment({ parallel: 2 }, {}).OLLAMA_NUM_PARALLEL, '2');
  assert.equal(env.OLLAMA_FLASH_ATTENTION, '1', 'flash attention sempre ligado na pista (0.2.10)');
  assert.equal(env.OLLAMA_KV_CACHE_TYPE, 'q8_0', 'cache KV em 8 bits por padrao');
  assert.equal(laneEnvironment({ kvCacheType: 'f16' }, {}).OLLAMA_KV_CACHE_TYPE, 'f16');
  assert.equal(config.llmLane.kvCacheType, 'q8_0');
  assert.equal(env.HOME, '/h');
  assert.ok(!Object.keys(env).some(key => key.startsWith('GGML_') || key === 'SECRET_TOKEN'));
});

test('pista sobe, carrega o modelo com 1 token e para matando so o proprio processo', async () => {
  const { value, seen } = lane();
  assert.equal(value.baseUrl, null);
  assert.equal(await value.start(), true);
  assert.equal(seen.spawns.length, 1);
  assert.deepEqual(seen.spawns[0].args, ['serve']);
  assert.equal(seen.fetches[0].url, `http://127.0.0.1:${LANE_PORT}/v1/chat/completions`);
  assert.deepEqual({ model: seen.fetches[0].body.model, max_tokens: seen.fetches[0].body.max_tokens }, { model: 'llama3.1:8b', max_tokens: 1 });
  assert.equal(value.baseUrl, `http://127.0.0.1:${LANE_PORT}/v1`);
  value.stop();
  assert.equal(value.baseUrl, null);
  assert.equal(seen.spawns[0].child.killed, true);
  assert.equal(seen.fetches.length, 1, 'processo proprio morre; nao precisa descarregar');
});

test('pista sem binario ou que nao carrega o modelo fica fora; tudo segue no Ollama compartilhado', async () => {
  const missing = lane({ exists: false });
  assert.equal(await missing.value.start(), false);
  assert.equal(missing.seen.spawns.length, 0);
  assert.equal(missing.value.baseUrl, null);
  const broken = lane({ status: 404 });
  assert.equal(await broken.value.start(), false);
  assert.equal(broken.value.baseUrl, null);
  assert.equal(broken.seen.spawns[0].child.killed, true, 'processo que nao serviu e encerrado');
});

test('porta ja ocupada (pista de sessao que caiu) e reaproveitada sem matar o que nao e nosso', async () => {
  const { value, seen } = lane({ open: [true] });
  assert.equal(await value.start(), true);
  assert.equal(seen.spawns.length, 0);
  value.stop();
  assert.equal(value.baseUrl, null);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(seen.fetches.at(-1).body.keep_alive, 0, 'pista herdada: descarrega o modelo ao parar');
});

test('processo da pista que morre tira a pista do ar', async () => {
  const { value, seen } = lane();
  await value.start();
  seen.spawns[0].child.emit('exit');
  assert.equal(value.baseUrl, null);
});

test('parar durante a subida cancela sem deixar a pista no ar', async () => {
  const { value } = lane({ open: [false, false, true] });
  const starting = value.start();
  value.stop();
  assert.equal(await starting, false);
  assert.equal(value.baseUrl, null);
});

test('provider Ollama usa a pista quando ela esta no ar e o compartilhado quando nao', async () => {
  const urls = [];
  const fetchImpl = async (url) => { urls.push(String(url)); return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: {} }), { status: 200 }); };
  const state = { baseUrl: `http://127.0.0.1:${LANE_PORT}/v1` };
  const provider = createProvider({ provider: 'ollama', model: 'llama3.1:8b', maxTokens: 10 }, { fetchImpl, lane: state });
  await provider.complete({ system: 's', user: 'u' }, { maxTokens: 5 });
  state.baseUrl = null;
  await provider.complete({ system: 's', user: 'u' }, { maxTokens: 5 });
  assert.match(urls[0], /127\.0\.0\.1:11435\/v1\/chat\/completions$/);
  assert.match(urls[1], /127\.0\.0\.1:11434\/v1\/chat\/completions$/);
});

test('politica aceita so as duas portas locais do modelo', () => {
  assert.equal(isTrustedLocal('llm', 'http://127.0.0.1:11435/v1'), true);
  assert.equal(isTrustedLocal('llm', 'http://127.0.0.1:11434/v1'), true);
  assert.equal(isTrustedLocal('llm', 'http://127.0.0.1:11436/v1'), false);
  assert.equal(isTrustedLocal('llm', 'http://127.0.0.1:11435/api/generate'), false);
});

test('runtime: captura so arma a pista; o modelo nao carrega sem uso de IA e a pista cai ao parar', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-lane-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'facts.md'), '# Fixture\nO limite fixture é 12 eventos por segundo.');
  const calls = { arm: 0, prewarm: 0, stop: 0 };
  const fakeLane = { baseUrl: null, arm() { calls.arm++; }, prewarm() { calls.prewarm++; }, stop() { calls.stop++; } };
  const capture = Object.assign(new EventEmitter(), { start() {}, stop() {} });
  const whisper = { async ensureRunning() { return { started: false }; }, async transcribe() { return ''; }, stop() {} };
  const runtime = createRuntime({ ...config, knowledge: { ...config.knowledge, paths: [dir] },
    copilot: { ...config.copilot, provider: 'ollama', model: 'llama3.1:8b' } }, { capture, whisper, lane: fakeLane });
  t.after(() => runtime.close());
  assert.equal(runtime.lane, fakeLane);
  await runtime.start();
  assert.deepEqual(calls, { arm: 1, prewarm: 0, stop: 0 });
  runtime.stopCapture();
  assert.ok(calls.stop >= 1);
  assert.equal(createRuntime({ ...config, knowledge: { ...config.knowledge, paths: [dir] }, llmLane: { ...config.llmLane, enabled: false } }, { capture, whisper }).lane, null, 'dev/testes sem pista');
});

test('runtime: pergunta com modelo local faz o Radar ceder a vez', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-yield-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'facts.md'), '# Fixture\nO limite fixture é 12 eventos por segundo.');
  const capture = Object.assign(new EventEmitter(), { start() {}, stop() {} });
  const whisper = { async ensureRunning() { return { started: false }; }, async transcribe() { return ''; }, stop() {} };
  const provider = { label: 'fake', async stream(_p, delta) { delta('NENHUMA'); return { text: 'NENHUMA', usage: {} }; }, async complete() { return { text: '{}' }; } };
  const runtime = createRuntime({ ...config, knowledge: { ...config.knowledge, paths: [dir] },
    copilot: { ...config.copilot, provider: 'ollama', model: 'llama3.1:8b' } }, { capture, whisper, provider });
  t.after(() => runtime.close());
  let yielded = 0;
  runtime.insights.yieldToAnswer = () => { yielded++; return true; };
  await runtime.runAnswer('qual o limite de eventos?', 'manual');
  assert.equal(yielded, 1);
});

test('0.2.9: Ollama local manda reasoning_effort none (gemma4 nao pensa antes de responder)', async () => {
  const bodies = [];
  const fetchImpl = async (_url, options) => { bodies.push(JSON.parse(options.body)); return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: {} }), { status: 200 }); };
  const provider = createProvider({ provider: 'ollama', model: 'gemma4:12b-it-qat', maxTokens: 10 }, { fetchImpl, lane: { baseUrl: `http://127.0.0.1:${LANE_PORT}/v1` } });
  await provider.complete({ system: 's', user: 'u' }, { maxTokens: 5 });
  assert.equal(bodies[0].reasoning_effort, 'none');
  assert.equal(bodies[0].model, 'gemma4:12b-it-qat');
});

test('0.2.9 revisao: captura religada logo espera o servidor anterior sair antes de olhar a porta', async () => {
  const events = [];
  let alive = false;
  const value = new LlmLane({ binary: '/x/ollama' }, {
    // So o teto de 5 s espera de verdade (200 ms aqui); a saida do processo chega em 20 ms.
    model: 'm', exists: () => true, wait: ms => (ms >= 5000 ? new Promise(resolve => setTimeout(resolve, 200)) : Promise.resolve()),
    probe: async () => { events.push(`probe:${alive}`); return alive; },
    spawnImpl: () => {
      const child = Object.assign(new EventEmitter(), { exitCode: null,
        kill() { this.exitCode = 0; setTimeout(() => { alive = false; events.push('exit'); this.emit('exit'); }, 20); } });
      alive = true;
      return child;
    },
    fetchImpl: async () => new Response('{}', { status: 200 }),
  });
  assert.equal(await value.start(), true);
  value.stop();
  events.length = 0;
  assert.equal(await value.start(), true);
  assert.equal(events[0], 'exit', 'nao herda o processo que esta morrendo');
  assert.equal(value.adopted, false);
  value.stop();
});

test('0.2.9 revisao: parada no meio da carga num servidor herdado descarrega o modelo', async () => {
  const bodies = [];
  let value;
  value = new LlmLane({ binary: '/x/ollama' }, {
    model: 'm', exists: () => true, wait: async () => {}, probe: async () => true,
    fetchImpl: async (_url, options) => {
      const body = JSON.parse(options.body);
      bodies.push(body);
      if (bodies.length === 1) value.stop();
      return new Response('{}', { status: 200 });
    },
  });
  assert.equal(await value.start(), false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(bodies.at(-1).keep_alive, 0);
});

test('0.2.9 revisao: servidor que cai no meio da reuniao devolve as chamadas ao Ollama compartilhado', async () => {
  let open = true;
  const value = new LlmLane({ binary: '/x/ollama' }, {
    model: 'm', exists: () => true, wait: async () => {}, probe: async () => open, watchMs: 5,
    fetchImpl: async () => new Response('{}', { status: 200 }),
  });
  assert.equal(await value.start(), true);
  open = false;
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(value.baseUrl, null);
  value.stop();
});

test('0.2.9 revisao: pista orfa gravada por esta pista e encerrada e substituida', async () => {
  const probes = [true, false, false, true];
  const spawns = [];
  const value = new LlmLane({ binary: '/x/ollama' }, {
    model: 'm', exists: () => true, wait: async () => {},
    probe: async () => (probes.length > 1 ? probes.shift() : probes[0]),
    record: { remember: pid => spawns.push(`remember:${pid}`), forget: () => spawns.push('forget'), reclaim: () => true },
    spawnImpl: () => { spawns.push('spawn'); return Object.assign(fakeChild(), { pid: 42 }); },
    fetchImpl: async () => new Response('{}', { status: 200 }),
  });
  assert.equal(await value.start(), true);
  assert.equal(value.adopted, false);
  assert.deepEqual(spawns, ['spawn', 'remember:42']);
  value.stop();
  assert.equal(spawns.at(-1), 'forget');
});

test('0.2.9 revisao: pidfile so reclama pid que ainda e ollama serve', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lane-pid-'));
  try {
    const file = join(dir, 'lane.pid');
    const record = pidRecord(file);
    assert.equal(record.reclaim(), false, 'sem arquivo');
    record.remember(process.pid);
    assert.equal(record.reclaim(), false, 'pid vivo que nao e ollama nao e morto');
    writeFileSync(file, '0');
    assert.equal(record.reclaim(), false);
    assert.equal(pidRecord(null).reclaim(), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// 0.4.1: modelo sob demanda, vagas por uso e Modo leve.

function demandLane({ status = 200, holdSpawn = null, ...options } = {}) {
  const seen = { spawns: [], models: [] };
  let alive = false;
  let clock = 0;
  const value = new LlmLane({ binary: '/x/ollama', parallel: 1 }, {
    model: 'gemma', exists: () => true, wait: async () => {}, now: () => clock, probe: async () => alive,
    spawnImpl: (_bin, _args, { env }) => {
      const child = Object.assign(new EventEmitter(), { exitCode: null,
        kill() { this.exitCode = 0; alive = false; setImmediate(() => this.emit('exit')); } });
      seen.spawns.push({ child, parallel: env.OLLAMA_NUM_PARALLEL });
      alive = true;
      return child;
    },
    fetchImpl: async (_url, { body }) => {
      seen.models.push(JSON.parse(body).model);
      await holdSpawn;
      return new Response('{}', { status });
    },
    ...options,
  });
  return { value, seen, advance: ms => { clock += ms; } };
}
const settle = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms));

test('0.4.1: sem captura a reserva nao carrega nada; armada, carrega uma vez para pedidos juntos', async () => {
  const { value, seen } = demandLane();
  (await value.acquire())();
  assert.equal(seen.spawns.length, 0);
  value.arm();
  assert.equal(seen.spawns.length, 0, 'armar nao carrega');
  const releases = await Promise.all([value.acquire(), value.acquire()]);
  assert.equal(seen.spawns.length, 1);
  assert.equal(value.state, 'ready');
  releases.forEach(release => release());
  value.stop();
  (await value.acquire())();
  assert.equal(seen.spawns.length, 1, 'parada, nao recarrega');
});

test('0.4.1: pergunta feita durante a carga espera a pista em vez de ir ao Ollama compartilhado', async () => {
  let open;
  const { value } = demandLane({ holdSpawn: new Promise(resolve => { open = resolve; }) });
  const urls = [];
  const fetchImpl = async url => { urls.push(String(url)); return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: {} }), { status: 200 }); };
  const provider = createProvider({ provider: 'ollama', model: 'gemma', maxTokens: 10 }, { fetchImpl, lane: value });
  value.arm();
  value.prewarm();
  const answer = provider.complete({ system: 's', user: 'u' }, { maxTokens: 5 });
  const streamed = provider.stream({ system: 's', user: 'u' }, () => {}).catch(() => {}); // A resposta falsa nao e SSE; so o destino importa.
  await settle();
  assert.equal(value.state, 'loading');
  assert.equal(urls.length, 0);
  open();
  await Promise.all([answer, streamed]);
  assert.equal(urls.length, 2);
  assert.ok(urls.every(url => /127\.0\.0\.1:11435/.test(url)));
  value.stop();
});

test('0.4.1: pedido cancelado durante a carga libera a vaga e a carga continua', async () => {
  let open;
  const { value } = demandLane({ holdSpawn: new Promise(resolve => { open = resolve; }) });
  value.arm();
  const controller = new AbortController();
  const waiting = value.acquire(controller.signal);
  await settle();
  controller.abort();
  await assert.rejects(waiting);
  assert.equal(value.active, 0);
  open();
  await settle();
  assert.equal(value.state, 'ready');
  value.stop();
});

test('0.4.1: sai da memoria apos 10 min sem uso, nunca com pedido em voo nem com recurso ligado', async () => {
  const { value, seen, advance } = demandLane({ watchMs: 5 });
  value.arm();
  const release = await value.acquire();
  advance(11 * 60_000);
  await settle();
  assert.equal(value.state, 'ready', 'pedido em voo segura');
  release();
  value.setPinned(true);
  advance(11 * 60_000);
  await settle();
  assert.equal(value.state, 'ready', 'Radar ligado segura');
  value.setPinned(false);
  advance(9 * 60_000);
  await settle();
  assert.equal(value.state, 'ready', 'os 10 min contam de quando o recurso desligou');
  advance(2 * 60_000);
  await settle();
  assert.equal(value.state, 'idle');
  assert.equal(seen.spawns[0].child.exitCode, 0);
  (await value.acquire())();
  assert.equal(seen.spawns.length, 2, 'o proximo uso carrega de novo');
  value.stop();
});

test('0.4.1: ligar o Radar sobe para 2 vagas so depois do pedido em voo; desligar nao recarrega', async () => {
  const { value, seen } = demandLane();
  value.arm();
  const release = await value.acquire();
  value.configure({ parallel: 2 });
  await settle();
  assert.equal(seen.spawns.length, 1, 'resposta em andamento nao e derrubada');
  release();
  await settle();
  assert.deepEqual(seen.spawns.map(spawn => spawn.parallel), ['1', '2']);
  value.configure({ parallel: 1 });
  await settle();
  assert.equal(seen.spawns.length, 2);
  value.stop();
});

test('0.4.1: trocar de modelo recarrega a pista com o modelo novo', async () => {
  const { value, seen } = demandLane();
  value.arm();
  (await value.acquire())();
  value.configure({ model: 'llama' });
  await settle();
  assert.deepEqual(seen.models, ['gemma', 'llama']);
  value.stop();
});

test('0.4.1: carga que falhou nao se repete a cada pedido por 1 min', async () => {
  const { value, seen, advance } = demandLane({ status: 404 });
  value.arm();
  (await value.acquire())();
  (await value.acquire())();
  assert.equal(seen.spawns.length, 1);
  assert.equal(value.baseUrl, null);
  advance(61_000);
  (await value.acquire())();
  assert.equal(seen.spawns.length, 2);
  value.stop();
});

test('0.4.1: duas vagas so com Radar e acima de 16 GB', () => {
  const GiB = 1024 ** 3;
  assert.equal(laneSlots({ radar: false, configured: 2, totalBytes: 48 * GiB }), 1);
  assert.equal(laneSlots({ radar: true, configured: 2, totalBytes: 48 * GiB }), 2);
  assert.equal(laneSlots({ radar: true, configured: 2, totalBytes: 16 * GiB }), 1);
});

test('0.4.1: modelo instalado e lido do manifesto do Ollama', () => {
  const paths = [];
  const exists = path => { paths.push(path); return true; };
  assert.equal(modelInstalled('llama3.1:8b', { env: { HOME: '/h' }, exists }), true);
  modelInstalled('x', { env: { OLLAMA_MODELS: '/m' }, exists });
  assert.deepEqual(paths, ['/h/.ollama/models/manifests/registry.ollama.ai/library/llama3.1/8b', '/m/manifests/registry.ollama.ai/library/x/latest']);
});

function demandRuntime(t, adapters = {}, patch = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-demand-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'facts.md'), '# Fixture\nO limite fixture é 12 eventos por segundo.');
  const calls = [];
  const fakeLane = { baseUrl: null, state: 'idle', arm() { calls.push('arm'); }, prewarm() { calls.push('prewarm'); },
    configure(value) { calls.push(value); }, setPinned(value) { calls.push(`pinned:${value}`); }, stop() { calls.push('stop'); } };
  const capture = Object.assign(new EventEmitter(), { start() {}, stop() {} });
  const whisper = { async ensureRunning() { return { started: false }; }, async transcribe() { return ''; }, stop() {} };
  const runtime = createRuntime({ ...config, knowledge: { ...config.knowledge, paths: [dir] }, llmLane: { ...config.llmLane, parallel: 2 },
    copilot: { ...config.copilot, provider: 'ollama', model: 'gemma4:12b-it-qat' }, insights: { ...config.insights, decisionCue: false }, ...patch },
  { capture, whisper, lane: fakeLane, lightInstalled: () => true, memoryPressure: async () => 1, ...adapters });
  t.after(() => runtime.close());
  const logs = [];
  runtime.on('event', (event, data) => { if (event === 'log') logs.push(data.message); });
  return { runtime, calls, logs };
}

test('0.4.1 runtime: foco no campo adianta a carga so durante a captura; Radar segura o modelo', async (t) => {
  const { runtime, calls } = demandRuntime(t);
  runtime.prewarmModel();
  assert.deepEqual(calls, [], 'fora da captura nao carrega');
  await runtime.start();
  assert.ok(!calls.includes('prewarm'), 'so transcrever nao carrega');
  assert.ok(calls.includes('pinned:false'));
  runtime.prewarmModel();
  assert.equal(calls.filter(call => call === 'prewarm').length, 1);
  calls.length = 0;
  runtime.setFeatures({ insights: true });
  assert.equal(calls[0].parallel, laneSlots({ radar: true, configured: 2 }));
  assert.deepEqual(calls.slice(1), ['pinned:true', 'prewarm']);
  calls.length = 0;
  runtime.setFeatures({ insights: false });
  assert.equal(calls[0].parallel, 1);
  assert.deepEqual(calls.slice(1), ['pinned:false']);
});

test('0.4.1 runtime: Modo leve troca o modelo, avisa no estado e so desliga por escolha', async (t) => {
  const { runtime, calls } = demandRuntime(t);
  assert.equal(runtime.status().config.lightMode, false, 'desligado por padrao');
  assert.equal(runtime.setFeatures({ lightMode: true }).features.lightMode, true);
  assert.equal(runtime.status().config.model, 'llama3.1:8b');
  assert.equal(runtime.insights.config.localDecisionCue, true);
  assert.equal(runtime.insights.config.decisionCue, false, 'o DeepSeek segue sem o filtro');
  await runtime.start();
  assert.equal(calls.find(call => call.model)?.model, 'llama3.1:8b');
  await runtime.stop();
  assert.equal(runtime.status().config.lightMode, true, 'vale ate fechar o app');
  runtime.setFeatures({ lightMode: false });
  assert.equal(runtime.status().config.model, 'gemma4:12b-it-qat');
  assert.equal(runtime.insights.config.localDecisionCue, undefined);
});

test('0.4.1 runtime: Modo leve sem o modelo baixado e recusado com o comando para baixar', (t) => {
  const { runtime } = demandRuntime(t, { lightInstalled: () => false });
  assert.throws(() => runtime.setFeatures({ lightMode: true }), /ollama pull llama3\.1:8b/);
  assert.equal(runtime.status().config.lightMode, false);
});

test('0.4.1 runtime: pouca memoria sugere o Modo leve uma vez por reuniao e nunca liga sozinho', async (t) => {
  const { runtime, logs } = demandRuntime(t, { memoryPressure: async () => 2 });
  await runtime.start();
  runtime.lane.onChange('ready');
  await settle();
  runtime.lane.onChange('ready');
  await settle();
  assert.equal(logs.filter(message => /Modo leve/.test(message)).length, 1);
  await runtime.stop();
  await runtime.start();
  runtime.lane.onChange('ready');
  await settle();
  assert.equal(logs.filter(message => /Modo leve/.test(message)).length, 2, 'outra reuniao pode avisar de novo');
  assert.equal(runtime.status().config.lightMode, false);
});

test('0.4.1 revisao: parar durante a carga e religar carrega de novo; religar ou trocar de modelo zera a espera da falha', async () => {
  let open;
  const held = demandLane({ holdSpawn: new Promise(resolve => { open = resolve; }) });
  held.value.arm();
  held.value.prewarm();
  await settle();
  held.value.stop();
  held.value.arm();
  open();
  (await held.value.acquire())();
  assert.equal(held.value.state, 'ready');
  assert.equal(held.seen.spawns.length, 2);
  assert.equal(held.seen.spawns[0].child.exitCode, 0, 'o primeiro servidor nao vaza');
  held.value.stop();

  const failing = demandLane({ status: 404 });
  failing.value.arm();
  (await failing.value.acquire())();
  failing.value.stop();
  failing.value.arm();
  (await failing.value.acquire())();
  assert.equal(failing.seen.spawns.length, 2, 'outra captura tenta de novo');
  failing.value.configure({ model: 'llama' });
  (await failing.value.acquire())();
  assert.equal(failing.seen.spawns.length, 3, 'outro modelo tenta de novo');
  failing.value.stop();
});

test('0.4.1 revisao: trocar de modelo com o servidor subindo nao recarrega a toa', async () => {
  const { value, seen } = demandLane();
  value.arm();
  value.prewarm();
  value.configure({ model: 'llama' });
  await settle();
  (await value.acquire())();
  assert.deepEqual(seen.models, ['llama']);
  assert.equal(seen.spawns.length, 1);
  value.stop();
});

test('0.4.1 revisao: servidor herdado nao recarrega por numero de vagas', async () => {
  const { value, seen } = demandLane({ probe: async () => true });
  value.arm();
  (await value.acquire())();
  value.configure({ parallel: 2 });
  await settle();
  assert.deepEqual(seen.models, ['gemma']);
  value.stop();
});

test('0.4.1 revisao: com IA remota ativa a pista nao carrega nem fica presa; voltar ao local religa', async (t) => {
  const { runtime, calls } = demandRuntime(t);
  await runtime.start();
  let remote = true;
  runtime.engine.isRemoteActive = () => remote;
  calls.length = 0;
  runtime.prewarmModel();
  runtime.setFeatures({ insights: true });
  assert.ok(!calls.includes('prewarm'));
  assert.ok(calls.includes('pinned:false'));
  assert.equal(calls.find(call => call.parallel).parallel, 1);
  remote = false;
  calls.length = 0;
  runtime.consent({ engine: 'local' });
  assert.deepEqual(calls.slice(1), ['pinned:true', 'prewarm']);
});

test('0.4.1 revisao: pergunta que ainda vai carregar o modelo ganha folga no prazo', async (t) => {
  const { runtime } = demandRuntime(t);
  assert.equal(runtime.answerBudgetMs(), 35_000);
  await runtime.start();
  assert.equal(runtime.answerBudgetMs(), 65_000);
  runtime.lane.state = 'ready';
  assert.equal(runtime.answerBudgetMs(), 35_000);
});
