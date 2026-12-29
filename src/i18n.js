/**
 * Minimal-cut i18n helpers for Deixa backend & prompts (`pt-BR` and `en`).
 * Zero external dependencies; defaults to `pt-BR` unless `MEETLY_UI_LANG` or
 * explicit locale selection requests `en`.
 */

/**
 * Normalizes any BCP-47 / POSIX language tag to `'pt-BR'` or `'en'`.
 * Unrecognized non-empty locales map to `fallback` (defaults to `'en'` when
 * autodetecting system languages, `'pt-BR'` when preserving legacy default).
 */
export function normalizeLocale(raw, fallback = 'pt-BR') {
  const value = String(raw ?? '').trim().toLowerCase().replace(/_/g, '-');
  if (!value) return fallback;
  if (value === 'pt' || value.startsWith('pt-')) return 'pt-BR';
  if (value === 'en' || value.startsWith('en-')) return 'en';
  return fallback;
}

/**
 * Resolves initial UI/prompt locale from environment.
 * Preserves `'pt-BR'` when `MEETLY_UI_LANG` is unset (existing CLI/tests),
 * while honoring any language passed by the native macOS bundle or user env.
 */
export function defaultLocale(env = process.env) {
  const explicit = env?.MEETLY_UI_LANG;
  if (!explicit || !String(explicit).trim()) return 'pt-BR';
  return normalizeLocale(explicit, 'en');
}

export function isEnglish(locale) {
  return normalizeLocale(locale) === 'en';
}

const BACKEND_MESSAGES = {
  'pt-BR': {
    declined: 'Sem base: as notas encontradas não respondem a esta pergunta.',
    extractiveNone: 'Sem base: não encontrei evidência para responder com segurança.',
    extractivePrefix: 'Trecho da base:',
    cardFallbackGrounded: 'Trechos da base',
    cardFallbackEmpty: 'Sem base para sustentar este assunto.',
    visualFallbackTitle: 'Diagrama da reunião',
    visualError: 'Não consegui montar o diagrama agora. Tente especificar o tipo ou simplificar o pedido.',
    demoActiveCaptureError: 'Pare a captura antes de carregar a reunião de exemplo.',
    askEmptyError: 'Informe uma pergunta, selecione um trecho ou transcreva uma fala.',
    briefEmptyError: 'Informe o assunto.',
    briefBusyError: 'Já estou preparando um cartão. Espere terminar.',
    lowMemorySuggestion: 'O Mac está com pouca memória. O Modo leve usa um modelo menor, com respostas menos precisas.',
    lightModeLocalOnly: 'O Modo leve só vale com o modelo local.',
    lightModeMissing: model => `O Modo leve precisa do modelo ${model}. No Terminal, rode: ollama pull ${model}`,
    ollamaUnreachable: 'Ollama local inacessível — abra o Ollama ou rode ollama serve no Terminal. Transcrição Whisper e OCR locais seguem ativos.',
    ollamaModelMissing: model => `Modelo local ${model} não encontrado — no Terminal, rode: ollama pull ${model}. Transcrição Whisper e OCR locais seguem ativos.`,
    briefFailedError: 'Não consegui preparar este cartão. Tente de novo.',
    insightUnavailable: 'Análise indisponível.',
    steerUnavailable: 'Não consegui atualizar o movimento de condução agora.',
    asrErrorFirst: 'Falha na transcrição de um trecho; tentando o próximo.',
    fallbackSensitive: 'Conteúdo sensível detectado — processado localmente por segurança.',
    fallbackConfidential: 'Base confidencial protegida — processado localmente.',
    radarRestrictedText: 'Este trecho pode ser da base confidencial. Volte ao motor local para usá-lo no Radar.',
    fallbackGuardInvalid: 'A lista de termos proibidos (sensitive-guard.txt) não pôde ser lida — processado localmente.',
    fallbackVision: 'Print analisado localmente (privacidade e visão local).',
    fallbackRemoteError: (sec) => `DeepSeek indisponível — modelo local assumiu (pausa de ${sec} s).`,
    defaultAskInsight: 'Insight tático sobre o ponto selecionado',
    defaultAskRebut: 'Como rebater / responder a esta objeção',
    defaultAskSummarize: 'Resumir o que foi alinhado até aqui',
    defaultAskClientReply: 'Responder ao cliente de forma direta e assertiva',
    governorProfileInvalid: 'Perfil de consumo inválido. Use eco, auto ou turbo.',
    unloadBusyError: 'Há uma resposta em andamento. Aguarde concluir para liberar a memória.',
    translateEmptyError: 'Informe um texto ou selecione uma fala para traduzir.',
    starNotFoundError: 'Fala não encontrada na reunião atual.',
  },
  en: {
    declined: 'No basis: the retrieved notes do not answer this question.',
    extractiveNone: 'No basis: I could not find enough evidence in your notes to answer reliably.',
    extractivePrefix: 'From your knowledge base:',
    cardFallbackGrounded: 'Excerpts from your knowledge base',
    cardFallbackEmpty: 'No notes in your knowledge base cover this topic yet.',
    visualFallbackTitle: 'Meeting diagram',
    visualError: 'Could not build the diagram right now. Try specifying a type or simplifying the request.',
    demoActiveCaptureError: 'Stop live capture before loading the sample call.',
    askEmptyError: 'Enter a question, select a transcript excerpt, or wait for a spoken turn.',
    briefEmptyError: 'Enter a topic first.',
    briefBusyError: 'Already preparing a topic card. Wait for it to finish.',
    lowMemorySuggestion: 'Your Mac is low on memory. Light mode uses a smaller model with less accurate answers.',
    lightModeLocalOnly: 'Light mode only works with the local model.',
    lightModeMissing: model => `Light mode needs the ${model} model. In Terminal, run: ollama pull ${model}`,
    ollamaUnreachable: 'Local Ollama is unreachable — open Ollama or run ollama serve in Terminal. Local Whisper transcription and OCR remain active.',
    ollamaModelMissing: model => `Local model ${model} was not found — in Terminal, run: ollama pull ${model}. Local Whisper transcription and OCR remain active.`,
    briefFailedError: 'Could not prepare this topic card. Please try again.',
    insightUnavailable: 'Live analysis is temporarily unavailable.',
    steerUnavailable: 'Could not refresh the steering suggestion right now.',
    asrErrorFirst: 'Failed to transcribe one segment; continuing with the next.',
    fallbackSensitive: 'Sensitive content detected — processed locally for safety.',
    fallbackConfidential: 'Confidential knowledge protected — processed locally.',
    radarRestrictedText: 'This excerpt may come from a confidential note. Switch back to the local engine to use it in Radar.',
    fallbackGuardInvalid: 'The blocked-terms list (sensitive-guard.txt) could not be read — processed locally.',
    fallbackVision: 'Screenshot analyzed locally (on-device privacy & vision).',
    fallbackRemoteError: (sec) => `DeepSeek unavailable — switched back to local model (${sec}s cooldown).`,
    defaultAskInsight: 'Tactical insight on the selected moment',
    defaultAskRebut: 'How to address or counter this objection',
    defaultAskSummarize: 'Summarize what has been aligned so far',
    defaultAskClientReply: 'Craft a direct, assertive reply for the client',
    governorProfileInvalid: 'Invalid resource profile. Use eco, auto, or turbo.',
    unloadBusyError: 'An answer is currently streaming. Wait for it to finish before freeing memory.',
    translateEmptyError: 'Provide text or select a spoken turn to translate.',
    starNotFoundError: 'Transcript turn not found in the current session.',
  },
};

export function msg(locale, key, ...args) {
  const table = isEnglish(locale) ? BACKEND_MESSAGES.en : BACKEND_MESSAGES['pt-BR'];
  const entry = table[key] ?? BACKEND_MESSAGES['pt-BR'][key] ?? '';
  return typeof entry === 'function' ? entry(...args) : entry;
}

export function ollamaErrorMessage(locale, error) {
  if (error?.code === 'ollama_unreachable') return msg(locale, 'ollamaUnreachable');
  if (error?.code === 'ollama_model_missing') {
    const clean = String(error.model ?? '').trim().replace(/[^A-Za-z0-9._:/-]/g, '').slice(0, 80) || 'gemma4:12b-it-qat';
    return msg(locale, 'ollamaModelMissing', clean);
  }
  return null;
}
