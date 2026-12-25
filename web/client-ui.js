// Controlador modular v0.8.0 (AGE-5799): Eco Governor, resposta para cliente,
// destaques ★ ao vivo, traduções locais e follow-up pós-call.
// Sem HTML bruto: toda árvore usa createElement / textContent / replaceChildren.
import { normalizeUiLocale } from './i18n.js';

const INTERNAL_LINE_RE = /^\s*(?:⚠️|⚠|confirmar antes de prometer:|verify before promising:|sem base:|no basis:)/iu;
const CITATION_BRACKET_RE = /\s*\[[^\]\n]{1,120}(?:\.md|\.txt|\.pdf|\.json|S\d{1,3})\]/gi;
const SENTENCE_TAG_RE = /\s*\(S\d{1,3}\)/g;
const TEXT_FIELD = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]),textarea,select,[contenteditable]';

/** Remove citações internas ([nota.md]) e alertas de revisão para colar direto ao cliente. */
export function stripClientReplyCopy(rawText) {
  const lines = String(rawText ?? '').split(/\r?\n/);
  const kept = [];
  for (const rawLine of lines) {
    if (INTERNAL_LINE_RE.test(rawLine)) continue;
    const clean = rawLine
      .replace(CITATION_BRACKET_RE, '')
      .replace(SENTENCE_TAG_RE, '')
      .replace(/[ \t]{2,}/g, ' ')
      .trimEnd();
    kept.push(clean);
  }
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** ⌘⇧C (Ctrl+⇧+C fora do Mac) dispara resposta rápida e assertiva para cliente. */
export function isClientReplyShortcut(event) {
  return String(event?.key ?? '').toLowerCase() === 'c' && (event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && !event.repeat;
}

/** ⌘⇧M (Ctrl+⇧+M fora do Mac) destaca (★) a fala selecionada ou a fala mais recente (evita conflito com ⌘M Minimizar do macOS). */
export function isStarMomentShortcut(event) {
  if (!event || String(event.key ?? '').toLowerCase() !== 'm') return false;
  if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey || event.repeat) return false;
  return !event.target?.closest?.(TEXT_FIELD);
}

/** Rótulo curto da pílula de filtro de falas destacadas. */
export function formatStarredFilterLabel(count = 0, locale = 'pt-BR') {
  const en = normalizeUiLocale(locale) === 'en';
  const base = en ? '★ Starred' : '★ Destacadas';
  return count > 0 ? `${base} (${count})` : base;
}

/** Selo honesto do motor de tradução exibido acima do texto traduzido. */
export function formatTranslationBadge(engine, sourceLang, targetLang) {
  const src = String(sourceLang || '').toUpperCase();
  const tgt = String(targetLang || '').toUpperCase();
  const pair = src && tgt ? `${src} → ${tgt}` : tgt || 'TR';
  return engine === 'apple_neural' ? `${pair} · Apple Neural Engine` : `${pair} · Local`;
}

/** Resumo curto do perfil e pressão do Eco Resource Governor. */
export function formatGovernorLabel(governor, locale = 'pt-BR') {
  const en = normalizeUiLocale(locale) === 'en';
  const names = { eco: 'Eco', auto: 'Auto', turbo: 'Turbo' };
  const parts = [names[governor?.profile] || 'Auto'];
  if (governor?.pressure?.level === 'critical') parts.push(en ? 'RAM critical' : 'RAM crítica');
  else if (governor?.pressure?.level === 'warn') parts.push(en ? 'RAM high' : 'RAM alta');
  if ((governor?.fastPathHits ?? 0) > 0) parts.push(`0 ms ×${governor.fastPathHits}`);
  return parts.join(' · ');
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function followupCopy(locale) {
  const en = normalizeUiLocale(locale) === 'en';
  return {
    heading: en ? 'Client follow-up (instant, 0 ms)' : 'Follow-up para o cliente (0 ms)',
    whatsapp: en ? 'Copy WhatsApp / Slack' : 'Copiar WhatsApp / Slack',
    email: en ? 'Copy E-mail' : 'Copiar E-mail',
    translate: en ? 'Translate preview' : 'Traduzir prévia',
    copiedWa: en ? 'WhatsApp / Slack follow-up copied.' : 'Follow-up de WhatsApp / Slack copiado.',
    copiedEmail: en ? 'E-mail follow-up copied.' : 'Follow-up de E-mail copiado.',
    translated: en ? 'Follow-up translated locally.' : 'Follow-up traduzido localmente.',
    translating: en ? 'Translating…' : 'Traduzindo…',
  };
}

function buildLangBar(initialLang, onChange) {
  const langBar = el('div', 'filter-pills review-followup-langs');
  for (const [code, label] of [['pt-BR', 'PT-BR'], ['en', 'EN'], ['es', 'ES']]) {
    const btn = el('button', 'ghost', label);
    btn.type = 'button';
    btn.dataset.followupLang = code;
    btn.setAttribute('aria-pressed', String(code === initialLang));
    btn.addEventListener('click', () => {
      onChange(code);
      for (const peer of langBar.querySelectorAll('button')) {
        peer.setAttribute('aria-pressed', String(peer.dataset.followupLang === code));
      }
    });
    langBar.append(btn);
  }
  return langBar;
}

/** Constrói o cartão de follow-up para o cliente dentro da tela de Revisão. */
export function buildFollowupSection(deps) {
  const { meetingId, locale, post, copyText, bridge, notify } = deps;
  const c = followupCopy(locale);
  const sec = el('section', 'review-section review-followup');
  let activeLang = normalizeUiLocale(locale) === 'en' ? 'en' : 'pt-BR';
  const head = el('div', 'review-followup-head');
  head.append(el('h3', '', c.heading), buildLangBar(activeLang, (code) => { activeLang = code; }));
  sec.append(head);

  const actions = el('div', 'review-item-actions');
  const preview = el('pre', 'review-followup-preview');
  preview.hidden = true;
  preview.tabIndex = 0;

  const runChannel = async (channel, btn) => {
    btn.disabled = true;
    try {
      const res = await post('/api/client-followup', { id: meetingId, channel, lang: activeLang });
      preview.textContent = res.text || '';
      preview.hidden = !res.text;
      if (res.text) {
        await copyText(res.text, { bridge, clipboard: navigator.clipboard });
        notify({ level: 'info', message: channel === 'email' ? c.copiedEmail : c.copiedWa });
      }
    } catch (error) {
      notify({ level: 'error', message: error?.message || String(error) });
    } finally {
      btn.disabled = false;
    }
  };

  const waBtn = el('button', 'ghost', c.whatsapp);
  waBtn.type = 'button';
  waBtn.addEventListener('click', () => { void runChannel('whatsapp', waBtn); });

  const emailBtn = el('button', 'ghost', c.email);
  emailBtn.type = 'button';
  emailBtn.addEventListener('click', () => { void runChannel('email', emailBtn); });

  const trBtn = el('button', 'ghost', c.translate);
  trBtn.type = 'button';
  trBtn.addEventListener('click', async () => {
    const baseText = preview.textContent.trim();
    if (!baseText) { await runChannel('whatsapp', waBtn); return; }
    trBtn.disabled = true;
    trBtn.textContent = c.translating;
    try {
      const res = await post('/api/translate', { text: baseText, targetLang: activeLang });
      if (res?.text) {
        preview.textContent = res.text;
        await copyText(res.text, { bridge, clipboard: navigator.clipboard });
        notify({ level: 'info', message: c.translated });
      }
    } catch (error) {
      notify({ level: 'error', message: error?.message || String(error) });
    } finally {
      trBtn.disabled = false;
      trBtn.textContent = c.translate;
    }
  });

  actions.append(waBtn, emailBtn, trBtn);
  sec.append(actions, preview);
  return sec;
}

function collectClientRefs() {
  const byId = id => document.getElementById(id);
  return {
    governorSelect: byId('governor-profile'),
    unloadBtn: byId('lane-unload'),
    toggleLiveTranslate: byId('toggle-live-translate'),
    translateLang: byId('translate-lang'),
    copyClientBtn: byId('copy-client-answer'),
    answerTranslateBar: byId('answer-translate-bar'),
    answerTranslation: byId('answer-translation'),
  };
}

function showAnswerTranslationBox(refs, res, { isEn, copyAction }) {
  if (!refs.answerTranslation || !res?.text) return;
  const head = el('div', 'answer-translation-head');
  head.append(el('span', 'meta', formatTranslationBadge(res.engine, res.sourceLang, res.targetLang)));
  const tools = el('span', 'head-tools');
  const copyBtn = el('button', 'ghost', isEn() ? 'copy translation' : 'copiar tradução');
  copyBtn.type = 'button';
  copyBtn.addEventListener('click', () => {
    void copyAction(res.text, copyBtn, () => (isEn() ? 'copy translation' : 'copiar tradução'));
  });
  const closeBtn = el('button', 'ghost', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', isEn() ? 'Close translation' : 'Fechar tradução');
  closeBtn.addEventListener('click', () => { refs.answerTranslation.hidden = true; refs.answerTranslation.replaceChildren(); });
  tools.append(copyBtn, closeBtn);
  head.append(tools);
  const bodyNode = el('div', 'answer-translation-body', res.text);
  refs.answerTranslation.replaceChildren(head, bodyNode);
  refs.answerTranslation.hidden = false;
}

function bindGovernorControls(refs, { post, notify, isEn, currentTargetLang, setPendingLang }) {
  refs.governorSelect?.addEventListener('change', async () => {
    const profile = refs.governorSelect.value;
    refs.governorSelect.disabled = true;
    try {
      await post('/api/governor/profile', { profile });
      notify({ level: 'info', message: isEn() ? `Resource profile set to ${profile.toUpperCase()}.` : `Perfil de consumo ajustado para ${profile.toUpperCase()}.` });
    } catch (error) {
      notify({ level: 'error', message: error?.message || String(error) });
    } finally {
      refs.governorSelect.disabled = false;
    }
  });

  refs.unloadBtn?.addEventListener('click', async () => {
    refs.unloadBtn.disabled = true;
    try {
      await post('/api/model/unload', {});
      notify({ level: 'info', message: isEn() ? 'Local model unloaded from RAM.' : 'Modelo local descarregado da RAM.' });
    } catch (error) {
      notify({ level: 'error', message: error?.message || String(error) });
    } finally {
      refs.unloadBtn.disabled = false;
    }
  });

  refs.toggleLiveTranslate?.addEventListener('change', async () => {
    const enabled = refs.toggleLiveTranslate.checked;
    try {
      await post('/api/session/features', { liveTranslate: enabled, translateLang: currentTargetLang() });
    } catch (error) {
      refs.toggleLiveTranslate.checked = !enabled;
      notify({ level: 'error', message: error?.message || String(error) });
    }
  });

  refs.translateLang?.addEventListener('change', async () => {
    const next = refs.translateLang.value;
    setPendingLang?.(next);
    try { await post('/api/session/features', { translateLang: next }); }
    catch { /* mantem escolha local */ }
    finally { setPendingLang?.(null); }
  });
}

function bindAnswerControls(refs, { elements, post, notify, copyAction, isEn }) {
  refs.copyClientBtn?.addEventListener('click', () => {
    const body = elements.answer?.querySelector?.('.body');
    const cleaned = stripClientReplyCopy(body?.dataset.full || body?.textContent || '');
    if (!cleaned) {
      notify({ level: 'info', message: isEn() ? 'Nothing client-safe to copy yet.' : 'Nada pronto para enviar ao cliente ainda.' });
      return;
    }
    void copyAction(cleaned, refs.copyClientBtn, () => (isEn() ? 'for client' : 'p/ cliente'));
  });

  const translateAnswer = async (targetLang, btn) => {
    const body = elements.answer?.querySelector?.('.body');
    const sourceText = stripClientReplyCopy(body?.dataset.full || body?.textContent || '');
    if (!sourceText) {
      notify({ level: 'info', message: isEn() ? 'No answer to translate yet.' : 'Ainda não há resposta para traduzir.' });
      return;
    }
    if (btn) btn.disabled = true;
    try {
      const res = await post('/api/translate', { text: sourceText, targetLang });
      showAnswerTranslationBox(refs, res, { isEn, copyAction });
    } catch (error) {
      notify({ level: 'error', message: error?.message || String(error) });
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  for (const btn of refs.answerTranslateBar?.querySelectorAll?.('[data-ans-lang]') ?? []) {
    btn.addEventListener('click', () => { void translateAnswer(btn.dataset.ansLang, btn); });
  }
}

function bindClientShortcuts({ elements, getSelectedIds, triggerClientReply, toggleStarById }) {
  document.addEventListener('keydown', (event) => {
    if (document.querySelector?.('dialog[open]')) return;
    if (isClientReplyShortcut(event)) {
      event.preventDefault();
      void triggerClientReply?.();
      return;
    }
    if (isStarMomentShortcut(event)) {
      event.preventDefault();
      const selected = getSelectedIds?.() ?? [];
      const allLines = elements.transcript?.querySelectorAll?.('.line:not(.draft)[data-id]');
      const lastLine = allLines?.length ? allLines[allLines.length - 1] : null;
      const targetId = selected[0] || lastLine?.dataset?.id;
      if (targetId) void toggleStarById(targetId);
    }
  });
}

/** Controlador principal das novas interações v0.8.0 no cockpit principal. */
export function initClientUi(deps) {
  const { post, notify, copyAction, elements, getLocale, getSelectedIds, triggerClientReply, syncFilterCounts } = deps;
  const refs = collectClientRefs();
  let pendingTranslate = false;
  let pendingLang = null;
  const isEn = () => normalizeUiLocale(getLocale()) === 'en';
  const currentTargetLang = () => pendingLang || refs.translateLang?.value || (isEn() ? 'pt-BR' : 'en');

  const applyLineStar = (line, starred) => {
    if (!line) return;
    const on = Boolean(starred);
    line.dataset.starred = on ? '1' : '0';
    line.classList.toggle('is-starred', on);
    const btn = line.querySelector('.line-tools button[data-line-act="star"]');
    if (!btn) return;
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent = on ? '★' : '☆';
    btn.title = on
      ? (isEn() ? 'Remove highlight (★)' : 'Remover destaque (★)')
      : (isEn() ? 'Highlight this moment (★ · ⌘⇧M)' : 'Destacar este momento (★ · ⌘⇧M)');
  };

  const renderLineTranslation = (line, data) => {
    if (!line || !data?.text) return;
    let box = line.querySelector('.line-translation');
    if (!box) { box = el('div', 'line-translation'); line.append(box); }
    const badge = el('span', 'line-translation-meta', formatTranslationBadge(data.engine, data.sourceLang, data.targetLang));
    box.replaceChildren(badge, el('span', 'line-translation-text', data.text));
  };

  const toggleStarById = async (id) => {
    if (!id) return;
    try {
      const res = await post('/api/transcript/star', { id });
      const line = elements.transcript?.querySelector?.(`.line[data-id="${CSS.escape(id)}"]`);
      if (line) applyLineStar(line, res.starred);
      syncFilterCounts?.();
    } catch (error) { notify({ level: 'error', message: error?.message || String(error) }); }
  };

  const translateLine = async (entryId) => {
    if (!entryId || pendingTranslate) return;
    pendingTranslate = true;
    try {
      const res = await post('/api/translate', { segmentId: entryId, targetLang: currentTargetLang() });
      const line = elements.transcript?.querySelector?.(`.line[data-id="${CSS.escape(entryId)}"]`);
      if (res?.engine === 'same_language') {
        notify({ level: 'info', message: isEn() ? `This turn is already in ${res.targetLang}.` : `Esta fala já está em ${res.targetLang}.` });
      } else if (line && res?.text) {
        renderLineTranslation(line, res);
      }
    } catch (error) { notify({ level: 'error', message: error?.message || String(error) }); }
    finally { pendingTranslate = false; }
  };

  const translateSelection = async (sel) => {
    const firstId = sel?.selectedIds?.[0];
    if (firstId && !sel?.selectedText) { await translateLine(firstId); return; }
    const text = String(sel?.selectedText || '').trim();
    if (!text) return;
    try {
      const res = await post('/api/translate', { text, targetLang: currentTargetLang() });
      showAnswerTranslationBox(refs, res, { isEn, copyAction });
    } catch (error) { notify({ level: 'error', message: error?.message || String(error) }); }
  };

  bindGovernorControls(refs, { post, notify, isEn, currentTargetLang, setPendingLang: (val) => { pendingLang = val; } });
  bindAnswerControls(refs, { elements, post, notify, copyAction, isEn });
  bindClientShortcuts({ elements, getSelectedIds, triggerClientReply, toggleStarById });

  const syncAnswerControls = () => {
    const hasAnswer = Boolean(elements.answer?.querySelector?.('.body')?.textContent?.trim());
    if (refs.answerTranslateBar) refs.answerTranslateBar.hidden = !hasAnswer;
    if (refs.copyClientBtn) {
      if (hasAnswer) refs.copyClientBtn.removeAttribute('aria-disabled');
      else refs.copyClientBtn.setAttribute('aria-disabled', 'true');
    }
  };

  const clearAnswerTranslation = () => {
    if (refs.answerTranslation) { refs.answerTranslation.hidden = true; refs.answerTranslation.replaceChildren(); }
    syncAnswerControls();
  };

  return {
    applyLineStar,
    renderLineTranslation,
    toggleStarById,
    translateLine,
    translateSelection,
    onStarEvent(payload) {
      const line = elements.transcript?.querySelector?.(`.line[data-id="${CSS.escape(payload.id)}"]`);
      if (line) applyLineStar(line, payload.starred);
      syncFilterCounts?.();
    },
    onTranslationEvent(payload) {
      const line = elements.transcript?.querySelector?.(`.line[data-id="${CSS.escape(payload.id)}"]`);
      if (line) renderLineTranslation(line, payload);
    },
    onStatus(state) {
      const gov = state?.governor;
      if (refs.governorSelect && gov?.profile) {
        refs.governorSelect.value = gov.profile;
        refs.governorSelect.title = `${isEn() ? 'Resource profile' : 'Perfil de consumo'}: ${formatGovernorLabel(gov, getLocale())}`;
      }
      if (refs.unloadBtn) {
        refs.unloadBtn.hidden = state?.engine?.active === 'deepseek';
        const loaded = state?.config?.modelState === 'ready' || state?.config?.modelState === 'loading';
        refs.unloadBtn.classList.toggle('is-loaded', loaded);
      }
      if (refs.toggleLiveTranslate) refs.toggleLiveTranslate.checked = Boolean(state?.config?.liveTranslate);
      if (refs.translateLang && state?.config?.translateLang && !pendingLang) refs.translateLang.value = state.config.translateLang;
      syncAnswerControls();
    },
    onAnswerChanged: clearAnswerTranslation,
    onLocaleChange() {
      for (const line of elements.transcript?.querySelectorAll?.('.line[data-id]') ?? []) {
        applyLineStar(line, line.dataset.starred === '1');
      }
      syncAnswerControls();
    },
    onReset: clearAnswerTranslation,
  };
}
