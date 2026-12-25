import {
  engineButtonView, engineTagLabel, errorMessage, formatClock, formatFilterCounts, formatRadarTabCounts,
  isSearchShortcut, matchesSearch, radarBriefSummary, readinessView, selectionChipLabel, toggleSelection,
} from './meeting-ui.js';
import {
  EN_SNIPPETS, formatEngineButtonUi, formatEngineTagUi, formatReadinessUi, formatSearchCountUi, formatSelectionChipUi, formatSignalLabelUi, formatVisualMoreUi, normalizeUiLocale,
} from './i18n.js';
import { formatStarredFilterLabel } from './client-ui.js';

const scrollBehavior = () => (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

let mountSeq = 0;

/** Converte string SVG confiável do servidor local em nó DOM sem montar HTML bruto, isolando ids de marker. */
function mountSvg(container, svgString) {
  const doc = new DOMParser().parseFromString(svgString, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.tagName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) return;
  const prefix = `m${++mountSeq}-`;
  const renamed = new Map();
  for (const el of root.querySelectorAll('marker[id]')) {
    const oldId = el.getAttribute('id');
    const nextId = `${prefix}${oldId}`;
    renamed.set(oldId, nextId);
    el.setAttribute('id', nextId);
  }
  if (renamed.size > 0) {
    for (const el of root.querySelectorAll('[marker-end], [marker-start], [marker-mid]')) {
      for (const attr of ['marker-end', 'marker-start', 'marker-mid']) {
        const val = el.getAttribute(attr);
        if (!val) continue;
        const m = /^url\(#([^)]+)\)$/.exec(val.trim());
        if (m && renamed.has(m[1])) el.setAttribute(attr, `url(#${renamed.get(m[1])})`);
      }
    }
  }
  container.replaceChildren(document.importNode(root, true));
}

/** Renderiza SVG em PNG 2x (data URL + Blob) via data: URI compatível com CSP img-src 'self' data:. */
async function svgToPng(svgString) {
  const encoded = bytesToBase64(new TextEncoder().encode(svgString));
  const url = `data:image/svg+xml;base64,${encoded}`;
  const img = new Image();
  await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = url; });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, img.naturalWidth * 2);
  canvas.height = Math.max(1, img.naturalHeight * 2);
  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);
  ctx.drawImage(img, 0, 0);
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('png_encode_failed'))), 'image/png');
  });
  return { dataUrl: canvas.toDataURL('image/png'), blob };
}

function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function collectRefs() {
  const el = id => document.getElementById(id);
  return {
    modeSelect: el('meeting-mode'), engineBtn: el('engine-toggle'), toggleSteering: el('toggle-steering'),
    searchOpen: el('search-open'), searchBar: el('search-bar'), searchInput: el('search-input'),
    searchCount: el('search-count'), searchPrev: el('search-prev'), searchNext: el('search-next'),
    searchClose: el('search-close'), filterGroup: el('transcript-filter'),
    attachOpen: el('attach-open'), attachFile: el('attach-file'), attachmentsStrip: el('attachments-strip'),
    selectionBar: el('selection-bar'), selectionCount: el('selection-count'), selectionPopover: el('selection-popover'),
    askContextChip: el('ask-context-chip'), askContextText: el('ask-context-text'), askContextClear: el('ask-context-clear'),
    presets: el('ask-presets'), visualsRail: el('visuals-rail'),
    radarReadiness: el('radar-readiness'), radarTheme: el('radar-theme'), radarGoal: el('radar-goal'),
    radarBriefForm: el('radar-brief-form'), radarBriefSummary: el('radar-brief-summary'),
    radarBriefThemeText: el('radar-brief-theme-text'), radarBriefGoalText: el('radar-brief-goal-text'),
    radarBriefEdit: el('radar-brief-edit'), radarTabs: el('radar-tabs'),
    contextSection: el('context-section'), cardsSection: el('cards-section'),
    insightAddForm: el('insight-add-form'), insightAddField: el('insight-add-field'),
    insightAddInput: el('insight-add-input'), insightAddSubmit: el('insight-add-submit'),
    radarClarify: el('radar-clarify'), radarClarifyQ: el('radar-clarify-q'),
    radarClarifyWhy: el('radar-clarify-why'), radarClarifyOpts: el('radar-clarify-opts'),
    radarClarifyInput: el('radar-clarify-input'), radarClarifySend: el('radar-clarify-send'),
    radarClarifySkip: el('radar-clarify-skip'), radarClarifyMute: el('radar-clarify-mute'),
    steerSection: el('steer-section'), steerBody: el('steer-body'), steerNow: el('steer-now'),
    signalsSection: el('signals-section'), signalsList: el('signals-list'), briefAddTopic: el('brief-add-topic'),
    engineDialog: el('engine-dialog'), engineStatusText: el('engine-status-text'),
    engineConfirmCheck: el('engine-confirm-check'), engineActivate: el('engine-activate'),
    engineBackLocal: el('engine-back-local'), engineClose: el('engine-close'),
    visualDialog: el('visual-dialog'), visualStageTitle: el('visual-stage-title'),
    visualStageCanvas: el('visual-stage-canvas'), visualThemeToggle: el('visual-theme-toggle'),
    visualCopyPng: el('visual-copy-png'), visualOpenWindow: el('visual-open-window'),
    visualDownloadSvg: el('visual-download-svg'), visualKindSelect: el('visual-kind-select'),
    visualRefineForm: el('visual-refine-form'),
    visualRefineInput: el('visual-refine-input'), visualRefineSubmit: el('visual-refine-submit'),
    visualClose: el('visual-close'),
  };
}

function makeGhostBtn(label, title, onClick, ariaLabel) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ghost';
  btn.textContent = label;
  if (title) btn.title = title;
  if (ariaLabel) btn.setAttribute('aria-label', ariaLabel);
  btn.addEventListener('click', (event) => { event.stopPropagation(); onClick(event, btn); });
  return btn;
}

const LINE_TOOLS_PT = {
  star: ['☆', 'Destacar este momento (★ · ⌘⇧M)'],
  copy: ['Copiar', 'Copiar esta fala'],
  client_reply: ['Cliente', 'Montar resposta assertiva para o cliente'],
  insight: ['Insight', 'Gerar insight rápido sobre esta fala'],
  answer: ['Responder', 'Responder a esta fala agora'],
  rebut: ['Rebater', 'Rebater este ponto ou objeção'],
  translate: ['Traduzir', 'Traduzir esta fala localmente'],
  visual: ['Diagrama', 'Desenhar um diagrama deste ponto'],
};

const LINE_TOOLS_EN = {
  star: ['☆', 'Highlight this moment (★ · ⌘⇧M)'],
  copy: [EN_SNIPPETS.copyLine, 'Copy this turn'],
  client_reply: ['Client', 'Craft an assertive reply for the client'],
  insight: ['Insight', 'Quick insight on this turn'],
  answer: [EN_SNIPPETS.answer, 'Answer this turn now'],
  rebut: [EN_SNIPPETS.rebut, 'Rebut this point or objection'],
  translate: ['Translate', 'Translate this turn locally'],
  visual: [EN_SNIPPETS.diagram, 'Draw a diagram for this point'],
};

function lineToolsLabels(locale) {
  return normalizeUiLocale(locale) === 'en' ? LINE_TOOLS_EN : LINE_TOOLS_PT;
}

function localizeLineTools(root, locale) {
  const labels = lineToolsLabels(locale);
  for (const btn of root.querySelectorAll('.line-tools button[data-line-act]')) {
    const act = btn.dataset.lineAct;
    if (act === 'star') continue;
    const spec = labels[act];
    if (!spec) continue;
    btn.textContent = spec[0];
    btn.title = spec[1];
  }
}

function buildLineTools(entry, { runAction, copyAction, getLocale, getClientUi }) {
  const labels = lineToolsLabels(getLocale?.());
  const tools = document.createElement('span');
  tools.className = 'line-tools';
  const mk = (act, fn) => {
    const btn = makeGhostBtn(labels[act][0], labels[act][1], fn);
    btn.dataset.lineAct = act;
    return btn;
  };
  const starBtn = mk('star', () => getClientUi?.()?.toggleStarById(entry.id));
  starBtn.classList.add('line-star');
  starBtn.setAttribute('aria-pressed', String(Boolean(entry.starred)));
  if (entry.starred) starBtn.textContent = '★';
  tools.append(
    starBtn,
    mk('copy', (_e, btn) => copyAction(entry.text, btn, () => lineToolsLabels(getLocale?.()).copy[0])),
    mk('client_reply', () => runAction('client_reply', { directIds: [entry.id] })),
    mk('insight', () => runAction('insight', { directIds: [entry.id] })),
    mk('answer', () => runAction('answer', { directIds: [entry.id] })),
  );
  if (entry.speaker === 'remote') {
    tools.append(mk('rebut', () => runAction('rebut', { directIds: [entry.id] })));
  }
  tools.append(
    mk('translate', () => getClientUi?.()?.translateLine(entry.id)),
    mk('visual', () => runAction('visual', { directIds: [entry.id], question: entry.text.slice(0, 240) })),
  );
  return tools;
}

function buildAttachmentCard(att, opts) {
  const { inline = false, startedAt, locale = 'pt-BR', actions: handlers } = opts;
  const en = normalizeUiLocale(locale) === 'en';
  const card = document.createElement('div');
  card.className = inline ? 'att-card att-inline' : 'att-card';
  card.dataset.attId = att.id;
  card.dataset.speaker = 'attachment';
  if (att.kind === 'image') {
    const thumb = document.createElement('img');
    thumb.className = 'att-thumb';
    thumb.src = `/api/attachments/${att.id}`;
    thumb.alt = att.name;
    card.append(thumb);
  }
  const info = document.createElement('div');
  info.className = 'att-info';
  const title = document.createElement('strong');
  const clock = formatClock(att.at, startedAt);
  title.textContent = `${att.name}${clock ? ` · ${clock}` : ''}`;
  info.append(title);
  if (att.textPreview) {
    const prev = document.createElement('span');
    prev.className = 'att-preview';
    prev.textContent = att.textPreview;
    info.append(prev);
  }
  const actions = document.createElement('div');
  actions.className = 'att-actions';
  actions.append(
    makeGhostBtn('Insight', en ? 'Generate insight on this file' : 'Gerar insight sobre este anexo', () => handlers.onInsight(att)),
    makeGhostBtn('×', en ? 'Remove file' : 'Remover anexo', () => handlers.onDelete(att), `${en ? 'Remove' : 'Remover'} ${att.name}`),
  );
  card.append(info, actions);
  card.addEventListener('click', () => handlers.onToggle(att.id));
  return card;
}

function buildSteerCard(move, { latest, startedAt, copyAction, getLocale }) {
  const en = normalizeUiLocale(getLocale?.()) === 'en';
  const box = document.createElement('article');
  box.className = latest ? 'steer-card' : 'steer-card past';
  const meta = document.createElement('div');
  meta.className = 'steer-meta';
  const clock = formatClock(move.at, startedAt);
  const engTag = formatEngineTagUi(move.engine, move.fallbackReason, engineTagLabel(move.engine, move.fallbackReason), getLocale?.());
  meta.textContent = `${engTag}${clock ? ` · ${clock}` : ''}`;
  box.append(meta);
  if (move.pulse) {
    const pulse = document.createElement('p');
    pulse.className = 'steer-pulse';
    pulse.textContent = move.pulse;
    box.append(pulse);
  }
  const rows = [
    move.deepen && { tag: en ? 'Deepen' : 'Aprofundar', text: move.deepen.ask, sub: move.deepen.reveals },
    move.open && { tag: en ? 'Open' : 'Abrir', text: move.open.ask, sub: move.open.why },
    move.bridge && { tag: en ? 'Bridge' : 'Ponte', text: move.bridge.line, sub: move.bridge.to ? `→ ${move.bridge.to}` : '' },
  ].filter(Boolean);
  for (const row of rows) {
    const item = document.createElement('div');
    item.className = 'steer-row';
    const head = document.createElement('div');
    head.className = 'steer-row-head';
    const label = document.createElement('span');
    label.className = 'tag';
    label.textContent = row.tag;
    const resetCopy = () => (normalizeUiLocale(getLocale?.()) === 'en' ? EN_SNIPPETS.copy : 'copiar');
    const cp = makeGhostBtn(resetCopy(), en ? 'Copy suggestion' : 'Copiar sugestão', (_e, btn) => copyAction(row.text, btn, resetCopy));
    head.append(label, cp);
    const body = document.createElement('div');
    body.className = 'steer-text';
    body.textContent = row.text;
    item.append(head, body);
    if (row.sub) {
      const sub = document.createElement('div');
      sub.className = 'steer-sub';
      sub.textContent = row.sub;
      item.append(sub);
    }
    box.append(item);
  }
  return box;
}

function buildSignalNode(sig, { startedAt, onJump, onDismiss, locale = 'pt-BR' }) {
  const en = normalizeUiLocale(locale) === 'en';
  const item = document.createElement('div');
  item.className = 'signal-item';
  const head = document.createElement('div');
  head.className = 'signal-head';
  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = formatSignalLabelUi(sig.kind, locale);
  head.append(badge);
  const clock = formatClock(sig.segmentAt, startedAt);
  if (sig.segmentId && clock) {
    head.append(makeGhostBtn(clock, en ? 'Jump to turn in transcript' : 'Ir para a fala na transcrição', () => onJump(sig.segmentId)));
  }
  head.append(makeGhostBtn('×', en ? 'Dismiss signal' : 'Dispensar sinal', () => onDismiss(sig.id), en ? 'Dismiss signal' : 'Dispensar sinal'));
  const txt = document.createElement('p');
  txt.textContent = sig.text;
  item.append(head, txt);
  return item;
}

function buildVisualCard(vis, opts = {}) {
  const { theme, compact = false, onToggleCompact, onShow, onCopy, locale = 'pt-BR' } = opts;
  const en = normalizeUiLocale(locale) === 'en';
  const card = document.createElement('article');
  card.className = compact ? 'visual-card compact' : 'visual-card';
  const head = document.createElement('div');
  head.className = 'visual-head';
  const title = document.createElement('strong');
  title.textContent = vis.title;
  const tools = document.createElement('span');
  tools.className = 'head-tools';
  const toggleBtn = makeGhostBtn(
    compact ? `${en ? EN_SNIPPETS.preview : 'Prévia'} ▾` : `${en ? EN_SNIPPETS.hidePreview : 'Ocultar'} ▴`,
    en ? 'Expand or collapse inline diagram preview' : 'Expandir ou recolher a prévia do diagrama',
    () => onToggleCompact?.(vis.id),
  );
  toggleBtn.setAttribute('aria-expanded', String(!compact));
  tools.append(
    toggleBtn,
    makeGhostBtn(en ? EN_SNIPPETS.present : 'Apresentar', en ? 'Open in clean stage window to share on the call' : 'Abrir em tela limpa para mostrar na call', () => onShow(vis)),
    makeGhostBtn(en ? EN_SNIPPETS.copyPng : 'Copiar PNG', en ? 'Copy diagram as PNG image' : 'Copiar diagrama como imagem PNG', (_e, btn) => onCopy(vis, btn, theme)),
  );
  head.append(title, tools);
  const frame = document.createElement('div');
  frame.className = 'visual-frame';
  if (!compact) mountSvg(frame, theme === 'light' ? vis.svgLight : vis.svgDark);
  card.append(head, frame);
  return card;
}

const ENGINE_DIALOG_COPY = {
  'pt-BR': {
    remote: 'Modo atual: DeepSeek (sessão pública).',
    local: 'Modo atual: Local (Gemma 4 no seu Mac).',
    needSession: 'Inicie a captura primeiro para autorizar o DeepSeek nesta sessão.',
    keyOk: 'Chave DeepSeek disponível.',
    blocklist: {
      missing: 'Atenção: sua lista de termos proibidos (sensitive-guard.txt) não existe ou está vazia. Nenhum nome de cliente ou projeto será barrado.',
      invalid: 'Sua lista de termos proibidos (sensitive-guard.txt) não pôde ser lida. O DeepSeek fica bloqueado até você corrigir o arquivo.',
    },
    keyMissing: 'Chave DeepSeek ausente — configure em Deixa → Chave DeepSeek (Keychain).',
    cooldown: (s) => `Em pausa por falha recente (${s} s); usando Local.`,
    cache: (hits, tokens) => `Cache reaproveitado: ${hits} vezes (${tokens} tokens).`,
  },
  en: {
    remote: 'Current mode: DeepSeek (public session).',
    local: 'Current mode: Local (Gemma 4 on your Mac).',
    needSession: 'Start capture first to authorize DeepSeek for this session.',
    keyOk: 'DeepSeek API key available.',
    blocklist: {
      missing: 'Warning: your blocked-terms list (sensitive-guard.txt) is missing or empty. No client or project name will be held back.',
      invalid: 'Your blocked-terms list (sensitive-guard.txt) could not be read. DeepSeek stays blocked until you fix the file.',
    },
    keyMissing: 'DeepSeek key missing — set it in Deixa → DeepSeek API Key (Keychain).',
    cooldown: (s) => `Paused after recent error (${s}s); using Local.`,
    cache: (hits, tokens) => `Cache reused: ${hits} times (${tokens} tokens).`,
  },
};

/** O que impede ou limita a proteção do DeepSeek agora: chave, lista de termos e pausa por falha. */
function engineSafetyLines(eng, copy) {
  const cooldown = eng.remoteCooldownSec > 0 ? copy.cooldown(eng.remoteCooldownSec) : '';
  return [eng.remoteConfigured ? copy.keyOk : copy.keyMissing, copy.blocklist[eng.blocklist?.status], cooldown];
}

function engineDialogLines(state) {
  const eng = state?.engine ?? {};
  const copy = ENGINE_DIALOG_COPY[normalizeUiLocale(state?.locale)] ?? ENGINE_DIALOG_COPY['pt-BR'];
  const remote = eng.active === 'deepseek';
  const sessionOpen = Boolean(state?.phase && state.phase !== 'idle');
  const { cacheHits = 0, cacheReadTokens } = eng.cache ?? {};
  return [
    remote ? copy.remote : copy.local,
    !sessionOpen && !remote ? copy.needSession : '',
    ...engineSafetyLines(eng, copy),
    cacheHits > 0 ? copy.cache(cacheHits, cacheReadTokens) : '',
  ].filter(Boolean);
}

function renderEngineDialogView(refs, state) {
  const eng = state?.engine ?? {};
  const remote = eng.active === 'deepseek';
  const sessionOpen = Boolean(state?.phase && state.phase !== 'idle');
  refs.engineStatusText.textContent = engineDialogLines(state).join(' ');
  refs.engineBackLocal.hidden = !remote;
  refs.engineActivate.hidden = remote;
  const canEnable = !remote && sessionOpen && Boolean(eng.remoteConfigured) && eng.blocklist?.status !== 'invalid';
  refs.engineConfirmCheck.disabled = !canEnable;
  refs.engineActivate.disabled = !canEnable || !refs.engineConfirmCheck.checked;
}

function positionPopover(popover, rect) {
  popover.hidden = false;
  const popW = popover.offsetWidth || 320;
  const left = Math.min(window.innerWidth - popW - 12, Math.max(12, rect.left));
  const top = rect.top > 56 ? rect.top - 44 : rect.bottom + 8;
  popover.style.left = `${Math.round(left)}px`;
  popover.style.top = `${Math.round(top)}px`;
}

function resolveActionSelection(ui, opts) {
  if (opts.directIds) return { selectedIds: opts.directIds, selectedText: '', attachmentIds: [] };
  if (opts.directAttachmentIds) return { selectedIds: [], selectedText: '', attachmentIds: opts.directAttachmentIds };
  if (opts.overrideText) return { selectedIds: [...ui.selectedIds], selectedText: opts.overrideText, attachmentIds: [...ui.selectedAttachments] };
  if (ui.attachedSelection) return ui.attachedSelection;
  return { selectedIds: [...ui.selectedIds], selectedText: ui.floatingText, attachmentIds: [...ui.selectedAttachments] };
}

function bindSelectionEvents(ctx) {
  const { refs, ui, elements, runAction, pinSelectionToInput, clearSelection, textOfSelectedIds, openAgentWithSelection } = ctx;
  const checkTextSelection = () => {
    const sel = window.getSelection();
    const text = sel?.toString().trim() ?? '';
    if (text.length < 6 || !sel.rangeCount) { ui.floatingText = ''; refs.selectionPopover.hidden = true; return; }
    const anchor = sel.anchorNode instanceof HTMLElement ? sel.anchorNode : sel.anchorNode?.parentElement;
    if (!anchor?.closest('#transcript, #answer')) { refs.selectionPopover.hidden = true; return; }
    ui.floatingText = text.slice(0, 2000);
    positionPopover(refs.selectionPopover, sel.getRangeAt(0).getBoundingClientRect());
  };
  document.addEventListener('mouseup', (event) => {
    if (event.target?.closest?.('#selection-popover')) return;
    setTimeout(checkTextSelection, 10);
  });
  document.addEventListener('keyup', (event) => {
    if (event.key === 'Escape') return;
    checkTextSelection();
  });
  document.addEventListener('mousedown', (event) => {
    if (!event.target.closest('#selection-popover')) {
      refs.selectionPopover.hidden = true;
      ui.floatingText = '';
    }
  });
  for (const btn of refs.selectionBar.querySelectorAll('[data-sel-action]')) {
    btn.addEventListener('click', () => {
      const act = btn.dataset.selAction;
      if (act === 'clear') { clearSelection(); return; }
      if (act === 'ask-custom') { pinSelectionToInput(); return; }
      if (act === 'agent') { openAgentWithSelection?.(textOfSelectedIds([...ui.selectedIds])); return; }
      void runAction(act);
    });
  }
  for (const btn of refs.selectionPopover.querySelectorAll('[data-pop-action]')) {
    btn.addEventListener('click', () => {
      const act = btn.dataset.popAction;
      const text = ui.floatingText;
      refs.selectionPopover.hidden = true;
      ui.floatingText = '';
      if (act === 'ask-custom') { pinSelectionToInput(text); return; }
      void runAction(act, { overrideText: text });
    });
  }
  refs.askContextClear.addEventListener('click', () => { ui.attachedSelection = null; ctx.renderSelectionChrome(); });
  for (const btn of refs.presets.querySelectorAll('[data-preset]')) {
    btn.addEventListener('click', async () => {
      const preset = btn.dataset.preset;
      const typed = elements.askInput.value.trim();
      btn.classList.add('is-busy');
      btn.setAttribute('aria-busy', 'true');
      try {
        if (preset === 'steer') await runAction('steer');
        else if (preset === 'visual') {
          const en = normalizeUiLocale(ctx.getState()?.locale) === 'en';
          await runAction('visual', { question: typed || (en ? 'Create an executive diagram summarizing the current point of the conversation' : 'Crie um diagrama executivo resumindo o ponto atual da conversa') });
        } else await runAction(preset, { question: typed });
      } finally {
        btn.classList.remove('is-busy');
        btn.removeAttribute('aria-busy');
      }
    });
  }
}

function bindAttachmentEvents(ctx) {
  const { refs, elements, uploadFile } = ctx;
  refs.attachOpen.addEventListener('click', () => refs.attachFile.click());
  refs.attachFile.addEventListener('change', async () => {
    for (const file of refs.attachFile.files ?? []) await uploadFile(file);
    refs.attachFile.value = '';
  });
  document.addEventListener('paste', (event) => {
    const files = [...(event.clipboardData?.items ?? [])].filter(it => it.kind === 'file').map(it => it.getAsFile()).filter(Boolean);
    if (files.length === 0) return;
    event.preventDefault();
    for (const file of files) void uploadFile(file);
  });
  elements.transcript.addEventListener('dragover', (event) => { event.preventDefault(); elements.transcript.classList.add('drop-active'); });
  elements.transcript.addEventListener('dragleave', () => elements.transcript.classList.remove('drop-active'));
  elements.transcript.addEventListener('drop', (event) => {
    event.preventDefault();
    elements.transcript.classList.remove('drop-active');
    const anchorSegmentId = event.target.closest?.('.line[data-id]')?.dataset.id ?? null;
    for (const file of event.dataTransfer?.files ?? []) void uploadFile(file, { anchorSegmentId });
  });
}

function bindRadarEvents(ctx) {
  const { refs, ui, elements, post, notify, getState, answerClarification, requestSteer, applyRadarTab, syncBriefCollapse } = ctx;
  refs.radarTheme.addEventListener('input', () => { ui.briefDirty = true; });
  refs.radarGoal.addEventListener('input', () => { ui.briefDirty = true; });
  refs.radarBriefEdit?.addEventListener('click', () => {
    ui.briefEditing = true;
    syncBriefCollapse(getState()?.meetingContext);
    refs.radarTheme.focus();
  });
  refs.radarBriefForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const res = await post('/api/radar/context', { theme: refs.radarTheme.value.trim(), goal: refs.radarGoal.value.trim() });
      ui.briefDirty = false;
      ui.briefEditing = false;
      syncBriefCollapse(res?.meetingContext ?? { theme: refs.radarTheme.value.trim(), goal: refs.radarGoal.value.trim() });
      if (refs.radarBriefSummary && !refs.radarBriefSummary.hidden) refs.radarBriefEdit?.focus();
      notify({ level: 'info', message: normalizeUiLocale(getState()?.locale) === 'en' ? 'Topic and goal saved to Radar.' : 'Tema e objetivo salvos no Radar.' });
    } catch (error) { notify({ level: 'error', message: errorMessage(error) }); }
  });
  for (const btn of refs.radarTabs?.querySelectorAll('[data-radar-tab]') ?? []) {
    btn.addEventListener('click', () => { ui.radarTab = btn.dataset.radarTab; applyRadarTab(); });
  }
  refs.insightAddForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = refs.insightAddInput.value.trim();
    const field = refs.insightAddField.value;
    if (!text) { refs.insightAddInput.focus(); return; }
    refs.insightAddSubmit.disabled = true;
    try {
      await post('/api/radar/item', { action: 'add', field, text });
      refs.insightAddInput.value = '';
      notify({ level: 'info', message: normalizeUiLocale(getState()?.locale) === 'en' ? 'Note added to Radar.' : 'Anotação adicionada ao Radar.' });
    } catch (error) { notify({ level: 'error', message: errorMessage(error) }); }
    finally { refs.insightAddSubmit.disabled = false; }
  });
  const submitClarify = () => {
    const q = getState()?.meetingContext?.pendingClarification;
    if (q) void answerClarification(q.id, refs.radarClarifyInput.value);
  };
  refs.radarClarifySend.addEventListener('click', submitClarify);
  refs.radarClarifyInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); submitClarify(); } });
  refs.radarClarifySkip.addEventListener('click', async () => {
    const q = getState()?.meetingContext?.pendingClarification;
    if (q) await post('/api/radar/context', { dismissClarification: { id: q.id, mute: false } }).catch(() => {});
  });
  refs.radarClarifyMute.addEventListener('click', async () => {
    const q = getState()?.meetingContext?.pendingClarification;
    await post('/api/radar/context', { dismissClarification: { id: q?.id, mute: true } }).catch(() => {});
  });
  refs.briefAddTopic.addEventListener('click', async () => {
    const text = elements.briefInput.value.trim();
    if (!text) { elements.briefInput.focus(); return; }
    try {
      const { selectedText } = elements.briefInput.dataset;
      await post('/api/radar/item', { action: 'add', field: 'topics', text, kind: 'tecnico', focus: true, ...(selectedText ? { selectedText } : {}) });
      elements.briefInput.value = '';
      delete elements.briefInput.dataset.selectedText;
      const en = normalizeUiLocale(getState()?.locale) === 'en';
      notify({ level: 'info', message: en ? `Topic pinned in Radar: ${text}` : `Tema fixado no Radar: ${text}` });
    } catch (error) { notify({ level: 'error', message: errorMessage(error) }); }
  });
  refs.steerNow.addEventListener('click', () => void requestSteer(resolveActionSelection(ui, {})));
}

function bindVisualEvents(ctx) {
  const { refs, ui, bridge, renderStageCanvas, renderVisualsRail, copyVisualPng, requestVisual } = ctx;
  refs.visualThemeToggle.addEventListener('click', () => {
    ui.stageTheme = ui.stageTheme === 'light' ? 'dark' : 'light';
    renderStageCanvas();
  });
  refs.visualCopyPng.addEventListener('click', () => { if (ui.activeVisual) void copyVisualPng(ui.activeVisual, refs.visualCopyPng, ui.stageTheme); });
  refs.visualOpenWindow.addEventListener('click', () => {
    if (!ui.activeVisual) return;
    const svg = ui.stageTheme === 'light' ? ui.activeVisual.svgLight : ui.activeVisual.svgDark;
    bridge.send('openVisualWindow', { title: ui.activeVisual.title, svg, theme: ui.stageTheme });
  });
  refs.visualClose.addEventListener('click', () => refs.visualDialog.close());
  refs.visualDialog.addEventListener('close', () => {
    const opener = ui.visualOpener;
    ui.visualOpener = null;
    if (opener?.isConnected && !opener.hidden) opener.focus();
    else (refs.visualsRail.querySelector('button') ?? ctx.elements.askInput)?.focus();
  });
  refs.visualRefineForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const prompt = refs.visualRefineInput.value.trim();
    if (!prompt || !ui.activeVisual) return;
    const kind = refs.visualKindSelect?.value || ui.activeVisual.kind || 'auto';
    await requestVisual({ prompt, kind, refineId: ui.activeVisual.id });
    refs.visualRefineInput.value = '';
  });
}

function bindEngineAndSearchEvents(ctx) {
  const { refs, ui, post, notify, getState, applyAllFilters } = ctx;
  refs.engineBtn.addEventListener('click', () => {
    ui.engineOpener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : refs.engineBtn;
    refs.engineConfirmCheck.checked = false;
    renderEngineDialogView(refs, getState());
    refs.engineDialog.showModal();
  });
  refs.engineClose.addEventListener('click', () => refs.engineDialog.close());
  refs.engineDialog.addEventListener('close', () => {
    const opener = ui.engineOpener;
    ui.engineOpener = null;
    if (opener?.isConnected && !opener.hidden) opener.focus();
    else refs.engineBtn?.focus();
  });
  refs.engineConfirmCheck.addEventListener('change', () => renderEngineDialogView(refs, getState()));
  refs.engineActivate.addEventListener('click', async () => {
    const state = getState();
    try {
      await post('/api/session/policy', {
        confirmed: true, dataClass: 'public', engine: 'deepseek',
        sessionId: state.sessionId, sessionEpoch: state.sessionEpoch,
      });
      refs.engineDialog.close();
      const en = normalizeUiLocale(state?.locale) === 'en';
      notify({ level: 'info', message: en ? 'DeepSeek enabled for this public session. Confidential notes isolated.' : 'DeepSeek ativado para esta sessão pública. Base confidencial isolada.' });
    } catch (error) { notify({ level: 'error', message: errorMessage(error) }); }
  });
  refs.engineBackLocal.addEventListener('click', async () => {
    try {
      await post('/api/session/policy', { engine: 'local' });
      refs.engineDialog.close();
      const en = normalizeUiLocale(getState()?.locale) === 'en';
      notify({ level: 'info', message: en ? 'Switched back to the local engine.' : 'Voltamos para o motor local.' });
    } catch (error) { notify({ level: 'error', message: errorMessage(error) }); }
  });
  refs.modeSelect.addEventListener('change', () => post('/api/session/features', { mode: refs.modeSelect.value }).catch(e => notify({ level: 'error', message: errorMessage(e) })));
  refs.toggleSteering.addEventListener('change', () => post('/api/session/features', { steering: refs.toggleSteering.checked }).catch(e => notify({ level: 'error', message: errorMessage(e) })));
  for (const btn of refs.filterGroup.querySelectorAll('[data-filter]')) {
    btn.addEventListener('click', () => {
      ui.speakerFilter = btn.dataset.filter;
      for (const other of refs.filterGroup.querySelectorAll('[data-filter]')) other.setAttribute('aria-pressed', String(other === btn));
      applyAllFilters();
    });
  }
  const openSearch = () => { refs.searchBar.hidden = false; refs.searchInput.focus(); refs.searchInput.select(); };
  const closeSearch = () => {
    ui.searchQuery = ''; refs.searchInput.value = ''; refs.searchBar.hidden = true; applyAllFilters();
    refs.searchOpen?.focus();
  };
  refs.searchOpen.addEventListener('click', () => (refs.searchBar.hidden ? openSearch() : closeSearch()));
  refs.searchClose.addEventListener('click', closeSearch);
  refs.searchPrev?.addEventListener('click', () => ctx.stepSearchMatch(-1));
  refs.searchNext?.addEventListener('click', () => ctx.stepSearchMatch(1));
  refs.searchInput.addEventListener('input', () => { ui.searchQuery = refs.searchInput.value; applyAllFilters(); });
  refs.searchBar.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); closeSearch(); }
  });
  refs.searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && ui.searchQuery.trim()) {
      event.preventDefault();
      ctx.stepSearchMatch(event.shiftKey ? -1 : 1);
    }
  });
  document.addEventListener('keydown', (event) => {
    if (document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape') {
      if (!refs.selectionPopover.hidden) { event.preventDefault(); refs.selectionPopover.hidden = true; ui.floatingText = ''; return; }
      if (!refs.searchBar.hidden) { event.preventDefault(); closeSearch(); return; }
      if (ui.selectedIds.size || ui.selectedAttachments.size) { event.preventDefault(); ctx.clearSelection(); return; }
    }
    if (isSearchShortcut(event)) { event.preventDefault(); openSearch(); }
  });
}

/**
 * Controlador modular de recursos 0.3.0:
 * motor dual, Radar editável/calibrável, Conduzir, anexos, seleção no chat, visuais e busca ⌘K.
 */
export function initDeixaFeatures(opts) {
  const { post, bridge, notify, copyAction, elements, getState, getClientUi, openAgentWithSelection, setPanelView } = opts;
  const refs = collectRefs();
  const ui = {
    selectedIds: new Set(), selectedAttachments: new Set(), lastSelectedId: null, attachedSelection: null,
    floatingText: '', speakerFilter: 'all', radarTab: 'all', searchQuery: '', lastQuery: '', searchMatches: [], searchIndex: -1,
    attachments: [], visuals: [], activeVisual: null, visualExpanded: new Map(), visualsShowAll: false,
    sigs: { att: '', steer: '', sig: '', vis: '' },
    engineOpener: null, visualOpener: null,
    stageTheme: window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark',
    steerPending: false, visualPending: false, briefDirty: false, briefEditing: false,
  };

  const textOfSelectedIds = (ids) => (ids ?? [])
    .map(id => elements.transcript.querySelector(`.line[data-id="${CSS.escape(id)}"] .text`)?.textContent ?? '')
    .filter(Boolean).join(' ');

  const renderSelectionChrome = () => {
    const locale = getState()?.locale;
    const en = normalizeUiLocale(locale) === 'en';
    refs.selectionBar.hidden = (ui.selectedIds.size + ui.selectedAttachments.size) === 0;
    const selObj = { ids: [...ui.selectedIds], attachmentIds: [...ui.selectedAttachments] };
    refs.selectionCount.textContent = formatSelectionChipUi(selObj, selectionChipLabel(selObj), locale);
    for (const line of elements.transcript.querySelectorAll('.line[data-id]')) line.classList.toggle('selected', ui.selectedIds.has(line.dataset.id));
    for (const card of document.querySelectorAll('.att-card[data-att-id]')) card.classList.toggle('selected', ui.selectedAttachments.has(card.dataset.attId));
    refs.askContextChip.hidden = !ui.attachedSelection;
    if (ui.attachedSelection) {
      const attObj = {
        ids: ui.attachedSelection.selectedIds, text: ui.attachedSelection.selectedText, attachmentIds: ui.attachedSelection.attachmentIds,
      };
      refs.askContextText.textContent = `${en ? 'About' : 'Sobre'}: ${formatSelectionChipUi(attObj, selectionChipLabel(attObj), locale)}`;
    }
  };

  const clearSelection = () => {
    ui.selectedIds.clear(); ui.selectedAttachments.clear(); ui.lastSelectedId = null; ui.floatingText = '';
    refs.selectionPopover.hidden = true;
    renderSelectionChrome();
  };

  const pinSelectionToInput = (overrideText = '') => {
    const sel = { selectedIds: [...ui.selectedIds], selectedText: overrideText || ui.floatingText, attachmentIds: [...ui.selectedAttachments] };
    if (!sel.selectedIds.length && !sel.attachmentIds.length && !sel.selectedText) return;
    ui.attachedSelection = sel;
    refs.selectionPopover.hidden = true;
    renderSelectionChrome();
    elements.askInput.focus();
  };

  const applyFiltersToNode = (node) => {
    const speakerOk = ui.speakerFilter === 'all'
      || (ui.speakerFilter === 'starred' ? node.dataset.starred === '1' : node.dataset.speaker === ui.speakerFilter);
    node.hidden = !(speakerOk && matchesSearch(node.textContent, ui.searchQuery));
  };

  const updateSearchStatus = (counts) => {
    const total = ui.searchMatches.length;
    refs.searchCount.textContent = formatSearchCountUi({
      ...counts, query: ui.searchQuery.trim(), total, activeIndex: ui.searchIndex,
    }, getState()?.locale);
    refs.searchCount.classList.toggle('empty', Boolean(ui.searchQuery.trim()) && total === 0);
    if (refs.searchPrev) refs.searchPrev.hidden = total < 2;
    if (refs.searchNext) refs.searchNext.hidden = total < 2;
  };

  const revealPanelForNode = (node) => {
    if (!setPanelView || !window.matchMedia?.('(max-width: 900px)').matches) return;
    if (node.closest('.panel-transcript')) setPanelView('transcript');
    else if (node.closest('.panel-answer')) setPanelView('answer');
    else if (node.closest('.panel-radar')) setPanelView('radar');
  };

  const stepSearchMatch = (delta) => {
    const total = ui.searchMatches.length;
    if (!total) return;
    for (const prev of document.querySelectorAll('.search-focus')) {
      prev.classList.remove('search-focus');
      prev.removeAttribute('aria-current');
    }
    ui.searchIndex = (ui.searchIndex + delta + total) % total;
    const target = ui.searchMatches[ui.searchIndex];
    if (target) {
      if (target.closest('.panel-radar') && ui.radarTab !== 'all') { ui.radarTab = 'all'; applyRadarTab(); }
      revealPanelForNode(target);
      target.classList.add('search-focus');
      target.setAttribute('aria-current', 'true');
      target.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
    }
    updateSearchStatus(ui.lastSearchCounts ?? { transcript: 0, answer: 0, radar: 0 });
  };

  const syncFilterCounts = () => {
    const lines = [...elements.transcript.querySelectorAll('.line:not(.draft)')];
    const counts = {
      all: lines.length + ui.attachments.length,
      remote: lines.filter(n => n.dataset.speaker === 'remote').length,
      me: lines.filter(n => n.dataset.speaker === 'me').length,
      starred: lines.filter(n => n.dataset.starred === '1').length,
      attachment: ui.attachments.length,
    };
    const labels = formatFilterCounts(counts, getState()?.locale);
    labels.starred = formatStarredFilterLabel(counts.starred, getState()?.locale);
    for (const btn of refs.filterGroup.querySelectorAll('[data-filter]')) {
      const key = btn.dataset.filter;
      if (labels[key]) btn.textContent = labels[key];
    }
  };

  const filterTranscriptMatches = (query, matches) => {
    let hits = 0;
    for (const node of elements.transcript.querySelectorAll('.line:not(.draft), .att-inline')) {
      applyFiltersToNode(node);
      if (!node.hidden && query) { hits += 1; node.classList.add('search-hit'); matches.push(node); }
    }
    return hits;
  };

  const filterRadarMatches = (query, matches) => {
    let hits = 0;
    const radarNodes = [
      ...elements.contextList.querySelectorAll('.ctx-item'),
      ...refs.steerBody.querySelectorAll('.steer-card'),
      ...refs.signalsList.querySelectorAll('.signal-item'),
      ...elements.briefings.querySelectorAll('.card'),
      ...elements.insights.querySelectorAll('li'),
    ];
    for (const node of radarNodes) {
      const ok = matchesSearch(node.textContent, query);
      node.hidden = !ok;
      if (ok && query) { hits += 1; node.classList.add('search-hit'); matches.push(node); }
    }
    return hits;
  };

  const applyAllFilters = () => {
    const query = ui.searchQuery.trim();
    const prevTarget = query && query === ui.lastQuery ? ui.searchMatches[ui.searchIndex] : null;
    ui.lastQuery = query;
    const matches = [];
    for (const prev of document.querySelectorAll('.search-hit, .search-focus')) {
      prev.classList.remove('search-hit', 'search-focus');
      prev.removeAttribute('aria-current');
    }
    const transcriptHits = filterTranscriptMatches(query, matches);
    const answerHit = Boolean(query && elements.answer.querySelector('.body') && matchesSearch(elements.answer.textContent, query));
    elements.answer.classList.toggle('search-hit', answerHit);
    if (answerHit) matches.push(elements.answer);
    const radarHits = filterRadarMatches(query, matches);
    ui.searchMatches = matches;
    const keptIdx = prevTarget ? matches.indexOf(prevTarget) : -1;
    ui.searchIndex = keptIdx >= 0 ? keptIdx : (matches.length ? 0 : -1);
    if (ui.searchIndex >= 0 && matches[ui.searchIndex]) {
      matches[ui.searchIndex].classList.add('search-focus');
      matches[ui.searchIndex].setAttribute('aria-current', 'true');
    }
    ui.lastSearchCounts = { transcript: transcriptHits, answer: answerHit ? 1 : 0, radar: radarHits };
    updateSearchStatus(ui.lastSearchCounts);
  };

  const jumpToSegment = (segmentId) => {
    if (!segmentId) return;
    if (ui.searchQuery || ui.speakerFilter !== 'all') {
      ui.searchQuery = ''; refs.searchInput.value = ''; ui.speakerFilter = 'all';
      for (const b of refs.filterGroup.querySelectorAll('[data-filter]')) b.setAttribute('aria-pressed', String(b.dataset.filter === 'all'));
      applyAllFilters();
    }
    const line = elements.transcript.querySelector(`.line[data-id="${CSS.escape(segmentId)}"]`);
    if (!line) return;
    revealPanelForNode(line);
    line.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
    line.classList.add('jump-flash');
    setTimeout(() => line.classList.remove('jump-flash'), 1200);
  };

  const mutateRadar = (payload) => post('/api/radar/item', payload).catch(e => notify({ level: 'error', message: errorMessage(e) }));

  const renderStageCanvas = () => {
    if (!ui.activeVisual) return;
    mountSvg(refs.visualStageCanvas, ui.stageTheme === 'light' ? ui.activeVisual.svgLight : ui.activeVisual.svgDark);
    refs.visualDownloadSvg.href = `/api/visuals/${ui.activeVisual.id}/svg/${ui.stageTheme}`;
    const en = normalizeUiLocale(getState()?.locale) === 'en';
    refs.visualThemeToggle.textContent = ui.stageTheme === 'light'
      ? (en ? 'Dark theme' : 'Tema escuro')
      : (en ? 'Light theme' : 'Tema claro');
  };

  const openVisualStage = (visual) => {
    ui.activeVisual = visual;
    refs.visualStageTitle.textContent = visual.title;
    refs.visualOpenWindow.hidden = !bridge.available;
    if (refs.visualKindSelect) refs.visualKindSelect.value = visual.kind || 'auto';
    renderStageCanvas();
    if (!refs.visualDialog.open) {
      ui.visualOpener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
      refs.visualDialog.showModal();
    }
  };

  const copyVisualPng = async (visual, button, theme = ui.stageTheme) => {
    try {
      const { dataUrl, blob } = await svgToPng(theme === 'light' ? visual.svgLight : visual.svgDark);
      if (!bridge.send('copyImage', { dataUrl })) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      }
      const en = normalizeUiLocale(getState()?.locale) === 'en';
      notify({ level: 'info', message: en ? 'Diagram copied as PNG.' : 'Diagrama copiado como PNG.' });
      if (button) {
        button.textContent = en ? EN_SNIPPETS.copied : '✓ copiado';
        setTimeout(() => { button.textContent = normalizeUiLocale(getState()?.locale) === 'en' ? EN_SNIPPETS.copyPng : 'Copiar PNG'; }, 1400);
      }
    } catch {
      const en = normalizeUiLocale(getState()?.locale) === 'en';
      notify({ level: 'error', message: en ? 'Could not copy PNG. Use Download SVG instead.' : 'Não foi possível copiar o PNG. Use Baixar SVG.' });
    }
  };

  const osTheme = () => (window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  const shouldCompactVisual = (id) => {
    if (ui.visualExpanded.has(id)) return !ui.visualExpanded.get(id);
    const hasAnswer = Boolean(elements.answer.querySelector('.body'));
    return hasAnswer || window.innerHeight <= 820;
  };
  const renderVisualsRail = () => {
    refs.visualsRail.hidden = ui.visuals.length === 0;
    const railTheme = osTheme();
    const locale = getState()?.locale;
    const visible = ui.visualsShowAll ? ui.visuals.slice(0, 6) : ui.visuals.slice(0, 1);
    const nodes = visible.map(vis => buildVisualCard(vis, {
      theme: railTheme,
      compact: shouldCompactVisual(vis.id),
      onToggleCompact: (id) => { ui.visualExpanded.set(id, shouldCompactVisual(id)); renderVisualsRail(); },
      onShow: openVisualStage,
      onCopy: copyVisualPng,
      locale,
    }));
    const extra = Math.min(ui.visuals.length, 6) - 1;
    if (extra > 0) {
      const more = makeGhostBtn(
        formatVisualMoreUi(extra, ui.visualsShowAll, locale),
        '',
        () => { ui.visualsShowAll = !ui.visualsShowAll; renderVisualsRail(); },
      );
      more.classList.add('visuals-more-toggle');
      more.setAttribute('aria-expanded', String(ui.visualsShowAll));
      if (ui.visualsShowAll) nodes.unshift(more);
      else nodes.push(more);
    }
    refs.visualsRail.replaceChildren(...nodes);
  };

  const requestVisual = async ({ prompt, kind = 'auto', selection = null, refineId = null }) => {
    if (ui.visualPending) return;
    const en = normalizeUiLocale(getState()?.locale) === 'en';
    ui.visualPending = true;
    refs.visualRefineSubmit.disabled = true;
    refs.visualRefineSubmit.textContent = en ? 'Refining…' : 'Ajustando…';
    notify({ level: 'info', message: en ? 'Generating visual diagram…' : 'Gerando diagrama visual…' });
    try {
      const res = await post('/api/visual', {
        prompt, kind,
        ...(selection?.selectedIds?.length ? { selectedIds: selection.selectedIds } : {}),
        ...(selection?.selectedText ? { selectedText: selection.selectedText } : {}),
        ...(selection?.attachmentIds?.length ? { attachmentIds: selection.attachmentIds } : {}),
        ...(refineId ? { refineId } : {}),
      });
      if (res.visual) openVisualStage(res.visual);
    } catch (error) { notify({ level: 'error', message: errorMessage(error) }); }
    finally {
      ui.visualPending = false;
      refs.visualRefineSubmit.disabled = false;
      refs.visualRefineSubmit.textContent = normalizeUiLocale(getState()?.locale) === 'en' ? 'Refine' : 'Ajustar';
    }
  };

  const requestSteer = async (selection = null) => {
    if (ui.steerPending) return;
    const en = normalizeUiLocale(getState()?.locale) === 'en';
    ui.steerPending = true; refs.steerNow.disabled = true; refs.steerNow.textContent = en ? 'Thinking…' : 'Pensando…';
    try {
      await post('/api/steer', {
        ...(selection?.selectedIds?.length ? { selectedIds: selection.selectedIds } : {}),
        ...(selection?.selectedText ? { selectedText: selection.selectedText } : {}),
      });
    } catch (error) { notify({ level: 'error', message: errorMessage(error) }); }
    finally {
      ui.steerPending = false;
      refs.steerNow.disabled = false;
      refs.steerNow.textContent = normalizeUiLocale(getState()?.locale) === 'en' ? 'Refresh' : 'Atualizar';
    }
  };

  const dispatchBriefAction = (sel, opts) => {
    const topic = (opts.question || sel.selectedText || textOfSelectedIds(sel.selectedIds)).slice(0, 140).trim();
    if (!topic) {
      const en = normalizeUiLocale(getState()?.locale) === 'en';
      notify({ level: 'info', message: en ? 'Select an excerpt or type a topic.' : 'Selecione um trecho ou digite um assunto.' });
      return;
    }
    elements.briefInput.value = topic;
    elements.briefInput.dataset.selectedText = opts.question ? '' : (sel.selectedText ?? '').slice(0, 3000);
    elements.briefForm.requestSubmit();
  };

  const runAction = async (action, opts = {}) => {
    const sel = resolveActionSelection(ui, opts);
    refs.selectionPopover.hidden = true;
    if (action === 'visual') {
      const en = normalizeUiLocale(getState()?.locale) === 'en';
      const fallback = en ? 'Create a diagram summarizing this point of the meeting' : 'Crie um diagrama resumindo este ponto da reunião';
      await requestVisual({ prompt: opts.question || sel.selectedText || fallback, selection: sel });
      return;
    }
    if (action === 'translate') { await getClientUi?.()?.translateSelection(sel); return; }
    if (action === 'steer') { await requestSteer(sel); return; }
    if (action === 'brief') { dispatchBriefAction(sel, opts); return; }
    try {
      await post('/api/ask', {
        question: opts.question ?? '', action,
        ...(sel.selectedIds?.length ? { selectedIds: sel.selectedIds } : {}),
        ...(sel.selectedText ? { selectedText: sel.selectedText } : {}),
        ...(sel.attachmentIds?.length ? { attachmentIds: sel.attachmentIds } : {}),
      });
      ui.attachedSelection = null;
      renderSelectionChrome();
    } catch (error) { notify({ level: 'error', message: errorMessage(error) }); }
  };

  const uploadFile = async (file, { anchorSegmentId = null } = {}) => {
    if (!file) return;
    try {
      const dataBase64 = bytesToBase64(new Uint8Array(await file.arrayBuffer()));
      const anchor = anchorSegmentId ?? ([...ui.selectedIds].at(-1) || undefined);
      await post('/api/attachments', { name: file.name || `print-${Date.now()}.png`, dataBase64, ...(anchor ? { anchorSegmentId: anchor } : {}) });
      const en = normalizeUiLocale(getState()?.locale) === 'en';
      notify({ level: 'info', message: en ? `Attached to context: ${file.name || 'screenshot'}` : `Anexado ao contexto: ${file.name || 'print'}` });
    } catch (error) { notify({ level: 'error', message: errorMessage(error) }); }
  };

  const renderAttachments = () => {
    const startedAt = getState()?.startedAt;
    const locale = getState()?.locale;
    const handlers = {
      onInsight: (att) => void runAction('insight', { directAttachmentIds: [att.id] }),
      onDelete: (att) => post('/api/attachments/delete', { id: att.id }).catch(e => notify({ level: 'error', message: errorMessage(e) })),
      onToggle: (id) => { if (ui.selectedAttachments.has(id)) ui.selectedAttachments.delete(id); else ui.selectedAttachments.add(id); renderSelectionChrome(); },
    };
    const cardOpts = (inline) => ({ inline, startedAt, locale, actions: handlers });
    refs.attachmentsStrip.hidden = ui.attachments.length === 0;
    refs.attachmentsStrip.replaceChildren(...ui.attachments.map(att => buildAttachmentCard(att, cardOpts(false))));
    for (const old of elements.transcript.querySelectorAll('.att-inline')) old.remove();
    for (const att of ui.attachments) {
      if (!att.anchorSegmentId) continue;
      const line = elements.transcript.querySelector(`.line[data-id="${CSS.escape(att.anchorSegmentId)}"]`);
      if (line) line.after(buildAttachmentCard(att, cardOpts(true)));
    }
    applyAllFilters();
    syncFilterCounts();
    renderSelectionChrome();
  };

  const answerClarification = async (id, answer) => {
    if (!answer.trim()) return;
    try {
      await post('/api/radar/context', { answerClarification: { id, answer: answer.trim() } });
      refs.radarClarifyInput.value = '';
      const en = normalizeUiLocale(getState()?.locale) === 'en';
      notify({ level: 'info', message: en ? 'Radar context updated.' : 'Contexto do Radar atualizado.' });
    } catch (error) { notify({ level: 'error', message: errorMessage(error) }); }
  };

  const renderClarification = (q) => {
    refs.radarClarify.hidden = !q;
    if (!q) return;
    refs.radarClarifyQ.textContent = q.question;
    refs.radarClarifyWhy.textContent = q.why || '';
    refs.radarClarifyWhy.hidden = !q.why;
    refs.radarClarifyOpts.replaceChildren(...(q.options ?? []).map(opt => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'chip tecnico'; btn.textContent = opt;
      btn.addEventListener('click', () => void answerClarification(q.id, opt));
      return btn;
    }));
  };

  const syncBriefCollapse = (ctxData) => {
    const sum = radarBriefSummary(ctxData);
    const focused = document.activeElement === refs.radarTheme || document.activeElement === refs.radarGoal;
    const collapse = sum.hasContent && !ui.briefEditing && !ui.briefDirty && !focused;
    if (refs.radarBriefSummary) refs.radarBriefSummary.hidden = !collapse;
    refs.radarBriefForm.hidden = collapse;
    if (refs.radarBriefThemeText) refs.radarBriefThemeText.textContent = sum.theme || sum.goal;
    if (refs.radarBriefGoalText) {
      refs.radarBriefGoalText.textContent = sum.theme && sum.goal ? sum.goal : '';
      refs.radarBriefGoalText.hidden = !(sum.theme && sum.goal);
    }
  };

  const applyRadarTab = () => {
    const tab = ui.radarTab;
    for (const btn of refs.radarTabs?.querySelectorAll('[data-radar-tab]') ?? []) {
      btn.setAttribute('aria-pressed', String(btn.dataset.radarTab === tab));
    }
    const show = (key) => tab === 'all' || tab === key;
    if (refs.contextSection) refs.contextSection.hidden = !show('context');
    if (refs.steerSection) refs.steerSection.hidden = !show('steer');
    if (refs.signalsSection) refs.signalsSection.hidden = !show('steer') || refs.signalsList.childElementCount === 0;
    if (refs.cardsSection) refs.cardsSection.hidden = !show('cards');
    if (elements.insightsSection) elements.insightsSection.hidden = !show('produced');
  };

  const syncRadarTabs = () => {
    if (!refs.radarTabs) return;
    const state = getState();
    const ins = state?.insights ?? {};
    const produced = ['decisions', 'commitments', 'openQuestions', 'risks'].reduce((acc, k) => acc + (ins[k]?.length ?? 0), 0);
    const steerCount = (state?.steering?.current ? 1 : 0) + (ins.signals?.length ?? 0);
    const labels = formatRadarTabCounts({
      context: elements.contextList.querySelectorAll('.ctx-item').length,
      steer: steerCount,
      cards: elements.briefings.querySelectorAll('.card').length,
      produced,
    }, state?.locale);
    for (const btn of refs.radarTabs.querySelectorAll('[data-radar-tab]')) {
      const key = btn.dataset.radarTab;
      if (labels[key]) btn.textContent = labels[key];
    }
    applyRadarTab();
  };

  const renderMeetingContext = (ctxData) => {
    if (!ctxData) return;
    const ready = formatReadinessUi(readinessView(ctxData.readiness), getState()?.locale);
    refs.radarReadiness.textContent = ready.label;
    refs.radarReadiness.className = `pill readiness-${ready.tone}`;
    const editing = ui.briefDirty || document.activeElement === refs.radarTheme || document.activeElement === refs.radarGoal;
    if (!editing) {
      refs.radarTheme.value = ctxData.theme ?? '';
      refs.radarGoal.value = ctxData.goal ?? '';
    }
    syncBriefCollapse(ctxData);
    refs.modeSelect.value = ctxData.mode ?? 'geral';
    renderClarification(ctxData.pendingClarification);
  };

  const renderSteering = (data) => {
    const current = data?.current;
    const history = data?.history ?? [];
    if (!current) {
      const p = document.createElement('p');
      p.className = 'placeholder';
      p.textContent = normalizeUiLocale(getState()?.locale) === 'en'
        ? EN_SNIPPETS.steerEmpty
        : 'Clique em "Atualizar" ou ligue Conduzir no topo para receber a próxima pergunta cirúrgica e pontes de assunto.';
      refs.steerBody.replaceChildren(p);
      return;
    }
    const startedAt = getState()?.startedAt;
    const getLocale = () => getState()?.locale;
    const nodes = [buildSteerCard(current, { latest: true, startedAt, copyAction, getLocale })];
    if (history.length > 0) {
      const det = document.createElement('details');
      det.className = 'previous';
      const sum = document.createElement('summary');
      sum.textContent = normalizeUiLocale(getLocale()) === 'en' ? `Previous moves (${history.length})` : `Movimentos anteriores (${history.length})`;
      det.append(sum, ...history.slice(0, 6).map(item => buildSteerCard(item, { latest: false, startedAt, copyAction, getLocale })));
      nodes.push(det);
    }
    refs.steerBody.replaceChildren(...nodes);
  };

  const renderSignals = (signals = []) => {
    const startedAt = getState()?.startedAt;
    const locale = getState()?.locale;
    refs.signalsList.replaceChildren(...signals.map(sig => buildSignalNode(sig, {
      startedAt, locale, onJump: jumpToSegment, onDismiss: (id) => void mutateRadar({ action: 'dismiss', field: 'signals', id }),
    })));
    applyRadarTab();
  };

  const enhanceTranscriptLine = (line, entry) => {
    const clock = formatClock(entry.at, getState()?.startedAt ?? entry.at);
    line.dataset.speaker = entry.speaker;
    line.dataset.at = String(entry.at ?? 0);
    if (clock) {
      const stamp = document.createElement('span');
      stamp.className = 'clock'; stamp.textContent = clock;
      line.querySelector('.who')?.append(' ', stamp);
    }
    line.append(buildLineTools(entry, { runAction, copyAction, getLocale: () => getState()?.locale, getClientUi }));
    getClientUi?.()?.applyLineStar(line, entry.starred);
    line.addEventListener('mousedown', (event) => {
      if (event.shiftKey && !event.target.closest('button')) event.preventDefault();
    });
    line.addEventListener('click', (event) => {
      if (event.target.closest('button') || (!event.shiftKey && window.getSelection()?.toString().trim())) return;
      if (event.shiftKey) window.getSelection()?.removeAllRanges();
      const allIds = [...elements.transcript.querySelectorAll('.line:not(.draft):not([hidden])[data-id]')].map(n => n.dataset.id);
      ui.selectedIds = toggleSelection(ui.selectedIds, entry.id, { allIds, lastId: ui.lastSelectedId, shiftKey: event.shiftKey });
      ui.lastSelectedId = entry.id;
      renderSelectionChrome();
    });
    applyFiltersToNode(line);
  };

  const ctx = {
    refs, ui, elements, post, bridge, notify, getState, openAgentWithSelection,
    runAction, pinSelectionToInput, clearSelection, renderSelectionChrome, textOfSelectedIds,
    uploadFile, answerClarification, requestSteer, renderStageCanvas, renderVisualsRail,
    copyVisualPng, requestVisual, applyAllFilters, stepSearchMatch, applyRadarTab, syncBriefCollapse,
  };
  bindSelectionEvents(ctx);
  bindAttachmentEvents(ctx);
  bindRadarEvents(ctx);
  bindVisualEvents(ctx);
  bindEngineAndSearchEvents(ctx);

  const syncMemo = (key, sig, fn) => {
    if (sig === ui.sigs[key]) return;
    ui.sigs[key] = sig;
    fn();
  };

  const syncStatusSlices = (state) => {
    const loc = state?.locale ?? 'pt-BR';
    if (state?.steering) {
      const steerSig = `${loc}:${state.steering.current?.at ?? 0}:${state.steering.history?.length ?? 0}`;
      syncMemo('steer', steerSig, () => renderSteering(state.steering));
    }
    if (Array.isArray(state?.attachments)) {
      const attSig = `${loc}:${state.attachments.map(a => `${a.id}:${a.anchorSegmentId ?? ''}`).join(',')}`;
      syncMemo('att', attSig, () => { ui.attachments = state.attachments; renderAttachments(); });
    }
    const sigList = state?.insights?.signals ?? [];
    syncMemo('sig', `${loc}:${sigList.map(s => `${s.id}:${s.text}`).join('|')}`, () => renderSignals(sigList));
    if (ui.visuals.length) {
      const visSig = `${loc}:${ui.visuals.map(v => `${v.id}:${shouldCompactVisual(v.id)}`).join(',')}`;
      syncMemo('vis', visSig, renderVisualsRail);
    }
  };

  return {
    enhanceTranscriptLine,
    mutateRadar,
    jumpToSegment,
    dropLineId(id) {
      if (ui.selectedIds.delete(id)) renderSelectionChrome();
    },
    getAskSelection: () => resolveActionSelection(ui, {}),
    getSelectedIds: () => [...ui.selectedIds],
    triggerAction: (action, opts) => runAction(action, opts),
    clearAttachedSelection: () => { ui.attachedSelection = null; renderSelectionChrome(); },
    onStatus(state) {
      refs.toggleSteering.checked = Boolean(state?.config?.steering);
      const engView = formatEngineButtonUi(engineButtonView(state), state?.locale);
      refs.engineBtn.textContent = engView.label;
      refs.engineBtn.title = engView.title;
      refs.engineBtn.classList.toggle('engine-remote', engView.remote);
      if (refs.engineDialog.open) renderEngineDialogView(refs, state);
      renderMeetingContext(state?.meetingContext);
      syncStatusSlices(state);
      syncRadarTabs();
    },
    onContextState: renderMeetingContext,
    onSteer(data) { ui.sigs.steer = ''; renderSteering(data); syncRadarTabs(); },
    onAttachmentAdd(att) { ui.sigs.att = ''; ui.attachments = [...ui.attachments.filter(a => a.id !== att.id), att]; renderAttachments(); },
    onAttachmentRemove(id) { ui.sigs.att = ''; ui.attachments = ui.attachments.filter(a => a.id !== id); ui.selectedAttachments.delete(id); renderAttachments(); },
    onVisual(visual) { ui.sigs.vis = ''; ui.visuals = [visual, ...ui.visuals.filter(v => v.id !== visual.id)].slice(0, 8); renderVisualsRail(); },
    onInsightsRendered(state) { ui.sigs.sig = ''; renderSignals(state?.signals ?? []); if (ui.searchQuery.trim()) applyAllFilters(); syncRadarTabs(); },
    onLocaleChange(locale) {
      ui.sigs = { att: '', steer: '', sig: '', vis: '' };
      localizeLineTools(elements.transcript, locale);
      renderSelectionChrome();
      syncFilterCounts();
      syncRadarTabs();
      if (ui.searchQuery.trim()) applyAllFilters();
      if (getState()?.steering) renderSteering(getState().steering);
      renderSignals(getState()?.insights?.signals ?? []);
      if (ui.attachments.length) renderAttachments();
      if (ui.visuals.length) renderVisualsRail();
      if (refs.visualDialog.open) renderStageCanvas();
      else {
        const en = normalizeUiLocale(locale) === 'en';
        if (!ui.activeVisual) refs.visualStageTitle.textContent = en ? 'Diagram' : 'Diagrama';
        refs.visualThemeToggle.textContent = ui.stageTheme === 'light'
          ? (en ? 'Dark theme' : 'Tema escuro')
          : (en ? 'Light theme' : 'Tema claro');
      }
    },
    syncFilterCounts,
    syncRadarTabs,
    onAnswerChanged() { ui.sigs.vis = ''; if (ui.visuals.length) renderVisualsRail(); },
    onReset() {
      if (refs.visualDialog.open) refs.visualDialog.close();
      if (refs.engineDialog.open) refs.engineDialog.close();
      refs.engineConfirmCheck.checked = false;
      refs.visualStageCanvas.replaceChildren();
      refs.visualDownloadSvg.href = '#';
      ui.attachments = []; ui.visuals = []; ui.activeVisual = null; ui.attachedSelection = null;
      ui.briefDirty = false; ui.briefEditing = false; ui.radarTab = 'all';
      ui.searchQuery = ''; ui.lastQuery = ''; ui.speakerFilter = 'all';
      ui.sigs = { att: '', steer: '', sig: '', vis: '' };
      refs.searchInput.value = ''; refs.searchBar.hidden = true;
      for (const b of refs.filterGroup.querySelectorAll('[data-filter]')) b.setAttribute('aria-pressed', String(b.dataset.filter === 'all'));
      ui.visualExpanded.clear();
      ui.visualsShowAll = false;
      clearSelection();
      renderMeetingContext({ theme: '', goal: '', readiness: { level: 'cold' }, mode: 'geral', pendingClarification: null });
      renderAttachments(); renderVisualsRail(); renderSteering({}); renderSignals([]);
      applyAllFilters(); syncFilterCounts(); syncRadarTabs();
    },
  };
}
