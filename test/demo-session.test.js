import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildDemoSession } from '../src/demo-session.js';
import { config } from '../src/config.js';
import { createRuntime } from '../src/runtime.js';
import { createApp } from '../src/http-app.js';

test('buildDemoSession gera call sintética bilíngue sem PII nem <script> no SVG', () => {
  for (const locale of ['en', 'pt-BR']) {
    const demo = buildDemoSession(locale, 1_700_000_000_000, 'demo-id');
    assert.ok(demo.transcript.length >= 6, locale);
    assert.ok(demo.state.topics.length >= 2, locale);
    assert.ok(demo.state.decisions.length >= 1, locale);
    assert.ok(demo.briefings.length === 1 && demo.briefings[0].grounded === true, locale);
    assert.ok(demo.answer.sources.length >= 1, locale);
    assert.match(demo.visual.svgDark, /^<svg[\s\S]*<\/svg>$/);
    assert.doesNotMatch(demo.visual.svgDark, /<script/i);
    const lines = new Map(demo.transcript.map(line => [line.id, line]));
    assert.deepEqual(demo.summary.items.map(item => item.kind), ['decision', 'commitment', 'question'], locale);
    for (const item of demo.summary.items) assert.equal(lines.get(item.source.id)?.text, item.original, locale);
    assert.equal(demo.summary.items.at(-1).source.id, demo.transcript.at(-1).id);
    assert.ok(demo.transcript[5].text.includes(demo.summary.items[1].due), locale);
    assert.ok(demo.summary.overview.length >= 1 && demo.summary.overview.every(sentence => sentence.origin === 'template'));
    assert.deepEqual([demo.summary.read, demo.summary.total, demo.summary.model], [demo.transcript.length, demo.transcript.length, null]);
  }
});

test('POST /api/demo-session e /api/locale funcionam em RAM, bloqueiam durante captura e limpam no discard', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-demo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const capture = Object.assign(new EventEmitter(), { start() {}, stop() {} });
  const whisper = { async ensureRunning() { return { started: false }; }, async transcribe() { return ''; }, stop() {} };
  const runtime = createRuntime(
    { ...config, knowledge: { ...config.knowledge, paths: [dir] }, copilot: { ...config.copilot, provider: 'ollama', model: 'llama3.1:8b' } },
    { capture, whisper },
  );
  const { server } = createApp({ runtime, instanceId: 'demo-test', root: new URL('..', import.meta.url).pathname });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await runtime.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  });

  const origin = `http://127.0.0.1:${server.address().port}`;
  const boot = await fetch(origin, { headers: { 'x-meetly-instance': 'demo-test' } });
  const cookie = boot.headers.get('set-cookie').split(';', 1)[0];
  await boot.body.cancel();

  const headers = { cookie, origin, 'content-type': 'application/json' };

  // Static /i18n.js is served under the same local auth/CSP boundary.
  const i18nRes = await fetch(`${origin}/i18n.js`, { headers: { cookie } });
  assert.equal(i18nRes.status, 200);
  assert.match(await i18nRes.text(), /export function applyDomLocale/);

  // Switch locale to EN and load offline sample call (zero Ollama).
  const locRes = await fetch(`${origin}/api/locale`, { method: 'POST', headers, body: JSON.stringify({ locale: 'en' }) });
  assert.equal(locRes.status, 200);
  assert.equal((await locRes.json()).locale, 'en');

  const demoRes = await fetch(`${origin}/api/demo-session`, { method: 'POST', headers, body: JSON.stringify({}) });
  assert.equal(demoRes.status, 200);
  const demoBody = await demoRes.json();
  assert.equal(demoBody.demo, true);
  assert.equal(demoBody.locale, 'en');

  const st = runtime.status();
  assert.equal(st.demo, true);
  assert.equal(st.capturing, false);
  assert.equal(st.phase, 'review');
  assert.equal(st.locale, 'en');
  assert.ok(st.transcriptEntries >= 6);
  assert.equal(st.visualCount, 1);

  // Minutes export reflects EN locale and demo content.
  const minutesRes = await fetch(`${origin}/api/ata`, { headers: { cookie } });
  assert.equal(minutesRes.status, 200);
  assert.match(minutesRes.headers.get('content-disposition'), /minutes-/);
  assert.match(await minutesRes.text(), /# Meeting minutes/);

  // Discard wipes demo session from RAM completely.
  const discRes = await fetch(`${origin}/api/session/discard`, { method: 'POST', headers, body: '{}' });
  assert.equal(discRes.status, 200);
  assert.equal(runtime.status().demo, false);
  assert.equal(runtime.status().transcriptEntries, 0);
  assert.equal(runtime.status().visualCount, 0);

  // During active capture, demo-session is refused with 409 so live calls are never interrupted.
  await runtime.start();
  const blockedRes = await fetch(`${origin}/api/demo-session`, { method: 'POST', headers, body: '{}' });
  assert.equal(blockedRes.status, 409);
});
