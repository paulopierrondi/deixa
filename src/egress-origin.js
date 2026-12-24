import { isConfidential } from './kb.js';

/**
 * De onde veio o texto que o usuario mandou (selecao, pergunta, pedido de diagrama)?
 * A tela mostra frases da base confidencial mesmo com o DeepSeek ativo (respostas locais anteriores,
 * Contexto agora), e texto solto nao carrega a fonte. Aqui a fonte e conferida no servidor.
 */

const RUN_WORDS = 6;
/** Abaixo disto a linha precisa casar em palavras inteiras: "42" nao e a fala "2042". */
const LOOSE_WORDS = 3;
/** Rotulos que a selecao do navegador traz junto da fala: quem falou e o horario (com dois-pontos). */
const LINE_LABEL = /^\s*(?:(?:eles|eu|them|me)(?=[\s:]|$)[\s:]*|\d{1,2}:\d{2}(?::\d{2})?(?=\s|$)\s*)+/i;

const words = value => String(value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Toda linha selecionada foi falada na reuniao ou escrita pelo motor remoto? Na duvida, nao. */
export function isSharedText(text, shared) {
  const spoken = shared.map(value => ` ${words(value)} `);
  const isSpoken = line => {
    if (!line) return false;
    const needle = line.split(' ').length < LOOSE_WORDS ? ` ${line} ` : line;
    return spoken.some(value => value.includes(needle));
  };
  return String(text ?? '').split(/\r\n?|\n/).every(line => {
    const content = words(line.replace(LINE_LABEL, ''));
    return !content || isSpoken(content) || isSpoken(words(line));
  });
}

/** Procura trechos da base confidencial em texto digitado ou colado; reindexa quando a base recarrega. */
export class ConfidentialText {
  /** @param {() => Array} getChunks @param {(text: string) => boolean} [extra] outra base confidencial (ex.: Vault inteiro) */
  constructor(getChunks, extra = null) {
    this.getChunks = getChunks;
    this.extra = extra;
    this.chunks = null;
  }

  #refresh() {
    const chunks = this.getChunks();
    if (chunks === this.chunks) return;
    this.chunks = chunks;
    const own = chunks.filter(chunk => isConfidential(String(chunk.source ?? '')) || isConfidential(String(chunk.path ?? '')));
    this.titles = new Set(own.map(chunk => words(chunk.heading)).filter(title => title.includes(' ')));
    this.body = ` ${own.map(chunk => `${words(chunk.heading)} ${words(chunk.text)}`).join(' | ')} `;
  }

  /** Titulo de nota inteiro, ou seis palavras seguidas de uma nota. */
  includes(text) {
    this.#refresh();
    const normalized = words(text);
    if (!normalized) return false;
    try { if (this.extra?.(text)) return true; } catch { /* base extra indisponivel: segue a propria */ }
    if (this.titles.has(normalized)) return true;
    const list = normalized.split(' ');
    for (let i = 0; i + RUN_WORDS <= list.length; i += 1) {
      if (this.body.includes(` ${list.slice(i, i + RUN_WORDS).join(' ')} `)) return true;
    }
    return false;
  }
}
