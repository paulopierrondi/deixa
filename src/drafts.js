/**
 * Rascunho ao vivo por canal. Funcoes puras, sem relogio nem rede.
 *
 * O helper de captura (macOS 26+) roda o reconhecedor nativo da Apple no mesmo
 * PCM que vai para o Whisper e manda pedacos de texto com o tempo de cada um
 * (segundos desde o inicio da captura daquele canal). Resultado "volatil" e a
 * hipotese atual, trocada a cada atualizacao; "final" fica ate o Whisper cobrir.
 *
 * Quando o texto final do Whisper de um trecho chega, `cut(fim)` tira do
 * rascunho tudo o que aquele trecho ja cobriu. O rascunho nunca entra na
 * transcricao, no radar nem no copiloto: e so exibicao.
 */
export const DRAFT_MAX_RUNS = 400;

/** Pedaco valido: [texto, inicio, fim] com tempos finitos e fim >= inicio. */
function validRun(run) {
  return Array.isArray(run) && typeof run[0] === 'string' && Number.isFinite(run[1]) && Number.isFinite(run[2]) && run[2] >= run[1];
}

export class DraftTrack {
  constructor() { this.clear(); }

  clear() {
    this.settled = []; // pedacos finais do reconhecedor ainda nao cobertos pelo Whisper
    this.volatile = []; // hipotese atual, depois do ultimo final
    this.cutAt = 0;
  }

  /**
   * @param {{ final?: boolean, runs: Array<[string, number, number]> }} result
   * @returns {boolean} se o texto visivel pode ter mudado
   */
  update(result) {
    const runs = Array.isArray(result?.runs) ? result.runs.filter(validRun) : [];
    if (result?.final) {
      if (!runs.length) return false;
      const end = Math.max(...runs.map(run => run[2]));
      this.settled.push(...runs);
      if (this.settled.length > DRAFT_MAX_RUNS) this.settled.splice(0, this.settled.length - DRAFT_MAX_RUNS);
      this.volatile = this.volatile.filter(run => run[1] >= end);
    } else {
      this.volatile = runs.slice(-DRAFT_MAX_RUNS);
    }
    return true;
  }

  /** O Whisper cobriu o audio ate `seconds`: o que terminou antes sai do rascunho. */
  cut(seconds) {
    if (!Number.isFinite(seconds) || seconds <= this.cutAt) return false;
    this.cutAt = seconds;
    const keep = run => (run[1] + run[2]) / 2 > seconds;
    this.settled = this.settled.filter(keep);
    this.volatile = this.volatile.filter(keep);
    return true;
  }

  text() {
    const keep = run => (run[1] + run[2]) / 2 > this.cutAt;
    return [...this.settled, ...this.volatile].filter(keep).map(run => run[0]).join('')
      .replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').replace(/^[\s,.;:!?]+/, '').trim();
  }
}

/** Fala sem final do Whisper (descartada pelo corte como ruido) sai do rascunho depois disto. */
export const DRAFT_STALE_S = 3;
const SPEAKERS = ['remote', 'me'];
const SAMPLE_RATE = 16_000;

/**
 * Rascunho dos dois canais: quais tem o reconhecedor nativo ligado, quais trechos
 * esperam o Whisper e o texto que vai a tela. Devolve o texto novo (ou null quando
 * nada mudou); quem chama decide se envia.
 */
export class LiveDrafts {
  constructor() {
    this.native = new Set();
    this.tracks = Object.fromEntries(SPEAKERS.map(speaker => [speaker, new DraftTrack()]));
    this.pending = Object.fromEntries(SPEAKERS.map(speaker => [speaker, []]));
    this.shown = Object.fromEntries(SPEAKERS.map(speaker => [speaker, '']));
  }

  /** O helper (re)ligou o reconhecedor deste canal: o tempo recomeca do zero. */
  ready(speaker) {
    if (!this.tracks[speaker]) return;
    this.native.add(speaker);
    this.#clear(speaker);
  }

  has(speaker) { return this.native.has(speaker); }

  update(speaker, result) {
    if (!this.native.has(speaker) || !this.tracks[speaker].update(result)) return null;
    return this.#changed(speaker);
  }

  /** Trecho fechado pelo corte de fala e mandado ao Whisper. */
  begin(speaker, segment) {
    if (!this.native.has(speaker) || !Number.isFinite(segment?.startSample)) return;
    this.pending[speaker].push(segment.startSample / SAMPLE_RATE);
  }

  /** O Whisper terminou o trecho (com texto, vazio ou erro): o rascunho dele sai da tela. */
  covered(speaker, segment) {
    if (!this.native.has(speaker) || !Number.isFinite(segment?.endSample)) return null;
    const list = this.pending[speaker];
    const index = list.indexOf(segment.startSample / SAMPLE_RATE);
    // Trecho que nao comecou neste helper (reuniao anterior, helper reiniciado): o tempo dele nao vale aqui.
    if (index < 0) return null;
    list.splice(index, 1);
    this.tracks[speaker].cut(segment.endSample / SAMPLE_RATE);
    return this.#changed(speaker);
  }

  /** Canal parado em `nowSeconds`: o que ficou para tras sem trecho esperando o Whisper e ruido. */
  expire(speaker, nowSeconds) {
    if (!this.native.has(speaker) || !Number.isFinite(nowSeconds)) return null;
    const waiting = this.pending[speaker].length ? Math.min(...this.pending[speaker]) : Infinity;
    this.tracks[speaker].cut(Math.min(nowSeconds - DRAFT_STALE_S, waiting));
    return this.#changed(speaker);
  }

  /**
   * Nova reuniao no mesmo helper: limpa o texto e esconde o audio ja passado (`now`: segundos, numero ou
   * por canal { remote, me }); mantem quem tem reconhecedor.
   */
  reset(now = 0) {
    for (const speaker of SPEAKERS) {
      this.#clear(speaker);
      this.tracks[speaker].cut(typeof now === 'number' ? now : (now?.[speaker] ?? 0));
    }
  }

  /** O helper parou: sem reconhecedor ate o proximo `ready`. */
  detach() { this.native.clear(); this.reset(); }

  #clear(speaker) {
    this.tracks[speaker].clear();
    this.pending[speaker] = [];
    this.shown[speaker] = '';
  }

  #changed(speaker) {
    const text = this.tracks[speaker].text();
    if (text === this.shown[speaker]) return null;
    this.shown[speaker] = text;
    return text;
  }
}
