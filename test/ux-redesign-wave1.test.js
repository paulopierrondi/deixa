// Onda 1: chrome de comando, switches pill, Vault no rodapé, busca unificada e i18n lossless.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  activeSwitchesCount, answerOutcome, answerWaitLabel, footerLine, formatElapsedTimer,
  panelViewShortcut, vaultIndexNote,
} from '../web/meeting-ui.js';
import {
  applyDomLocale, formatAnswerOutcomeUi, formatAnswerWaitUi, formatFooterUi, formatHeaderMoreUi, formatSearchCountUi,
} from '../web/i18n.js';

const root = new URL('..', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('rodapé exibe o índice híbrido do Vault inteiro em PT e EN sem quebrar modo sem Vault', () => {
  assert.equal(vaultIndexNote(null), '');
  assert.equal(vaultIndexNote({ enabled: false, files: 99 }), '');
  assert.match(vaultIndexNote({ enabled: true, indexing: true }), /indexando Vault/);
  assert.match(vaultIndexNote({ enabled: true, error: 'boom' }), /Vault inteiro indisponível/);
  assert.match(vaultIndexNote({ enabled: true, files: 18163, chunks: 226135 }), /Vault: 18\.163 notas/);

  const state = {
    config: { provider: 'ollama', model: 'gemma4:12b-it-qat' },
    knowledgeChunks: 6,
    vault: { enabled: true, files: 18163, chunks: 226135 },
  };
  const pt = footerLine(state);
  assert.match(pt, /6 trechos na base · Vault: 18\.163 notas · transcrição local/);
  const en = formatFooterUi(state, pt, 'en');
  assert.match(en, /6 note chunks · Vault: 18,163 notes · local transcription/);

  const noVault = { config: { provider: 'ollama', model: 'gemma4:12b-it-qat' }, knowledgeChunks: 3 };
  assert.doesNotMatch(footerLine(noVault), /Vault/);
});

test('cronômetro de chamada, contagem de switches ativos e atalhos ⌘1–⌘4', () => {
  assert.equal(formatElapsedTimer(0, 10_000), '00:00');
  assert.equal(formatElapsedTimer(1_000, 43_500), '00:42');
  assert.equal(formatElapsedTimer(1_000, 1_000 + (3600 + 5 * 60 + 12) * 1000), '1:05:12');

  const st = { config: { autoAnswer: false, insights: true, liveContext: true, steering: true, lightMode: false } };
  assert.equal(activeSwitchesCount(st), 3);
  assert.equal(formatHeaderMoreUi(3, false, 'pt-BR'), 'Ajustes · 3 ▾');
  assert.equal(formatHeaderMoreUi(3, true, 'en'), 'Options · 3 ▴');
  assert.equal(formatHeaderMoreUi(0, false, 'en'), 'Options ▾');

  const noInput = { closest: () => null };
  const inInput = { closest: () => ({}) };
  assert.equal(panelViewShortcut({ key: '1', metaKey: true, target: noInput }), 'all');
  assert.equal(panelViewShortcut({ key: '2', ctrlKey: true, target: noInput }), 'transcript');
  assert.equal(panelViewShortcut({ key: '3', metaKey: true, target: noInput }), 'answer');
  assert.equal(panelViewShortcut({ key: '4', metaKey: true, target: noInput }), 'radar');
  assert.equal(panelViewShortcut({ key: '2', metaKey: true, target: inInput }), null);
  assert.equal(panelViewShortcut({ key: '2', metaKey: true, shiftKey: true, target: noInput }), null);
});

test('espera/erro de resposta e busca unificada ⌘K localizados em PT e EN', () => {
  const waitPt = answerWaitLabel(5.2, 'loading');
  assert.equal(formatAnswerWaitUi(5.2, 'loading', waitPt, 'pt-BR'), 'carregando o modelo… 5 s');
  assert.equal(formatAnswerWaitUi(5.2, 'loading', waitPt, 'en'), 'loading model… 5 s');
  assert.equal(formatAnswerWaitUi(0.2, null, answerWaitLabel(0.2), 'en'), 'checking your notes…');

  const degraded = formatAnswerOutcomeUi(answerOutcome({ degraded: 'provider' }), 'en');
  assert.match(degraded.message, /Model unavailable/);
  const cancelled = formatAnswerOutcomeUi(answerOutcome({ aborted: true, reason: 'cancelled' }), 'en');
  assert.equal(cancelled.meta, 'cancelled');

  assert.equal(formatSearchCountUi({ query: 'abc', transcript: 2, answer: 1, radar: 3, total: 6, activeIndex: 0 }, 'pt-BR'), '1/6 · 2 falas · Resposta · 3 no Radar');
  assert.equal(formatSearchCountUi({ query: 'abc', transcript: 1, answer: 1, radar: 2, total: 4, activeIndex: 1 }, 'en'), '2/4 · 1 turn · Answer · 2 in Radar');
  assert.equal(formatSearchCountUi({ query: 'zzz', transcript: 0, answer: 0, radar: 0, total: 0, activeIndex: -1 }, 'pt-BR'), 'Nenhum resultado');
  assert.equal(formatSearchCountUi({ query: 'zzz', transcript: 0, answer: 0, radar: 0, total: 0, activeIndex: -1 }, 'en'), 'No matches');
});

test('applyDomLocale EN -> PT-BR nunca sobrescreve textContent de containers que só mudam aria-label', () => {
  let touchedText = 0;
  const makeNode = (attrs = {}) => {
    const map = new Map(Object.entries(attrs));
    return {
      _text: 'filhos intactos',
      get textContent() { return this._text; },
      set textContent(v) { touchedText += 1; this._text = v; },
      hasAttribute: (k) => map.has(k),
      getAttribute: (k) => map.get(k),
      setAttribute: (k, v) => map.set(k, v),
    };
  };
  const panelTabs = makeNode({ 'aria-label': 'Visão dos painéis' });
  const section = makeNode({ 'aria-label': 'Transcrição ao vivo' });
  const doc = {
    documentElement: { lang: 'pt-BR' },
    title: '',
    getElementById: (id) => (id === 'panel-tabs' ? panelTabs : null),
    querySelector: (sel) => (sel === 'section.panel-transcript' ? section : null),
  };
  applyDomLocale(doc, 'en');
  assert.equal(panelTabs.getAttribute('aria-label'), 'Panel view');
  assert.equal(section.getAttribute('aria-label'), 'Live transcript');
  applyDomLocale(doc, 'pt-BR');
  assert.equal(panelTabs.getAttribute('aria-label'), 'Visão dos painéis');
  assert.equal(section.getAttribute('aria-label'), 'Transcrição ao vivo');
  assert.equal(touchedText, 0, 'textContent de container nunca deve ser reescrito em volta EN -> PT');
});

test('Onda 1 preserva .clock em syncLocale e estiliza interruptores pill táteis', () => {
  const app = read('web/app.js');
  const css = read('web/styles.css');
  const html = read('web/index.html');
  assert.match(app, /line\.querySelector\('\.who-label'\)/);
  assert.match(app, /features\?\.onLocaleChange\?\.\(uiLocale\)/);
  assert.match(css, /\.switch input\[role="switch"\]\s*\{[^}]*appearance:\s*none/);
  assert.match(html, /id="panel-tabs"/);
  assert.match(html, /id="header-more"/);
  assert.match(html, /id="call-timer"/);
});
