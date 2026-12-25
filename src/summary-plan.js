// Corte da reuniao em trechos para o resumo final (AGE-5667). Puro: sem disco, rede ou runtime.

// Valores fixados pela medicao de docs/implementation/AGE-5667/README.md; mudar um deles pede nova medicao.
export const SUMMARY_LIMITS = Object.freeze({
  freshLines: 30, contextBefore: 4, contextAfter: 4, maxPromptChars: 10000, mapMaxTokens: 900, overviewMaxTokens: 400,
  overviewMaxItems: 40, callTimeoutMs: 120000, maxConsecutiveFailures: 3, shortLineWords: 5, minLineChars: 2,
  temperature: 0, retryTemperature: 0.4, ownerFromSpeaker: false,
});

/** Folga por fala para o rotulo "G12 (eles): " e a quebra de linha. */
const LINE_OVERHEAD = 16;
const cost = line => line.text.length + LINE_OVERHEAD;

/** Quantas falas proprias cabem a partir de `start`; pelo menos uma, sem cortar texto. */
function takeOwned(lines, start, limits) {
  let end = start + 1;
  let used = cost(lines[start]);
  while (end < lines.length && end - start < limits.freshLines && used + cost(lines[end]) <= limits.maxPromptChars) {
    used += cost(lines[end]);
    end += 1;
  }
  return { end, used };
}

/** Contexto so ocupa a sobra do orcamento, da fala mais proxima para a mais distante. */
function addContext(lines, start, end, used, limits) {
  let from = start;
  let to = end;
  let total = used;
  const fits = index => index >= 0 && index < lines.length && total + cost(lines[index]) <= limits.maxPromptChars;
  for (let step = 1; step <= Math.max(limits.contextBefore, limits.contextAfter); step += 1) {
    if (step <= limits.contextAfter && to === end + step - 1 && fits(to)) { total += cost(lines[to]); to += 1; }
    if (step <= limits.contextBefore && from === start - step + 1 && fits(from - 1)) { from -= 1; total += cost(lines[from]); }
  }
  return { from, to };
}

/**
 * Cada fala pertence a exatamente um trecho; o contexto em volta e mostrado e nunca vira item.
 * @returns {{index: number, shown: object[], ownedFrom: number, ownedTo: number}[]}
 */
export function planChunks(lines, limits = SUMMARY_LIMITS) {
  const chunks = [];
  let start = 0;
  while (start < lines.length) {
    const { end, used } = takeOwned(lines, start, limits);
    const { from, to } = addContext(lines, start, end, used, limits);
    chunks.push({ index: chunks.length, shown: lines.slice(from, to), ownedFrom: start - from, ownedTo: end - from });
    start = end;
  }
  return chunks;
}
