// Ciclo 07: melhorias descobertas em reunião real com áudio (colapso imediato do brief, preview recolhido pós-resposta, toasts livres e destaque em #review-download).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('..', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('toasts compactos ficam na faixa inferior livre sem cobrir controles e #review-download destaca a ação principal pós-call', () => {
  const css = read('web/styles.css');
  assert.match(css, /\.toasts \{[^}]*right:\s*16px;[^}]*bottom:\s*4px/);
  assert.match(css, /\.insight-group li\.resolved \{[^}]*line-through/);
  assert.match(css, /#review-download \{[^}]*border-color:\s*var\(--accent\)/);
});

test('endAnswer recolhe a prévia redundante da base e salvar Tema e foco recolhe imediatamente', () => {
  const app = read('web/app.js');
  const feat = read('web/features-ui.js');
  assert.match(app, /function collapseAnswerPreview/);
  assert.match(app, /collapseAnswerPreview\(Boolean\(payload\.degraded\)\)/);
  assert.match(feat, /syncBriefCollapse\(res\?\.meetingContext/);
});
