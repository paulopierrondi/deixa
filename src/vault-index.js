import { createHash } from 'node:crypto';
import {
  chmodSync, closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, opendirSync, readSync,
  realpathSync, statSync,
} from 'node:fs';
import { dirname, extname, join, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setImmediate as tick } from 'node:timers/promises';

import { isConfidential, splitMarkdown, tokenize, withTimeout } from './kb.js';
import { containsSecret, normalizeObsidian } from './knowledge-sync.js';
import { EgressPolicy, boundedResponse, isLocalEndpoint, networkSignal } from './policy.js';

/**
 * Indice do Vault inteiro em disco (node:sqlite + FTS5) para recuperacao ao vivo.
 *
 * 100% local: o texto fica num sqlite 0600, os vetores (int8) vem de um embedder
 * local e a busca funde BM25 (FTS5) com cosseno via RRF. Incremental por
 * (caminho, mtime, tamanho); cede o event loop durante o sync para nao travar a call.
 * Nunca loga texto de trecho.
 */
const SCHEMA_VERSION = 1;
const EXTENSIONS = new Set(['.md', '.markdown', '.txt']);
const ALWAYS_EXCLUDED = ['.obsidian', '.trash', '_attachments', 'attachments', 'node_modules'];
const CANDIDATES = 40;
const RRF_K = 60;
const MAX_QUERY_TERMS = 12; // OR de muitos termos comuns pontua quase o indice inteiro
const HEADING_WEIGHT = 3.0;

const SCHEMA = `
  create table if not exists meta (key text primary key, value text not null);
  create table if not exists files (path text primary key, mtime real not null, size integer not null, revision text not null);
  create table if not exists chunks (
    rid integer primary key autoincrement,
    id text not null unique,
    path text not null,
    revision text not null,
    idx integer not null,
    heading text not null,
    text text not null
  );
  create index if not exists chunks_path on chunks(path);
  -- Vetores em tabela propria: carregar a matriz nao varre o texto do Vault.
  create table if not exists vectors (rid integer primary key, vec blob not null);
  create virtual table if not exists chunks_fts using fts5(
    heading, text, content='chunks', content_rowid='rid', tokenize='unicode61 remove_diacritics 2'
  );
  create trigger if not exists chunks_ai after insert on chunks begin
    insert into chunks_fts(rowid, heading, text) values (new.rid, new.heading, new.text);
  end;
  create trigger if not exists chunks_ad after delete on chunks begin
    insert into chunks_fts(chunks_fts, rowid, heading, text) values ('delete', old.rid, old.heading, old.text);
    delete from vectors where rid = old.rid;
  end;
`;

const digest = value => createHash('sha256').update(value).digest('hex');
const inside = (root, file) => file === root || file.startsWith(`${root}${sep}`);
const escapeRegex = value => value.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

export class VaultIndex {
  #db;
  #q;
  #excluded;
  #matrix = null; // { data: Int8Array, rowids: Float64Array (crescente), dead: Uint8Array, count, live }
  #syncing = null;

  constructor(options = {}) {
    const { root, dbPath, maxChunkChars = 1400, exclude = [], embedder = null, dims = 256, maxFileBytes = 524288,
      allowConfidential = true, log = () => {} } = options;
    if (!root || !dbPath) throw new Error('VaultIndex precisa de root e dbPath.');
    this.root = realpathSync(root);
    if (!statSync(this.root).isDirectory()) throw new Error('A raiz do Vault não é uma pasta.');
    this.dbPath = dbPath;
    this.maxChunkChars = maxChunkChars;
    this.maxFileBytes = maxFileBytes;
    this.allowConfidential = allowConfidential;
    this.embedder = embedder;
    this.dims = embedder?.dims ?? dims;
    if (!Number.isInteger(this.dims) || this.dims < 4 || this.dims % 4 !== 0) throw new RangeError('dims precisa ser múltiplo de 4.');
    this.log = log;
    this.#excluded = excluder(exclude);
    this.#db = openDatabase(dbPath);
    this.#prepare();
    if (embedder) this.#checkEmbedder(`${embedder.model}:${this.dims}`);
  }

  #prepare() {
    const db = this.#db;
    this.#q = {
      allFiles: db.prepare('select path, mtime, size, revision from files'),
      upsertFile: db.prepare('insert into files(path, mtime, size, revision) values (?, ?, ?, ?) on conflict(path) do update set mtime = excluded.mtime, size = excluded.size, revision = excluded.revision'),
      deleteFile: db.prepare('delete from files where path = ?'),
      chunkRids: db.prepare('select v.rid as rid from chunks c join vectors v on v.rid = c.rid where c.path = ?'),
      deleteChunks: db.prepare('delete from chunks where path = ?'),
      insertChunk: db.prepare('insert into chunks(id, path, revision, idx, heading, text) values (?, ?, ?, ?, ?, ?)'),
      fts: db.prepare(`select c.rid as rid, c.id as id, c.revision as revision, c.path as source, c.heading as heading, c.text as text, f.score as score
        from (select rowid, bm25(chunks_fts, ${HEADING_WEIGHT}, 1.0) as score from chunks_fts where chunks_fts match ? order by score limit ${CANDIDATES}) f
        join chunks c on c.rid = f.rowid order by f.score`),
      byRid: db.prepare('select rid, id, revision, path as source, heading, text from chunks where rid = ?'),
      // Indice de cobertura (path, rid): acha pendentes sem varrer o texto.
      pending: db.prepare('select c.rid as rid from chunks c indexed by chunks_path where not exists (select 1 from vectors v where v.rid = c.rid)'),
      textByRid: db.prepare('select rid, heading, text from chunks where rid = ?'),
      setVec: db.prepare('insert or ignore into vectors(rid, vec) select rid, ? from chunks where rid = ?'),
      vectors: db.prepare('select rid, vec from vectors order by rid'),
      countFiles: db.prepare('select count(*) as n from files'),
      countChunks: db.prepare('select count(*) as n from chunks'),
      countVectors: db.prepare('select count(*) as n from vectors'),
      getMeta: db.prepare('select value from meta where key = ?'),
      setMeta: db.prepare('insert into meta(key, value) values (?, ?) on conflict(key) do update set value = excluded.value'),
    };
  }

  /** Trocar de modelo/dimensao invalida os vetores antigos (espacos diferentes). */
  #checkEmbedder(signature) {
    if (this.#q.getMeta.get('embedder')?.value === signature) return;
    this.#db.exec('begin');
    try {
      this.#db.exec('delete from vectors');
      this.#q.setMeta.run('embedder', signature);
      this.#db.exec('commit');
    } catch (error) { this.#rollback(); throw error; }
    this.#matrix = null;
  }

  #rollback() { if (this.#db.isOpen && this.#db.isTransaction) this.#db.exec('rollback'); }

  /* ------------------------------------------------------------ sync */

  async sync({ signal, yieldEvery = 200 } = {}) {
    if (!this.#syncing) this.#syncing = this.#runSync(signal, Math.max(1, yieldEvery)).finally(() => { this.#syncing = null; });
    return this.#syncing;
  }

  async #runSync(signal, yieldEvery) {
    signal?.throwIfAborted();
    const started = performance.now();
    const known = new Map();
    for (const row of this.#q.allFiles.iterate()) known.set(row.path, row);
    const seen = new Set();
    const result = { files: 0, changed: 0, removed: 0, added: 0, chunks: 0, skippedSecret: 0, ms: 0 };
    this.#db.exec('begin');
    try {
      await this.#walkChanges({ known, seen, result, signal, yieldEvery });
      if (signal?.aborted || !this.#db.isOpen) {
        if (this.#db.isOpen && this.#db.isTransaction) this.#db.exec('commit'); // o ja indexado fica; remocoes so com a varredura completa
        throw signal?.reason ?? new Error('Índice fechado.');
      }
      this.#removeMissing(known, seen, result);
      this.#db.exec('commit');
    } catch (error) { this.#rollback(); throw error; }
    result.chunks = this.#q.countChunks.get().n;
    result.ms = Math.round(performance.now() - started);
    this.log(`vault-index: sync ${result.files} arquivos, ${result.changed} alterados, ${result.removed} removidos em ${result.ms} ms`);
    return result;
  }

  /** Varre a raiz e reindexa o que mudou; solta o event loop a cada `yieldEvery` arquivos. */
  async #walkChanges({ known, seen, result, signal, yieldEvery }) {
    let visited = 0;
    let sliceStart = performance.now();
    for (const rel of walk(this.root, this.#excluded)) {
      if (signal?.aborted) return;
      const stat = this.#eligible(rel);
      if (!stat) continue;
      seen.add(rel);
      result.files += 1;
      const previous = known.get(rel);
      if (!previous || previous.mtime !== stat.mtimeMs || previous.size !== stat.size) this.#indexFile(rel, stat, previous, result);
      // Solta o event loop a cada `yieldEvery` arquivos ou ~8 ms, o que vier primeiro.
      if (++visited % yieldEvery === 0 || performance.now() - sliceStart > 8) {
        this.#db.exec('commit');
        await tick();
        if (signal?.aborted || !this.#db.isOpen) return;
        this.#db.exec('begin');
        sliceStart = performance.now();
      }
    }
  }

  /** Arquivo comum, sem hardlink, dentro do teto (e fora de confidencial/ quando nao permitido); senao null. */
  #eligible(rel) {
    if (!this.allowConfidential && isConfidential(rel)) return null;
    try {
      const stat = lstatSync(join(this.root, rel));
      return stat.isFile() && stat.nlink === 1 && stat.size <= this.maxFileBytes ? stat : null;
    } catch { return null; }
  }

  #removeMissing(known, seen, result) {
    for (const path of known.keys()) {
      if (seen.has(path)) continue;
      this.#dropChunks(path);
      this.#q.deleteFile.run(path);
      result.removed += 1;
    }
  }

  #indexFile(rel, stat, previous, result) {
    const raw = readFile(this.root, rel, stat, this.maxFileBytes);
    const revision = raw === null ? '' : digest(raw);
    if (previous && previous.revision === revision) { // so tocou o arquivo
      this.#q.upsertFile.run(rel, stat.mtimeMs, stat.size, revision);
      return;
    }
    if (previous) this.#dropChunks(rel);
    result.changed += 1;
    if (raw !== null) {
      const name = rel.split('/').pop().replace(/\.[^.]*$/, '');
      const pieces = splitMarkdown(normalizeObsidian(raw, name), this.maxChunkChars);
      for (let index = 0; index < pieces.length; index += 1) {
        const { heading, text } = pieces[index];
        if (containsSecret(`${heading}\n${text}`)) { result.skippedSecret += 1; continue; }
        this.#q.insertChunk.run(digest(`${rel}:${revision}:${index}`), rel, revision, index, heading, text);
        result.added += 1;
      }
    }
    this.#q.upsertFile.run(rel, stat.mtimeMs, stat.size, revision);
  }

  #dropChunks(rel) {
    if (this.#matrix) for (const { rid } of this.#q.chunkRids.iterate(rel)) this.#tombstone(rid);
    this.#q.deleteChunks.run(rel);
  }

  /* ------------------------------------------------------------ vetores */

  async embedPending({ signal, batch = 32, max = Infinity } = {}) {
    if (!this.embedder) return 0;
    let done = 0;
    const pending = Float64Array.from(this.#q.pending.all(), row => row.rid).sort();
    let cursor = 0;
    while (done < max && cursor < pending.length && !signal?.aborted) {
      const take = Math.max(1, Math.min(batch, max - done));
      const rows = [];
      for (; cursor < pending.length && rows.length < take; cursor += 1) {
        const row = this.#q.textByRid.get(pending[cursor]);
        if (row) rows.push(row); // sumiu num sync no meio
      }
      if (rows.length === 0) break;
      let vectors;
      try {
        vectors = await this.embedder.embed(rows.map(row => `${row.heading}\n${row.text}`), { kind: 'document', signal });
      } catch (error) {
        if (signal?.aborted) break;
        throw error;
      }
      this.#db.exec('begin');
      try {
        rows.forEach((row, i) => {
          if (!vectors?.[i]) return;
          const quantized = quantize(vectors[i], this.dims);
          // 0 linhas: o trecho sumiu num sync enquanto o embedder respondia.
          const blob = new Uint8Array(quantized.buffer, quantized.byteOffset, quantized.byteLength);
          if (Number(this.#q.setVec.run(blob, row.rid).changes) === 0) return;
          this.#append(row.rid, quantized);
          done += 1;
        });
        this.#db.exec('commit');
      } catch (error) { this.#rollback(); throw error; }
    }
    return done;
  }

  /** Matriz int8 em memoria, carregada sob demanda (~dims bytes por trecho). */
  #loadMatrix() {
    if (this.#matrix) return this.#matrix;
    const dims = this.dims;
    let capacity = 1024;
    let data = new Int8Array(capacity * dims);
    let rowids = new Float64Array(capacity);
    let count = 0;
    for (const { rid, vec } of this.#q.vectors.iterate()) {
      if (!vec || vec.byteLength !== dims) continue;
      if (count === capacity) {
        capacity *= 2;
        const grown = new Int8Array(capacity * dims); grown.set(data); data = grown;
        const ids = new Float64Array(capacity); ids.set(rowids); rowids = ids;
      }
      data.set(new Int8Array(vec.buffer, vec.byteOffset, dims), count * dims);
      rowids[count] = rid;
      count += 1;
    }
    this.#matrix = { data, rowids, dead: new Uint8Array(capacity), count, live: count };
    return this.#matrix;
  }

  #append(rid, quantized) {
    const m = this.#matrix;
    if (!m) return; // carrega do disco quando a busca precisar
    if (m.count && rid < m.rowids[m.count - 1]) { this.#matrix = null; return; } // fora de ordem: recarrega depois
    const dims = this.dims;
    if (m.count === m.rowids.length) {
      const capacity = m.rowids.length * 2;
      const grown = new Int8Array(capacity * dims); grown.set(m.data); m.data = grown;
      const ids = new Float64Array(capacity); ids.set(m.rowids); m.rowids = ids;
      const dead = new Uint8Array(capacity); dead.set(m.dead); m.dead = dead;
    }
    m.data.set(quantized, m.count * dims);
    m.rowids[m.count] = rid;
    m.count += 1;
    m.live += 1;
  }

  /** Marca o vetor de um trecho apagado; muita lapide -> recarrega compacto na proxima busca. */
  #tombstone(rid) {
    const m = this.#matrix;
    let lo = 0;
    let hi = m.count - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const value = m.rowids[mid];
      if (value === rid) {
        if (!m.dead[mid]) { m.dead[mid] = 1; m.live -= 1; }
        if (m.count - m.live > Math.max(1024, m.count / 4)) this.#matrix = null;
        return;
      }
      if (value < rid) lo = mid + 1;
      else hi = mid - 1;
    }
  }

  #vectorTop(vector) {
    const m = this.#loadMatrix();
    if (m.live === 0) return [];
    const dims = this.dims;
    const query = quantize(vector, dims);
    const data = m.data;
    const rowids = m.rowids;
    const dead = m.dead;
    const scores = new Float64Array(CANDIDATES).fill(-Infinity);
    const ids = new Float64Array(CANDIDATES).fill(-1);
    for (let i = 0, offset = 0; i < m.count; i += 1, offset += dims) {
      if (dead[i]) continue;
      // Desenrolado em 4 (~20% mais rapido no V8); dims e multiplo de 4.
      let s0 = 0; let s1 = 0; let s2 = 0; let s3 = 0;
      for (let d = 0; d < dims; d += 4) {
        const p = offset + d;
        s0 += query[d] * data[p]; s1 += query[d + 1] * data[p + 1];
        s2 += query[d + 2] * data[p + 2]; s3 += query[d + 3] * data[p + 3];
      }
      const dot = s0 + s1 + s2 + s3;
      if (dot <= scores[CANDIDATES - 1]) continue;
      let j = CANDIDATES - 1;
      while (j > 0 && scores[j - 1] < dot) { scores[j] = scores[j - 1]; ids[j] = ids[j - 1]; j -= 1; }
      scores[j] = dot;
      ids[j] = rowids[i];
    }
    const top = [];
    for (let j = 0; j < CANDIDATES && ids[j] >= 0; j += 1) top.push(ids[j]);
    return top;
  }

  /* ------------------------------------------------------------ busca */

  /**
   * BM25 (FTS5) top 40, mais cosseno top 40 quando `vector` vem, fundidos por RRF (k=60).
   * Sem vetor, `score` e o BM25 (positivo, maior = melhor); com vetor, e o RRF.
   */
  search(query, limit = 6, { vector = null } = {}) {
    if (limit <= 0) return [];
    const match = ftsQuery(String(query ?? ''));
    const lexical = match ? this.#q.fts.all(match) : [];
    if (!vector) return lexical.slice(0, limit).map(row => present(row, -row.score));
    const fused = new Map();
    lexical.forEach((row, rank) => fused.set(row.rid, { row, score: 1 / (RRF_K + rank + 1) }));
    this.#vectorTop(vector).forEach((rid, rank) => {
      const entry = fused.get(rid);
      if (entry) { entry.score += 1 / (RRF_K + rank + 1); return; }
      const row = this.#q.byRid.get(rid);
      if (row) fused.set(rid, { row, score: 1 / (RRF_K + rank + 1) });
    });
    return [...fused.values()].sort((a, b) => b.score - a.score).slice(0, limit).map(({ row, score }) => present(row, score));
  }

  /** Embeda a consulta; sem embedder, sem vetores, erro ou timeout -> so BM25. */
  async searchHybrid(query, limit = 6, { timeoutMs = 400 } = {}) {
    const text = String(query ?? '').trim();
    if (!text) return [];
    if (!this.embedder || this.#loadMatrix().live === 0) return this.search(text, limit);
    let vector = null;
    try {
      [vector] = await withTimeout(signal => this.embedder.embed([text], { kind: 'query', signal }), timeoutMs);
    } catch {
      this.log('vault-index: embedding da consulta indisponível; seguindo só com BM25');
    }
    return this.search(text, limit, { vector });
  }

  /**
   * Algum trecho do Vault tem `runWords` palavras seguidas deste texto? Frase FTS5 (o tokenizador do indice
   * cuida de caixa e acento); nunca devolve o trecho. Serve para segurar texto do Vault fora do modo remoto.
   */
  containsRun(text, runWords = 6, maxProbes = 40) {
    const words = String(text ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    if (words.length < runWords) return false;
    this.#q.phrase ??= this.#db.prepare('select 1 as hit from chunks_fts where chunks_fts match ? limit 1');
    const step = Math.max(1, Math.ceil((words.length - runWords + 1) / maxProbes));
    for (let i = 0; i + runWords <= words.length; i += step) {
      const phrase = `"${words.slice(i, i + runWords).join(' ').replaceAll('"', '""')}"`;
      try { if (this.#q.phrase.get(phrase)) return true; } catch { /* frase invalida para o FTS: tenta a proxima */ }
    }
    return false;
  }

  /** Aquece a matriz de vetores fora do caminho critico (ex.: ao abrir o app). */
  warm() { return this.embedder ? this.#loadMatrix().live : 0; }

  stats() {
    const chunks = this.#q.countChunks.get().n;
    let dbBytes = 0;
    for (const file of [this.dbPath, `${this.dbPath}-wal`]) if (existsSync(file)) dbBytes += statSync(file).size;
    return { files: this.#q.countFiles.get().n, chunks, embedded: this.#q.countVectors.get().n, dbBytes };
  }

  close() {
    this.#matrix = null;
    if (this.#db.isOpen) this.#db.close();
  }
}

/* ------------------------------------------------------------ embedder */

/**
 * Embeddings pelo Ollama local. So loopback: a origem passa pela EgressPolicy
 * (pista `llm` do Ollama) e destino remoto e recusado mesmo com consentimento.
 */
export function ollamaEmbedder({
  baseUrl = 'http://127.0.0.1:11434', model = 'nomic-embed-text', dims = 256, policy = new EgressPolicy(), fetchImpl = fetch,
} = {}) {
  const target = () => {
    if (!isLocalEndpoint(baseUrl)) throw new Error('Embeddings só rodam em serviço local.');
    return policy.assert('embed', new URL('/api/embed', baseUrl).href).href;
  };
  target(); // falha cedo com destino invalido
  const nomic = /nomic/i.test(model);
  return {
    model,
    dims,
    async embed(texts, { kind = 'document', signal } = {}) {
      const url = target();
      const prefix = nomic ? (kind === 'query' ? 'search_query: ' : 'search_document: ') : '';
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, input: texts.map(text => `${prefix}${text}`), truncate: true }),
        redirect: 'error',
        signal: networkSignal(signal, 60000),
      });
      if (!response.ok) throw new Error(`Serviço de embeddings respondeu ${response.status}.`);
      const body = await boundedResponse(response, 64 * 1024 * 1024).json();
      const list = body?.embeddings;
      if (!Array.isArray(list) || list.length !== texts.length) throw new Error('Resposta de embeddings inválida.');
      return list.map(values => {
        if (!Array.isArray(values) || values.length < dims) throw new Error('Embedding menor que a dimensão pedida.');
        return normalize(Float32Array.from(values.slice(0, dims))); // Matryoshka: truncar e renormalizar
      });
    },
  };
}

/* ------------------------------------------------------------ puros */

/** Termos do tokenize do kb.js como OR de strings entre aspas: texto do usuario nunca vira sintaxe FTS. */
export function ftsQuery(query) {
  const terms = [...new Set(tokenize(query))].slice(0, MAX_QUERY_TERMS);
  return terms.map(term => `"${term.replaceAll('"', '""')}"`).join(' OR ');
}

export function normalize(vector) {
  let sum = 0;
  for (const value of vector) sum += value * value;
  const norm = Math.sqrt(sum);
  if (norm > 0) for (let i = 0; i < vector.length; i += 1) vector[i] /= norm;
  return vector;
}

/** L2 + escala 127 -> int8; cosseno vira produto escalar inteiro. */
export function quantize(vector, dims) {
  let sum = 0;
  const length = Math.min(dims, vector.length);
  for (let i = 0; i < length; i += 1) sum += vector[i] * vector[i];
  const scale = sum > 0 ? 127 / Math.sqrt(sum) : 0;
  const out = new Int8Array(dims);
  for (let i = 0; i < length; i += 1) out[i] = Math.max(-127, Math.min(127, Math.round(vector[i] * scale)));
  return out;
}

function present(row, score) {
  return { id: row.id, revision: row.revision, source: row.source, heading: row.heading, text: row.text, score };
}

function openDatabase(dbPath) {
  mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
  closeSync(openSync(dbPath, 'a', 0o600)); // cria ja fechado para terceiros
  chmodSync(dbPath, 0o600);
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('pragma journal_mode = wal; pragma synchronous = normal; pragma temp_store = memory;');
    const version = db.prepare('pragma user_version').get().user_version;
    if (version !== SCHEMA_VERSION) {
      if (version !== 0) db.exec('drop table if exists chunks_fts; drop table if exists chunks; drop table if exists files; drop table if exists meta;');
      db.exec(SCHEMA);
      db.exec(`pragma user_version = ${SCHEMA_VERSION}`);
    }
  } catch (error) { db.close(); throw error; }
  return db;
}

/** Glob simples por segmento (`*` curinga); com `/` casa o caminho relativo inteiro. */
function excluder(patterns) {
  const compiled = [...ALWAYS_EXCLUDED, ...patterns]
    .filter(pattern => typeof pattern === 'string' && pattern.trim())
    .map(pattern => {
      const clean = pattern.trim().replace(/^\/+|\/+$/g, '');
      return { full: clean.includes('/'), re: new RegExp(`^${clean.split('*').map(escapeRegex).join('[^/]*')}$`, 'i') };
    });
  return (name, rel) => compiled.some(({ full, re }) => re.test(full ? rel : name));
}

function* walk(root, excluded) {
  const pending = [''];
  const visited = new Set();
  while (pending.length) {
    const rel = pending.pop();
    const dir = openDirectory(root, rel, visited);
    if (!dir) continue;
    try {
      let entry;
      while ((entry = dir.readSync())) {
        const child = classify(entry, rel, excluded);
        if (child?.dir) pending.push(child.dir);
        else if (child?.file) yield child.file;
      }
    } catch { /* pasta trocada no meio: o resto dela fica para o proximo sync */ }
    finally { dir.closeSync(); }
  }
}

/** Abre a pasta se for diretorio real, dentro da raiz e ainda nao visitado; senao null. */
function openDirectory(root, rel, visited) {
  const dir = rel ? join(root, rel) : root;
  try {
    const stat = lstatSync(dir);
    if (stat.isSymbolicLink() || !stat.isDirectory()) return null;
    const identity = `${stat.dev}:${stat.ino}`;
    if (visited.has(identity) || !inside(root, realpathSync(dir))) return null;
    visited.add(identity);
    return opendirSync(dir);
  } catch { return null; } // pasta ilegivel: nao indexa
}

function classify(entry, rel, excluded) {
  if (entry.name.startsWith('.') || entry.isSymbolicLink()) return null;
  const child = rel ? `${rel}/${entry.name}` : entry.name;
  if (entry.isDirectory()) return excluded(entry.name, child) ? null : { dir: child };
  return entry.isFile() && EXTENSIONS.has(extname(entry.name).toLowerCase()) ? { file: child } : null;
}

function readFile(root, rel, before, maxBytes) {
  const file = join(root, rel);
  let fd;
  try {
    if (!inside(root, realpathSync(file))) return null;
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    const opened = fstatSync(fd);
    if (opened.ino !== before.ino || opened.dev !== before.dev || opened.nlink !== 1 || opened.size > maxBytes) return null;
    const buffer = Buffer.allocUnsafe(Math.min(opened.size, maxBytes) + 1);
    let count = 0;
    let read;
    while (count < buffer.length && (read = readSync(fd, buffer, count, buffer.length - count, count)) > 0) count += read;
    if (count > maxBytes) return null;
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, count));
  } catch { return null; }
  finally { if (fd !== undefined) closeSync(fd); }
}
