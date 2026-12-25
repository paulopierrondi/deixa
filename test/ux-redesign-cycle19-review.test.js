// Ciclo 19: testes de regressão para todos os achados da revisão independente de código e UX.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { renderVisualSvg } from '../src/visuals.js';
import {
  applyDomLocale, formatAgentNotesUi, formatEngineTagUi, formatFooterUi,
} from '../web/i18n.js';

const root = new URL('..', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('SVG usa <marker id> único por render (evita colisão dark/light e display:none em WebKit) e reticências limpas em Fases', () => {
  const spec = {
    kind: 'flowchart',
    title: 'Pipeline',
    direction: 'LR',
    nodes: [{ id: 'a', label: 'Entrada', sub: '', tone: 'accent' }, { id: 'b', label: 'Saída', sub: '', tone: 'me' }],
    edges: [{ from: 'a', to: 'b', label: '' }],
  };
  const dark = renderVisualSvg(spec, { theme: 'dark' });
  const light = renderVisualSvg(spec, { theme: 'light' });
  const mDark = /<marker id="([^"]+)"/.exec(dark)?.[1];
  const mLight = /<marker id="([^"]+)"/.exec(light)?.[1];
  assert.ok(mDark && mLight && mDark !== mLight, 'marker IDs devem ser únicos entre dark e light');
  assert.ok(dark.includes(`url(#${mDark})`));
  assert.ok(light.includes(`url(#${mLight})`));

  const phasesSvg = renderVisualSvg({
    kind: 'phases',
    title: 'Roadmap',
    phases: [{ title: 'Fase 1', subtitle: '', tone: 'accent', items: ['Privacidade LGPD garantida cem por cento local em RAM'] }],
  }, { theme: 'dark' });
  assert.ok(phasesSvg.includes('…'), 'texto longo em svgPhases deve terminar com reticências em vez de corte bruto');

  const seqSvg = renderVisualSvg({
    kind: 'sequence',
    title: 'Seq',
    actors: ['A', 'B'],
    steps: [{ from: 'A', to: 'B', label: 'Busca BM25 + embeddings', dashed: false }],
  }, { theme: 'light' });
  assert.match(seqSvg, /<rect[^>]*height="17" rx="4" fill="#f4f6f9"\/>/, 'rótulos de sequência têm fundo opaco mascarando linhas de vida');
});

test('applyDomLocale remove atributos adicionados em EN ao voltar para PT-BR (zero leak em ptSnapshot)', () => {
  const attrs = new Map();
  const node = {
    textContent: 'Editar',
    hasAttribute: (k) => attrs.has(k),
    getAttribute: (k) => attrs.get(k) ?? null,
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
  };
  const doc = {
    documentElement: { lang: 'pt-BR' },
    title: '',
    getElementById: (id) => (id === 'radar-brief-edit' ? node : null),
    querySelector: () => null,
  };
  applyDomLocale(doc, 'en');
  assert.equal(node.textContent, 'Edit');
  assert.equal(node.getAttribute('title'), 'Edit meeting topic and goal');
  applyDomLocale(doc, 'pt-BR');
  assert.equal(node.textContent, 'Editar');
  assert.equal(node.hasAttribute('title'), false, 'atributo ausente no PT deve ser removido na volta');
});

test('formatAgentNotesUi, formatEngineTagUi e formatFooterUi cobrem seções, KB, tags protegidas e knowledgeSync em EN', () => {
  const notes = formatAgentNotesUi({
    bytes: 2048,
    redacted: 1,
    sections: { omittedConfidential: 2, transcript: { dropped: 4, truncated: true } },
  }, [], 'en');
  assert.deepEqual(notes, ['2.0 KB total', '1 secret line redacted', '2 confidential omitted', '4 older turns trimmed', 'truncated to limit']);
  assert.equal(formatEngineTagUi('local', 'sensitive_term', 'Local (protegido)', 'en'), 'Local (protected)');
  assert.equal(formatEngineTagUi('local', 'cooldown', 'Local (reserva)', 'en'), 'Local (fallback)');
  const footer = formatFooterUi({
    config: { provider: 'ollama', model: 'gemma4:12b-it-qat' },
    knowledgeChunks: 4,
    knowledgeSync: { enabled: true, lastSyncAt: Date.now() },
  }, '', 'en');
  assert.match(footer, /Vault synced just now/);
});

test('memoização em onStatus, reset completo de sessão, guardas de modal/viewport e reduced-motion no JS', () => {
  const app = read('web/app.js');
  const feat = read('web/features-ui.js');
  const html = read('web/index.html');
  const css = read('web/styles.css');
  assert.match(feat, /ui\.sigs\.att/);
  assert.match(feat, /if \(refs\.visualDialog\.open\) refs\.visualDialog\.close\(\)/);
  assert.match(feat, /prefers-reduced-motion: reduce/);
  assert.match(app, /if \(document\.querySelector\('dialog\[open\]'\) \|\| !window\.matchMedia\?\.\('\(max-width: 900px\)'\)\.matches\) return;/);
  assert.match(html, /class="dialog-body shortcuts-body" tabindex="0" role="region"/);
  assert.match(css, /header\.settings-open \.session-bar \{ max-height: 45vh;/);
  assert.match(css, /body\[data-panel-view="transcript"\] \.panel-transcript,[\s\S]*?max-height: calc\(100dvh - 150px\)/);
});
