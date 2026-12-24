import assert from 'node:assert/strict';
import test from 'node:test';

import { applyCorrections, buildCorrections, parseCorrectionPairs, spokenVariants } from '../src/asr-corrections.js';

test('grafia: CamelCase, nome composto e sigla sem vogal voltam a grafia canonica', () => {
  const table = buildCorrections({ terms: ['ServiceNow', 'Now Assist', 'CMDB', 'CSDM', 'GitHub', 'TestFlight'] });
  const out = applyCorrections('a gente usa o service now com now assist e a cmdb no csdm, o git hub e o test-flight', table);
  assert.equal(out, 'a gente usa o ServiceNow com Now Assist e a CMDB no CSDM, o GitHub e o TestFlight');
});

test('grafia: sigla que pode ser palavra nunca vira maiuscula, e termo dentro de palavra nao casa', () => {
  assert.deepEqual(spokenVariants('ATA'), [], 'ata e palavra');
  assert.deepEqual(spokenVariants('SEM'), []);
  assert.deepEqual(spokenVariants('IRM'), ['irm'], 'uma vogal so: sigla');
  const table = buildCorrections({ terms: ['IRM', 'Deixa'] });
  assert.equal(applyCorrections('a firma deixa o irm para depois', table), 'a firma deixa o IRM para depois');
});

test('grafia: pares curados com acento casam sem acento e vencem o termo derivado', () => {
  const pairs = parseCorrectionPairs('# erros do meu sotaque\nsérvice nau => ServiceNow\nnau assiste => Now Assist\nlinha ruim\nigual => igual\n');
  assert.deepEqual(pairs, [['sérvice nau', 'ServiceNow'], ['nau assiste', 'Now Assist']]);
  const table = buildCorrections({ terms: ['ServiceNow'], pairs });
  assert.equal(applyCorrections('Servisse, o service nau e o nau assiste.', table), 'Servisse, o ServiceNow e o Now Assist.');
});

test('grafia: texto vazio, sem tabela ou com acentos e emoji fica intacto fora do termo', () => {
  const table = buildCorrections({ terms: ['ServiceNow'] });
  assert.equal(applyCorrections('', table), '');
  assert.equal(applyCorrections('ação 🙂 service now já', []), 'ação 🙂 service now já');
  assert.equal(applyCorrections('ação 🙂 service now já', table), 'ação 🙂 ServiceNow já');
});

test('grafia: nome proprio de uma palavra so corrige se veio do vocabulario curado', () => {
  assert.equal(applyCorrections('notas no obsidian; ele deixa', buildCorrections({ curated: ['Obsidian'], terms: ['Deixa'] })), 'notas no Obsidian; ele deixa');
  assert.equal(applyCorrections('notas no obsidian', buildCorrections({ terms: ['Obsidian'] })), 'notas no obsidian');
});

test('grafia: 400 regras num texto de 2 mil caracteres custam poucos milissegundos (roda a cada rascunho)', () => {
  const terms = Array.from({ length: 400 }, (_, i) => `Termo${String.fromCharCode(65 + (i % 26))}x${i}Y`);
  const table = buildCorrections({ terms: [...terms, 'TestFlight'] });
  const text = ('o build vai para o test flight e a equipe revisa o plano de ação com calma; ').repeat(28).slice(0, 2000);
  applyCorrections(text, table);
  const started = performance.now();
  for (let i = 0; i < 20; i += 1) applyCorrections(text, table);
  const each = (performance.now() - started) / 20;
  assert.ok(each < 5, `${each.toFixed(2)} ms por chamada`);
  assert.match(applyCorrections(text, table), /TestFlight/);
});
