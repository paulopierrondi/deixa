/**
 * Quanto de voz humana ha num trecho? A voz tem vibracao regular (periodo entre ~60 e 360 Hz); teclado,
 * respiracao e batidas nao tem. O corte por energia deixa esses ruidos passar e o whisper inventa texto
 * para eles ("E aí"). Medido na 0.4.3: 900 ruidos sorteados ficam em ate 20 ms de voz continua; palavra curta passa de 40 ms quase sempre.
 */
const RATE = 8000;
const WINDOW = 320; // 40 ms
const HOP = 160; // 20 ms
const MIN_LAG = 22; // ~360 Hz
const MAX_LAG = 130; // ~60 Hz
const PERIODIC = 0.7;
/** Janela abaixo de ~-65 dBFS: o arredondamento do PCM parece periodico e contaria como voz entre as teclas. */
const SILENT_ENERGY = 1e-4;

/** 16 kHz -> 8 kHz por media de pares: basta para achar o periodo e corta o custo a um quarto. */
function halve(samples) {
  const out = new Float32Array(samples.length >> 1);
  for (let i = 0; i < out.length; i += 1) out[i] = (samples[2 * i] + samples[2 * i + 1]) / 65536;
  return out;
}

/** Maior autocorrelacao normalizada da janela dentro da faixa de voz (0 a 1). */
function periodicity(signal, start) {
  const span = WINDOW + MAX_LAG;
  let mean = 0;
  for (let i = 0; i < span; i += 1) mean += signal[start + i];
  mean /= span;
  const at = i => signal[start + i] - mean;
  let energy = 0;
  for (let i = 0; i < WINDOW; i += 1) energy += at(i) ** 2;
  if (energy < SILENT_ENERGY) return 0;
  let best = 0;
  for (let lag = MIN_LAG; lag <= MAX_LAG; lag += 1) {
    let cross = 0;
    let shifted = 0;
    for (let i = 0; i < WINDOW; i += 1) {
      const b = at(i + lag);
      cross += at(i) * b;
      shifted += b * b;
    }
    best = Math.max(best, cross / Math.sqrt(energy * shifted + 1e-12));
  }
  return best;
}

/**
 * Maior trecho continuo de voz, em ms. Continuo, e nao somado: ruido acerta uma ou outra janela por acaso
 * (sao ~100 atrasos por janela), a vogal acerta varias seguidas.
 * @param {Int16Array} samples PCM 16 kHz mono
 * @param {number} neededMs para de procurar ao chegar aqui (fala longa nao precisa ser lida inteira)
 */
export function voicedMs(samples, neededMs = Infinity) {
  const signal = halve(samples);
  const hopMs = (HOP / RATE) * 1000;
  let run = 0;
  let longest = 0;
  for (let start = 0; start + WINDOW + MAX_LAG <= signal.length && longest < neededMs; start += HOP) {
    run = periodicity(signal, start) > PERIODIC ? run + hopMs : 0;
    longest = Math.max(longest, run);
  }
  return longest;
}
