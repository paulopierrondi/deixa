import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { classifyUtterance } from '../src/classifier.js';
import { buildClientFollowup, stripForClientSend } from '../src/client-reply.js';
import { buildActionPrompt } from '../src/copilot.js';
import { MeetingSession } from '../src/session.js';
import { config } from '../src/config.js';
import { createRuntime } from '../src/runtime.js';
import {
  formatGovernorLabel,
  formatStarredFilterLabel,
  formatTranslationBadge,
  isClientReplyShortcut,
  isStarMomentShortcut,
  stripClientReplyCopy,
} from '../web/client-ui.js';

test('classifyUtterance detecta 6 intenções de cliente (PT/EN/ES) preservando kind', () => {
  assert.equal(classifyUtterance('Qual o preço do plano anual com desconto?').intent, 'pricing');
  assert.equal(classifyUtterance('What is the delivery timeline for onboarding?').intent, 'timeline');
  assert.equal(classifyUtterance('Vocês atendem LGPD e criptografia em repouso?').intent, 'security');
  assert.equal(classifyUtterance('A integração via API está inclusa no escopo?').intent, 'scope');
  const obj = classifyUtterance('Está muito caro e acima do budget do trimestre');
  assert.equal(obj.kind, 'objection');
  assert.equal(obj.intent, 'objection');
  assert.equal(obj.domain, 'pricing');
  assert.equal(classifyUtterance('Cuál es el presupuesto para la implementación?').intent, 'pricing');
});

test('stripForClientSend e stripClientReplyCopy removem citações internas e alertas', () => {
  const raw = [
    'Conseguimos iniciar a implantação em 15 dias úteis com suporte dedicado. [planos.md]',
    '- Integração nativa via API REST [arquitetura/integracoes.md] (S2)',
    '⚠️ Confirmar antes de prometer: desconto adicional acima de 15%',
    'Próximo passo: envio a proposta revisada hoje às 17h.',
  ].join('\n');

  const cleaned = stripForClientSend(raw);
  assert.doesNotMatch(cleaned, /\[planos\.md\]|\[arquitetura|Confirmar antes de prometer|\(S2\)/);
  assert.match(cleaned, /15 dias úteis/);
  assert.match(cleaned, /Próximo passo/);
  assert.equal(stripClientReplyCopy(raw), cleaned);
});

test('buildClientFollowup gera WhatsApp e E-mail em PT-BR, EN e ES em 0 ms com destaques ★', () => {
  const transcript = [
    { id: 't1', speaker: 'remote', text: 'Precisamos fechar a fase 1 ainda neste mês.', starred: true },
    { id: 't2', speaker: 'me', text: 'Vamos validar o ambiente de homologação na terça.', starred: false },
  ];
  const state = {
    topics: [{ label: 'Implantação Fase 1' }],
    decisions: [{ text: 'Aprovado o escopo da fase 1 sem custo extra. [escopo.md]' }],
    commitments: [{ text: 'Enviar cronograma detalhado', due: 'quinta-feira' }],
    openQuestions: [{ text: 'Definir janela de migração', resolved: false }],
  };

  const waPt = buildClientFollowup({ channel: 'whatsapp', lang: 'pt-BR', transcript, state });
  assert.equal(waPt.channel, 'whatsapp');
  assert.equal(waPt.highlightsCount, 1);
  assert.match(waPt.text, /\*Alinhado\*/);
  assert.match(waPt.text, /fase 1 ainda neste mês/);
  assert.doesNotMatch(waPt.text, /\[escopo\.md\]/);

  const emailEn = buildClientFollowup({ channel: 'email', lang: 'en', transcript, state });
  assert.match(emailEn.text, /^Subject: Recap & next steps/);
  assert.match(emailEn.text, /Key highlights:/);

  const waEs = buildClientFollowup({ channel: 'whatsapp', lang: 'es', transcript, state });
  assert.match(waEs.text, /\*Acordado\*/);
  assert.match(waEs.text, /\*Próximos pasos\*/);

  // Regressão P1 #3: minutesView() usa `commitments` e `questions` (não `actions`/`open`) e respeita deleted/wrong
  const fromSummary = buildClientFollowup({
    channel: 'whatsapp',
    lang: 'pt-BR',
    transcript: [],
    state: {},
    summary: {
      decisions: [{ text: 'Fechamos piloto em abril', deleted: false, wrong: false }],
      commitments: [
        { text: 'Enviar contrato revisado', ownerName: 'Ana', due: 'sexta', deleted: false, wrong: false },
        { text: 'Item errado descartado', deleted: false, wrong: true },
      ],
      questions: [
        { text: 'Confirmar SSO SAML', deleted: false, wrong: false },
        { text: 'Dúvida apagada', deleted: true, wrong: false },
      ],
    },
  });
  assert.match(fromSummary.text, /Fechamos piloto em abril/);
  assert.match(fromSummary.text, /Enviar contrato revisado \(Ana\) — sexta/);
  assert.match(fromSummary.text, /Confirmar SSO SAML/);
  assert.doesNotMatch(fromSummary.text, /Item errado descartado|Dúvida apagada/);
});

test('session.toggleStar e buildActionPrompt destacam momentos ★ para client_reply', () => {
  const session = new MeetingSession();
  session.activate();
  session.addTranscript({ id: 'seg-1', sessionId: session.id, speaker: 'remote', text: 'Nosso prazo crítico é dia 10.', at: 1000, durationMs: 2000 });
  const starred = session.toggleStar('seg-1');
  assert.equal(starred.starred, true);
  assert.equal(starred.starredCount, 1);

  const prompt = buildActionPrompt({
    question: 'Qual prazo confirmamos?',
    action: 'client_reply',
    transcript: session.transcript,
    starred: session.transcript.filter(e => e.starred),
    intent: 'timeline',
    locale: 'pt-BR',
  });
  assert.match(prompt, /DESTAQUES MARCADOS/);
  assert.match(prompt, /★ Nosso prazo crítico é dia 10/);
  assert.match(prompt, /PRAZO\/CRONOGRAMA/);
  assert.match(prompt, /RESPONDER AO CLIENTE AGORA/);
});

test('runtime toggleTranscriptStar e clientFollowup operam em RAM e helpers UI de web/client-ui.js funcionam', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-client-rt-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'base.md'), '# Escopo\nO onboarding leva 2 semanas.');
  const capture = Object.assign(new EventEmitter(), { start() {}, stop() {} });
  const whisper = { async ensureRunning() { return { started: false }; }, async transcribe() { return ''; }, stop() {} };
  const runtime = createRuntime({ ...config, knowledge: { ...config.knowledge, paths: [dir] } }, { capture, whisper });
  t.after(() => runtime.close());

  runtime.session.addTranscript({ id: 'm1', sessionId: runtime.session.id, speaker: 'remote', text: 'Queremos integrar em 2 semanas.', at: 100, durationMs: 1200 });
  const res = runtime.toggleTranscriptStar('m1', true);
  assert.equal(res.starred, true);
  assert.equal(runtime.status().starredCount, 1);

  const followup = runtime.clientFollowup({ channel: 'email', lang: 'pt-BR' });
  assert.equal(followup.highlightsCount, 1);
  assert.match(followup.text, /Queremos integrar em 2 semanas/);

  assert.equal(isClientReplyShortcut({ metaKey: true, shiftKey: true, key: 'c' }), true);
  assert.equal(isClientReplyShortcut({ metaKey: true, shiftKey: false, key: 'c' }), false);
  assert.equal(isStarMomentShortcut({ metaKey: true, shiftKey: true, key: 'm', target: { closest: () => null } }), true);
  assert.equal(isStarMomentShortcut({ metaKey: true, shiftKey: false, key: 'm', target: { closest: () => null } }), false, '⌘M sem Shift pertence ao Minimizar do macOS');
  assert.equal(formatStarredFilterLabel(2, 'pt-BR'), '★ Destacadas (2)');
  assert.equal(formatStarredFilterLabel(2, 'en'), '★ Starred (2)');
  assert.equal(formatTranslationBadge('apple_neural', 'en', 'pt-BR'), 'EN → PT-BR · Apple Neural Engine');
  assert.equal(formatGovernorLabel({ profile: 'eco', pressure: { level: 'warn' }, fastPathHits: 2 }, 'pt-BR'), 'Eco · RAM alta · 0 ms ×2');
});
