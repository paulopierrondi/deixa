// Ciclos 14–15: zero vazamento PT na interface EN (Contexto agora, Sinais, Seleção, Agente, ASR) e integridade de controles.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  EN_STATIC_BY_SELECTOR, formatAgentNotesUi, formatAgentPersistenceUi, formatAgentPreviewBtnUi, formatAgentPrimaryUi,
  formatAsrStalledUi, formatContextItemUi, formatContextMoreUi, formatEgressWarningUi,
  formatSelectionChipUi, formatSignalLabelUi,
} from '../web/i18n.js';

const root = new URL('..', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('Contexto agora, sinais e seleção traduzem integralmente para EN', () => {
  const ctxEn = formatContextItemUi({ why: 'porque ouvi: audio, local, latency' }, 'en');
  assert.equal(ctxEn.why, 'because I heard: audio, local, latency');
  assert.equal(ctxEn.ask, 'Ask');
  assert.equal(ctxEn.confidential, 'confidential');

  assert.equal(formatContextMoreUi(6, false, 'Mostrar mais 3', 'en'), 'Show 3 more');
  assert.equal(formatContextMoreUi(6, true, 'Mostrar menos', 'en'), 'Show fewer');

  assert.equal(formatSelectionChipUi({ ids: ['a', 'b'], attachmentIds: ['f1'] }, '2 falas + 1 anexo', 'en'), '2 turns + 1 file');
  assert.equal(formatSelectionChipUi({ text: 'trecho' }, 'trecho', 'en'), 'excerpt');

  assert.equal(formatSignalLabelUi('objecao', 'en'), 'Objection');
  assert.equal(formatSignalLabelUi('oportunidade', 'en'), 'Opportunity');
  assert.equal(formatSignalLabelUi('ponto_cego', 'en'), 'Blind spot');
  assert.equal(formatSignalLabelUi('contradicao', 'pt-BR'), 'Contradição');
});

test('diálogo do Agente e alerta de ASR parado traduzem todos os estados para EN sem quebrar o HTML', () => {
  const html = read('web/index.html');
  assert.equal((html.match(/class="inc-label"/g) ?? []).length, 4, '4 labels de "Levar junto" preservam <input> e <em>');
  const selectors = new Set(EN_STATIC_BY_SELECTOR.map(([sel]) => sel));
  assert.ok(selectors.has('#agent-inc-transcript + span .inc-label'));
  assert.ok(selectors.has('#selection-bar [data-sel-action="clear"]'));

  assert.equal(formatAsrStalledUi('A transcrição parou.', false, 'en').action, 'Restart transcription');
  assert.equal(formatAsrStalledUi('A transcrição parou.', true, 'en').action, 'Restarting…');
  assert.equal(formatAgentPreviewBtnUi({ label: 'Montando prévia…', disabled: true }, 'en').label, 'Building preview…');
  assert.equal(formatAgentPrimaryUi({ label: 'Abrir no Terminal', busy: false }, 'en').label, 'Open in Terminal');
  assert.deepEqual(formatAgentNotesUi({ bytes: 420, redacted: 2, truncated: true }, [], 'en'), ['420 B total', '2 secret lines redacted', 'truncated to limit']);
  assert.match(formatEgressWarningUi('Codex', '...', 'en'), /leaves this Mac via Codex/);
  assert.match(
    formatAgentPersistenceUi({ note: 'Grava em disco...', displayDir: 'agentes/x', files: ['PEDIDO.md'] }, 'en'),
    /^Writes to disk \(agentes\/x\): PEDIDO\.md/,
  );
  const app = read('web/app.js');
  assert.match(app, /if \(item\.resolved\) li\.classList\.add\('resolved'\)/);
  assert.match(app, /done\.setAttribute\('aria-pressed', String\(Boolean\(item\.resolved\)\)\)/);
});
