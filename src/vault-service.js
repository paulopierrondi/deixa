import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { VaultIndex, ollamaEmbedder } from './vault-index.js';

/**
 * Manutencao do indice do Vault inteiro: sincroniza ao abrir e de tempos em tempos,
 * gera embeddings aos poucos e so fora de reuniao (o Whisper e o modelo local tem prioridade na GPU).
 * Tudo local: o indice fica no disco do Mac e o embedding usa o Ollama em loopback.
 */
export const VAULT_DEFAULTS = { syncEveryMs: 10 * 60_000, busyRetryMs: 60_000, embedSlice: 512, idleDelayMs: 15_000, dims: 128 };

/**
 * Raiz do Vault: env MEETLY_VAULT_ROOT ou a chave `vaultIndex` do knowledge-sources.json
 * ({ "root": "~/Documents/Obsidian Vault", "exclude": ["Arquivo/*"] }). Sem raiz, sem indice.
 */
export function resolveVaultConfig({ root = '', exclude = [], sourcesFile = '' } = {}, home = homedir()) {
  let fileConfig = {};
  if (!root && sourcesFile) {
    try {
      const json = JSON.parse(readFileSync(sourcesFile, 'utf8').slice(0, 1_000_000));
      if (json?.vaultIndex && typeof json.vaultIndex === 'object' && !Array.isArray(json.vaultIndex)) fileConfig = json.vaultIndex;
    } catch { /* arquivo ausente ou invalido: o sync da base ja avisa */ }
  }
  const raw = String(root || fileConfig.root || '').trim();
  if (!raw) return null;
  const expanded = raw === '~' ? home : raw.startsWith('~/') ? join(home, raw.slice(2)) : raw;
  const list = [...exclude, ...(Array.isArray(fileConfig.exclude) ? fileConfig.exclude : [])]
    .map(item => String(item).trim()).filter(Boolean).slice(0, 100);
  return { root: expanded, exclude: list };
}

export class VaultService {
  /**
   * @param {{ root: string, exclude?: string[], db: string, embedUrl?: string, embedModel?: string }} config
   * @param {{ knowledge: object, isBusy: () => boolean, log?: Function, index?: VaultIndex, timers?: object }} deps
   */
  constructor(config, { knowledge, isBusy, log = () => {}, index = null, timers = globalThis, limits = {} }) {
    this.limits = { ...VAULT_DEFAULTS, ...limits };
    this.log = log;
    this.isBusy = isBusy;
    this.timers = timers;
    this.embedding = Boolean(config.embedModel);
    this.index = index ?? new VaultIndex({
      root: config.root, dbPath: config.db, exclude: config.exclude ?? [], dims: this.limits.dims,
      embedder: config.embedModel ? ollamaEmbedder({ baseUrl: config.embedUrl, model: config.embedModel, dims: this.limits.dims }) : null,
      log: message => log(message, 'debug'),
    });
    this.attached = knowledge.attachVault(this.index);
    this.state = { syncedAt: null, error: null };
    this.timer = null;
    this.running = null;
    this.closed = false;
  }

  /** Primeira rodada depois de `idleDelayMs` (abrir o app nao disputa disco com a reuniao). */
  start() {
    if (!this.attached || this.closed) return;
    this.#schedule(this.limits.idleDelayMs);
  }

  #schedule(delay) {
    this.timers.clearTimeout(this.timer);
    this.timer = this.timers.setTimeout(() => { void this.tick(); }, delay);
    this.timer?.unref?.();
  }

  /** Uma rodada: sincroniza e, fora de reuniao, embeda uma fatia. Reagenda sozinha. */
  async tick() {
    if (this.closed || this.running) return this.running;
    // Reuniao em andamento: nem sync nem embedding (disco, CPU e GPU ficam para o Whisper e o modelo local).
    if (this.isBusy()) {
      this.#schedule(this.limits.busyRetryMs);
      return undefined;
    }
    this.controller = new AbortController();
    this.running = (async () => {
      let more = false;
      try {
        await this.index.sync({ signal: this.controller.signal });
        this.state = { syncedAt: Date.now(), error: null };
      } catch {
        if (!this.closed) this.state = { ...this.state, error: 'sync_failed' };
      }
      if (!this.closed && this.embedding && !this.isBusy()) {
        try {
          const done = await this.index.embedPending({ signal: this.controller.signal, max: this.limits.embedSlice });
          more = done >= this.limits.embedSlice;
        } catch {
          // Sem o modelo de embedding no Ollama: a busca segue so BM25 e nao insiste nesta sessao.
          if (!this.closed && !this.controller.signal.aborted) {
            this.embedding = false;
            this.log('Busca semântica do Vault indisponível (modelo de embedding local ausente); seguindo só por palavras.', 'info');
          }
        }
      }
      // Matriz de vetores carregada aqui, fora da primeira pergunta da reuniao.
      if (!this.closed && this.embedding) { try { this.index.warm?.(); } catch { /* segue so BM25 */ } }
      this.running = null;
      if (!this.closed) this.#schedule(more ? 1000 : this.limits.syncEveryMs);
    })();
    return this.running;
  }

  status() {
    if (!this.attached) return { enabled: false };
    try {
      const { files, chunks, embedded } = this.index.stats();
      return { enabled: true, files, chunks, embedded, semantic: this.embedding, syncedAt: this.state.syncedAt, error: this.state.error };
    } catch { return { enabled: true, error: 'unavailable' }; }
  }

  close() {
    this.closed = true;
    this.timers.clearTimeout(this.timer);
    this.controller?.abort();
    try { this.index.close(); } catch { /* ja fechado */ }
  }
}
