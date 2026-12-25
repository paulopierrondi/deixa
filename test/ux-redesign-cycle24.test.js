// Ciclos 24–25: re-localização instantânea de nós dinâmicos (#answer e #briefings), trilho de múltiplos diagramas compacto e aria-current em busca ⌘K.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { formatVisualMoreUi, reLocalizeDynamicNodes } from '../web/i18n.js';
import { createRuntime } from '../src/runtime.js';
import { config as baseConfig } from '../src/config.js';

const root = new URL('..', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('reLocalizeDynamicNodes alterna rótulos já renderizados de #answer e #briefings entre PT-BR e EN', () => {
  const nodes = [
    { dataset: { i18nRole: 'copy-card' }, textContent: 'copiar' },
    { dataset: { i18nRole: 'ungrounded' }, textContent: 'sem fonte na sua base' },
    { dataset: { i18nRole: 'authority' }, textContent: 'Autoridade: ' },
    { dataset: { i18nRole: 'sources', sources: 'roi.md' }, textContent: 'base: roi.md' },
    { dataset: { i18nRole: 'consulted', count: '3' }, textContent: 'Trechos consultados (3)' },
    { dataset: { i18nRole: 'follow-up' }, textContent: 'Aprofundar…' },
    { dataset: { i18nRole: 'prov-base' }, textContent: 'Da sua base' },
    { dataset: { i18nRole: 'preview-now' }, textContent: 'da sua base, agora:' },
    { dataset: { i18nRole: 'action-tag', actionPt: 'Resposta' }, textContent: 'Resposta' },
    { dataset: { i18nRole: 'answer-done', elapsedSec: '2.4' }, textContent: 'respondida em 2,4 s' },
    { dataset: { i18nRole: 'question-head', question: 'Qual SLA?', trigger: 'manual', actionPt: 'Resposta' }, textContent: 'Resposta: Qual SLA?' },
  ];
  const doc = { querySelectorAll: () => nodes };
  reLocalizeDynamicNodes(doc, 'en');
  assert.deepEqual(nodes.map(n => n.textContent), [
    'copy', 'not in your knowledge base', 'Authority: ', 'source: roi.md',
    'Consulted notes (3)', 'Follow up…', 'From your notes',
    'from your notes, now:', 'Answer', 'answered in 2.4 s', 'Answer: Qual SLA?',
  ]);
  reLocalizeDynamicNodes(doc, 'pt-BR');
  assert.deepEqual(nodes.map(n => n.textContent), [
    'copiar', 'sem fonte na sua base', 'Autoridade: ', 'base: roi.md',
    'Trechos consultados (3)', 'Aprofundar…', 'Da sua base',
    'da sua base, agora:', 'Resposta', 'respondida em 2,4 s', 'Resposta: Qual SLA?',
  ]);
});

test('formatVisualMoreUi e trilho de visuais recolhem diagramas anteriores para preservar altura da Resposta', () => {
  assert.equal(formatVisualMoreUi(1, false, 'pt-BR'), '+ 1 diagrama anterior ▾');
  assert.equal(formatVisualMoreUi(2, false, 'pt-BR'), '+ 2 diagramas anteriores ▾');
  assert.equal(formatVisualMoreUi(2, true, 'pt-BR'), 'Ocultar anteriores ▴');
  assert.equal(formatVisualMoreUi(1, false, 'en'), '+ 1 earlier diagram ▾');
  assert.equal(formatVisualMoreUi(3, false, 'en'), '+ 3 earlier diagrams ▾');
  const feat = read('web/features-ui.js');
  assert.match(feat, /target\.setAttribute\('aria-current', 'true'\)/);
  assert.match(feat, /ui\.visualsShowAll \? ui\.visuals\.slice\(0, 6\) : ui\.visuals\.slice\(0, 1\)/);
});

test('openSession preserva modo e tema escolhidos antes de iniciar a captura (idle -> start) e zera entre reuniões', async () => {
  const capture = {
    running: false, positions: { remote: 0, me: 0 },
    on() {}, off() {},
    async start() { this.running = true; },
    async stop() { this.running = false; },
  };
  const cfg = {
    ...baseConfig,
    asr: { ...baseConfig.asr, autostart: false },
    knowledge: { ...baseConfig.knowledge, paths: [], sourcesFile: '' },
    vault: { ...baseConfig.vault, root: '', db: '', embedModel: '' },
    llmLane: { enabled: false },
    copilot: { ...baseConfig.copilot, provider: 'ollama', model: 'gemma4:12b-it-qat', autoAnswer: false },
    insights: { ...baseConfig.insights, enabled: false },
  };
  const whisper = {
    async ensureRunning() { return { started: false }; },
    stop() {},
  };
  const runtime = createRuntime(cfg, { capture, whisper, lightInstalled: () => true });
  try {
    runtime.setFeatures({ mode: 'estudo' });
    runtime.updateRadarContext({ theme: 'RAG Local', goal: 'Medir latência' });
    await runtime.openSession();
    assert.equal(runtime.context.mode, 'estudo');
    assert.equal(runtime.context.theme, 'RAG Local');
    assert.equal(runtime.context.goal, 'Medir latência');

    // Encerrar (review) e iniciar nova reunião zera contexto da anterior
    await runtime.stop({ discard: false });
    await runtime.openSession();
    assert.equal(runtime.context.mode, 'geral');
    assert.equal(runtime.context.theme, '');
  } finally {
    await runtime.close();
  }
});
