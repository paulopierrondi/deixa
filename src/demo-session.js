/**
 * Synthetic, zero-PII offline sample meeting loaded strictly in RAM.
 * Lets first-time visitors explore Transcript, Cmd+K search, Radar, Topic Cards,
 * Copilot citations, Clean Window SVG Diagrams, and Markdown export in seconds
 * without downloading a 7.7 GB Ollama model or enabling microphone/audio capture.
 */

import { isEnglish } from './i18n.js';
import { buildItems, templateOverview } from './summary-reduce.js';
import { renderVisualSvg } from './visuals.js';

const SAMPLES = {
  en: {
    dueSaid: 'right after this call',
    theme: 'Local-first architecture & Apple Silicon latency',
    goal: 'Validate zero-cloud audio, RAM budgets, and offline screen-share diagrams',
    transcript: [
      { speaker: 'remote', offsetSec: -210, text: 'Quick check before we adopt a meeting copilot: does any raw audio or transcript ever leave the Mac?' },
      { speaker: 'me', offsetSec: -188, text: 'Nothing leaves by default. ScreenCaptureKit captures audio locally, Whisper Large v3 Turbo runs on loopback, and sessions stay in RAM.' },
      { speaker: 'remote', offsetSec: -160, text: 'What happens if someone on an 8 GB MacBook Air opens it without installing Ollama first?' },
      { speaker: 'me', offsetSec: -135, text: 'Whisper transcription, Apple Vision OCR, Cmd+K BM25 search, and Markdown export all run without Ollama. For local LLM answers on 8 GB, llama3.1:8b fits comfortably.' },
      { speaker: 'remote', offsetSec: -102, text: 'Nice. Agreed — we will standardize on local-only mode for client calls and keep confidential folders blocked from any remote provider.' },
      { speaker: 'me', offsetSec: -74, text: 'I will share the 8/16/24 GB benchmark matrix and the architecture diagram right after this call.' },
      { speaker: 'remote', offsetSec: -46, text: 'One open concern: how fast is the first cited answer when Radar is running in parallel?' },
      { speaker: 'me', offsetSec: -18, text: 'With the dedicated Ollama lane set to parallel 2 and anchored prompt windows, first-chunk latency averages 1.6 to 2.4 seconds.' },
      { speaker: 'remote', offsetSec: -6, text: 'One open item for next time: who signs off the local model on the security team?' },
    ],
    state: {
      topics: [
        { id: 'demo-t1', key: 'local whisper latency', label: 'Local Whisper latency', kind: 'tecnico', mentions: 2, pinned: true },
        { id: 'demo-t2', key: '8 gb ram budget', label: '8 GB RAM budget', kind: 'processo', mentions: 2, pinned: false },
        { id: 'demo-t3', key: 'ram only privacy', label: 'RAM-only privacy', kind: 'comercial', mentions: 1, pinned: false },
      ],
      decisions: [
        { id: 'demo-d1', key: 'standardize local only client calls', text: 'Agreed — standardize on local-only mode for client calls and keep confidential folders blocked from any remote provider.', owner: 'eles', segmentIdx: 4 },
      ],
      commitments: [
        { id: 'demo-c1', key: 'share 8 16 24 gb matrix', text: 'Share the 8/16/24 GB benchmark matrix and the architecture diagram right after this call.', owner: 'eu', due: 'today', segmentIdx: 5 },
      ],
      risks: [
        { id: 'demo-r1', key: '8 gb macbook air ollama memory', text: '8 GB MacBook Air memory headroom when running a 12B local model alongside Whisper and video calls.', segmentIdx: 2 },
      ],
      openQuestions: [
        { id: 'demo-q1', key: 'parallel radar first answer latency', text: 'Verify p90 first-chunk latency under load on 8 GB Macs using llama3.1:8b.', segmentIdx: 6 },
      ],
      signals: [],
    },
    briefing: {
      topic: 'Local Whisper latency',
      kind: 'tecnico',
      headline: 'Whisper Large v3 Turbo (q8_0) runs locally on 127.0.0.1 with anchored transcript windows for ~1.6-2.4s first-chunk answers. [sample-architecture.md]',
      points: [
        'Audio never touches disk or cloud endpoints: ScreenCaptureKit feeds PCM frames directly into whisper-server over loopback. [sample-architecture.md]',
        'Prompt caching anchors the system instructions and transcript window so repeated calls reuse ~26% of tokens. [sample-architecture.md]',
        'Without Ollama running, live transcription, Apple Vision OCR, and BM25 Cmd+K search still operate offline. [sample-architecture.md]',
      ],
      authority: 'Measured on Apple Silicon: 1.6-2.4s first-chunk latency with parallel lane = 2; confidential/ stays blocked from remote providers. [sample-architecture.md]',
      grounded: true,
      coverage: 'extractive',
      sources: ['sample-architecture.md'],
      key: 'local whisper latency',
    },
    answer: {
      question: 'Does any audio or transcript leave the Mac by default?',
      text: 'No — audio capture, Whisper Large v3 Turbo transcription, BM25 retrieval, and Ollama answers all stay on 127.0.0.1 and in RAM by default. [sample-architecture.md]\n- ScreenCaptureKit + mic audio is transcribed in-process via loopback whisper-server.\n- Transcripts live in memory only unless you explicitly copy/download minutes or save Radar decisions.\n- Notes in knowledge/confidencial/ are blocked from remote providers automatically.',
      sources: ['sample-architecture.md'],
      coverage: 'extractive',
      engine: 'local',
    },
    visualSpec: {
      kind: 'flowchart',
      title: 'Deixa Local-First Pipeline (Zero Cloud)',
      direction: 'LR',
      nodes: [
        { id: 'n1', label: 'ScreenCaptureKit', sub: 'System + Mic PCM', tone: 'remote' },
        { id: 'n2', label: 'whisper.cpp', sub: '127.0.0.1 loopback', tone: 'accent' },
        { id: 'n3', label: 'RAM Session + BM25', sub: 'Cmd+K · zero disk', tone: 'me' },
        { id: 'n4', label: 'Ollama / Clean SVG', sub: 'Optional LLM · Stage', tone: 'accent' },
      ],
      edges: [
        { from: 'n1', to: 'n2', label: '16 kHz VAD' },
        { from: 'n2', to: 'n3', label: 'Live turns' },
        { from: 'n3', to: 'n4', label: 'Grounded ctx' },
      ],
    },
  },
  'pt-BR': {
    dueSaid: 'logo depois desta call',
    theme: 'Arquitetura local-first e latência no Apple Silicon',
    goal: 'Validar áudio 100% local, consumo de RAM e diagramas limpos na call',
    transcript: [
      { speaker: 'remote', offsetSec: -210, text: 'Checagem rápida antes de adotar um copiloto: algum áudio bruto ou transcrição sai do Mac?' },
      { speaker: 'me', offsetSec: -188, text: 'Nada sai por padrão. O ScreenCaptureKit captura localmente, o Whisper Large v3 Turbo roda em loopback e a sessão fica só em RAM.' },
      { speaker: 'remote', offsetSec: -160, text: 'E o que acontece se alguém num MacBook Air de 8 GB abrir o app sem instalar o Ollama antes?' },
      { speaker: 'me', offsetSec: -135, text: 'Transcrição Whisper, OCR do Apple Vision, busca BM25 em ⌘K e exportação de ata funcionam sem Ollama. Para IA local em 8 GB, o llama3.1:8b roda leve.' },
      { speaker: 'remote', offsetSec: -102, text: 'Combinado — fechamos usar modo 100% local nas calls de cliente e manter pastas confidenciais bloqueadas de provedores remotos.' },
      { speaker: 'me', offsetSec: -74, text: 'Eu te mando a matriz de 8/16/24 GB e o diagrama da arquitetura logo depois desta call.' },
      { speaker: 'remote', offsetSec: -46, text: 'Uma dúvida aberta: qual a latência da primeira resposta citada quando o Radar roda em paralelo?' },
      { speaker: 'me', offsetSec: -18, text: 'Com a pista dedicada do Ollama em paralelo 2 e janela ancorada, o primeiro trecho sai em 1,6 a 2,4 segundos.' },
      { speaker: 'remote', offsetSec: -6, text: 'Fica uma pergunta para a próxima reunião: quem aprova o modelo local no time de segurança?' },
    ],
    state: {
      topics: [
        { id: 'demo-t1', key: 'latencia whisper local', label: 'Latência do Whisper local', kind: 'tecnico', mentions: 2, pinned: true },
        { id: 'demo-t2', key: 'ram 8 gb apple silicon', label: 'RAM em Mac de 8 GB', kind: 'processo', mentions: 2, pinned: false },
        { id: 'demo-t3', key: 'privacidade ram only', label: 'Privacidade só em RAM', kind: 'comercial', mentions: 1, pinned: false },
      ],
      decisions: [
        { id: 'demo-d1', key: 'padronizar modo local cliente', text: 'Combinado — fechamos usar modo 100% local nas calls de cliente e manter pastas confidenciais bloqueadas de provedores remotos.', owner: 'eles', segmentIdx: 4 },
      ],
      commitments: [
        { id: 'demo-c1', key: 'enviar matriz 8 16 24 gb', text: 'Enviar a matriz de 8/16/24 GB e o diagrama da arquitetura logo depois desta call.', owner: 'eu', due: 'hoje', segmentIdx: 5 },
      ],
      risks: [
        { id: 'demo-r1', key: 'memoria macbook air 8 gb', text: 'Folga de memória em MacBook Air de 8 GB ao rodar modelo 12B junto com Whisper e videochamada.', segmentIdx: 2 },
      ],
      openQuestions: [
        { id: 'demo-q1', key: 'latencia p90 llama 8 gb', text: 'Validar latência p90 sob carga em Macs de 8 GB rodando llama3.1:8b.', segmentIdx: 6 },
      ],
      signals: [],
    },
    briefing: {
      topic: 'Latência do Whisper local',
      kind: 'tecnico',
      headline: 'Whisper Large v3 Turbo (q8_0) roda em 127.0.0.1 com janela ancorada e primeiro trecho de resposta em ~1,6-2,4 s. [arquitetura-exemplo.md]',
      points: [
        'O áudio nunca vai para disco ou nuvem: ScreenCaptureKit envia PCM direto para o whisper-server local em loopback. [arquitetura-exemplo.md]',
        'O prompt caching ancora instruções e janela da transcrição, reaproveitando ~26% dos tokens entre perguntas. [arquitetura-exemplo.md]',
        'Mesmo sem Ollama rodando, transcrição ao vivo, OCR Apple Vision e busca BM25 ⌘K continuam ativos offline. [arquitetura-exemplo.md]',
      ],
      authority: 'Medido no Apple Silicon: 1,6-2,4 s no 1º trecho com pista paralela = 2; confidencial/ segue bloqueada de provedor remoto. [arquitetura-exemplo.md]',
      grounded: true,
      coverage: 'extractive',
      sources: ['arquitetura-exemplo.md'],
      key: 'latencia whisper local',
    },
    answer: {
      question: 'Algum áudio ou transcrição sai do Mac por padrão?',
      text: 'Não — captura de áudio, transcrição Whisper Large v3 Turbo, busca BM25 e respostas do Ollama ficam em 127.0.0.1 e só em RAM por padrão. [arquitetura-exemplo.md]\n- ScreenCaptureKit + microfone transcrevem localmente via whisper-server em loopback.\n- A transcrição existe só em memória, salvo cópia/download manual da ata ou salvamento de decisões.\n- Notas em knowledge/confidencial/ ficam bloqueadas automaticamente em provedores remotos.',
      sources: ['arquitetura-exemplo.md'],
      coverage: 'extractive',
      engine: 'local',
    },
    visualSpec: {
      kind: 'flowchart',
      title: 'Pipeline Local-First da Deixa (Zero Nuvem)',
      direction: 'LR',
      nodes: [
        { id: 'n1', label: 'ScreenCaptureKit', sub: 'Sistema + Mic PCM', tone: 'remote' },
        { id: 'n2', label: 'whisper.cpp', sub: '127.0.0.1 loopback', tone: 'accent' },
        { id: 'n3', label: 'Sessão RAM + BM25', sub: '⌘K · zero disco', tone: 'me' },
        { id: 'n4', label: 'Ollama / SVG Limpo', sub: 'IA opcional · Palco', tone: 'accent' },
      ],
      edges: [
        { from: 'n1', to: 'n2', label: 'VAD 16 kHz' },
        { from: 'n2', to: 'n3', label: 'Falas ao vivo' },
        { from: 'n3', to: 'n4', label: 'Contexto citado' },
      ],
    },
  },
};

/** Resumo pronto do exemplo: aparece sem chamar modelo nenhum. */
function demoSummary(transcript, topics, dueSaid, locale) {
  const picks = [
    { kind: 'decision', lineId: transcript[4].id },
    { kind: 'commitment', lineId: transcript[5].id, due: dueSaid },
    { kind: 'question', lineId: transcript.at(-1).id },
  ];
  const labels = topics.map(topic => ({ label: topic.label, mentions: topic.mentions }));
  const minutes = Math.round((transcript.at(-1).at - transcript[0].at) / 60000);
  const overview = templateOverview({ counts: { decisions: 1, commitments: 1, questions: 1 }, topics: labels, minutes, locale });
  return { items: buildItems(transcript, picks), overview, topics: labels, read: transcript.length, total: transcript.length, model: null };
}

export function buildDemoSession(locale = 'pt-BR', now = Date.now(), sessionId = 'demo-session') {
  const sample = isEnglish(locale) ? SAMPLES.en : SAMPLES['pt-BR'];
  const transcript = sample.transcript.map((item, idx) => ({
    id: `demo-seg-${idx + 1}`,
    sessionId,
    speaker: item.speaker,
    text: item.text,
    at: now + item.offsetSec * 1000,
    durationMs: 3200,
  }));
  const attachMeta = (list) => list.map((item) => {
    const seg = transcript[item.segmentIdx] ?? transcript[0];
    return {
      id: item.id,
      key: item.key,
      text: item.text,
      owner: item.owner,
      due: item.due,
      at: seg.at,
      segmentId: seg.id,
      segmentAt: seg.at,
      evidence: [{ source: `segment:${seg.id}`, quote: seg.text }],
    };
  });
  const state = {
    topics: sample.state.topics.map((t, i) => ({ ...t, at: transcript[i]?.at ?? now })),
    decisions: attachMeta(sample.state.decisions),
    commitments: attachMeta(sample.state.commitments),
    risks: attachMeta(sample.state.risks),
    openQuestions: attachMeta(sample.state.openQuestions),
    signals: [],
  };
  const briefing = { ...sample.briefing, evidence: [], at: now - 10_000 };
  const answer = {
    id: 'demo-ans-1',
    action: 'answer',
    ...sample.answer,
    segmentId: transcript[0].id,
    segmentAt: transcript[0].at,
    at: now - 5_000,
  };
  const visual = {
    id: 'demo-vis-1',
    title: sample.visualSpec.title,
    kind: sample.visualSpec.kind,
    spec: sample.visualSpec,
    svgDark: renderVisualSvg(sample.visualSpec, { theme: 'dark' }),
    svgLight: renderVisualSvg(sample.visualSpec, { theme: 'light' }),
    engine: 'local',
    fallbackReason: null,
    usage: {},
    at: now - 2_000,
  };
  return {
    theme: sample.theme,
    goal: sample.goal,
    transcript,
    state,
    briefings: [briefing],
    answer,
    visual,
    summary: demoSummary(transcript, state.topics, sample.dueSaid, locale),
  };
}
