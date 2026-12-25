import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { assertPublicContent } from '../scripts/release-manifest.js';

import {
  detectReadySummaries,
  formatClockOffset,
  formatCoverageNotice,
  formatItemAttribution,
  formatMeetingRowView,
  formatReviewButton,
  formatSummaryCounts,
  formatSummaryStateBadge,
  isReviewShortcut,
  orderMeetingsForReview,
  reviewCopy,
  summaryActionState,
} from '../web/review-ui.js';

const ROOT = new URL('..', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, ROOT), 'utf8');
const AT = new Date(2026, 11, 25, 14, 30, 0).getTime();

test('formatReviewButton: oculta sem reuniões, mostra contagem e destaque só para resumo não conferido', () => {
  assert.deepEqual(formatReviewButton([], 'pt-BR'), { hidden: true, count: 0, hasReadyUnreviewed: false, hasRunning: false, label: 'Revisão' });
  const unreviewed = formatReviewButton([{ id: 'm1', summary: { state: 'ready', reviewed: false } }], 'pt-BR');
  assert.equal(unreviewed.hidden, false);
  assert.equal(unreviewed.label, 'Revisão (1)');
  assert.equal(unreviewed.hasReadyUnreviewed, true);
  assert.equal(unreviewed.hasRunning, false);

  const reviewed = formatReviewButton([
    { id: 'm1', summary: { state: 'ready', reviewed: true } },
    { id: 'm2', summary: { state: 'running', reviewed: false } },
  ], 'en');
  assert.equal(reviewed.label, 'Review (2)');
  assert.equal(reviewed.hasReadyUnreviewed, false);
  assert.equal(reviewed.hasRunning, true);
});

test('isReviewShortcut: reconhece ⌘⇧R / Ctrl+Shift+R fora de campos de texto e ignora tecla segurada', () => {
  const noField = { closest: () => null };
  const inField = { closest: () => ({}) };
  assert.equal(isReviewShortcut({ metaKey: true, shiftKey: true, key: 'R', target: noField }), true);
  assert.equal(isReviewShortcut({ ctrlKey: true, shiftKey: true, key: 'r', target: noField }), true);
  assert.equal(isReviewShortcut({ metaKey: true, shiftKey: true, key: 'R', repeat: true, target: noField }), false);
  assert.equal(isReviewShortcut({ metaKey: true, shiftKey: false, key: 'r', target: noField }), false);
  assert.equal(isReviewShortcut({ metaKey: true, shiftKey: true, key: 'R', target: inField }), false);
});

test('formatCoverageNotice: informa cobertura completa e avisa com clareza quando falta trecho', () => {
  const full = formatCoverageNotice({ state: 'ready', read: 42, total: 42, pruned: 0, lost: 0, model: 'gemma4' }, 'pt-BR');
  assert.equal(full.warn, false);
  assert.match(full.text, /Leu todas as 42 falas/);
  assert.match(full.text, /gemma4/);

  const partial = formatCoverageNotice({ state: 'partial', read: 30, total: 55, pruned: 5, lost: 2, reason: 'memory' }, 'pt-BR');
  assert.equal(partial.warn, true);
  assert.match(partial.text, /Leu 30 de 55 falas/);
  assert.match(partial.text, /5 saíram do limite de memória/);
  assert.match(partial.text, /2 sem transcrição/);
  assert.match(partial.detail, /Memória/);

  const partialEn = formatCoverageNotice({ state: 'partial', read: 10, total: 20, pruned: 0, lost: 0, reason: 'cancelled' }, 'en');
  assert.equal(partialEn.warn, true);
  assert.match(partialEn.text, /Read 10 of 20 turns/);
  assert.match(partialEn.detail, /cancelled/i);

  const paused = formatCoverageNotice({ state: 'queued', read: 0, total: 18, reason: 'call' }, 'pt-BR');
  assert.equal(paused.warn, true);
  assert.match(paused.text, /Pausado pela call/);
  assert.match(paused.detail, /chamada ativa/);
});

test('formatItemAttribution: mostra dono literal só quando existe, relógio relativo e contexto', () => {
  const item = {
    kind: 'commitment',
    source: { id: 'l2', at: AT + 74_000, speaker: 'remote' },
    context: { id: 'l1', at: AT + 60_000, speaker: 'me', text: 'Quem assume?' },
    ownerName: 'Ana',
    due: 'sexta',
    edited: true,
    wrong: true,
  };
  const pt = formatItemAttribution(item, AT, false, 'pt-BR');
  assert.equal(pt.clock, '+1:14');
  assert.equal(pt.whoLabel, 'dono: Ana');
  assert.equal(pt.dueLabel, 'prazo: sexta');
  assert.equal(pt.editedLabel, 'editado');
  assert.equal(pt.wrongLabel, 'marcado como errado');
  assert.equal(pt.contextSpeaker, 'eu');

  const noName = formatItemAttribution({ ...item, ownerName: null, due: null, edited: false, wrong: false }, AT, false, 'en');
  assert.equal(noName.whoLabel, 'said by: them');
  assert.equal(noName.dueLabel, '');
  assert.equal(noName.contextSpeaker, 'me');
});

test('summaryActionState e formatSummaryStateBadge cobrem todos os estados da fila', () => {
  assert.deepEqual(summaryActionState({ state: 'none', reason: 'auto_off' }, 'pt-BR'), {
    canGenerate: true, generateLabel: 'Gerar resumo', canCancel: false, cancelLabel: 'Cancelar',
  });
  assert.deepEqual(summaryActionState({ state: 'none', reason: 'provider' }, 'pt-BR').canGenerate, false);
  assert.equal(summaryActionState({ state: 'partial', read: 12 }, 'pt-BR').generateLabel, 'Continuar resumo');
  assert.equal(summaryActionState({ state: 'failed', read: 0 }, 'en').generateLabel, 'Try again');
  assert.equal(summaryActionState({ state: 'running', read: 8 }, 'pt-BR').canCancel, true);
  assert.equal(formatSummaryStateBadge({ state: 'running', read: 10, total: 30 }, 'pt-BR').text, 'Resumindo… 10/30');
  assert.equal(formatSummaryStateBadge({ state: 'queued', reason: 'call' }, 'en').text, 'Paused by call');
});

test('T6 detectReadySummaries: não dispara na carga inicial/demo, dispara uma vez ao concluir e nunca leva texto da fala', () => {
  const map = new Map();
  const demo = [{ id: 'demo-0001', startedAt: AT, summary: { state: 'ready', counts: { decisions: 1, commitments: 1, questions: 1 } } }];
  assert.deepEqual(detectReadySummaries(map, demo, 'pt-BR'), [], 'preset já pronto não notifica');

  const running = [{
    id: 'meet-1001',
    startedAt: AT,
    topics: ['Segredo Cliente Alpha'],
    summary: { state: 'running', read: 10, total: 20, counts: { decisions: 0, commitments: 0, questions: 0 } },
  }];
  assert.deepEqual(detectReadySummaries(map, running, 'pt-BR'), []);

  const ready = [{
    id: 'meet-1001',
    startedAt: AT,
    topics: ['Segredo Cliente Alpha'],
    summary: { state: 'ready', read: 20, total: 20, counts: { decisions: 2, commitments: 3, questions: 1 } },
  }];
  const notices = detectReadySummaries(map, ready, 'pt-BR');
  assert.equal(notices.length, 1);
  assert.equal(notices[0].id, 'meet-1001');
  assert.match(notices[0].nativeTitle, /Resumo pronto/);
  assert.equal(notices[0].nativeBody, '2 decisões · 3 compromissos · 1 dúvida');
  assert.doesNotMatch(JSON.stringify(notices), /Cliente Alpha|Segredo/, 'notificação nunca expõe tema ou fala');

  // Reenvio do mesmo status ready não repete a notificação.
  assert.deepEqual(detectReadySummaries(map, ready, 'pt-BR'), []);
  // Remoção da reunião limpa o mapa.
  assert.deepEqual(detectReadySummaries(map, [], 'pt-BR'), []);
  assert.equal(map.size, 0);
});

test('orderMeetingsForReview, formatClockOffset, formatSummaryCounts e formatMeetingRowView funcionam em PT e EN', () => {
  const ordered = orderMeetingsForReview([{ id: 'old' }, { id: 'new' }]);
  assert.deepEqual(ordered.map((x) => x.id), ['new', 'old']);
  assert.equal(formatClockOffset(AT + 3665_000, AT), '+1:01:05');
  assert.equal(formatSummaryCounts({}, 'en'), 'No items extracted');
  const row = formatMeetingRowView({
    id: 'meet-1', startedAt: AT, entries: 12, current: true, topics: ['Arquitetura', 'Prazo'],
    summary: { state: 'ready', counts: { decisions: 1, commitments: 2, questions: 0 }, reviewed: true },
  }, 'pt-BR');
  assert.equal(row.currentLabel, 'Atual');
  assert.equal(row.entriesLabel, '12 falas');
  assert.equal(row.badge.tone, 'ready');
  assert.equal(row.countsText, '1 decisão · 2 compromissos');
  assert.equal(reviewCopy('pt-BR').dialogTitle, 'Revisão de reuniões');
  assert.equal(reviewCopy('en').dialogTitle, 'Meeting review');
});

test('HTML e app.js expõem todos os elementos da tela Revisão e do atalho ⌘⇧R', () => {
  const html = read('web/index.html');
  for (const id of [
    'review-open', 'review-banner-open', 'review-dialog', 'review-dialog-title',
    'review-auto-toggle', 'review-export-ata', 'review-close', 'review-mobile-tabs',
    'review-layout', 'review-meetings', 'review-detail', 'review-transcript-pane',
    'review-transcript-list', 'review-transcript-close',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `elemento #${id} presente no HTML`);
  }
  const app = read('web/app.js');
  assert.match(app, /import \{ initReviewScreen \} from '\.\/review-screen\.js'/);
  assert.match(app, /reviewScreen\?\.onStatus\(state\)/);
  assert.match(app, /reviewScreen\?\.onLocaleChange\?\.\(uiLocale\)/);
});

test('review-ui.test.js não contém identificadores privados (RULE-PRIV-06)', () => {
  assert.doesNotThrow(() => assertPublicContent('test/review-ui.test.js', read('test/review-ui.test.js')));
});
