import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeMeeting } from '../src/summary-engine.js';

const lines = Array.from({ length: 10 }, (_, i) => ({
  id: `linha-${String(i + 1).padStart(4, '0')}`, at: 1000 * (i + 1), speaker: i % 2 ? 'remote' : 'me',
  text: `ficou decidido seguir com o passo ${i + 1} do plano`,
}));
/** Cinco trechos de duas falas, sem contexto: G1 e G2 sao sempre proprias. */
const limits = { freshLines: 2, contextBefore: 0, contextAfter: 0 };
const json = value => ({ text: JSON.stringify(value), usage: { input: 100, output: 10 }, finishReason: 'stop' });
const picked = () => json({ decisions: ['G1'], commitments: [], openQuestions: [], topics: ['plano'] });
const overview = () => json({ overview: [{ text: 'Ficou decidido seguir com o plano.', from: ['C1'] }] });
const isOverview = prompt => prompt.system.includes('visao geral');

/** `script(prompt, options, n)` responde o n-esimo pedido de trecho; a visao geral tem resposta propria. */
function fake(script = picked, onOverview = overview) {
  const calls = [];
  const maps = () => calls.filter(call => !isOverview(call.prompt));
  return {
    calls,
    maps,
    async complete(prompt, options) {
      calls.push({ prompt, options });
      return isOverview(prompt) ? onOverview(prompt, options) : script(prompt, options, maps().length);
    },
  };
}
const run = (provider, extra = {}) => summarizeMeeting({ lines, locale: 'pt-BR', model: 'gemma-teste', provider, limits, minutes: 10, ...extra });
const fail = (name, code) => () => { throw Object.assign(new Error('falha'), { name }, code ? { code } : {}); };

test('caminho feliz: pronto, itens citando falas reais e visao geral do modelo', async () => {
  const provider = fake();
  const result = await run(provider);
  assert.equal(result.status, 'ready');
  assert.equal(result.reason, null);
  assert.deepEqual(result.items.map(item => item.source.id), [1, 3, 5, 7, 9].map(n => lines[n - 1].id));
  assert.equal(result.overviewOrigin, 'model');
  assert.equal(result.overview[0].items[0], result.items[0].id);
  assert.deepEqual(result.topics, [{ label: 'plano', mentions: 5 }]);
  assert.deepEqual([result.coverage.read, result.coverage.total], [10, 10]);
  assert.deepEqual(result.checkpoint.chunks.map(c => c.status), ['done', 'done', 'done', 'done', 'done']);
  const { activeMs, ...stats } = result.stats;
  assert.ok(activeMs >= 0);
  assert.deepEqual(stats, { calls: 6, retries: 0, inputTokens: 600, outputTokens: 60, maxInputTokens: 100, invalidIds: 0, contextPicks: 0, failures: { timeout: 0, error: 0, json: 0 } });
});

test('opcoes enviadas ao provider; temperatura 0 por padrao, omitida quando nula', async () => {
  const signal = new AbortController().signal;
  const provider = fake();
  await run(provider, { signal, limits: { ...limits, temperature: null } });
  assert.deepEqual(provider.calls[0].options, { json: true, maxTokens: 900, signal, timeoutMs: 120000 });
  assert.deepEqual(provider.calls.at(-1).options, { json: true, maxTokens: 400, signal, timeoutMs: 120000 });
  const standard = fake();
  await run(standard, { signal });
  assert.deepEqual(standard.calls[0].options, { json: true, maxTokens: 900, signal, timeoutMs: 120000, temperature: 0 });
});

test('retomada: trechos prontos nao voltam ao modelo e a entrada nao muda', async () => {
  const first = await run(fake((p, o, n) => (n === 2 ? fail('Error')() : picked())));
  assert.equal(first.status, 'partial');
  assert.equal(first.reason, 'error');
  assert.equal(first.coverage.read, 8);
  const saved = structuredClone(first.checkpoint);
  const provider = fake();
  const second = await run(provider, { checkpoint: first.checkpoint });
  assert.equal(provider.maps().length, 1);
  assert.ok(provider.maps()[0].prompt.user.includes('passo 3 '));
  assert.equal(second.status, 'ready');
  assert.equal(second.items.length, 5);
  assert.deepEqual(first.checkpoint, saved);
});

test('abortar no meio rejeita com AbortError e o ultimo checkpoint guarda o que foi feito', async () => {
  for (const throwing of [true, false]) {
    const controller = new AbortController();
    const seen = [];
    const provider = fake((p, o, n) => {
      if (n < 3) return picked();
      controller.abort();
      if (throwing) throw controller.signal.reason;
      return picked();
    });
    await assert.rejects(run(provider, { signal: controller.signal, onChunk: state => seen.push(state) }), { name: 'AbortError' });
    assert.deepEqual(seen.at(-1).checkpoint.chunks.map(c => c.status), ['done', 'done']);
    assert.equal(seen.at(-1).coverage.read, 4);
    assert.equal(seen[0].checkpoint.chunks.length, 1);
    assert.equal(provider.calls.length, 3);
  }
});

test('JSON invalido: uma nova tentativa mais quente, depois o trecho falha', async () => {
  const provider = fake((p, o, n) => (n <= 2 ? { text: 'sem json', usage: {} } : picked()));
  const result = await run(provider);
  assert.equal(provider.maps().length, 6);
  assert.equal(provider.calls[0].options.temperature, 0);
  assert.equal(provider.calls[1].options.temperature, 0.4);
  assert.equal(provider.calls[1].prompt.user, provider.calls[0].prompt.user);
  assert.deepEqual([result.status, result.reason, result.stats.retries, result.stats.failures.json], ['partial', 'error', 1, 1]);
  assert.equal(result.checkpoint.chunks[0].status, 'failed');
});

test('tres falhas seguidas param a fila', async () => {
  const provider = fake(fail('Error'));
  const result = await run(provider);
  assert.equal(provider.calls.length, 3);
  assert.deepEqual([result.status, result.reason, result.stats.failures.error], ['failed', 'error', 3]);
  assert.equal(result.overviewOrigin, 'template');
  const late = fake((p, o, n) => (n === 1 ? picked() : fail('Error')()));
  assert.equal((await run(late)).status, 'partial');
  assert.equal(late.maps().length, 4);
});

test('pista indisponivel para na primeira chamada', async () => {
  const provider = fake(fail('Error', 'lane_unavailable'));
  const result = await run(provider);
  assert.equal(provider.calls.length, 1);
  assert.deepEqual([result.status, result.reason], ['failed', 'lane_unavailable']);
});

test('estouro de tempo vira motivo timeout, sem nova tentativa', async () => {
  const provider = fake((p, o, n) => (n === 1 ? fail('TimeoutError')() : picked()));
  const result = await run(provider);
  assert.equal(provider.maps().length, 5);
  assert.deepEqual([result.status, result.reason, result.stats.failures.timeout, result.stats.retries], ['partial', 'timeout', 1, 0]);
});

test('falha na visao geral cai no modelo fixo', async () => {
  for (const broken of [fail('TimeoutError'), () => ({ text: 'nada' }), () => json({ overview: [] })]) {
    const result = await run(fake(picked, broken));
    assert.equal(result.status, 'ready');
    assert.equal(result.overviewOrigin, 'template');
    assert.equal(result.overview[0].text, 'Reunião de 10 min com 5 decisões, 0 compromissos e 0 perguntas em aberto.');
  }
});

test('sem itens, nenhuma chamada de visao geral', async () => {
  const provider = fake(() => json({ decisions: [] }));
  const result = await run(provider);
  assert.equal(provider.calls.length, 5);
  assert.deepEqual([result.status, result.items.length, result.overviewOrigin], ['ready', 0, 'template']);
});

test('corte de decisao ligado fora do gemma', async () => {
  const plain = lines.map(line => ({ ...line, text: 'o passo seguinte do plano' }));
  assert.equal((await run(fake(), { lines: plain })).items.length, 5);
  assert.equal((await run(fake(), { lines: plain, model: 'llama-teste' })).items.length, 0);
});

test('abortar durante a visao geral rejeita, nunca vira resultado com texto fixo', async () => {
  for (const throwing of [true, false]) {
    const controller = new AbortController();
    const provider = fake(picked, () => {
      controller.abort();
      if (throwing) throw controller.signal.reason;
      return overview();
    });
    await assert.rejects(run(provider, { signal: controller.signal }), { name: 'AbortError' });
    assert.equal(provider.calls.length, 6);
  }
});

test('falhas intercaladas com acertos nao param a fila: so contam as seguidas', async () => {
  const provider = fake((p, o, n) => (n === 3 || n === 5 ? picked() : fail('Error')()));
  const result = await run(provider);
  assert.equal(provider.maps().length, 5);
  assert.deepEqual([result.status, result.stats.failures.error], ['partial', 3]);
});

test('objeto sem nenhuma chave esperada e leitura falha: nova tentativa, depois o trecho falha', async () => {
  for (const alien of [{}, { error: 'x' }]) {
    const provider = fake((p, o, n) => (n <= 2 ? json(alien) : picked()));
    const result = await run(provider);
    assert.equal(provider.maps().length, 6, JSON.stringify(alien));
    assert.deepEqual([result.status, result.reason, result.stats.retries, result.stats.failures.json], ['partial', 'error', 1, 1]);
    assert.equal(result.checkpoint.chunks[0].status, 'failed');
    assert.equal(result.coverage.read, 8);
  }
});

test('chaves esperadas com listas vazias sao um trecho lido e sem itens', async () => {
  for (const empty of [{ decisions: [], commitments: [], openQuestions: [], topics: [] }, { topics: [] }]) {
    const provider = fake(() => json(empty));
    const result = await run(provider);
    assert.equal(provider.maps().length, 5);
    assert.deepEqual([result.status, result.items.length, result.stats.retries, result.coverage.read], ['ready', 0, 0, 10]);
  }
});
