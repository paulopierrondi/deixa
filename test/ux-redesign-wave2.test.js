// Onda 2: cancelar resposta (/api/ask/cancel), transcrição 2-tier, .line-tools, visuals compacto e modal ?.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { config } from '../src/config.js';
import { createRuntime } from '../src/runtime.js';
import { createApp } from '../src/http-app.js';
import { formatFilterCounts, isShortcutsKey } from '../web/meeting-ui.js';

const root = new URL('..', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

function slowFixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-wave2-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'facts.md'), '# Fatos\nLatência medida em 0,37 s.');
  const capture = Object.assign(new EventEmitter(), { start() {}, stop() {} });
  const whisper = { async ensureRunning() { return { started: false }; }, async transcribe() { return ''; }, async restart() {}, stop() {} };
  const provider = {
    label: 'slow',
    async stream(_req, onDelta, signal) {
      onDelta('Iniciando resposta…');
      await new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
      return { text: 'nunca chega', usage: {} };
    },
    async complete() { return { text: '{}' }; },
  };
  const runtime = createRuntime(
    { ...config, knowledge: { ...config.knowledge, paths: [dir] }, copilot: { ...config.copilot, provider: 'ollama', model: 'llama3.1:8b' } },
    { capture, whisper, provider },
  );
  t.after(() => runtime.close());
  return runtime;
}

test('POST /api/ask/cancel aborta resposta em streaming e retorna cancelled:true/false', async (t) => {
  const runtime = slowFixture(t);
  const events = [];
  runtime.on('event', (event, data) => events.push({ event, data }));

  const { server } = createApp({ runtime, instanceId: 'w2', root: root.pathname });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const res0 = await fetch(origin, { headers: { 'x-meetly-instance': 'w2' } });
  const cookie = res0.headers.get('set-cookie').split(';', 1)[0];
  await res0.body.cancel();
  const post = (path, body = {}) => fetch(`${origin}${path}`, {
    method: 'POST',
    headers: { cookie, origin, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  // Sem resposta em andamento -> cancelled: false
  const idleCancel = await post('/api/ask/cancel');
  assert.equal(idleCancel.status, 200);
  assert.equal((await idleCancel.json()).cancelled, false);

  // Inicia streaming e cancela no meio
  await runtime.start();
  const askRes = await post('/api/ask', { question: 'Qual a latência medida?' });
  assert.equal(askRes.status, 200);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(runtime.status().answering, true);

  const cancelRes = await post('/api/ask/cancel');
  assert.equal(cancelRes.status, 200);
  assert.equal((await cancelRes.json()).cancelled, true);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(runtime.status().answering, false);
  const end = events.find((e) => e.event === 'answer:end');
  assert.equal(end?.data.aborted, true);
  assert.equal(end?.data.reason, 'cancelled');
});

test('atalho ? de atalhos e contadores vivos dos filtros em PT e EN', () => {
  const page = { closest: () => null };
  const input = { closest: () => ({}) };
  assert.equal(isShortcutsKey({ key: '?', target: page }), true);
  assert.equal(isShortcutsKey({ key: '?', target: input }), false);
  assert.equal(isShortcutsKey({ key: '?', metaKey: true, target: page }), false);
  assert.equal(isShortcutsKey({ key: '?', repeat: true, target: page }), false);

  assert.deepEqual(formatFilterCounts({ all: 7, remote: 4, me: 3, attachment: 0 }, 'pt-BR'), {
    all: 'Todos (7)', remote: 'Eles (4)', me: 'Eu (3)', attachment: 'Anexos',
  });
  assert.deepEqual(formatFilterCounts({ all: 5, remote: 2, me: 2, attachment: 1 }, 'en'), {
    all: 'All (5)', remote: 'Them (2)', me: 'Me (2)', attachment: 'Files (1)',
  });
});

test('HTML e CSS da Onda 2 incluem #answer-stop, #shortcuts-dialog e .transcript-subbar', () => {
  const html = read('web/index.html');
  const css = read('web/styles.css');
  assert.match(html, /id="answer-stop"/);
  assert.match(html, /id="shortcuts-open"/);
  assert.match(html, /id="shortcuts-dialog"/);
  assert.match(html, /class="transcript-subbar transcript-controls"/);
  assert.match(css, /\.visual-card\.compact \.visual-frame \{ display: none; \}/);
});
