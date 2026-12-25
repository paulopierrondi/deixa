// Onda 3: Tema e foco recolhível, #radar-tabs com contadores, anotação manual #insight-add-form e seletor de tipo SVG.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { formatRadarTabCounts, radarBriefSummary } from '../web/meeting-ui.js';
import { normalizeVisualSpec, renderVisualSvg } from '../src/visuals.js';

const root = new URL('..', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('pílulas do Radar mostram contagens vivas em PT-BR e EN', () => {
  assert.deepEqual(
    formatRadarTabCounts({ context: 2, steer: 3, cards: 1, produced: 4 }, 'pt-BR'),
    { all: 'Tudo', context: 'Contexto (2)', steer: 'Conduzir (3)', cards: 'Cartões (1)', produced: 'Produzido (4)' },
  );
  assert.deepEqual(
    formatRadarTabCounts({ context: 0, steer: 1, cards: 0, produced: 2 }, 'en'),
    { all: 'All', context: 'Context', steer: 'Steer (1)', cards: 'Cards', produced: 'Notes (2)' },
  );
});

test('resumo compacto de Tema e foco identifica quando há contexto para recolher', () => {
  assert.deepEqual(radarBriefSummary({ theme: '  ', goal: '' }), { hasContent: false, theme: '', goal: '' });
  assert.deepEqual(
    radarBriefSummary({ theme: 'Arquitetura', goal: 'Fechar escopo' }),
    { hasContent: true, theme: 'Arquitetura', goal: 'Fechar escopo' },
  );
  assert.deepEqual(
    radarBriefSummary({ theme: '', goal: 'Validar SLA' }),
    { hasContent: true, theme: '', goal: 'Validar SLA' },
  );
});

test('HTML e CSS da Onda 3 incluem #radar-tabs, #radar-brief-summary, #insight-add-form e #visual-kind-select', () => {
  const html = read('web/index.html');
  const css = read('web/styles.css');
  assert.match(html, /id="radar-tabs"/);
  assert.match(html, /id="radar-brief-summary"/);
  assert.match(html, /id="radar-brief-edit"/);
  assert.match(html, /id="insight-add-form"/);
  assert.match(html, /id="insight-add-field"/);
  assert.match(html, /id="visual-kind-select"/);
  assert.match(css, /\.brief-summary \{/);
  assert.match(css, /\.insight-add-form \{/);
});

test('Ciclo 13: #visual-kind-select usa tipos canônicos e normalizeVisualSpec aceita aliases + svgFlowchart evita corte em rótulos de aresta', () => {
  const html = read('web/index.html');
  assert.match(html, /option value="flowchart"/);
  assert.match(html, /option value="phases"/);
  const flow = normalizeVisualSpec({
    kind: 'flow',
    title: 'Fluxo Local',
    nodes: [{ id: 'a', label: 'Entrada' }, { id: 'b', label: 'Saída' }],
    edges: [{ source: 'a', target: 'b', label: 'Security Proof' }],
  });
  assert.equal(flow?.kind, 'flowchart');
  assert.equal(flow?.edges.length, 1);
  const svg = renderVisualSvg(flow, { theme: 'dark' });
  assert.ok(svg.indexOf('Security Proof') > svg.indexOf('Saída'), 'rótulo de aresta deve ser pintado por cima das caixas');
  const phases = normalizeVisualSpec({
    type: 'timeline',
    title: 'Piloto',
    phases: [{ title: 'Semana 1', items: [{ label: 'Setup' }] }],
  });
  assert.equal(phases?.kind, 'phases');
  assert.deepEqual(phases?.phases[0].items, ['Setup']);
});
