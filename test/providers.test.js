import assert from 'node:assert/strict';
import test from 'node:test';
import { EgressPolicy } from '../src/policy.js';
import { createProvider, PRESETS } from '../src/providers/index.js';

test('presets não restauram provedores/modelos aposentados e remoto exige modelo explícito', async () => {
  assert.equal(PRESETS.kimi, undefined);
  assert.doesNotMatch(PRESETS.ollama.model, /qwen/i);
  assert.throws(() => createProvider({ provider: 'ollama', model: 'qwen3:14b' }), /aposentado/);
  assert.throws(() => createProvider({ provider: 'openai', model: 'fixture', baseUrl: 'http://127.0.0.1:11434/v1' }), /permitido/);
  assert.throws(() => createProvider({ provider: 'ollama', model: 'fixture', baseUrl: 'http://127.0.0.1:9999/v1' }), /permitido/);
  const remote = createProvider({ provider: 'openai', maxTokens: 100 });
  await assert.rejects(remote.complete({ system: 'fixture', user: 'fixture' }), /modelo explícito/);
});

test('preset deepseek-flash envia reasoning_effort=none por padrao para baixa latencia', async () => {
  assert.equal(PRESETS['deepseek-flash'].reasoningEffort, 'none');
  const sent = [];
  const fetchImpl = async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: {} }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const previous = process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY = 'fixture-only-never-sent';
  try {
    const policy = new EgressPolicy();
    policy.consent({ confirmed: true, dataClass: 'public' });
    const provider = createProvider({ provider: 'deepseek-flash', maxTokens: 200 }, { policy, fetchImpl });
    const res = await provider.complete({ system: 's', user: 'u' });
    assert.equal(res.text, 'ok');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].reasoning_effort, 'none');
    assert.equal(sent[0].model, 'deepseek-flash');
  } finally {
    if (previous === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = previous;
  }
});

test('ollama distingue ECONNREFUSED (direto, cause e AggregateError) sem stack trace e sem afrouxar loopback', async () => {
  const undiciRefused = () => {
    const inner = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:11434'), { code: 'ECONNREFUSED' });
    return new TypeError('fetch failed', { cause: inner });
  };
  const aggregateRefused = () => {
    const v6 = Object.assign(new Error('connect ECONNREFUSED ::1:11434'), { code: 'ECONNREFUSED' });
    const v4 = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:11434'), { code: 'ECONNREFUSED' });
    return new TypeError('fetch failed', { cause: new AggregateError([v6, v4], 'ECONNREFUSED') });
  };

  const providerComplete = createProvider(
    { provider: 'ollama', model: 'gemma4:12b-it-qat', maxTokens: 120 },
    { fetchImpl: async () => { throw undiciRefused(); } },
  );
  await assert.rejects(
    providerComplete.complete({ system: 's', user: 'u' }),
    (err) => {
      assert.equal(err.code, 'ollama_unreachable');
      assert.equal(err.cause, undefined, 'não encadeia socket interno');
      assert.match(err.message, /Ollama local inacessível/i);
      assert.match(err.message, /ollama serve/i);
      assert.match(err.message, /Whisper.*OCR/i);
      assert.doesNotMatch(err.message, /\n\s*at\s|node:|undici/i);
      return true;
    },
  );

  const providerStream = createProvider(
    { provider: 'ollama', model: 'llama3.1:8b', maxTokens: 120 },
    { fetchImpl: async () => { throw aggregateRefused(); } },
  );
  await assert.rejects(
    providerStream.stream({ system: 's', user: 'u' }, () => {}),
    (err) => {
      assert.equal(err.code, 'ollama_unreachable');
      assert.match(err.message, /ollama serve/i);
      assert.doesNotMatch(err.message, /\n\s*at\s/);
      return true;
    },
  );

  // AbortError / TimeoutError nunca viram ollama_unreachable
  const timeoutProvider = createProvider(
    { provider: 'ollama', model: 'llama3.1:8b', maxTokens: 120 },
    { fetchImpl: async () => { throw new DOMException('The operation timed out.', 'TimeoutError'); } },
  );
  await assert.rejects(
    timeoutProvider.complete({ system: 's', user: 'u' }),
    (err) => err.name === 'TimeoutError' && err.code !== 'ollama_unreachable',
  );

  // Política loopback-only permanece intacta
  assert.throws(() => createProvider({ provider: 'ollama', model: 'llama3.1:8b', baseUrl: 'https://example.com/v1' }), /permitido/);
  assert.throws(() => createProvider({ provider: 'ollama', model: 'llama3.1:8b', baseUrl: 'http://127.0.0.1:11434/v1?x=1' }), /permitido/);
});

test('ollama distingue 404 model-not-found (com dica ollama pull <model>) de 404 genérico e de provedores remotos', async () => {
  const missingModelFetch = async () => new Response(
    JSON.stringify({ error: { message: "model 'gemma4:12b-it-qat' not found, try pulling it first <script>x</script>", type: 'api_error' } }),
    { status: 404, headers: { 'content-type': 'application/json' } },
  );
  const ollamaMissing = createProvider(
    { provider: 'ollama', model: 'gemma4:12b-it-qat', maxTokens: 120 },
    { fetchImpl: missingModelFetch },
  );

  for (const call of [
    () => ollamaMissing.complete({ system: 's', user: 'u' }),
    () => ollamaMissing.stream({ system: 's', user: 'u' }, () => {}),
  ]) {
    await assert.rejects(call, (err) => {
      assert.equal(err.code, 'ollama_model_missing');
      assert.equal(err.model, 'gemma4:12b-it-qat');
      assert.match(err.message, /ollama pull gemma4:12b-it-qat/);
      assert.match(err.message, /Whisper.*OCR/i);
      assert.doesNotMatch(err.message, /<script>|\n\s*at\s/i);
      return true;
    });
  }

  // 404 com error.code='model_not_found' (mesmo sem "model ... not found" em message) também classifica
  const coded404 = createProvider(
    { provider: 'ollama', model: 'llama3.1:8b', maxTokens: 120 },
    {
      fetchImpl: async () => new Response(
        JSON.stringify({ error: { code: 'model_not_found', message: 'The requested resource does not exist' } }),
        { status: 404, headers: { 'content-type': 'application/json' } },
      ),
    },
  );
  await assert.rejects(coded404.complete({ system: 's', user: 'u' }), {
    code: 'ollama_model_missing',
    model: 'llama3.1:8b',
  });

  // 404 de rota ("404 page not found") mantém erro HTTP genérico sem sugerir ollama pull
  const route404 = createProvider(
    { provider: 'ollama', model: 'llama3.1:8b', maxTokens: 120 },
    { fetchImpl: async () => new Response('404 page not found', { status: 404 }) },
  );
  await assert.rejects(route404.complete({ system: 's', user: 'u' }), /^Error: Provedor respondeu 404\.$/);

  // Provedor remoto com 404 nunca sugere ollama pull
  const previous = process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY = 'fixture-only-never-sent';
  try {
    const policy = new EgressPolicy();
    policy.consent({ confirmed: true, dataClass: 'public' });
    const remote404 = createProvider({ provider: 'deepseek-flash', maxTokens: 120 }, { policy, fetchImpl: missingModelFetch });
    await assert.rejects(remote404.complete({ system: 's', user: 'u' }), /^Error: Provedor respondeu 404\.$/);
  } finally {
    if (previous === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = previous;
  }
});
