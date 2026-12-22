// Executa o web/app.js de verdade num DOM mínimo: a reunião só conta como salva se a transcrição saiu.
import assert from 'node:assert/strict';
import test from 'node:test';

function node() {
  const listeners = {};
  const base = {
    dataset: {}, style: {}, attrs: {}, children: [], listeners, title: '', textContent: '', value: '', hidden: false, checked: false,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
    getAttribute(name) { return this.attrs[name] ?? null; },
    setAttribute(name, value) { this.attrs[name] = String(value); },
    removeAttribute(name) { delete this.attrs[name]; },
    hasAttribute(name) { return name in this.attrs; },
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; },
    querySelector: () => null,
    querySelectorAll: () => [],
    parentElement: null,
    closest: () => ({ querySelector: () => node() }),
  };
  return new Proxy(base, { get: (target, key) => (key in target || typeof key !== 'string' ? target[key] : () => node()) });
}

const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => { const timer = realSetInterval(...args); timer.unref?.(); return timer; };
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
define('HTMLElement', class {});
define('HTMLInputElement', class {});
let loads = 0;

async function open({ native = true, transcript = [], transcriptFails = false } = {}) {
  const byId = new Map();
  const get = (id) => { if (!byId.has(id)) byId.set(id, node()); return byId.get(id); };
  const sent = [];
  const windowListeners = {};
  const sources = [];
  const document = Object.assign(node(), { getElementById: get, createElement: () => node(), documentElement: node(), querySelector: (selector) => get(selector), querySelectorAll: () => [] });
  define('document', document);
  define('window', { addEventListener: (type, fn) => { (windowListeners[type] ??= []).push(fn); }, confirm: () => true, matchMedia: () => ({ matches: false, addEventListener() {} }) });
  define('webkit', native ? { messageHandlers: { deixa: { postMessage: (m) => sent.push(m) } } } : undefined);
  define('navigator', { clipboard: { writeText: async () => {} } });
  define('localStorage', { getItem: () => null, setItem() {} });
  define('EventSource', class { static CLOSED = 2; constructor() { this.handlers = {}; sources.push(this); } addEventListener(type, fn) { this.handlers[type] = fn; } });
  const replies = { '/api/knowledge/save-meeting': { ok: true, file: 'confidencial/reunioes/x.md' }, '/api/transcript': { sessionId: 's1', transcript, answers: [] } };
  define('fetch', async (path) => {
    const ok = !(transcriptFails && path === '/api/transcript');
    return { ok, status: ok ? 200 : 500, text: async () => '# Ata\n', json: async () => replies[path] ?? { ok: true } };
  });
  loads += 1;
  await import(`../web/app.js?load=${loads}`);

  const status = (extra = {}) => sources[0].handlers.status({ data: JSON.stringify({ sessionId: 's1', phase: 'review', capturing: false,
    transcriptEntries: 3, stats: { segments: 3 }, config: {}, features: {}, autopilot: {}, archive: [], locale: 'pt-BR', ...extra }) });
  const click = async (element) => {
    let prevented = false;
    const event = { target: { closest: () => element }, preventDefault: () => { prevented = true; }, detail: 1 };
    for (const fn of document.listeners.click ?? []) fn(event);
    for (const fn of element.listeners.click ?? []) await fn(event);
    return prevented ? null : element.href;
  };
  // O app nativo devolve o caminho do download que terminou; "Salvar como" cancelado não devolve nada.
  const saved = (path, name = 'arquivo.md') => { for (const fn of windowListeners['deixa:saved'] ?? []) fn({ detail: { name, path } }); };
  const unsaved = () => sent.filter((m) => m.type === 'state').at(-1)?.entries;
  const toasts = () => [get('toasts-info'), get('toasts-error')].flatMap((list) => list.children).map((toast) => toast.children[0].textContent);
  return { get, sent, status, click, saved, unsaved, toasts };
}

const pathOf = (href) => new URL(href, 'http://127.0.0.1').pathname;

test('Copiar ata não marca a reunião como salva e avisa que a transcrição não vai junto', async () => {
  for (const id of ['copy-minutes', 'review-copy']) {
    const app = await open();
    app.status();
    await app.click(app.get(id));
    assert.equal(app.sent.some((m) => m.type === 'copy'), true);
    assert.equal(app.unsaved(), 3, id);
    assert.match(app.toasts().join(' '), /transcrição não está incluída e continua sem salvar/, id);
  }
});

test('o aviso da cópia sai em inglês quando a interface está em inglês', async () => {
  const app = await open();
  app.status({ locale: 'en' });
  await app.click(app.get('review-copy'));
  assert.match(app.toasts().join(' '), /transcript is not included and is still unsaved/);
});

test('Salvar na base não marca como salva e avisa', async () => {
  for (const [locale, warning] of [['pt-BR', /transcrição não está incluída e continua sem salvar/], ['en', /transcript is not included and is still unsaved/]]) {
    const app = await open();
    app.status({ locale });
    await app.click(app.get('review-save'));
    assert.equal(app.unsaved(), 3);
    assert.match(app.toasts().join(' '), warning);
  }
});

test('exportar respostas ou diagrama não marca a reunião como salva', async () => {
  const app = await open();
  app.status();
  await app.click(app.get('export-answers'));
  app.saved('/api/respostas', 'respostas.md');
  app.saved('/api/visuals/abcdefgh/svg', 'diagrama-deixa.svg');
  app.saved(undefined);
  assert.equal(app.unsaved(), 3);
});

test('Baixar ata marca como salvo só o que existia no clique', async () => {
  for (const id of ['download-minutes', 'review-download']) {
    const app = await open();
    app.status();
    const href = await app.click(app.get(id));
    assert.match(pathOf(href), /^\/api\/ata-completa\/\d+$/);
    assert.equal(app.unsaved(), 3, 'antes de o arquivo ser gravado');
    app.saved(pathOf(href));
    assert.equal(app.unsaved(), 0, id);
  }
  const late = await open();
  late.status();
  const href = await late.click(late.get('review-download'));
  late.status({ transcriptEntries: 4, stats: { segments: 4 } });
  late.saved(pathOf(href));
  assert.equal(late.unsaved(), 4, 'fala que chegou depois do clique continua sem salvar');
});

test('"Salvar como" cancelado e downloads sobrepostos contam só o arquivo que terminou', async () => {
  const app = await open();
  app.status();
  await app.click(app.get('review-download')); // cancelado: nunca volta
  app.status({ transcriptEntries: 5, stats: { segments: 5 } });
  const second = await app.click(app.get('review-download'));
  app.saved('/api/respostas');
  assert.equal(app.unsaved(), 5);
  app.saved(pathOf(second));
  assert.equal(app.unsaved(), 0);

  const overlap = await open();
  overlap.status();
  const first = await overlap.click(overlap.get('review-download'));
  overlap.status({ transcriptEntries: 5, stats: { segments: 5 } });
  const newer = await overlap.click(overlap.get('review-download'));
  overlap.saved(pathOf(first));
  assert.equal(overlap.unsaved(), 5, 'só o primeiro terminou');
  overlap.saved(pathOf(newer));
  assert.equal(overlap.unsaved(), 0);
});

const EARLIER = { id: '11111111-2222-3333-4444-555555555555', segments: 2, entries: 2, startedAt: 1, endedAt: 2 };
const archivedLink = (app) => app.get('archive-list').children[0].children[1].children[0];

test('reunião anterior só conta como salva quando o download dela termina', async () => {
  const app = await open();
  app.status({ archive: [EARLIER] });
  assert.equal(app.unsaved(), 5);
  await app.click(archivedLink(app));
  app.saved('/api/respostas');
  assert.equal(app.unsaved(), 5, 'outro arquivo gravado não vale por ela');
  const current = await app.click(app.get('download-minutes'));
  app.saved(`/api/ata/${EARLIER.id}`);
  assert.equal(app.unsaved(), 3);
  app.saved(pathOf(current));
  assert.equal(app.unsaved(), 0);
});

test('no navegador o clique em Baixar ata vale; copiar, respostas e Salvar na base não', async () => {
  const app = await open({ native: false });
  app.status({ archive: [EARLIER] });
  const warned = async () => { await app.click(app.get('review-copy')); return app.toasts().join(' '); };
  await app.click(app.get('export-answers'));
  await app.click(app.get('review-save'));
  assert.match(await warned(), /continua sem salvar/);
  await app.click(app.get('download-minutes'));
  await app.click(app.get('copy-minutes'));
  const last = app.toasts().at(-1);
  assert.match(last, /transcrição não está incluída/);
  assert.doesNotMatch(last, /sem salvar/, 'depois de baixar, a transcrição já saiu');
});

const falas = (total) => Array.from({ length: total }, (_, i) => ({ id: `f${i}`, speaker: i % 2 ? 'me' : 'remote', text: `fala ${i + 1}`, at: i }));
const hundred = { transcriptEntries: 100, stats: { segments: 100 } };
// Depois de recarregar, a tela só tem as últimas 60 falas (é o que /events reenvia).
function reloadedScreen(app, all) {
  app.get('transcript').querySelectorAll = () => all.slice(-60).map((entry) => ({ querySelector: () => ({ textContent: entry.text }) }));
}
const copied = (app) => app.sent.filter((m) => m.type === 'copy').at(-1)?.text.split('\n') ?? [];

test('copiar a transcrição depois de recarregar leva todas as falas, não só as da tela', async () => {
  const all = falas(100);
  const app = await open({ transcript: all });
  reloadedScreen(app, all);
  app.status(hundred);
  await app.click(app.get('copy-transcript'));
  assert.equal(copied(app).length, 100);
  assert.equal(copied(app)[0], 'eles: fala 1');
  assert.equal(copied(app)[99], 'eu: fala 100');
  assert.equal(app.unsaved(), 0);
});

test('se as falas não vierem do servidor, nada é copiado nem marcado como salvo', async () => {
  const all = falas(100);
  const app = await open({ transcript: all, transcriptFails: true });
  reloadedScreen(app, all);
  app.status(hundred);
  await app.click(app.get('copy-transcript'));
  assert.deepEqual(copied(app), []);
  assert.equal(app.unsaved(), 100);
  assert.match(app.toasts().join(' '), /Não foi possível copiar/);
});

test('copiar a transcrição de outra reunião não marca a que está na tela', async () => {
  const app = await open({ transcript: falas(2) });
  app.status({ sessionId: 's2' });
  await app.click(app.get('copy-transcript'));
  assert.equal(app.unsaved(), 3);
});
