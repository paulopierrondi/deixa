import assert from 'node:assert/strict';
import { linkSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { tokenize } from '../src/kb.js';
import { EgressPolicy } from '../src/policy.js';
import { VaultIndex, ftsQuery, ollamaEmbedder, quantize } from '../src/vault-index.js';

const DIMS = 64;
// Sinonimos colapsam no mesmo balde: "semantica" sem sobreposicao lexical.
const SYNONYMS = { automovel: 'carro', veiculo: 'carro', carros: 'carro' };

function hashWord(word) {
  let hash = 2166136261;
  for (const char of word) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0) % DIMS;
}

function fakeEmbedder({ delayMs = 0, model = 'fake' } = {}) {
  const calls = [];
  return {
    model,
    dims: DIMS,
    calls,
    async embed(texts, { kind } = {}) {
      calls.push({ count: texts.length, kind });
      if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));
      return texts.map(text => {
        const vector = new Float32Array(DIMS);
        for (const token of tokenize(text)) vector[hashWord(SYNONYMS[token] ?? token)] += 1;
        return vector;
      });
    },
  };
}

function vault(files = {}) {
  const base = mkdtempSync(join(tmpdir(), 'deixa-vault-'));
  const root = join(base, 'vault');
  mkdirSync(root);
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(join(root, rel, '..'), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return { base, root, dbPath: join(base, 'state', 'index', 'vault.sqlite') };
}

function open(fixture, options = {}) {
  return new VaultIndex({ root: fixture.root, dbPath: fixture.dbPath, ...options });
}

test('sync incremental: adiciona, altera e remove só o que mudou', async () => {
  const fixture = vault({
    'cmdb.md': '# Roadmap CSDM\nO roadmap de CMDB tem quatro fases de saneamento.\n',
    'Projetos/precos.md': '# Cobrança\nSetup cobrado uma vez e mensalidade de suporte.\n',
  });
  const index = open(fixture);
  const first = await index.sync();
  assert.equal(first.files, 2);
  assert.equal(first.changed, 2);
  assert.ok(first.chunks >= 2);
  assert.equal(index.search('roadmap saneamento')[0].source, 'cmdb.md');
  assert.equal(index.search('mensalidade')[0].source, 'Projetos/precos.md');

  const again = await index.sync();
  assert.equal(again.changed, 0);
  assert.equal(again.removed, 0);

  writeFileSync(join(fixture.root, 'cmdb.md'), '# Roadmap CSDM\nAgora o foco é governança de dados e descoberta.\n');
  const future = new Date(Date.now() + 5000);
  utimesSync(join(fixture.root, 'cmdb.md'), future, future);
  const modified = await index.sync();
  assert.equal(modified.changed, 1);
  assert.deepEqual(index.search('saneamento'), []);
  const hit = index.search('descoberta')[0];
  assert.equal(hit.source, 'cmdb.md');
  assert.deepEqual(Object.keys(hit).sort(), ['heading', 'id', 'revision', 'score', 'source', 'text']);
  assert.ok(hit.score > 0);

  rmSync(join(fixture.root, 'Projetos', 'precos.md'));
  const removed = await index.sync();
  assert.equal(removed.removed, 1);
  assert.deepEqual(index.search('mensalidade'), []);
  assert.equal(index.stats().files, 1);

  // Persistencia: reabrir nao reindexa nada.
  index.close();
  const reopened = open(fixture);
  assert.equal((await reopened.sync()).changed, 0);
  assert.equal(reopened.search('descoberta')[0].source, 'cmdb.md');
});

test('arquivo e pasta do índice ficam fechados para outros usuários', async () => {
  const fixture = vault({ 'a.md': '# A\nconteudo qualquer\n' });
  const index = open(fixture);
  await index.sync();
  assert.equal(statSync(fixture.dbPath).mode & 0o777, 0o600);
  assert.equal(statSync(join(fixture.base, 'state', 'index')).mode & 0o777, 0o700);
});

test('exclusões, symlink, hardlink, tamanho e fora da raiz não entram', async () => {
  const fixture = vault({
    'ok.md': '# Ok\npalavra permitida\n',
    'notas.txt': 'texto permitido em txt\n',
    'imagem.png': 'nao e texto',
    '.oculto.md': '# Oculto\npalavra escondida\n',
    '.obsidian/workspace.md': '# Config\npalavra escondida\n',
    '.trash/velho.md': '# Lixo\npalavra escondida\n',
    'attachments/a.md': '# Anexo\npalavra escondida\n',
    'Sub/_attachments/b.md': '# Anexo\npalavra escondida\n',
    'node_modules/pkg/readme.md': '# Pkg\npalavra escondida\n',
    'Arquivo Morto/c.md': '# Morto\npalavra escondida\n',
    'Clientes/Acme/d.md': '# Acme\npalavra escondida\n',
    'Clientes/Beta/e.md': '# Beta\npalavra liberada\n',
    'grande.md': `# Grande\npalavra escondida ${'x'.repeat(4096)}\n`,
  });
  const outside = join(fixture.base, 'fora');
  mkdirSync(outside);
  writeFileSync(join(outside, 'segredo.md'), '# Fora\npalavra escondida\n');
  symlinkSync(outside, join(fixture.root, 'link-pasta'));
  symlinkSync(join(outside, 'segredo.md'), join(fixture.root, 'link-arquivo.md'));
  writeFileSync(join(fixture.base, 'hard.md'), '# Hard\npalavra escondida\n');
  linkSync(join(fixture.base, 'hard.md'), join(fixture.root, 'hard.md'));

  const index = open(fixture, { exclude: ['Arquivo*', 'Clientes/Acme'], maxFileBytes: 2048 });
  const result = await index.sync();
  assert.equal(result.files, 3);
  assert.deepEqual(index.search('escondida'), []);
  const sources = index.search('palavra permitida liberada texto', 10).map(hit => hit.source).sort();
  assert.deepEqual(sources, ['Clientes/Beta/e.md', 'notas.txt', 'ok.md']);
});

test('allowConfidential=false deixa a pasta confidencial de fora', async () => {
  const fixture = vault({ 'confidencial/conta.md': '# Conta\nnumero da conta do cliente\n', 'pub.md': '# Pub\nnumero publico\n' });
  const index = open(fixture, { allowConfidential: false });
  await index.sync();
  assert.deepEqual(index.search('numero', 10).map(hit => hit.source), ['pub.md']);
});

test('trecho com credencial é descartado e contado', async () => {
  const fixture = vault({
    'infra.md': '# Acesso\napi_key: sk_live_abcdef123456\n\n# Arquitetura\nO gateway roteia o trafego interno.\n',
  });
  const index = open(fixture);
  const result = await index.sync();
  assert.equal(result.skippedSecret, 1);
  assert.deepEqual(index.search('acesso api_key sk_live_abcdef123456'), []);
  assert.equal(index.search('gateway')[0].heading, 'Arquitetura');
});

test('consulta com pontuação, aspas e acento não quebra o FTS e ignora diacríticos', async () => {
  const fixture = vault({
    'a.md': '# Plano de ação\nA ação corretiva começa na segunda.\n',
    'b.md': '# Notas\nproposta de automacao sem acento\n',
  });
  const index = open(fixture);
  await index.sync();
  for (const query of ['"ação" OR (NEAR AND) * ^ -- \'"', 'col:valor "aberto', 'NOT AND OR', '"""', '?!', '', '   ']) {
    assert.doesNotThrow(() => index.search(query), query);
  }
  assert.deepEqual(index.search(''), []);
  assert.deepEqual(index.search('?!'), []);
  assert.equal(index.search('acao')[0].source, 'a.md');
  assert.equal(index.search('automação')[0].source, 'b.md');
  assert.equal(index.search('"Ação"; drop table chunks; --')[0].source, 'a.md');
  assert.equal(ftsQuery('Ação "x" CMDB'), '"acao" OR "cmdb"');
});

test('busca híbrida traz trecho semântico sem sobreposição lexical', async () => {
  const fixture = vault({
    'frota.md': '# Frota\nRenovação dos carros e veiculo da diretoria.\n',
    'cmdb.md': '# CMDB\nSaneamento de itens de configuracao.\n',
    'rh.md': '# RH\nPlano de ferias da equipe.\n',
  });
  const embedder = fakeEmbedder();
  const index = open(fixture, { embedder });
  await index.sync();
  assert.deepEqual(index.search('automovel'), []);
  assert.equal(await index.embedPending({ batch: 2 }), 3);
  assert.equal(index.stats().embedded, 3);
  assert.equal(await index.embedPending(), 0);

  const [vector] = await embedder.embed(['automovel'], { kind: 'query' });
  assert.equal(index.search('automovel', 3, { vector })[0].source, 'frota.md');
  const hybrid = await index.searchHybrid('automovel');
  assert.equal(hybrid[0].source, 'frota.md');
  assert.equal(embedder.calls.at(-1).kind, 'query');

  // Arquivo alterado: vetor antigo sai da matriz e o novo trecho fica pendente.
  writeFileSync(join(fixture.root, 'frota.md'), '# Frota\nContrato de telefonia movel.\n');
  const future = new Date(Date.now() + 5000);
  utimesSync(join(fixture.root, 'frota.md'), future, future);
  await index.sync();
  assert.ok(!index.search('automovel', 3, { vector }).some(hit => hit.source === 'frota.md'));
  assert.equal(await index.embedPending(), 1);
});

test('busca híbrida cai para BM25 quando o embedder demora ou falha', async () => {
  const fixture = vault({ 'a.md': '# Roadmap\nroadmap de CMDB\n' });
  const index = open(fixture, { embedder: fakeEmbedder() });
  await index.sync();
  await index.embedPending();
  index.embedder = { model: 'fake', dims: DIMS, embed: () => new Promise(() => {}) };
  const started = Date.now();
  const hits = await index.searchHybrid('roadmap', 6, { timeoutMs: 50 });
  assert.ok(Date.now() - started < 1000);
  assert.equal(hits[0].source, 'a.md');
  index.embedder = { model: 'fake', dims: DIMS, embed: async () => { throw new Error('offline'); } };
  assert.equal((await index.searchHybrid('roadmap'))[0].source, 'a.md');
  assert.deepEqual(await index.searchHybrid('   '), []);
});

test('trocar o modelo de embedding invalida os vetores', async () => {
  const fixture = vault({ 'a.md': '# A\nroadmap\n' });
  const index = open(fixture, { embedder: fakeEmbedder() });
  await index.sync();
  await index.embedPending();
  assert.equal(index.stats().embedded, 1);
  index.close();
  const same = open(fixture, { embedder: fakeEmbedder() });
  assert.equal(same.stats().embedded, 1);
  same.close();
  const other = open(fixture, { embedder: fakeEmbedder({ model: 'outro' }) });
  assert.equal(other.stats().embedded, 0);
});

test('AbortSignal interrompe o sync sem apagar o que não foi visto', async () => {
  const files = {};
  for (let i = 0; i < 50; i += 1) files[`n${i}.md`] = `# Nota ${i}\nconteudo numero ${i}\n`;
  const fixture = vault(files);
  const index = open(fixture);
  const before = new AbortController();
  before.abort();
  await assert.rejects(index.sync({ signal: before.signal }), { name: 'AbortError' });

  const controller = new AbortController();
  const running = index.sync({ signal: controller.signal, yieldEvery: 5 });
  setImmediate(() => controller.abort());
  await assert.rejects(running, { name: 'AbortError' });
  const partial = index.stats().files;
  assert.ok(partial > 0 && partial < 50, `parcial ${partial}`);

  const full = await index.sync();
  assert.equal(full.files, 50);
  assert.equal(full.removed, 0);
  assert.equal(full.changed, 50 - partial);
});

test('quantize normaliza e escala para int8', () => {
  const out = quantize(Float32Array.from([3, 4, 0]), 4);
  assert.deepEqual([...out], [76, 102, 0, 0]);
});

test('ollamaEmbedder trunca, normaliza, prefixa e só fala com loopback', async () => {
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    const embeddings = JSON.parse(init.body).input.map(() => Array.from({ length: 768 }, (_, i) => (i < 2 ? 3 + i : 0.5)));
    return new Response(JSON.stringify({ embeddings }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const embedder = ollamaEmbedder({ fetchImpl, dims: 4 });
  const [vector] = await embedder.embed(['roadmap'], { kind: 'query' });
  assert.equal(requests[0].url, 'http://127.0.0.1:11434/api/embed');
  assert.deepEqual(requests[0].body.input, ['search_query: roadmap']);
  assert.equal(requests[0].body.model, 'nomic-embed-text');
  assert.equal(vector.length, 4);
  const norm = Math.hypot(...vector);
  assert.ok(Math.abs(norm - 1) < 1e-6);
  await embedder.embed(['doc']);
  assert.deepEqual(requests[1].body.input, ['search_document: doc']);

  const consented = new EgressPolicy();
  consented.consent({ confirmed: true, dataClass: 'public' });
  assert.throws(() => ollamaEmbedder({ baseUrl: 'https://api.example.com', fetchImpl }));
  assert.throws(() => ollamaEmbedder({ baseUrl: 'https://api.example.com', policy: consented, fetchImpl }));
  assert.throws(() => ollamaEmbedder({ baseUrl: 'http://10.0.0.5:11434', fetchImpl }));
  assert.throws(() => ollamaEmbedder({ baseUrl: 'http://127.0.0.1:8080', fetchImpl }));
  assert.throws(() => ollamaEmbedder({ baseUrl: 'http://user:pw@127.0.0.1:11434', fetchImpl }));
  assert.ok(ollamaEmbedder({ baseUrl: 'http://localhost:11435', fetchImpl }));

  const short = ollamaEmbedder({ fetchImpl: async () => new Response(JSON.stringify({ embeddings: [[1, 2]] })), dims: 4 });
  await assert.rejects(short.embed(['x']));
  const failing = ollamaEmbedder({ fetchImpl: async () => new Response('no', { status: 500 }) });
  await assert.rejects(failing.embed(['x']), /500/);
});
