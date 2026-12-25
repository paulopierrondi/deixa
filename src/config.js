import { readFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { PRESETS } from './providers/index.js';
import { isTrustedLocal } from './policy.js';

const WHISPER_DIR = join(homedir(), '.cache', 'whisper');

// No silent fallback to a different model/quality profile.
function defaultWhisperModel() { return join(WHISPER_DIR, 'ggml-large-v3-turbo.bin'); }

// Vocabulario de dominio do whisper: arquivo local fora do pacote publico
// (`knowledge/` e excluido do release). Ausente = sem prompt.
export function loadAsrVocabulary(path) {
  try {
    return readFileSync(path, 'utf8').split('\n').map(line => line.trim())
      .filter(line => line && !line.startsWith('#')).map(line => line.replace(/[,;\s]+$/, '')).join(', ').slice(0, 800);
  } catch {
    return '';
  }
}

const root = resolve(import.meta.dirname, '..');

function decimal(name, fallback, min, max) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) throw new RangeError(`Configuração numérica inválida: ${name}`);
  return parsed;
}

function num(name, fallback, min = 1, max = 1000000) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) throw new RangeError(`Configuração numérica inválida: ${name}`);
  return parsed;
}

function bool(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return raw === '1' || raw.toLowerCase() === 'true';
}

export const config = {
  root,
  port: num('MEETLY_PORT', 5273, 0, 65535),

  capture: {
    binary: process.env.MEETLY_CAPTURE_BIN || join(root, 'bin', 'meetly-capture'),
    system: bool('MEETLY_CAPTURE_SYSTEM', true),
    mic: bool('MEETLY_CAPTURE_MIC', true),
    // Rascunho ao vivo pelo reconhecedor nativo da Apple (macOS 26+, no aparelho). Sem suporte, volta ao parcial do Whisper.
    nativeDrafts: bool('MEETLY_NATIVE_DRAFTS', true),
  },

  asr: {
    url: process.env.MEETLY_WHISPER_URL || 'http://127.0.0.1:8178',
    binary: process.env.MEETLY_WHISPER_BIN || '/opt/homebrew/bin/whisper-server',
    model: process.env.MEETLY_WHISPER_MODEL || defaultWhisperModel(),
    // 'interface': pt com a tela em portugues, auto em ingles (WhisperClient recebe o idioma do runtime).
    language: process.env.MEETLY_LANGUAGE || 'pt',
    autostart: bool('MEETLY_WHISPER_AUTOSTART', true),
    threads: num('MEETLY_WHISPER_THREADS', 6, 1, 64),
    // Termos de dominio da base entram no prompt do whisper (medido antes de ligar por padrao).
    autoVocabulary: bool('MEETLY_ASR_AUTO_VOCABULARY', false),
    // Vocabulario de dominio (MEETLY_ASR_PROMPT ou knowledge/asr-vocabulary.txt).
    // Vale apenas quando o app inicia o whisper-server (autostart).
    prompt: process.env.MEETLY_ASR_PROMPT
      ?? loadAsrVocabulary(process.env.MEETLY_ASR_VOCABULARY || join(root, 'knowledge', 'asr-vocabulary.txt')),
    // Pares "errado => certo" para a grafia da transcricao final (src/asr-corrections.js). Opcional e local.
    corrections: process.env.MEETLY_ASR_CORRECTIONS || join(root, 'knowledge', 'asr-corrections.txt'),
  },

  // Escolha do automatico entre aberturas; vazio = nao guarda.
  preferencesFile: (process.env.MEETLY_PREFERENCES || '').trim(),

  // Supressao de eco mic<-alto-falante (src/echo.js). 0 desliga.
  echo: {
    enabled: bool('MEETLY_ECHO_SUPPRESSION', true),
    windowMs: num('MEETLY_ECHO_WINDOW_MS', 4000, 0, 30000),
    minWords: 3,
    containment: 0.7,
  },

  // Texto parcial do trecho em andamento (retranscreve a cada N ms). 0 desliga.
  partials: {
    intervalMs: num('MEETLY_PARTIAL_MS', 2000, 0, 60000),
    minSpeechMs: 1200,
  },

  // Corte de fala. Valores em ms salvo indicacao contraria. Medido na 0.4.3 (16 falas corridas, 6 vozes):
  // teto de 6 s cortava palavra no meio (erro 15,2% -> 7,9% esperando a pausa); piso de 0,006 descartava
  // voz baixa (erro 45,1% -> 10,2% a -46 dBFS). O piso baixo so e seguro com `minVoicedMs`.
  vad: {
    sampleRate: 16_000,
    frameMs: 20,
    silenceMs: num('MEETLY_VAD_SILENCE_MS', 700, 1, 10000),
    minSpeechMs: num('MEETLY_VAD_MIN_SPEECH_MS', 400, 1, 10000),
    maxSegmentMs: num('MEETLY_VAD_MAX_SEGMENT_MS', 15_000, 1, 20000),
    softSegmentMs: num('MEETLY_VAD_SOFT_SEGMENT_MS', 6000, 0, 20000),
    softSilenceMs: num('MEETLY_VAD_SOFT_SILENCE_MS', 200, 1, 10000),
    preRollMs: num('MEETLY_VAD_PREROLL_MS', 300, 0, 1000),
    noiseFloorMultiplier: num('MEETLY_VAD_NOISE_MULTIPLIER', 3),
    absoluteFloor: num('MEETLY_VAD_ABSOLUTE_FLOOR', 0.002),
    minVoicedMs: num('MEETLY_VAD_MIN_VOICED_MS', 40, 0, 1000),
  },

  copilot: {
    // Remote models are explicit, never a fallback for the local lane.
    provider: process.env.MEETLY_PROVIDER || 'ollama',
    // Vazio = usa o modelo padrao do preset do provedor.
    model: process.env.MEETLY_MODEL || '',
    baseUrl: process.env.MEETLY_BASE_URL || '',
    // Reuniao ao vivo: latencia importa mais que profundidade maxima.
    effort: process.env.MEETLY_EFFORT || 'low',
    // 'on' mantem o thinking adaptativo do Opus 5 (melhor qualidade);
    // 'off' corta a latencia inicial e so e valido com effort ate "high".
    thinking: process.env.MEETLY_THINKING === 'off' ? 'off' : 'on',
    maxTokens: num('MEETLY_MAX_TOKENS', 1200, 1, 4096),
    // Fast mode e research preview com preco premium ($10/$50 por MTok).
    fast: bool('MEETLY_FAST', false),
    transcriptWindow: num('MEETLY_TRANSCRIPT_WINDOW', 40, 1, 200),
    // >0 ancora o inicio da janela: ele so anda quando a janela passa de window + step - 1 falas
    // (prefixo estavel entre perguntas proximas). 0 = janela deslizante.
    transcriptStep: num('MEETLY_TRANSCRIPT_STEP', 0, 0, 200),
    autoAnswer: bool('MEETLY_AUTO_ANSWER', false),
    // O VAD ja exige silencio para fechar a fala; esperar mais 1200 ms aqui dobrava a latencia fixa.
    autoAnswerDebounceMs: num('MEETLY_AUTO_DEBOUNCE_MS', 400),
    autoAnswerCooldownMs: num('MEETLY_AUTO_COOLDOWN_MS', 6000),
    kbSnippets: num('MEETLY_KB_SNIPPETS', 6, 1, 12),
    // 'transcript' poe a transcricao antes da BASE (prefixo estavel para o cache do llama-server).
    promptOrder: String(process.env.MEETLY_PROMPT_ORDER ?? '').trim().toLowerCase() === 'transcript' ? 'transcript' : 'base',
    // Frase escolhida pelo modelo so vai a tela se dividir ao menos N palavras com a pergunta.
    // Medido em AGE-5437 (76 perguntas com gabarito): 2 corta o ruido de 55 para 12 e mantem 10
    // respostas uteis; 1 mantem 17 uteis com 35 de ruido; 0 desliga. llama 8B nao sabe recusar sozinho.
    minOverlap: num('MEETLY_ANSWER_MIN_OVERLAP', 2, 0, 5),
  },

  // Analise continua da reuniao: roda em paralelo, sem esperar pergunta.
  insights: {
    enabled: bool('MEETLY_INSIGHTS', false),
    // Dispara quando junta segmentos suficientes OU quando o intervalo estoura.
    minSegments: num('MEETLY_INSIGHT_MIN_SEGMENTS', 6),
    intervalMs: num('MEETLY_INSIGHT_INTERVAL_MS', 25_000),
    windowSegments: num('MEETLY_INSIGHT_WINDOW', 30),
    // Falas ja analisadas que vao junto so para dar contexto (o ciclo manda as novas).
    overlapSegments: num('MEETLY_INSIGHT_OVERLAP', 4, 0, 30),
    // "Decisoes" so com linguagem de decisao: ajuda o llama (38% -> 62-100% certas), tira decisao
    // certa do gemma4 (AGE-5437, 0.2.9). Padrao: ligado, exceto com gemma.
    decisionCue: process.env.MEETLY_DECISION_CUE ? bool('MEETLY_DECISION_CUE', true) : !/gemma/i.test(process.env.MEETLY_MODEL || ''),
    maxTokens: num('MEETLY_INSIGHT_MAX_TOKENS', 900, 1, 2048),
    maxBriefingsPerCycle: num('MEETLY_INSIGHT_MAX_BRIEFINGS', 2, 1, 2),
    kbSnippets: num('MEETLY_INSIGHT_KB_SNIPPETS', 4, 1, 12),
    // Cartao de assunto: frase escolhida (com titulo e nome da nota) divide >= min(N, palavras do
    // rotulo) com o assunto; 0 desliga. Gabarito 0.2.7 (AGE-5437, 24 cartoes x 2): com 2, 62-68% dos
    // itens uteis e nenhum cartao em assunto sem base; com 1, 36-39% e 17 dos 24 cartoes sem base mostram frase.
    cardMinOverlap: num('MEETLY_CARD_MIN_OVERLAP', 2, 0, 5),
  },

  // Pista dedicada do modelo local durante a reuniao (0.2.9): ollama proprio em 11435, contexto 8k,
  // carregado no primeiro uso de IA e desligado ao parar (0.4.1). O app nativo liga; dev/testes nao.
  llmLane: {
    enabled: bool('MEETLY_LLM_LANE', false),
    binary: process.env.MEETLY_OLLAMA_BIN || '/opt/homebrew/bin/ollama',
    contextLength: num('MEETLY_LLM_LANE_CONTEXT', 8192, 2048, 32768),
    // Pedidos simultaneos com o Radar ligado; sem ele, e em Mac de 16 GB, e sempre 1 (laneSlots).
    parallel: num('MEETLY_LLM_LANE_PARALLEL', 1, 1, 4),
    idleMs: num('MEETLY_LLM_LANE_IDLE_MS', 600_000, 60_000, 7_200_000),
    // Cache KV da pista (0.2.10): q8_0 por padrao; f16 volta ao cache cheio da 0.2.9.
    kvCacheType: ['f16', 'q8_0', 'q4_0'].includes(process.env.MEETLY_LLM_LANE_KV) ? process.env.MEETLY_LLM_LANE_KV : 'q8_0',
    pidFile: join(tmpdir(), 'deixa-llm-lane.pid'),
  },

  // Resumo final de reuniao encerrada (AGE-5667): so pela pista local; automatico nasce desligado.
  summary: {
    auto: bool('MEETLY_SUMMARY_AUTO', false),
    minLines: num('MEETLY_SUMMARY_MIN_LINES', 8, 1, 2000),
  },

  // Motor remoto opcional (opt-in por sessao publica): DeepSeek V4 Flash.
  remote: {
    provider: process.env.MEETLY_REMOTE_PROVIDER || 'deepseek-flash',
    model: process.env.MEETLY_REMOTE_MODEL || 'deepseek-flash',
    sensitiveGuardFile: (process.env.MEETLY_SENSITIVE_GUARD || '').trim(),
    vision: bool('MEETLY_REMOTE_VISION', false),
  },

  // Conducao tatica ao vivo ("Conduzir": aprofundar, abrir, ponte). Desligado por padrao.
  steering: {
    enabled: bool('MEETLY_STEERING', false),
    intervalMs: num('MEETLY_STEER_INTERVAL_MS', 90_000, 5000, 600_000),
    maxTokens: num('MEETLY_STEER_MAX_TOKENS', 550, 100, 2048),
  },

  // Extrator local de OCR/PDF (macOS Vision + PDFKit, 100% offline).
  extract: {
    binary: process.env.MEETLY_EXTRACT_BIN || join(root, 'bin', 'meetly-extract'),
    localVision: bool('MEETLY_LOCAL_VISION', false),
  },

  // Contexto na hora: busca local na base a cada fala final (BM25, sem IA). Ligado por padrao.
  liveContext: {
    enabled: bool('MEETLY_LIVE_CONTEXT', true),
    minScore: decimal('MEETLY_LIVE_CONTEXT_MIN_SCORE', 3.5, 0.5, 50),
  },

  // Mandar para agente: override opcional dos agentes e pasta das pastas novas (fora do git).
  agents: {
    file: (process.env.MEETLY_AGENTS_CONFIG || '').trim(),
    root: process.env.MEETLY_AGENTS_ROOT || join(root, '.agentes'),
  },

  knowledge: {
    // Independent per-root public attestation; absence means local-only.
    publicPaths: (process.env.MEETLY_PUBLIC_KNOWLEDGE_PATHS || '').split(':').map(value => value.trim()).filter(Boolean),
    // Diretorios varridos em ordem; o primeiro e sempre o do repo.
    paths: [
      process.env.MEETLY_KNOWLEDGE_ROOT || join(root, 'knowledge'),
      ...(process.env.MEETLY_KNOWLEDGE_PATHS || '')
        .split(':')
        .map((entry) => entry.trim())
        .filter(Boolean),
    ],
    maxChunkChars: num('MEETLY_KB_CHUNK_CHARS', 1400, 1, 65536),
    // Arquivo JSON das fontes do Vault (src/knowledge-sync.js). Ausente = sem sincronizacao.
    sourcesFile: (process.env.MEETLY_KNOWLEDGE_SOURCES || '').trim(),
  },

  // Vault inteiro indexado no disco (src/vault-service.js); so com modelo local. Raiz: env ou
  // `vaultIndex.root` no arquivo de fontes. Vazio = desligado.
  vault: {
    root: (process.env.MEETLY_VAULT_ROOT || '').trim(),
    exclude: (process.env.MEETLY_VAULT_EXCLUDE || '').split(',').map(value => value.trim()).filter(Boolean),
    // Fora de /tmp: o macOS limpa a pasta temporaria e o indice inteiro seria refeito.
    db: process.env.MEETLY_VAULT_DB || join(homedir(), 'Library', 'Application Support', 'Meetly', 'vault-index.sqlite'),
    // Busca semantica pelo Ollama local; vazio desliga e fica so BM25.
    embedModel: process.env.MEETLY_VAULT_EMBED_MODEL ?? 'nomic-embed-text',
    embedUrl: process.env.MEETLY_VAULT_EMBED_URL || 'http://127.0.0.1:11434',
  },
};

/** Private roots are eligible only for the trusted local provider. */
export function confidentialAllowed() {
  const preset = PRESETS[config.copilot.provider];
  const base = config.copilot.baseUrl || preset?.baseUrl || '';
  return config.copilot.provider === 'ollama' && isTrustedLocal('llm', base);
}

/** Modelo efetivo: o do env, senao o padrao do preset do provedor. */
export function resolvedModel() {
  return config.copilot.model || PRESETS[config.copilot.provider]?.model || 'desconhecido';
}
