import { lstatSync, readFileSync } from 'node:fs';
import { isConfidential } from './kb.js';
import { containsSecret } from './knowledge-sync.js';
import { spokenCredential } from './agents.js';

const MAX_GUARD_BYTES = 65536;
const MAX_TERMS = 200;

const fold = value => String(value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const escapeRegex = value => value.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

const MISSING_LIST = { status: 'missing', terms: [] };
const INVALID_LIST = { status: 'invalid', terms: [] };

/** Uma linha por termo; "#" comenta. Codificacao errada, byte nulo ou termos demais: lista invalida. */
function parseBlocklist(bytes) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const terms = text.split(/\r\n?|\n/).map(line => line.trim()).filter(line => line.length >= 2 && !line.startsWith('#'));
  if (text.includes('\0') || terms.length > MAX_TERMS) return INVALID_LIST;
  return terms.length ? { status: 'ok', terms } : MISSING_LIST;
}

/**
 * Lista local opcional de termos que nunca podem sair para provedor remoto (fora do Git).
 * `missing`: sem arquivo ou sem termos, nada e barrado por nome e a tela avisa antes da autorizacao.
 * `invalid`: o arquivo existe mas nao da para confiar nele (link, tamanho, codificacao, termos demais);
 * a lista incompleta protegeria so em parte, entao o envio remoto fica bloqueado.
 */
export function readBlocklist(filePath) {
  if (!filePath) return MISSING_LIST;
  try {
    const stat = lstatSync(filePath);
    if (!stat.isFile() || stat.size > MAX_GUARD_BYTES) return INVALID_LIST;
    return parseBlocklist(readFileSync(filePath));
  } catch (error) {
    return error?.code === 'ENOENT' ? MISSING_LIST : INVALID_LIST;
  }
}

export function loadSensitiveTerms(filePath) {
  return readBlocklist(filePath).terms;
}

/** Verifica se o texto cita algum termo bloqueado (sem nunca devolver qual termo casou). */
export function findSensitiveMatch(text, terms) {
  if (!text || !terms?.length) return false;
  const normalized = fold(text);
  for (const raw of terms) {
    const term = fold(raw).trim();
    if (term.length < 2) continue;
    const pattern = new RegExp(`(?<![a-z0-9])${escapeRegex(term)}(?![a-z0-9])`, 'i');
    if (pattern.test(normalized)) return true;
  }
  return false;
}

const FORMATTED_CNPJ = /(?<!\d)\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}(?!\d)/g;
const FORMATTED_CPF = /(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)/g;
const RAW_CNPJ = /(?<!\d)\d{14}(?!\d)/g;
const RAW_CPF = /(?<!\d)\d{11}(?!\d)/g;

function calcMod11(digits, weights) {
  let sum = 0;
  for (let i = 0; i < weights.length; i += 1) sum += Number(digits[i]) * weights[i];
  const rem = sum % 11;
  return rem < 2 ? 0 : 11 - rem;
}

/** Valida digitos verificadores de CPF (11 digitos) para evitar falsos positivos em IDs. */
export function isValidCpf(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  const d1 = calcMod11(digits, [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calcMod11(digits, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return d1 === Number(digits[9]) && d2 === Number(digits[10]);
}

/** Valida digitos verificadores de CNPJ (14 digitos) para evitar falsos positivos em timestamps/IDs. */
export function isValidCnpj(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) return false;
  const d1 = calcMod11(digits, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calcMod11(digits, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return d1 === Number(digits[12]) && d2 === Number(digits[13]);
}

/** Redige CPF e CNPJ (formatados sempre; sequencias cruas apenas quando validas em mod-11). */
export function redactTaxIds(line) {
  let count = 0;
  let out = String(line ?? '');
  out = out.replace(FORMATTED_CNPJ, () => { count += 1; return '[CNPJ redigido]'; });
  out = out.replace(FORMATTED_CPF, () => { count += 1; return '[CPF redigido]'; });
  out = out.replace(RAW_CNPJ, match => {
    if (!isValidCnpj(match)) return match;
    count += 1;
    return '[CNPJ redigido]';
  });
  out = out.replace(RAW_CPF, match => {
    if (!isValidCpf(match)) return match;
    count += 1;
    return '[CPF redigido]';
  });
  return { text: out, count };
}

const PEM_BEGIN = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
const PEM_END = /-----END [A-Z0-9 ]*PRIVATE KEY-----/;

/**
 * Redige credenciais, chaves PEM multi-linha, senhas faladas e documentos fiscais (CPF/CNPJ)
 * antes de qualquer envio remoto. Reaproveita containsSecret + spokenCredential.
 */
export function redactForRemote(text) {
  const lines = String(text ?? '').split('\n');
  let redacted = 0;
  let suspectNext = false;
  let inPemBlock = false;
  const kept = lines.map(line => {
    if (PEM_BEGIN.test(line)) {
      inPemBlock = !PEM_END.test(line);
      redacted += 1;
      return '[conteúdo sensível redigido]';
    }
    if (inPemBlock) {
      if (PEM_END.test(line)) inPemBlock = false;
      redacted += 1;
      return '[conteúdo sensível redigido]';
    }
    const { drop, expectValue } = spokenCredential(line);
    const shouldDrop = drop || suspectNext || containsSecret(line);
    suspectNext = expectValue;
    if (shouldDrop) {
      redacted += 1;
      return '[conteúdo sensível redigido]';
    }
    const tax = redactTaxIds(line);
    redacted += tax.count;
    return tax.text;
  });
  return { text: kept.join('\n'), redacted };
}

/** Garante por construcao que nenhum trecho de `confidencial/` ou do Vault inteiro entra em chamada remota. */
export function hasConfidentialSource(snippets) {
  return (snippets ?? []).some(snippet => Boolean(snippet?.vault) || isConfidential(String(snippet?.source ?? '')));
}

/**
 * Guarda deterministico de saida remota (DeepSeek e similares):
 * 1. Recusa se qualquer trecho confidencial da base estiver presente.
 * 2. Recusa se a blocklist local (`sensitive-guard.txt`) for invalida ou se detectar termo dela.
 * 3. Redige linhas com padrao de senha/chave/token falado ou colado.
 */
export class EgressGuard {
  constructor({ sensitiveFile = '', terms = null } = {}) {
    this.sensitiveFile = sensitiveFile;
    this.explicitTerms = Array.isArray(terms) ? terms : null;
    this.hadTerms = false;
  }

  /** Autorizacao dada com lista: se ela sumir no meio da sessao, o remoto fica bloqueado. */
  beginSession() { this.hadTerms = this.hadTerms || this.blocklist().status === 'ok'; }

  endSession() { this.hadTerms = false; }

  #read() {
    if (this.explicitTerms) return { status: 'ok', terms: this.explicitTerms };
    const list = readBlocklist(this.sensitiveFile);
    return this.hadTerms && list.status === 'missing' ? { status: 'invalid', terms: [] } : list;
  }

  /** Situacao da lista para a tela; nunca devolve os termos. */
  blocklist() {
    const { status, terms } = this.#read();
    return { status, count: terms.length };
  }

  prepare(prompt, { snippets = [] } = {}) {
    if (hasConfidentialSource(snippets)) {
      return { allowed: false, reason: 'confidential_source', prompt, redacted: 0 };
    }
    const { status, terms: activeTerms } = this.#read();
    if (status === 'invalid') return { allowed: false, reason: 'guard_invalid', prompt, redacted: 0 };
    const userText = String(prompt?.user ?? '');
    if (findSensitiveMatch(userText, activeTerms)) {
      return { allowed: false, reason: 'sensitive_term', prompt, redacted: 0 };
    }
    const cleaned = redactForRemote(userText);
    return {
      allowed: true,
      reason: null,
      redacted: cleaned.redacted,
      prompt: { ...prompt, user: cleaned.text },
    };
  }
}
