import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { defaultLocale, isEnglish, msg, normalizeLocale } from '../src/i18n.js';
import { declinedAnswer, extractiveAnswer } from '../src/grounding.js';
import { Copilot, buildActionPrompt, buildUserPrompt, groundedAnswer } from '../src/copilot.js';
import { DECISION_CUE, buildBriefingPrompt, buildInsightPrompt } from '../src/insights.js';
import { buildSteerPrompt, parseSteer, steerSystem } from '../src/steering.js';
import { VISUAL_SYSTEM_EN } from '../src/visuals.js';
import { buildAnswersExport, buildMinutes, minutesFilename } from '../src/minutes.js';
import {
  EN_SNIPPETS, formatAnswerPlaceholderUi, formatAutopilotUi, formatCollapseUi,
  formatContextSectionUi, formatEngineButtonUi, formatExportHintsUi, formatFooterUi, formatInsightGroupsUi,
  formatInsightsSummaryUi, formatKbEmptyUi, formatRadarMetaUi, formatRadarPlaceholdersUi, formatReadinessUi,
  formatResumeUi, formatSaveBaseUi, formatStatusUi, formatToggleUi, formatTranscriptEmptyUi, formatWhoUi,
  normalizeUiLocale,
} from '../web/i18n.js';

const root = new URL('..', import.meta.url);

test('i18n: normalizeLocale e defaultLocale preservam pt-BR sem env e aceitam EN', () => {
  assert.equal(defaultLocale({}), 'pt-BR');
  assert.equal(defaultLocale({ MEETLY_UI_LANG: 'en-US' }), 'en');
  assert.equal(defaultLocale({ MEETLY_UI_LANG: 'en' }), 'en');
  assert.equal(defaultLocale({ MEETLY_UI_LANG: 'pt-BR' }), 'pt-BR');
  assert.equal(defaultLocale({ MEETLY_UI_LANG: 'de-DE' }), 'en');
  assert.equal(normalizeLocale('pt_BR'), 'pt-BR');
  assert.equal(normalizeLocale('en_GB'), 'en');
  assert.equal(isEnglish('en'), true);
  assert.equal(isEnglish('pt-BR'), false);
  assert.match(msg('en', 'declined'), /No basis/);
  assert.match(msg('pt-BR', 'declined'), /Sem base/);
});

test('grounding EN: declinedAnswer reconhece NONE e No basis sem falsos positivos em prosa', () => {
  assert.equal(declinedAnswer('NONE', { leading: true }), true);
  assert.equal(declinedAnswer('No basis: not covered in your notes.', { leading: true }), true);
  assert.equal(declinedAnswer('Not found in the knowledge base.', { leading: true }), true);
  assert.equal(declinedAnswer('NONE. S1 is unrelated.', { leading: true }), true);
  assert.equal(declinedAnswer('NONE'), true);
  assert.equal(declinedAnswer('S1 covers latency, and none of the other files mention cost.'), false);
  assert.equal(declinedAnswer('NENHUMA', { leading: true }), true);

  const emptyEn = extractiveAnswer([], { locale: 'en' });
  assert.match(emptyEn.text, /^No basis:/);
  const groundedEn = groundedAnswer('NONE', [], [], { locale: 'en' });
  assert.equal(groundedEn.mode, 'declined');
  assert.match(groundedEn.text, /^No basis:/);
});

test('prompts EN: Copilot, Insights, Steering e Visuals emitem contratos em inglês', async () => {
  const seen = [];
  const provider = {
    label: 'fake:en',
    async stream(prompt, onDelta) {
      seen.push(prompt);
      onDelta('NONE');
      return { text: 'NONE', usage: {} };
    },
  };
  const kb = {
    search: () => [{ source: 'arch.md', text: 'Whisper runs locally on 127.0.0.1 loopback.' }],
  };
  const copilot = new Copilot({ transcriptWindow: 10, kbSnippets: 4 }, kb, { provider, getLocale: () => 'en' });
  const ans = await copilot.answer({ question: 'What is the pricing tier?', transcript: [{ speaker: 'remote', text: 'Pricing?' }] }, () => {});
  assert.equal(ans.mode, 'declined');
  assert.match(ans.text, /^No basis:/);
  assert.match(seen[0].system, /reply with exactly: NONE/);
  assert.match(seen[0].user, /## QUESTION TO ANSWER NOW/);
  assert.match(buildUserPrompt({ question: 'How fast?', transcript: [{ speaker: 'me', text: 'Fast.' }], snippets: [], locale: 'en' }), /me: Fast\./);
  assert.match(buildActionPrompt({ question: 'Summarize', action: 'summarize', transcript: [], locale: 'en' }), /## SUMMARIZE SO FAR/);

  assert.match(buildInsightPrompt([{ speaker: 'remote', text: 'Agreed on local mode.' }], { topics: [] }, { locale: 'en' }), /G1 \(them\):/);
  assert.equal(DECISION_CUE.test('We agreed to ship local-only mode.'), true);
  assert.equal(DECISION_CUE.test('Approved for next release.'), true);
  assert.match(buildBriefingPrompt({ label: 'Latency' }, [], [], undefined, { locale: 'en' }), /## TOPIC TO PREPARE/);

  assert.match(steerSystem('cliente', 'en'), /STEER a customer conversation/);
  assert.match(buildSteerPrompt({ state: {}, context: null, window: [{ speaker: 'me', text: 'Hi' }], locale: 'en' }), /## TASK/);
  assert.equal(parseSteer({ deepen: { topic: 'x', ask: 'Can you tell me more about that?', reveals: 'y' } }), null);
  assert.ok(parseSteer({ deepen: { topic: 'latency', ask: 'What p90 latency breaks your call experience?', reveals: 'threshold' } }));
  assert.match(VISUAL_SYSTEM_EN, /Return ONLY a valid JSON object/);
});

test('minutes EN: gera ata, export de respostas e nome de arquivo em inglês mantendo default PT-BR', () => {
  const mdEn = buildMinutes({
    locale: 'en',
    state: {
      topics: [{ label: 'Latency', mentions: 2 }],
      decisions: [{ text: 'Keep audio local', owner: 'eu', at: 1000 }],
      commitments: [],
      risks: [],
      openQuestions: [],
    },
    transcript: [{ speaker: 'me', text: 'Let us keep audio local', at: 1000 }],
    answers: [{ question: 'Local?', text: 'Yes.', sources: ['arch.md'], at: 1000 }],
    briefings: [{ topic: 'Latency', headline: '1.6s first chunk', points: ['Anchored window'], authority: 'Measured', grounded: true }],
  });
  assert.match(mdEn, /# Meeting minutes/);
  assert.match(mdEn, /## Decisions \(1\)/);
  assert.match(mdEn, /## Topic cards \(1\)/);
  assert.match(mdEn, /_Generated by Deixa from what was actually said\./);

  const answersEn = buildAnswersExport({ locale: 'en', answers: [{ question: 'Q?', text: 'A.', sources: [], at: 1000 }] });
  assert.match(answersEn, /# Copilot answers/);
  assert.match(answersEn, /1 answer\(s\)/);
  assert.match(minutesFilename(1700000000000, { locale: 'en', kind: 'ata' }), /^minutes-/);
  assert.match(minutesFilename(1700000000000, { locale: 'en', kind: 'respostas' }), /^answers-/);
  assert.match(minutesFilename(1700000000000), /^ata-/);
});

test('web/i18n.js: formatadores EN puros e zero innerHTML', () => {
  const src = readFileSync(new URL('web/i18n.js', root), 'utf8');
  assert.doesNotMatch(src, /innerHTML|insertAdjacentHTML/);
  assert.equal(normalizeUiLocale('en-US'), 'en');
  assert.equal(normalizeUiLocale('pt-BR'), 'pt-BR');
  assert.equal(formatToggleUi({ label: 'Iniciar captura' }, 'en').label, 'Start capture');
  assert.equal(formatAutopilotUi(false, 'en'), 'Automatic: off');
  assert.match(formatStatusUi({ demo: true, stats: { segments: 8, answers: 1 } }, '', 'en'), /sample call \(RAM\) · 8 turns · 1 answer/);
  assert.match(formatFooterUi({ config: { provider: 'ollama', model: 'gemma4:12b-it-qat' }, knowledgeChunks: 0 }, '', 'en'), /Local model gemma4:12b-it-qat · no notes loaded · local transcription/);
  assert.equal(formatRadarMetaUi({ config: { insights: false } }, 'desligado', 'en'), 'off');
  assert.match(formatTranscriptEmptyUi({ phase: 'idle' }, '', 'en'), /offline sample/);
  assert.match(formatAnswerPlaceholderUi({ config: { autoAnswer: false } }, '', 'en').lead, /Auto-answer is off/);
  assert.match(formatRadarPlaceholdersUi({ config: { insights: false } }, {}, 'en').briefings, /Radar is off/);
  assert.match(formatKbEmptyUi({ title: 'x', text: 'y' }, { native: true }, 'en').title, /knowledge base is empty/);
  assert.equal(formatSaveBaseUi({ label: 'Salvar na base', busy: false }, 'en').label, 'Save to notes');
  assert.equal(formatExportHintsUi('en', {}).minutes.includes('Nothing to export'), true);
  assert.equal(formatWhoUi('me', 'en'), 'me');
  assert.equal(formatWhoUi('remote', 'en'), 'them');
  assert.equal(formatInsightGroupsUi('en', [])[0][1], 'Decisions');
  assert.equal(formatInsightsSummaryUi({ decisions: [{}], risks: [{}, {}] }, '', 'en'), '1 decision · 2 risks');
  assert.equal(formatCollapseUi([true], 'expandir tudo', 'en'), 'expand all');
  assert.equal(formatResumeUi(2, 'Ir para recentes (2)', 'en'), 'Jump to latest (2)');
  assert.equal(formatEngineButtonUi({ label: 'Motor: Local', remote: false, configured: false }, 'en').label, 'Engine: Local');
  assert.equal(formatReadinessUi({ label: 'Sem contexto', tone: 'cold' }, 'en').label, 'No context');
  assert.match(formatContextSectionUi({ mode: 'waiting', text: '' }, 'en').text, /matching excerpts appear here/);
  assert.equal(EN_SNIPPETS.copied, '✓ copied');
});
