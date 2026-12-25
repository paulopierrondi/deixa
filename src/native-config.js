import { join } from 'node:path';

export function nativeEnvironment(home, resources = '') {
  return {
    MEETLY_PORT: '5289',
    MEETLY_NATIVE: '1',
    MEETLY_PROVIDER: 'ollama',
    // 0.2.9 (AGE-5437): gemma4 na pista dedicada. Gabarito: Radar 87% certo e 69/85 do gabarito
    // (llama: 53-62% e 48-50), chat 56/76 (llama 51-52). Custo: 7,7 GB e ciclo do Radar de ~13 s.
    MEETLY_MODEL: 'gemma4:12b-it-qat',
    MEETLY_LLM_LANE: '1',
    // Vale so com o Radar ligado e Mac acima de 16 GB (0.4.1); so com chat, 1 vaga da a mesma latencia.
    // 2 pedidos ao mesmo tempo: pergunta durante ciclo do Radar sai em 3,7 s (1 por vez: 6,3 s), +0 a 0,5 GB.
    MEETLY_LLM_LANE_PARALLEL: '2',
    // Transcricao antes da BASE e 4 trechos (eram 6), para o llama-server reaproveitar o comeco do prompt.
    // Matriz no gabarito (76 perguntas): 58-59 e 4-5 respostas erradas exibidas (6 trechos: 56-57 e 7-8);
    // 1o trecho 1,6 s (era 2,1-2,7 s), 26% dos tokens reaproveitados.
    // So 4 trechos com a ordem antiga piorou (54, 8 erradas).
    MEETLY_PROMPT_ORDER: 'transcript',
    MEETLY_KB_SNIPPETS: '4',
    // Janela da transcricao ancorada: 20 a 59 falas e o inicio anda de 40 em 40 (era: ultimas 40, deslizando).
    // Reuniao simulada, pergunta a cada ~18 falas, maquina livre: 1o trecho 2,4 s (deslizante 3,0-3,4 s),
    // p90 3,0 s (4,1-4,2 s), 24% menos tokens processados; gabarito 58/76 nas 2 rodadas (deslizante 59-61).
    MEETLY_TRANSCRIPT_WINDOW: '20',
    MEETLY_TRANSCRIPT_STEP: '40',
    MEETLY_INSIGHTS: '0',
    MEETLY_AUTO_ANSWER: '0',
    // Resumo automatico ao parar: so vira '1' depois do portao de qualidade do dono (AGE-5667).
    MEETLY_SUMMARY_AUTO: '0',
    // Portugues fixo deixa cada trecho ~2x mais rapido que auto, com o mesmo erro; termos em ingles seguem certos.
    MEETLY_LANGUAGE: 'interface',
    // 0.2.10 (AGE-5437): o bundle leva o turbo em q8_0 (gerado no build a partir do fp16 conferido).
    // 40 clipes: 1,19 GB (era 1,94), mesma velocidade, 35/42 termos de dominio (era 36/42), controle 0%.
    MEETLY_WHISPER_MODEL: resources ? join(resources, 'models/ggml-large-v3-turbo-q8_0.bin') : join(home, '.cache/whisper/ggml-large-v3-turbo.bin'),
    ...(resources ? {
      MEETLY_CAPTURE_BIN: join(resources, '../Helpers/meetly-capture'),
      MEETLY_WHISPER_BIN: join(resources, '../Helpers/whisper-server'),
      MEETLY_KNOWLEDGE_ROOT: join(home, 'Library/Application Support/Meetly/knowledge'),
      MEETLY_ASR_VOCABULARY: join(home, 'Library/Application Support/Meetly/asr-vocabulary.txt'),
      MEETLY_ASR_CORRECTIONS: join(home, 'Library/Application Support/Meetly/asr-corrections.txt'),
      MEETLY_AGENTS_CONFIG: join(home, 'Library/Application Support/Meetly/agents.json'),
      MEETLY_AGENTS_ROOT: join(home, 'Library/Application Support/Meetly/agentes'),
      MEETLY_KNOWLEDGE_SOURCES: join(home, 'Library/Application Support/Meetly/knowledge-sources.json'),
      MEETLY_VAULT_DB: join(home, 'Library/Application Support/Meetly/vault-index.sqlite'),
      MEETLY_SENSITIVE_GUARD: join(home, 'Library/Application Support/Meetly/sensitive-guard.txt'),
      MEETLY_PREFERENCES: join(home, 'Library/Application Support/Meetly/preferences.json'),
      MEETLY_CALL_PROBE_BIN: join(resources, '../Helpers/meetly-call-probe'),
      MEETLY_EXTRACT_BIN: join(resources, '../Helpers/meetly-extract'),
      GGML_METAL_PATH_RESOURCES: join(resources, '../Frameworks'),
      GGML_BACKEND_PATH: join(resources, '../Frameworks'),
    } : {}),
  };
}
