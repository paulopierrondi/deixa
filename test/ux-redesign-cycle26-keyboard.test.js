// Ciclo 26: atalho '/' para focar #ask-input em 1 tecla e paridade no guia de atalhos PT/EN.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { isFocusAskKey } from '../web/meeting-ui.js';
import { mergeInsights } from '../src/insights.js';

const root = new URL('..', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('mergeInsights preserva dúvidas resolvidas (✓) e manuais sem desfazer o check no próximo ciclo do Radar', () => {
  const first = mergeInsights(
    { topics: [], decisions: [], commitments: [], openQuestions: [], risks: [], signals: [] },
    { topics: [], decisions: [], commitments: [], openQuestions: ['Quais critérios fecham?'], risks: [], signals: [] },
    500,
  ).state;
  first.openQuestions[0].resolved = true;
  first.openQuestions.push({ id: 'q2', key: 'duvida manual', text: 'Dúvida manual?', resolved: true, manual: true });

  const incoming = {
    topics: [], decisions: [], commitments: [], risks: [], signals: [],
    openQuestions: ['Quais critérios fecham?', 'Nova pergunta aberta?'],
  };
  const { state } = mergeInsights(first, incoming, 1000);
  const q1 = state.openQuestions.find(item => item.text === 'Quais critérios fecham?');
  const q2 = state.openQuestions.find(item => item.id === 'q2');
  const q3 = state.openQuestions.find(item => item.text === 'Nova pergunta aberta?');
  assert.equal(q1?.resolved, true, 'dúvida resolvida não deve voltar como pendente');
  assert.equal(q2?.resolved, true, 'dúvida manual resolvida permanece para reabrir');
  assert.equal(state.openQuestions.filter(item => item.text.includes('critérios')).length, 1, 'sem duplicar dúvida resolvida');
  assert.equal(q3?.resolved, false);
});

test('isFocusAskKey dispara apenas com / sem modificadores e fora de campos editáveis', () => {
  const plainTarget = { closest: () => null };
  const inputTarget = { closest: (sel) => (sel.includes('input') ? {} : null) };
  assert.equal(isFocusAskKey({ key: '/', target: plainTarget }), true);
  assert.equal(isFocusAskKey({ key: '/', target: inputTarget }), false);
  assert.equal(isFocusAskKey({ key: '/', metaKey: true, target: plainTarget }), false);
  assert.equal(isFocusAskKey({ key: '/', ctrlKey: true, target: plainTarget }), false);
  assert.equal(isFocusAskKey({ key: '/', shiftKey: true, target: plainTarget }), false);
  assert.equal(isFocusAskKey({ key: '/', repeat: true, target: plainTarget }), false);
  assert.equal(isFocusAskKey({ key: '?', target: plainTarget }), false);
});

test('atalho / está documentado em #shortcuts-dialog (PT-BR e EN) e ligado ao painel estreito em app.js', () => {
  const html = read('web/index.html');
  const i18n = read('web/i18n.js');
  const app = read('web/app.js');
  assert.match(html, /data-sc="focus-ask"[^>]*>Ir direto para o campo de pergunta</);
  assert.match(i18n, /data-sc="focus-ask"[^}]*Jump straight to Ask input/);
  assert.match(app, /if \(isFocusAskKey\(event\)\)/);
  assert.match(app, /elements\.askInput\.focus\(\)/);
});
