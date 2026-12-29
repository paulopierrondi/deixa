import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { defaultLocale, isEnglish, msg, normalizeLocale, ollamaErrorMessage } from '../src/i18n.js';
import { declinedAnswer, extractiveAnswer } from '../src/grounding.js';
import { Copilot, buildActionPrompt, buildUserPrompt, groundedAnswer } from '../src/copilot.js';
import { DECISION_CUE, InsightEngine, buildBriefingPrompt, buildInsightPrompt } from '../src/insights.js';
import { buildSteerPrompt, parseSteer, steerSystem } from '../src/steering.js';
import { VISUAL_SYSTEM_EN } from '../src/visuals.js';
import { buildAnswersExport, buildMinutes, minutesFilename } from '../src/minutes.js';
import { answerOutcome } from '../web/meeting-ui.js';
import {
  EN_SNIPPETS, formatAnswerOutcomeUi, formatAnswerPlaceholderUi, formatAutopilotUi, formatCollapseUi,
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

test('propagação end-to-end PT-BR e EN de ollama_unreachable e ollama_model_missing (Chat, Radar, Cartão e Diagrama)', async (t) => {
  const { EventEmitter } = await import('node:events');
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { config } = await import('../src/config.js');
  const { createRuntime } = await import('../src/runtime.js');
  const { createProvider } = await import('../src/providers/index.js');

  // 1) UI pura: answerOutcome + formatAnswerOutcomeUi (degradado e erro direto, PT-BR <-> EN)
  const unreachDegradedPt = answerOutcome({ degraded: 'provider', errorCode: 'ollama_unreachable' });
  assert.equal(unreachDegradedPt.tone, 'warn');
  assert.match(unreachDegradedPt.message, /ollama serve/);
  assert.match(unreachDegradedPt.message, /Whisper e OCR/);
  const unreachDegradedEn = formatAnswerOutcomeUi(unreachDegradedPt, 'en');
  assert.match(unreachDegradedEn.message, /Local Ollama is unreachable — showing literal note excerpt/);
  assert.match(unreachDegradedEn.message, /ollama serve/);

  const missingAbortedPt = answerOutcome({ aborted: true, reason: 'error', errorCode: 'ollama_model_missing', errorModel: 'gemma4:12b-it-qat' });
  assert.equal(missingAbortedPt.tone, 'error');
  assert.match(missingAbortedPt.message, /ollama pull gemma4:12b-it-qat/);
  const missingAbortedEn = formatAnswerOutcomeUi(missingAbortedPt, 'en');
  assert.match(missingAbortedEn.message, /Local model gemma4:12b-it-qat was not found — in Terminal, run: ollama pull gemma4:12b-it-qat/);
  assert.match(missingAbortedEn.message, /Whisper transcription and OCR remain active/);

  // 2) Copilot + InsightEngine + Runtime (ask degradado, askAction erro, brief 502 e generateVisual 502)
  assert.match(ollamaErrorMessage('en', { code: 'ollama_unreachable' }), /open Ollama or run ollama serve/);
  assert.match(ollamaErrorMessage('pt-BR', { code: 'ollama_model_missing', model: 'llama3.1:8b' }), /ollama pull llama3\.1:8b/);

  const dir = mkdtempSync(join(tmpdir(), 'deixa-ollama-hint-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'sla.md'), '# SLA\nO tempo de resposta garantido no contrato padrão é de quatro horas úteis.');

  let mode = 'refused';
  const fetchImpl = async () => {
    if (mode === 'refused') {
      const inner = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:11434'), { code: 'ECONNREFUSED' });
      throw new TypeError('fetch failed', { cause: inner });
    }
    return new Response(JSON.stringify({ error: { message: "model 'gemma4:12b-it-qat' not found" } }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    });
  };
  const provider = createProvider({ provider: 'ollama', model: 'gemma4:12b-it-qat', maxTokens: 120 }, { fetchImpl });
  const capture = Object.assign(new EventEmitter(), { start() {}, stop() {} });
  const whisper = { async ensureRunning() { return { started: false }; }, async transcribe() { return ''; }, stop() {} };
  const runtime = createRuntime(
    { ...config, locale: 'en', knowledge: { ...config.knowledge, paths: [dir] }, copilot: { ...config.copilot, provider: 'ollama', model: 'gemma4:12b-it-qat' } },
    { capture, whisper, provider },
  );
  t.after(() => runtime.close());

  const events = [];
  runtime.on('event', (event, data) => events.push({ event, data }));

  // Extractive ask com nota na base -> degraded='provider' + errorCode='ollama_unreachable'
  await runtime.ask('qual o tempo de resposta garantido no SLA?');
  for (let i = 0; i < 10 && !events.some(e => e.event === 'answer:end'); i++) {
    await new Promise(r => setTimeout(r, 10));
  }
  const firstEnd = events.find(e => e.event === 'answer:end');
  assert.equal(firstEnd.data.degraded, 'provider');
  assert.equal(firstEnd.data.errorCode, 'ollama_unreachable');

  // Troca para 404 model missing: askAction ('summarize'), brief e generateVisual em EN
  mode = 'missing';
  events.length = 0;
  await runtime.ask({ question: 'Summarize now', action: 'summarize' });
  for (let i = 0; i < 10 && !events.some(e => e.event === 'answer:end'); i++) {
    await new Promise(r => setTimeout(r, 10));
  }
  const secondEnd = events.find(e => e.event === 'answer:end');
  assert.equal(secondEnd.data.aborted, true);
  assert.equal(secondEnd.data.reason, 'error');
  assert.equal(secondEnd.data.errorCode, 'ollama_model_missing');
  assert.equal(secondEnd.data.errorModel, 'gemma4:12b-it-qat');

  await assert.rejects(
    runtime.brief('tempo de resposta SLA'),
    (err) => err.status === 502 && err.code === 'brief_failed' && /ollama pull gemma4:12b-it-qat/.test(err.message),
  );
  await assert.rejects(
    runtime.generateVisual({ prompt: 'Architecture flow' }),
    (err) => err.status === 502 && /ollama pull gemma4:12b-it-qat/.test(err.message),
  );
  runtime.updateRadarContext({ theme: 'Architecture', goal: 'Align latency' });
  await assert.rejects(
    runtime.steerNow(),
    (err) => err.status === 502 && /ollama pull gemma4:12b-it-qat/.test(err.message),
  );
  await assert.rejects(
    runtime.translateText({ text: 'Bom dia, vamos revisar o contrato.', targetLang: 'en' }),
    (err) => err.status === 502 && err.code === 'ollama_model_missing' && /ollama pull gemma4:12b-it-qat/.test(err.message),
  );

  // Radar InsightEngine também emite dica acionável localizada em vez de insightUnavailable genérico
  const radarErrors = [];
  const radar = new InsightEngine({ minSegments: 1, intervalMs: 1000, windowSegments: 5, kbSnippets: 2, maxTokens: 100, maxBriefingsPerCycle: 1 }, provider, { search: () => [] }, { getLocale: () => 'en' });
  radar.on('error', err => radarErrors.push(err.message));
  await radar.run([{ id: 's1', speaker: 'remote', text: 'We decided to keep everything local.' }]);
  assert.equal(radarErrors.length, 1);
  assert.match(radarErrors[0], /ollama pull gemma4:12b-it-qat/);
});
