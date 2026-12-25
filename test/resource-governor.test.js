import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  GOVERNOR_PROFILES,
  evaluatePressure,
  lanePolicy,
  normalizeGovernorProfile,
  selectActiveModel,
  shouldUseExtractiveFastPath,
  taskBudget,
} from '../src/resource-governor.js';
import { OpenAICompatibleProvider } from '../src/providers/openai-compatible.js';
import { Preferences } from '../src/preferences.js';
import { LlmLane } from '../src/llm-lane.js';
import { config } from '../src/config.js';
import { createRuntime } from '../src/runtime.js';

const GiB = 1024 ** 3;

test('Eco Governor: perfis eco/auto/turbo, pressão e seleção de modelo', () => {
  assert.equal(normalizeGovernorProfile('ECO'), 'eco');
  assert.equal(normalizeGovernorProfile('invalido'), 'auto');
  assert.equal(GOVERNOR_PROFILES.eco.idleMs, 90_000);
  assert.equal(GOVERNOR_PROFILES.auto.idleMs, 180_000);
  assert.equal(GOVERNOR_PROFILES.turbo.idleMs, 600_000);

  const normal = evaluatePressure({ memoryPressure: 1, totalBytes: 48 * GiB, cpuCount: 16 });
  const warn = evaluatePressure({ memoryPressure: 2, totalBytes: 48 * GiB, cpuCount: 16 });
  const critical = evaluatePressure({ memoryPressure: 4, totalBytes: 16 * GiB, cpuCount: 8 });
  assert.equal(normal.level, 'normal');
  assert.equal(warn.level, 'warn');
  assert.equal(critical.level, 'critical');
  assert.equal(critical.smallMac, true);

  assert.equal(selectActiveModel({ profile: 'auto', configuredModel: 'gemma4:12b-it-qat', lightInstalled: true, pressure: normal }).model, 'gemma4:12b-it-qat');
  assert.equal(selectActiveModel({ profile: 'eco', configuredModel: 'gemma4:12b-it-qat', lightInstalled: true, pressure: normal }).model, 'llama3.1:8b');
  assert.equal(selectActiveModel({ profile: 'auto', configuredModel: 'gemma4:12b-it-qat', lightInstalled: true, pressure: warn }).model, 'llama3.1:8b');
  assert.equal(selectActiveModel({ profile: 'turbo', configuredModel: 'gemma4:12b-it-qat', lightInstalled: true, pressure: warn }).model, 'gemma4:12b-it-qat');

  const ecoLane = lanePolicy({ profile: 'eco', pressure: normal, configuredParallel: 2, radar: true, totalBytes: 48 * GiB });
  assert.equal(ecoLane.idleMs, 90_000);
  assert.equal(ecoLane.parallel, 1);
  assert.equal(ecoLane.radarIntervalMs, 45_000);

  const critLane = lanePolicy({ profile: 'auto', pressure: critical, configuredParallel: 2, radar: true, totalBytes: 16 * GiB });
  assert.equal(critLane.idleMs, 60_000);
  assert.equal(critLane.radarIntervalMs, 90_000);
  assert.equal(critLane.maxTranslateQueue, 1);
});

test('Eco Governor: taskBudget limita num_ctx e num_thread e só envia options ao Ollama local', async () => {
  const normal = evaluatePressure({ memoryPressure: 1, totalBytes: 48 * GiB, cpuCount: 18 });
  const trBudget = taskBudget('translate', { profile: 'eco', pressure: normal });
  assert.equal(trBudget.num_ctx, 2048);
  assert.equal(trBudget.maxTokens, 320);
  assert.ok(trBudget.num_thread >= 2 && trBudget.num_thread <= 6);

  const sentBodies = [];
  const fakeFetch = async (_url, init) => {
    sentBodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: {} }), { status: 200 });
  };
  const allowPolicy = { assert: (_kind, raw) => new URL(raw) };

  const ollama = new OpenAICompatibleProvider(
    { provider: 'ollama', model: 'llama3.1:8b', baseUrl: 'http://127.0.0.1:11434/v1', tokenParam: 'max_tokens', maxTokens: 500 },
    { policy: allowPolicy, fetchImpl: fakeFetch },
  );
  await ollama.complete({ system: 's', user: 'u' }, { maxTokens: trBudget.maxTokens, ollamaOptions: trBudget.ollamaOptions });
  assert.deepEqual(sentBodies[0].options, { num_ctx: 2048, num_thread: trBudget.num_thread });

  const deepseek = new OpenAICompatibleProvider(
    { provider: 'deepseek-flash', model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com', tokenParam: 'max_tokens', maxTokens: 500 },
    { policy: allowPolicy, fetchImpl: fakeFetch },
  );
  await deepseek.complete({ system: 's', user: 'u' }, { maxTokens: trBudget.maxTokens, ollamaOptions: trBudget.ollamaOptions });
  assert.equal('options' in sentBodies[1], false, 'provedor remoto nunca recebe body.options do Ollama');
});

test('Eco Governor: fast-path extrativo 0ms responde fatos de alta confiança sem chamar LLM', () => {
  const snippets = [
    {
      source: 'sla.md',
      heading: 'SLA Enterprise',
      score: 7.4,
      text: 'O SLA garantido do plano Enterprise é de 99,9% com suporte em até 2 horas úteis.',
    },
  ];
  const hit = shouldUseExtractiveFastPath({
    profile: 'eco',
    action: 'answer',
    question: 'Qual é o SLA garantido do plano Enterprise?',
    snippets,
  });
  assert.equal(hit.hit, true);
  assert.equal(hit.answer.fastPath, true);
  assert.equal(hit.answer.usage.output, 0);
  assert.match(hit.answer.text, /99,9%/);
  assert.deepEqual(hit.answer.sources, ['sla.md']);

  const turboMiss = shouldUseExtractiveFastPath({
    profile: 'turbo',
    action: 'answer',
    question: 'Qual é o SLA garantido do plano Enterprise?',
    snippets,
  });
  assert.equal(turboMiss.hit, false, 'perfil turbo usa síntese completa');

  const lowScoreMiss = shouldUseExtractiveFastPath({
    profile: 'eco',
    action: 'answer',
    question: 'Qual é o SLA garantido do plano Enterprise?',
    snippets: [{ ...snippets[0], score: 1.5 }],
  });
  assert.equal(lowScoreMiss.hit, false);
});

test('Preferences persiste governorProfile com validação e LlmLane.unloadNow libera mantendo armada', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-gov-pref-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'prefs.json');
  const prefs = new Preferences(file);
  assert.equal(prefs.set('governorProfile', 'eco'), true);
  assert.equal(prefs.set('governorProfile', 'invalid-mode'), false);
  const reloaded = new Preferences(file);
  assert.equal(reloaded.governorProfile, 'eco');

  const lane = new LlmLane({ binary: '/nonexistent', parallel: 1 }, { model: 'llama3.1:8b' });
  lane.arm();
  lane.ready = true;
  lane.active = 1;
  assert.equal(lane.unloadNow().busy, true);
  lane.active = 0;
  const freed = lane.unloadNow();
  assert.equal(freed.unloaded, true);
  assert.equal(lane.ready, false);
  assert.equal(lane.armed, true, 'pista segue armada para o próximo uso');
});

test('Runtime expõe setGovernorProfile, unloadModel e governor no status', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-gov-rt-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'sla.md'), '# SLA\nO SLA garantido é 99,9% em horário comercial.');
  const capture = Object.assign(new EventEmitter(), { start() {}, stop() {} });
  const whisper = { async ensureRunning() { return { started: false }; }, async transcribe() { return ''; }, stop() {} };
  let unloaded = 0;
  const fakeLane = {
    baseUrl: null,
    state: 'ready',
    arm() {},
    configure() {},
    setPinned() {},
    stop() {},
    unloadNow() { unloaded += 1; this.state = 'idle'; return { unloaded: true, busy: false, state: 'idle' }; },
  };
  const runtime = createRuntime(
    { ...config, knowledge: { ...config.knowledge, paths: [dir] }, copilot: { ...config.copilot, provider: 'ollama', model: 'gemma4:12b-it-qat' } },
    { capture, whisper, lane: fakeLane, lightInstalled: () => true, memoryPressure: async () => 1 },
  );
  t.after(() => runtime.close());

  const res = runtime.setGovernorProfile('eco');
  assert.equal(res.governor.profile, 'eco');
  assert.equal(runtime.status().config.model, 'llama3.1:8b');
  assert.throws(() => runtime.setGovernorProfile('ultra'), /Perfil de consumo inválido/);

  const freed = await runtime.unloadModel();
  assert.equal(unloaded, 1);
  assert.equal(freed.unloaded, true);
  assert.equal(freed.modelState, 'idle');
});
