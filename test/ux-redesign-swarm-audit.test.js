// Regressão da auditoria do enxame (segurança, privacidade, runtime, SVG, i18n, atalhos e CSS).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { isConfidential } from '../src/kb.js';
import { EgressGuard, hasConfidentialSource, redactForRemote } from '../src/egress-guard.js';
import { InsightEngine, mergeInsights } from '../src/insights.js';
import { renderVisualSvg } from '../src/visuals.js';
import { MeetingSession } from '../src/session.js';
import { SessionContext } from '../src/session-context.js';
import {
  exportView, isFocusAskKey, isShortcutsKey, panelViewShortcut, shortcutAction, statusLine,
} from '../web/meeting-ui.js';
import {
  EN_STATIC_BY_ID, formatAgentNotesUi, formatAgentPersistenceUi, formatFooterUi, formatOwnerUi,
} from '../web/i18n.js';

const root = new URL('..', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('privacidade: fontes vault/ são confidenciais e chaves PEM multi-linha são redigidas', () => {
  assert.equal(isConfidential('vault/Clientes/acordo.md'), true);
  assert.equal(isConfidential('confidencial/reunioes/nota.md'), true);
  assert.equal(isConfidential('produto/faq.md'), false);

  const pem = [
    'Linha segura antes.',
    '-----BEGIN RSA PRIVATE KEY-----',
    'MIIEpAIBAAKCAQEA7V5fakeBase64PayloadLine1234567890',
    'MIIEpAIBAAKCAQEA7V5fakeBase64PayloadLine0987654321',
    '-----END RSA PRIVATE KEY-----',
    'Linha segura depois.',
  ].join('\n');
  const { text: clean, redacted } = redactForRemote(pem);
  assert.ok(redacted >= 4);
  assert.doesNotMatch(clean, /MIIEpAIBAAKCAQEA/);
  assert.match(clean, /Linha segura antes\./);
  assert.match(clean, /Linha segura depois\./);
  assert.equal(hasConfidentialSource([{ source: 'nota.md', vault: true }]), true);
  const guard = new EgressGuard();
  assert.equal(guard.prepare({ user: 'ok' }, { snippets: [{ source: 'nota.md', vault: true }] }).allowed, false);
});

test('insights: adição manual preserva openQuestions abertas e consumedCount sobrevive a retract da última fala', async () => {
  const prev = {
    topics: [],
    decisions: [],
    commitments: [],
    openQuestions: [
      { id: 'q-ai', text: 'Qual a janela de rollback?', manual: false, resolved: false },
      { id: 'q-done', text: 'Aprovar escopo', manual: false, resolved: true },
    ],
    risks: [],
    signals: [],
  };
  const manualAdd = mergeInsights(prev, { decisions: [{ text: 'Congelar API v1', manual: true }] }, 10, { preserveOpen: true });
  assert.equal(manualAdd.state.openQuestions.length, 2, 'adição manual mantém dúvidas da IA abertas');

  const engine = new InsightEngine(
    { windowSegments: 30, overlapSegments: 0, maxBriefingsPerCycle: 0, minSegments: 1, intervalMs: 1000, maxTokens: 256 },
    { complete: async () => ({ text: '{}', usage: {} }) },
    { search: () => [] },
  );
  const segs = [
    { id: 's1', speaker: 'remote', text: 'fala um', at: 1, durationMs: 1000 },
    { id: 's2', speaker: 'remote', text: 'fala dois', at: 2, durationMs: 1000 },
    { id: 's3', speaker: 'me', text: 'eco do alto-falante', at: 3, durationMs: 1000 },
  ];
  await engine.run(segs);
  const afterTailRetract = [segs[0], segs[1], { id: 's4', speaker: 'remote', text: 'fala nova', at: 4, durationMs: 1000 }];
  assert.equal(engine.consumedCount(afterTailRetract), 2, 'trilha de ids mantém progresso após retract do último segmento');
});

test('session e context: stop durante preparing volta para idle e pergunta inicial respeita locale EN', () => {
  const session = new MeetingSession();
  session.begin();
  assert.equal(session.phase, 'preparing');
  session.stop();
  assert.equal(session.phase, 'idle', 'cancelar preparo mantém idle para preservar tema/modo');

  const ctx = new SessionContext();
  const q = ctx.ensureOpeningQuestion({ transcriptCount: 0, attachmentsCount: 0, matchedContext: 0 }, 'en');
  assert.ok(q && /focus of this call/i.test(q.question));
});

test('SVG visuals: limpa caracteres de controle XML 1.0, quebra token longo, suporta self-loop e tabela vazia', () => {
  const flow = renderVisualSvg({
    kind: 'flowchart',
    title: 'Fluxo\u0000\u0008 seguro',
    nodes: [{ id: 'n1', label: 'supercalifragilisticexpialidociousTokenWithoutAnySpacesAtAll1234567890' }],
    edges: [],
  }, 'dark');
  assert.doesNotMatch(flow, /[\u0000-\u0008]/);
  assert.match(flow, /<svg /);

  const seq = renderVisualSvg({
    kind: 'sequence',
    title: 'Self loop',
    actors: ['App', 'API'],
    steps: [{ from: 'App', to: 'App', label: 'retry local' }],
  }, 'light');
  assert.match(seq, /<path d="M/);

  const tbl = renderVisualSvg({ kind: 'table', title: 'Tabela vazia', columns: [], rows: [] }, 'dark');
  assert.equal(tbl, '');
});

test('atalhos liberam checkboxes, exportView usa answerEntries e statusLine cobre modo demo', () => {
  const checkbox = { closest: (sel) => (sel.includes(':not([type="checkbox"])') ? null : checkbox) };
  assert.equal(isFocusAskKey({ key: '/', target: checkbox }), true);
  assert.equal(isShortcutsKey({ key: '?', target: checkbox }), true);
  assert.equal(panelViewShortcut({ key: '2', metaKey: true, target: checkbox }), 'transcript');
  assert.equal(shortcutAction({ key: 'Enter', metaKey: true, target: checkbox }, null), 'submit');

  assert.equal(exportView({ transcriptEntries: 0, answerEntries: 1, stats: { answers: 0, briefings: 0 } }).answers, true);
  assert.equal(exportView({ transcriptEntries: 0, insights: { decisions: [{ text: 'ok' }] } }).minutes, true);
  assert.match(statusLine({ demo: true, stats: { segments: 3, answers: 1 } }), /^call de exemplo \(RAM\)/);
});

test('i18n e CSP: array schema de formatAgentNotesUi, persistence.folder, svgToPng sem blob:/fetch e CSS consolidado', () => {
  const notes = formatAgentNotesUi({
    bytes: 1536,
    redacted: 1,
    sections: [
      { id: 'transcript', dropped: 3, truncated: false, omittedConfidential: 0 },
      { id: 'answers', dropped: 0, truncated: true, omittedConfidential: 2 },
    ],
  }, [], 'en');
  assert.deepEqual(notes, ['1.5 KB total', '1 secret line redacted', '3 older turns trimmed', '2 confidential omitted', 'truncated to limit']);
  assert.match(formatAgentPersistenceUi({ note: 'ok', folder: 'agentes/2026', files: ['PEDIDO.md'] }, 'en'), /\(agentes\/2026\)/);
  assert.equal(formatOwnerUi('não definido', 'en'), 'not set');
  assert.match(formatFooterUi({
    config: { provider: 'ollama', model: 'gemma4:12b-it-qat' },
    knowledgeChunks: 5,
    knowledgeSync: { enabled: true, running: true },
  }, '', 'en'), /syncing Vault…/);
  assert.equal('visual-stage-title' in EN_STATIC_BY_ID, false);
  assert.equal('visual-theme-toggle' in EN_STATIC_BY_ID, false);

  const feat = read('web/features-ui.js');
  assert.doesNotMatch(feat, /URL\.createObjectURL/, 'svgToPng usa data: URI compatível com CSP');
  assert.doesNotMatch(feat, /fetch\(dataUrl\)/, 'copyVisualPng usa canvas.toBlob direto sem fetch(data:)');
  assert.match(feat, /marker\[id\]/, 'mountSvg isola ids de marker por montagem');

  const html = read('web/index.html');
  assert.match(html, /class="check-row"/, 'input de minutos separado do label da checkbox');
  assert.match(html, /id="visual-stage-canvas"[^>]*role="region"/);

  const css = read('web/styles.css');
  assert.ok(css.lastIndexOf('@media (max-width: 900px)') < css.indexOf('@media (max-width: 600px)'), 'todas as regras 900px precedem 600px');
  assert.match(css, /\.toasts > div:empty \{ display: none; \}/);
});
