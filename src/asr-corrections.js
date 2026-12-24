/**
 * Grafia de termos de dominio na transcricao final. Funcoes puras.
 *
 * Zero latencia: troca deterministica, sem modelo. Duas fontes:
 * - termos canonicos (vocabulario curado + termos derivados da base): "git hub",
 *   "github" e "git-hub" viram "GitHub"; "test flight" vira "TestFlight";
 *   sigla sem vogal suficiente para ser palavra ("cmdb") volta a maiuscula.
 * - pares curados "errado => certo" (arquivo local do usuario) para erros foneticos.
 *
 * Nada aqui inventa termo: so ajusta grafia de algo que ja foi ouvido.
 */
export const MAX_CORRECTIONS = 1500; // variantes (ate 3 por termo)

const fold = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const VOWELS = /[aeiouy]/g;
// Palavras curtas comuns com uma vogal so: em maiuscula na base (titulo, enfase) nao viram sigla.
const COMMON_SHORT = new Set(('sem tem bem mas por com dos das nos nas num sim nao mes vez tal ver mal sol mar paz luz voz ter ser dar ler ' +
  'pra pro pre tres seu sua meu teu fim mil sul gas bom tom som rua lei rei the and for but yes not was has its off out top big sql ' +
  'trem crer ver ler star stop plan test fast best last next work tech plus').split(' '));

/** Sigla segura para voltar a maiuscula: 3 a 6 letras e no maximo 1 vogal (nao vira palavra comum: "cmdb", "itsm", "sla"). */
function safeAcronym(term) {
  return /^[A-Z]{3,6}$/.test(term) && (term.toLowerCase().match(VOWELS)?.length ?? 0) <= 1 && !COMMON_SHORT.has(term.toLowerCase());
}

/** Variantes faladas de um termo canonico (todas em minusculas e sem acento). `curated`: o usuario escolheu o termo. */
export function spokenVariants(term, { curated = false } = {}) {
  const canonical = String(term ?? '').trim();
  if (canonical.length < 3 || canonical.length > 40) return [];
  if (safeAcronym(canonical)) return [fold(canonical)];
  const words = canonical.split(/\s+/);
  if (words.length === 1) return singleWordVariants(canonical, curated);
  // Nome de varias palavras com maiuscula ("Apple Vision", "Product Recipes"): so a caixa muda.
  return words.length <= 4 && words.every(word => /^[A-Z0-9]/.test(word)) ? [fold(canonical)] : [];
}

function singleWordVariants(word, curated) {
  // CamelCase ("GitHub", "TestFlight", "PowerPoint"): junto, separado e com hifen.
  if (/[a-z][A-Z]/.test(word)) {
    const parts = word.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(' ');
    return [...new Set([parts.join(''), parts.join(' '), parts.join('-')].map(fold))];
  }
  // Nome proprio ("Obsidian", "Kubernetes") so do vocabulario curado: derivado da base pode ser verbo ("Deixa").
  return curated && /^[A-Z][a-z]{3,}$/.test(word) && !COMMON_SHORT.has(word.toLowerCase()) ? [fold(word)] : [];
}

/** Linhas "errado => certo"; comentario com #. Ignora par vazio, igual ou longo demais. */
export function parseCorrectionPairs(text) {
  const pairs = [];
  for (const line of String(text ?? '').split('\n')) {
    const clean = line.replace(/#.*$/, '').trim();
    const match = /^(.{2,60}?)\s*=>\s*(.{1,60})$/.exec(clean);
    if (!match) continue;
    const [from, to] = [match[1].trim(), match[2].trim()];
    if (from && to && fold(from) !== fold(to)) pairs.push([from, to]);
  }
  return pairs;
}

/**
 * Tabela compilada numa unica regex (variantes mais longas primeiro): um passe por texto, nao um por termo.
 * @param {{ terms?: string[], curated?: string[], pairs?: Array<[string, string]> }} sources
 * @returns {{ pattern: RegExp | null, table: Map<string, string>, length: number }}
 */
export function buildCorrections({ terms = [], curated = [], pairs = [] } = {}) {
  const table = new Map(); // variante normalizada -> canonico (par curado vence termo do usuario, que vence termo derivado)
  const key = variant => variant.split(/[\s-]+/).join(' ');
  for (const term of curated) for (const variant of spokenVariants(term, { curated: true })) table.set(key(variant), term.trim());
  for (const term of terms) for (const variant of spokenVariants(term)) if (!table.has(key(variant))) table.set(key(variant), term.trim());
  for (const [from, to] of pairs) table.set(key(fold(from)), to);
  const variants = [...table.keys()].sort((a, b) => b.length - a.length).slice(0, MAX_CORRECTIONS);
  for (const variant of [...table.keys()]) if (!variants.includes(variant)) table.delete(variant);
  if (!variants.length) return { pattern: null, table, length: 0 };
  // Sem acento no padrao (o texto e comparado sem acento); fronteira de palavra Unicode.
  const alternation = variants.map(variant => variant.split(' ').map(escape).join('[\\s-]+')).join('|');
  return { pattern: new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternation})(?![\\p{L}\\p{N}])`, 'gu'), table, length: variants.length };
}

/** Aplica a tabela num passe: compara sem acento e troca pela grafia canonica. */
export function applyCorrections(text, corrections) {
  if (!text || !corrections?.pattern) return text;
  const out = String(text).normalize('NFC');
  const folded = foldSameLength(out);
  let result = '';
  let last = 0;
  corrections.pattern.lastIndex = 0;
  for (const match of folded.matchAll(corrections.pattern)) {
    const replacement = corrections.table.get(match[0].split(/[\s-]+/).join(' '));
    if (replacement === undefined) continue;
    result += out.slice(last, match.index) + replacement;
    last = match.index + match[0].length;
  }
  return last ? result + out.slice(last) : out;
}

/** Minusculas sem acento preservando o indice de cada caractere (precomposto -> base). */
function foldSameLength(text) {
  let out = '';
  for (const char of text) {
    const base = char.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const lower = (base.length === char.length ? base : char).toLowerCase();
    out += lower.length === char.length ? lower : char;
  }
  return out;
}
