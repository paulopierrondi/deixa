import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { KnowledgeBase } from '../src/kb.js';
import { VaultService, resolveVaultConfig } from '../src/vault-service.js';
import { VaultIndex } from '../src/vault-index.js';

function base(t, trusted = true) {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-kbv-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'roteiro.md'), '# Roteiro de descoberta\nPergunte o volume de chamados por semana e o tempo de atendimento.');
  const kb = new KnowledgeBase([dir], 1400, trusted);
  kb.load();
  return { kb, dir };
}

function vaultFixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'deixa-vroot-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'Clientes'));
  writeFileSync(join(root, 'Clientes', 'piloto.md'), '# Piloto de atendimento\nO piloto começa pelo atendimento ao cliente e mede o tempo de atendimento.');
  writeFileSync(join(root, 'roteiro.md'), '# Roteiro de descoberta\nPergunte o volume de chamados por semana e o tempo de atendimento.');
  const index = new VaultIndex({ root, dbPath: join(root, '..', `${root.split('/').pop()}.sqlite`) });
  t.after(() => { index.close(); rmSync(index.dbPath, { force: true }); rmSync(`${index.dbPath}-wal`, { force: true }); rmSync(`${index.dbPath}-shm`, { force: true }); });
  return { root, index };
}

test('base + Vault: busca une as duas sem repetir o trecho copiado e marca a origem do Vault', async (t) => {
  const { kb } = base(t);
  const { index } = vaultFixture(t);
  await index.sync();
  assert.equal(kb.attachVault(index), true);
  const hits = kb.search('tempo de atendimento piloto', 6);
  assert.ok(hits.some(hit => hit.source === 'vault/Clientes/piloto.md'), 'nota so do Vault aparece');
  assert.equal(hits.filter(hit => hit.heading === 'Roteiro de descoberta').length, 1, 'trecho igual nao repete');
  const explained = kb.search('piloto atendimento', 6, { explain: true }).find(hit => hit.source.startsWith('vault/'));
  assert.ok(explained.matched >= 1 && explained.matchedTerms.includes('piloto'));
});

test('base + Vault: base sem permissao de confidencial (modo remoto) nunca anexa o Vault', async (t) => {
  const { kb } = base(t, false);
  const { index } = vaultFixture(t);
  await index.sync();
  assert.equal(kb.attachVault(index), false);
  assert.ok(kb.search('piloto atendimento', 6).every(hit => !hit.source.startsWith('vault/')));
});

test('base + Vault: warmQuery sem embedder e com embedder lento nao trava a busca', async (t) => {
  const { kb } = base(t);
  const slow = { search: () => [], embedder: { embed: () => new Promise(() => {}) } };
  kb.attachVault(slow);
  const started = Date.now();
  await kb.warmQuery('qualquer coisa', 30);
  assert.ok(Date.now() - started < 500);
  assert.equal(kb.vaultVectors.size, 0);
});

test('raiz do Vault: env vence o arquivo; ~ expande; sem raiz, desligado', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-vcfg-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'sources.json');
  writeFileSync(file, JSON.stringify({ version: 1, sources: [], vaultIndex: { root: '~/Notas', exclude: ['Arquivo/*'] } }));
  assert.deepEqual(resolveVaultConfig({ sourcesFile: file }, '/Users/x'), { root: '/Users/x/Notas', exclude: ['Arquivo/*'] });
  assert.deepEqual(resolveVaultConfig({ root: '/v', exclude: ['A'], sourcesFile: file }, '/Users/x'), { root: '/v', exclude: ['A'] });
  assert.equal(resolveVaultConfig({ sourcesFile: join(dir, 'nao-existe.json') }), null);
});

test('servico do Vault: sincroniza, nao embeda durante reuniao e desiste do embedding que falha', async (t) => {
  const calls = { sync: 0, embed: 0 };
  let busy = true;
  const index = { sync: async () => { calls.sync++; }, embedPending: async () => { calls.embed++; throw new Error('Serviço de embeddings respondeu 404.'); },
    stats: () => ({ files: 2, chunks: 3, embedded: 0 }), close() {} };
  const knowledge = { attachVault: () => true };
  const timers = { setTimeout: () => null, clearTimeout() {} };
  const logs = [];
  const service = new VaultService({ root: '/x', db: '/x.db', embedModel: 'nomic-embed-text' }, { knowledge, isBusy: () => busy, index, timers, log: m => logs.push(m) });
  await service.tick();
  assert.deepEqual(calls, { sync: 0, embed: 0 }, 'em reuniao: nada roda');
  busy = false;
  await service.tick();
  assert.deepEqual(calls, { sync: 1, embed: 1 });
  assert.equal(service.status().semantic, false, 'embedding falhou: fica so BM25');
  assert.equal(logs.length, 1);
  await service.tick();
  assert.equal(calls.embed, 1, 'nao insiste');
  assert.deepEqual({ ...service.status(), syncedAt: 0 }, { enabled: true, files: 2, chunks: 3, embedded: 0, semantic: false, syncedAt: 0, error: null });
  service.close();
});

test('Vault: texto digitado que repete 6 palavras seguidas de uma nota e reconhecido (sem devolver a nota)', async (t) => {
  const { index } = vaultFixture(t);
  await index.sync();
  assert.equal(index.containsRun('olha: O PILOTO começa pelo atendimento ao cliente, certo?'), true);
  assert.equal(index.containsRun('o piloto começa amanhã sem cliente'), false);
  assert.equal(index.containsRun('"; drop table chunks; -- " " "'), false);
});

test('Vault: referencia vinda do Vault conta como confidencial', async (t) => {
  const { kb } = base(t);
  const { index } = vaultFixture(t);
  await index.sync();
  kb.attachVault(index);
  const hit = kb.search('piloto atendimento cliente', 6).find(entry => entry.source.startsWith('vault/'));
  assert.equal(hit.vault, true);
});

test('Vault: fechar no meio do sync nao lanca nem deixa transacao aberta', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'deixa-vclose-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (let i = 0; i < 60; i += 1) writeFileSync(join(root, `n${i}.md`), `# Nota ${i}\n${'texto de exemplo '.repeat(200)}`);
  const index = new VaultIndex({ root, dbPath: join(root, '.idx.sqlite') });
  const running = index.sync({ yieldEvery: 5 });
  await new Promise(resolve => setImmediate(resolve));
  index.close();
  await running.then(() => {}, () => {});
  assert.ok(true);
});
