import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createApp, HttpError } from '../src/http-app.js';

const ID = 'meeting-0001';
const root = new URL('..', import.meta.url).pathname;

async function setup(t) {
  const calls = [];
  const note = (name, value) => (...args) => { calls.push([name, ...args]); return value; };
  const missing = () => { throw new HttpError(404, 'Reunião não encontrada.'); };
  const runtime = Object.assign(new EventEmitter(), {
    meetingDetail: id => (id === ID ? { id, summary: { state: 'ready' } } : missing()),
    meetingLines: id => (id === ID ? { id, lines: [] } : missing()),
    summarize: id => { if (id !== ID) throw new HttpError(409, 'O resumo só roda com o modelo local.', 'provider'); return { summary: { state: 'queued' } }; },
    cancelSummary: note('cancel', { summary: { state: 'none' } }),
    summaryItem: note('item', { item: { id: 'd-1' }, summary: {} }),
    summaryReviewed: note('reviewed', { summary: {}, tally: { v: 1 } }),
    setSummaryAuto: note('auto', { summaryAuto: true }),
  });
  const { server } = createApp({ runtime, instanceId: 'summary-test', root });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const boot = await fetch(origin, { headers: { 'x-meetly-instance': 'summary-test' } });
  const cookie = boot.headers.get('set-cookie').split(';', 1)[0];
  await boot.body.cancel();
  const get = (path, headers = { cookie }) => fetch(`${origin}${path}`, { headers });
  const post = (path, body, auth = cookie) => fetch(`${origin}${path}`, { method: 'POST',
    headers: { ...(auth ? { cookie: auth } : {}), origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { get, post, calls };
}

const POSTS = [
  ['/api/meetings/summarize', { id: ID }], ['/api/meetings/summary/cancel', { id: ID }],
  ['/api/meetings/item', { id: ID, itemId: 'd-1', action: 'edit', text: 'x', ownerName: '', due: '' }],
  ['/api/meetings/reviewed', { id: ID, missed: 1 }], ['/api/summary/auto', { enabled: true }],
];

test('sem cookie é 401; campo desconhecido ou tipo errado é 400; query string é recusada', async (t) => {
  const { get, post, calls } = await setup(t);
  for (const path of [`/api/meetings/${ID}`, `/api/meetings/${ID}/lines`]) assert.equal((await get(path, {})).status, 401, path);
  for (const [path, body] of POSTS) {
    assert.equal((await post(path, body, null)).status, 401, path);
    assert.equal((await post(path, { ...body, extra: 1 })).status, 400, path);
  }
  const bad = [
    ['/api/meetings/summarize', { id: 3 }], ['/api/meetings/summary/cancel', {}],
    ['/api/meetings/item', { id: ID, itemId: 'd-1', action: 'edit', text: 'a'.repeat(601) }],
    ['/api/meetings/item', { id: ID, itemId: 'd-1', action: 'edit', ownerName: 'a'.repeat(61) }],
    ['/api/meetings/item', { id: ID, itemId: 'd-1', action: 'edit', due: 'a'.repeat(81) }],
    ['/api/meetings/reviewed', { id: ID, missed: '1' }], ['/api/summary/auto', { enabled: 'sim' }],
  ];
  for (const [path, body] of bad) assert.equal((await post(path, body)).status, 400, `${path} ${Object.keys(body)}`);
  assert.equal((await get(`/api/meetings/${ID}?x=1`)).status, 400);
  assert.equal(calls.length, 0);
});

test('404 para id desconhecido ou fora do padrão e 409 com code provider', async (t) => {
  const { get, post } = await setup(t);
  for (const path of ['/api/meetings/outra-reuniao', '/api/meetings/outra-reuniao/lines', '/api/meetings/curto', `/api/meetings/${ID}/outro`]) {
    assert.equal((await get(path)).status, 404, path);
  }
  const refused = await post('/api/meetings/summarize', { id: 'outra' });
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).code, 'provider');
});

test('caminho feliz: cada rota chama o runtime com os campos certos', async (t) => {
  const { get, post, calls } = await setup(t);
  assert.equal((await (await get(`/api/meetings/${ID}`)).json()).summary.state, 'ready');
  assert.deepEqual((await (await get(`/api/meetings/${ID}/lines`)).json()).lines, []);
  for (const [path, body] of POSTS) {
    const response = await post(path, body);
    assert.equal(response.status, 200, path);
    assert.equal((await response.json()).ok, true);
  }
  assert.deepEqual(calls, [['cancel', ID], ['item', POSTS[2][1]], ['reviewed', ID, 1], ['auto', true]]);
});

test('os dois arquivos novos da revisão entram na lista de estáticos', () => {
  const source = readFileSync(new URL('../src/http-app.js', import.meta.url), 'utf8');
  for (const name of ['review-ui.js', 'review-screen.js']) assert.ok(source.includes(`'/${name}': ['${name}'`), name);
});
