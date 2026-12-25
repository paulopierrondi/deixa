// Ciclo 27: subtítulo de 2 linhas sem corte bruto em svgFlowchart.
import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeVisualSpec, renderVisualSvg } from '../src/visuals.js';

test('svgFlowchart quebra subtítulos técnicos longos em até 2 linhas sem cortar flags no meio', () => {
  const spec = normalizeVisualSpec({
    kind: 'flowchart',
    title: 'Mitigação P1',
    nodes: [
      { id: 'a', label: 'Ação Imediata', sub: 'Ativar flag checkout_read_replica=true e drenar canary-b', tone: 'accent' },
      { id: 'b', label: 'SLA P1', sub: 'Comunicação: 15 min | Mitigação: 45 min', tone: 'ok' },
    ],
    edges: [{ from: 'a', to: 'b', label: 'Execução' }],
  });
  const svg = renderVisualSvg(spec, { theme: 'dark' });
  assert.match(svg, /checkout_read_replica=true/, 'flag técnica não deve ser amputada em 30 chars');
  assert.match(svg, /Mitigação: 45 min/, 'segunda linha do subtítulo deve aparecer');
});
