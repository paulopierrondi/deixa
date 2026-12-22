/**
 * Zero-dependency client i18n for Deixa (`pt-BR` and `en`).
 * Pure DOM updates via `textContent` / `setAttribute` (zero raw HTML injection).
 * Caches original PT-BR DOM values in a WeakMap so EN <-> PT toggles are lossless.
 */

export function normalizeUiLocale(raw) {
  return String(raw ?? '').trim().toLowerCase().startsWith('en') ? 'en' : 'pt-BR';
}

export const EN_STATIC_BY_ID = {
  'agent-open': { title: 'Send a task to Claude Code, Codex, or Antigravity. Shortcut: ⌘⇧A' },
  'engine-toggle': { title: 'Switch between Local model and DeepSeek on public sessions' },
  'meeting-mode': { 'aria-label': 'Meeting mode', title: 'Adjusts Radar and Steer focus' },
  'search-open': { title: 'Search transcript, answers, and Radar (⌘K)', 'aria-label': 'Search meeting' },
  'search-input': { placeholder: 'Search transcript, answers, and Radar…', 'aria-label': 'Search meeting' },
  'search-close': { text: 'Close', 'aria-label': 'Close search' },
  'attach-open': { text: '+ Attach', title: 'Attach a screenshot or file (or paste with ⌘V / drag & drop)' },
  'copy-transcript': { text: 'Copy transcript' },
  'review-copy': { text: 'Copy minutes' },
  'review-download': { text: 'Download minutes' },
  'review-agent': { text: 'Send to agent' },
  'review-new': { text: 'New meeting' },
  'review-discard': { text: 'Delete' },
  autopilot: { title: 'Starts transcribing on its own when a call begins in Teams, WhatsApp, Zoom, a browser or another app, and stops when it ends.' },
  'demo-load': { text: 'Try sample call (offline, no Ollama needed)', title: 'Loads a synthetic sample call strictly in RAM — no microphone or Ollama needed' },
  'locale-toggle': { text: 'PT', title: 'Switch language (English / Português)', 'aria-label': 'Switch language to Portuguese' },
  'copy-answer': { text: 'copy', title: 'Copies only the answer text, without badges or citations' },
  'export-answers': { text: 'export', title: 'Downloads only the answers as Markdown', 'aria-label': 'Export answers as Markdown' },
  'kb-open': { text: 'Open folder' },
  'kb-reload': { text: 'Reload notes' },
  'ask-context-clear': { 'aria-label': 'Remove attached selection' },
  'ask-input': { placeholder: 'Ask anything…', title: 'Empty = answer their last turn', 'aria-label': 'Ask the copilot. Leave empty to answer their last turn.' },
  'ask-submit': { text: 'Answer' },
  'cancel-prepare': { text: 'Cancel' },
  'copy-minutes': { text: 'copy minutes', title: 'Copies meeting minutes as Markdown (on-demand only; nothing written to disk)' },
  'download-minutes': { text: 'download minutes', title: 'Downloads meeting minutes and transcript as Markdown' },
  'new-card': { text: 'new card ↑' },
  'radar-theme': { placeholder: 'Meeting topic (e.g. queue architecture)', 'aria-label': 'Meeting topic' },
  'radar-goal': { placeholder: 'Goal (e.g. align scope and owner)', 'aria-label': 'Meeting goal' },
  'radar-clarify-skip': { text: 'Skip' },
  'radar-clarify-mute': { text: 'Mute', title: 'Do not ask again in this meeting' },
  'radar-clarify-input': { placeholder: 'Or reply in one short sentence…', 'aria-label': 'Answer Radar calibration' },
  'radar-clarify-send': { text: 'Send' },
  'steer-now': { text: 'Refresh', title: 'Suggest the next sharp question and topic bridge now' },
  'context-title': { text: 'Live context' },
  'brief-input': { placeholder: 'Topic or subject (e.g. streaming)', 'aria-label': 'Prepare topic card or pin topic' },
  'brief-add-topic': { text: '+ Topic', title: 'Add and pin this topic in Radar' },
  'brief-submit': { text: 'Prepare' },
  'agent-title': { text: 'Send to agent' },
  'agent-close': { text: 'Close', 'aria-label': 'Close' },
  'agent-instruction': { placeholder: 'e.g. draft a follow-up proposal from our decisions' },
  'agent-preview-button': { text: 'Preview handoff' },
  'agent-cancel': { text: 'Cancel' },
  'engine-dialog-title': { text: 'AI engine for this meeting' },
  'engine-close': { text: 'Close', 'aria-label': 'Close' },
  'engine-back-local': { text: 'Back to Local' },
  'engine-activate': { text: 'Enable DeepSeek for this session' },
  'visual-stage-title': { text: 'Diagram' },
  'visual-theme-toggle': { text: 'Light theme' },
  'visual-copy-png': { text: 'Copy PNG' },
  'visual-download-svg': { text: 'Download SVG' },
  'visual-open-window': { text: 'Clean window' },
  'visual-close': { text: 'Close' },
  'visual-refine-input': { placeholder: 'Refine diagram (e.g. simplify to 4 boxes, highlight risks)…', 'aria-label': 'Refine diagram' },
  'visual-refine-submit': { text: 'Refine' },
};

export const EN_STATIC_BY_SELECTOR = [
  ['.brand .tagline', { text: 'Transcribes your call and gives you the right answer — all on your Mac.' }],
  ['section.panel-transcript', { 'aria-label': 'Live transcript' }],
  ['section.panel-transcript .panel-head h2', { text: 'Transcript' }],
  ['#transcript-filter [data-filter="all"]', { text: 'All' }],
  ['#transcript-filter [data-filter="remote"]', { text: 'Them' }],
  ['#transcript-filter [data-filter="me"]', { text: 'Me' }],
  ['#transcript-filter [data-filter="attachment"]', { text: 'Files' }],
  ['#meeting-mode option[value="geral"]', { text: 'Meeting' }],
  ['#meeting-mode option[value="cliente"]', { text: 'Client' }],
  ['#meeting-mode option[value="estudo"]', { text: 'Study' }],
  ['#toggle-auto-answer + span', { text: 'Auto-answer' }],
  ['#toggle-radar + span', { text: 'Radar' }],
  ['#toggle-context + span', { text: 'Context' }],
  ['#toggle-steering + span', { text: 'Steer' }],
  ['#toggle-light + span', { text: 'Light mode' }],
  ['.review-text strong', { text: 'Meeting ended' }],
  ['.review-text span:nth-of-type(1)', { text: 'The transcript exists only in memory. Download the minutes (they include it) before you quit Deixa.' }],
  ['.review-text span:nth-of-type(2)', { text: 'Save to notes stores decisions and commitments — never the raw transcript.' }],
  ['section[aria-label="Resposta sugerida"] .panel-head h2, section[aria-label="Suggested answer"] .panel-head h2', { text: 'Answer' }],
  ['#ask-presets [data-preset="steer"]', { text: 'What to ask', title: 'Suggest the next sharp move or question' }],
  ['#ask-presets [data-preset="insight"]', { text: 'Insight now', title: 'Generate a tactical insight for this moment or selection' }],
  ['#ask-presets [data-preset="visual"]', { text: 'Diagram', title: 'Create a clean executive diagram to share on the call' }],
  ['#ask-presets [data-preset="rebut"]', { text: 'Handle objection', title: 'Help respond to an objection from the other party' }],
  ['#ask-presets [data-preset="summarize"]', { text: 'Summarize', title: 'Summarize what has been aligned so far' }],
  ['#selection-bar [data-sel-action="answer"]', { text: 'Answer' }],
  ['#selection-bar [data-sel-action="rebut"]', { text: 'Rebut' }],
  ['#selection-bar [data-sel-action="visual"]', { text: 'Diagram' }],
  ['#selection-bar [data-sel-action="brief"]', { text: 'Card' }],
  ['#selection-bar [data-sel-action="ask-custom"]', { text: 'Ask…' }],
  ['#selection-bar [data-sel-action="agent"]', { text: 'Agent' }],
  ['#selection-popover [data-pop-action="answer"]', { text: 'Answer' }],
  ['#selection-popover [data-pop-action="steer"]', { text: 'Steer' }],
  ['#selection-popover [data-pop-action="visual"]', { text: 'Diagram' }],
  ['#selection-popover [data-pop-action="ask-custom"]', { text: 'Ask…' }],
  ['#radar-brief-card h3', { text: 'Topic & focus' }],
  ['#radar-brief-form button[type="submit"]', { text: 'Save' }],
  ['#radar-clarify h3', { text: 'Radar needs context' }],
  ['#steer-section h3', { text: 'Steer' }],
  ['#signals-section h3', { text: 'Live signals' }],
  ['#briefings', { parentHeading: 'Topic cards' }],
  ['#insights-section h3', { text: 'What this meeting produced' }],
  ['#agent-dialog label[for="agent-instruction"]', { text: 'What should the agent do' }],
  ['#agent-accept + span', { text: 'I understand and want to send' }],
  ['#engine-confirm-check + span', { text: 'I confirm this session is public with no confidential data' }],
  ['#engine-dialog .agent-egress p:nth-of-type(1)', { text: 'DeepSeek safety: this engine uses a remote model. Enable only for public meetings with no confidential client data or secrets.' }],
  ['#engine-dialog .agent-egress p:nth-of-type(2)', { text: 'Notes in confidencial/ are blocked automatically, spoken credentials are redacted, and any failure falls back to the local model.' }],
];

const ptSnapshot = new WeakMap();
const ATTRS = ['title', 'placeholder', 'aria-label'];

function captureNode(node) {
  if (!node || ptSnapshot.has(node)) return;
  const saved = { text: node.textContent };
  for (const attr of ATTRS) {
    if (node.hasAttribute(attr)) saved[attr] = node.getAttribute(attr);
  }
  ptSnapshot.set(node, saved);
}

function restoreNode(node) {
  const saved = ptSnapshot.get(node);
  if (!saved) return;
  if ('text' in saved) node.textContent = saved.text;
  for (const attr of ATTRS) {
    if (attr in saved) node.setAttribute(attr, saved[attr]);
  }
}

function applyPatch(node, patch, en) {
  if (!node) return;
  if (patch.parentHeading) {
    const heading = node.parentElement?.querySelector('h3');
    if (heading) applyPatch(heading, { text: patch.parentHeading }, en);
    return;
  }
  captureNode(node);
  if (!en) {
    restoreNode(node);
    return;
  }
  if ('text' in patch) node.textContent = patch.text;
  for (const attr of ATTRS) {
    if (attr in patch) node.setAttribute(attr, patch[attr]);
  }
}

/** Applies EN or restores PT-BR static chrome across the document (lossless, pure DOM). */
export function applyDomLocale(doc, locale) {
  if (!doc) return;
  const en = normalizeUiLocale(locale) === 'en';
  if (doc.documentElement) doc.documentElement.lang = en ? 'en' : 'pt-BR';
  doc.title = en ? 'Deixa — local meeting copilot' : 'Deixa — copiloto de reunião';
  for (const [id, patch] of Object.entries(EN_STATIC_BY_ID)) {
    applyPatch(doc.getElementById(id), patch, en);
  }
  for (const [selector, patch] of EN_STATIC_BY_SELECTOR) {
    applyPatch(doc.querySelector(selector), patch, en);
  }
  // Keep icon inside #agent-open intact while translating its label text node.
  const agentOpen = doc.getElementById('agent-open');
  if (agentOpen) {
    const icon = agentOpen.querySelector('.agent-icon');
    if (icon) agentOpen.replaceChildren(icon, en ? ' Agent' : ' Agente');
  }
  const followLabel = doc.getElementById('autoscroll')?.parentElement;
  if (followLabel) {
    const box = doc.getElementById('autoscroll');
    if (box) followLabel.replaceChildren(box, en ? ' follow' : ' acompanhar');
  }
}

export function formatToggleUi(view, locale) {
  if (normalizeUiLocale(locale) !== 'en') return view;
  const labels = { 'Preparando…': 'Preparing…', 'Encerrar agora': 'End now', 'Parar captura': 'Stop capture', 'Iniciar captura': 'Start capture' };
  return { ...view, label: labels[view.label] ?? view.label };
}

export function formatAutopilotUi(enabled, locale) {
  if (normalizeUiLocale(locale) !== 'en') return `Automático: ${enabled ? 'ligado' : 'desligado'}`;
  return `Automatic: ${enabled ? 'on' : 'off'}`;
}

/** Avisos do automático: dizem o que foi detectado e o que a Deixa está fazendo. */
export function formatPilotNoticeUi(kind, app, locale) {
  const en = normalizeUiLocale(locale) === 'en';
  const where = app ? (en ? ` in ${app}` : ` no ${app}`) : '';
  if (kind === 'started') return en ? `Meeting detected${where}. Transcribing.` : `Reunião detectada${where}. Transcrevendo.`;
  if (kind === 'finishing') return en ? 'Microphone closed. Transcribing the last lines.' : 'Microfone fechado. Transcrevendo as últimas falas.';
  return en ? 'Meeting ended. Capture stopped; the next one starts on its own.' : 'A reunião terminou e a captura parou. A próxima inicia sozinha.';
}

export function formatPilotConfirmUi(locale) {
  return normalizeUiLocale(locale) === 'en'
    ? 'Deixa will start transcribing on its own when a call begins in Teams, WhatsApp, Zoom, a browser or another app, and stop when it ends.\n\nThis stays on until you turn it off. Let the other people know.'
    : 'A Deixa vai transcrever sozinha quando uma chamada começar no Teams, WhatsApp, Zoom, navegador ou outro app, e parar quando ela terminar.\n\nFica ligado até você desligar. Avise as outras pessoas.';
}

export function formatEraseConfirmUi(locale) {
  return normalizeUiLocale(locale) === 'en' ? 'Delete this meeting for good? This cannot be undone.' : 'Apagar esta reunião de vez? Não dá para desfazer.';
}

export function formatArchiveUi(items, locale) {
  const en = normalizeUiLocale(locale) === 'en';
  const clock = (at) => new Date(at).toLocaleTimeString(en ? 'en-US' : 'pt-BR', { hour: '2-digit', minute: '2-digit' });
  return { summary: en ? `Earlier meetings (${items.length})` : `Reuniões anteriores (${items.length})`,
    note: en ? 'Kept in memory until you quit Deixa.' : 'Ficam na memória até você fechar a Deixa.',
    items: items.map((item) => ({ id: item.id, segments: item.segments,
      label: `${clock(item.startedAt)}–${clock(item.endedAt)} · ${item.entries} ${en ? 'lines' : 'falas'}`,
      action: en ? 'Download' : 'Baixar', erase: en ? 'Delete' : 'Apagar' })) };
}

export function formatStatusUi(state, ptLine, locale) {
  if (normalizeUiLocale(locale) !== 'en') return ptLine;
  const stats = state?.stats ?? {};
  const parts = [];
  if (state?.demo) parts.push('sample call (RAM)');
  else if (state?.phase === 'preparing') parts.push('preparing local transcription…');
  else if (state?.nextCapturing) parts.push('capturing the next one, finishing the previous');
  else if (state?.finishing) parts.push('microphone closed, transcribing the last lines');
  else parts.push(state?.capturing ? 'capturing' : 'idle');
  if (state?.asrPending > 0) parts.push(`${state.asrPending} queued`);
  if (state?.answering) parts.push('answering');
  const segs = stats.segments ?? 0;
  const ans = stats.answers ?? 0;
  parts.push(`${segs} ${segs === 1 ? 'turn' : 'turns'}`, `${ans} ${ans === 1 ? 'answer' : 'answers'}`);
  if (stats.asrErrors > 0) parts.push(`${stats.asrErrors} transcription ${stats.asrErrors === 1 ? 'error' : 'errors'}`);
  return parts.join(' · ');
}

function localModelNoteUi(cfg) {
  const notes = [cfg.lightMode ? 'light mode, less accurate' : '', cfg.modelState === 'loading' ? 'loading' : ''].filter(Boolean);
  return notes.length ? ` (${notes.join(', ')})` : '';
}

export function formatFooterUi(state, ptLine, locale) {
  if (normalizeUiLocale(locale) !== 'en') return ptLine;
  const cfg = state?.config ?? {};
  const chunks = state?.knowledgeChunks ?? 0;
  const model = cfg.provider === 'ollama' ? `Local model ${cfg.model}${localModelNoteUi(cfg)}` : `Model ${cfg.provider}:${cfg.model}`;
  const base = chunks === 0 ? 'no notes loaded' : `${chunks} ${chunks === 1 ? 'note chunk' : 'note chunks'}`;
  const echoes = state?.stats?.echoSuppressed;
  return `${model} · ${base} · local transcription${echoes ? ` · ${echoes} speaker echo(es) filtered` : ''}`;
}

export function formatRadarMetaUi(state, ptLine, locale) {
  if (normalizeUiLocale(locale) !== 'en') return ptLine;
  if (state?.config?.insights === false) return 'off';
  const runs = state?.stats?.insightRuns ?? 0;
  const cards = state?.stats?.briefings ?? 0;
  return `${runs} ${runs === 1 ? 'pass' : 'passes'} · ${cards} ${cards === 1 ? 'card' : 'cards'}`;
}

export function formatTranscriptEmptyUi(state, ptText, locale) {
  if (normalizeUiLocale(locale) !== 'en') return ptText;
  if (state?.phase === 'preparing') return 'Preparing local transcription…';
  if (state?.capturing) return 'Listening… spoken turns appear here.';
  return 'Start capture to follow the call — or load the offline sample below.';
}

export function formatAnswerPlaceholderUi(state, ptText, locale) {
  if (normalizeUiLocale(locale) !== 'en') return { lead: ptText, hint: 'para responder à última fala deles.' };
  return {
    lead: state?.config?.autoAnswer
      ? 'When the other party asks a question, the answer appears here. You can also ask below or press'
      : 'Auto-answer is off — ask below or press',
    hint: 'to answer their last turn.',
  };
}

export function formatRadarPlaceholdersUi(state, ptObj, locale) {
  if (normalizeUiLocale(locale) !== 'en') return ptObj;
  if (state?.config?.insights === false) {
    return {
      briefings: 'Radar is off. Turn on Radar at the top so Deixa prepares topic cards automatically, or type a topic below.',
      insights: 'Decisions, commitments, open questions, and risks appear here when Radar is on.',
    };
  }
  return {
    briefings: 'As topics come up in the conversation, grounded topic cards appear here before anyone asks.',
    insights: 'Decisions, commitments, open questions, and risks appear here.',
  };
}

export function formatKbEmptyUi(empty, { native = false } = {}, locale) {
  if (!empty || normalizeUiLocale(locale) !== 'en') return empty;
  if (empty.syncing) return { ...empty, title: 'Your knowledge base is empty', text: 'Syncing Vault…' };
  return {
    ...empty,
    title: 'Your knowledge base is empty',
    text: native
      ? 'Without notes, Deixa still transcribes live, runs OCR, and loads the offline sample. Add .md files to ~/Library/Application Support/Meetly/knowledge and reload.'
      : 'Without notes, Deixa still transcribes live, runs OCR, and loads the offline sample. Add .md files to knowledge/ and reload.',
  };
}

export function formatSaveBaseUi(view, locale) {
  if (normalizeUiLocale(locale) !== 'en') return view;
  const map = {
    'Extraindo decisões…': 'Extracting decisions…',
    'Salvando…': 'Saving…',
    'Salvo na base ✓': 'Saved to notes ✓',
    'Salvar na base': 'Save to notes',
  };
  return { ...view, label: map[view.label] ?? view.label };
}

export function formatExportHintsUi(locale, ptHints) {
  if (normalizeUiLocale(locale) !== 'en') return ptHints;
  return {
    transcript: 'No transcript to copy yet.',
    answers: 'No answers to export yet.',
    answer: 'No answer to copy yet.',
    minutes: 'Nothing to export yet: no turns, answers, or topic cards.',
  };
}

export function formatWhoUi(speaker, locale) {
  if (normalizeUiLocale(locale) !== 'en') return speaker === 'me' ? 'eu' : 'eles';
  return speaker === 'me' ? 'me' : 'them';
}

export function formatInsightGroupsUi(locale, ptGroups) {
  if (normalizeUiLocale(locale) !== 'en') return ptGroups;
  return [
    ['decisions', 'Decisions'],
    ['commitments', 'Commitments'],
    ['openQuestions', 'Open questions'],
    ['risks', 'Risks & objections'],
  ];
}

export function formatInsightsSummaryUi(state, ptLine, locale) {
  if (normalizeUiLocale(locale) !== 'en') return ptLine;
  const labels = [
    ['decisions', 'decision', 'decisions'],
    ['commitments', 'commitment', 'commitments'],
    ['openQuestions', 'open', 'open'],
    ['risks', 'risk', 'risks'],
  ];
  return labels
    .map(([field, one, many]) => [state?.[field]?.length ?? 0, one, many])
    .filter(([total]) => total > 0)
    .map(([total, one, many]) => `${total} ${total === 1 ? one : many}`)
    .join(' · ');
}

export function formatCollapseUi(collapsed, ptLabel, locale) {
  if (normalizeUiLocale(locale) !== 'en') return ptLabel;
  return collapsed.length > 0 && collapsed.every(Boolean) ? 'expand all' : 'collapse all';
}

export function formatResumeUi(unread, ptLabel, locale) {
  if (normalizeUiLocale(locale) !== 'en') return ptLabel;
  return unread > 0 ? `Jump to latest (${unread})` : 'Jump to latest';
}

/** Copiar ata e Salvar na base não levam a transcrição: o aviso diz se ela ainda está só na memória. */
export function formatTranscriptLeftOutUi(unsaved, locale) {
  const en = normalizeUiLocale(locale) === 'en';
  if (!unsaved) return en ? 'The transcript is not included.' : 'A transcrição não está incluída.';
  return en ? 'The transcript is not included and is still unsaved. Use Download minutes to keep it.'
    : 'A transcrição não está incluída e continua sem salvar. Para guardar, use Baixar ata.';
}

export const EN_SNIPPETS = {
  copied: '✓ copied',
  copy: 'copy',
  copyMinutes: 'copy minutes',
  reviewCopyMinutes: 'Copy minutes',
  ungrounded: 'not in your knowledge base',
  previewNow: 'from your notes, now:',
  previousAnswer: 'Previous answer',
  topicsInPlay: 'Topics in play',
  detected: 'Detected',
  youAsked: 'You asked',
  fromBase: 'From your notes',
  aiAnalysis: 'AI analysis',
  retry: 'Try again',
  demoLoaded: 'Offline sample call loaded in RAM (no Ollama or microphone used).',
  newMeetingConfirm: 'Starting a new meeting will clear this one. Continue?',
  steerEmpty: 'Click "Refresh" or enable Steer at the top to get sharp follow-up questions and topic bridges.',
  present: 'Present',
  copyPng: 'Copy PNG',
  answer: 'Answer',
  diagram: 'Diagram',
};

export function formatEngineButtonUi(view, locale) {
  if (normalizeUiLocale(locale) !== 'en') return view;
  if (view.remote) {
    return { ...view, label: 'DeepSeek · Public', title: 'Public session active on DeepSeek. Click to inspect status or switch back to Local.' };
  }
  return {
    ...view,
    label: 'Engine: Local',
    title: view.configured
      ? 'Everything runs locally on your Mac. Click to enable DeepSeek for a public session.'
      : 'Everything runs locally. Configure a DeepSeek key in Keychain to enable optional public cloud mode.',
  };
}

export function formatReadinessUi(view, locale) {
  if (normalizeUiLocale(locale) !== 'en') return view;
  const map = { Calibrado: 'Calibrated', Parcial: 'Partial', 'Sem contexto': 'No context' };
  return { ...view, label: map[view.label] ?? view.label };
}

export function formatContextSectionUi(view, locale) {
  if (normalizeUiLocale(locale) !== 'en') return view;
  if (view.mode === 'off') return { ...view, text: 'Context is off. Turn it on at the top so Deixa searches your notes live.' };
  if (view.mode === 'waiting') return { ...view, text: 'When a topic from your notes comes up in the call, matching excerpts appear here.' };
  if (view.mode === 'empty') return { ...view, text: 'Your knowledge base is empty. Add .md files to search notes live (or try the offline sample).' };
  return view;
}

export function formatActionTagUi(tag, locale) {
  if (normalizeUiLocale(locale) !== 'en') return tag;
  const map = { Insight: 'Insight', Objeção: 'Objection', Resumo: 'Summary', Pedido: 'Request', Resposta: 'Answer' };
  return map[tag] ?? tag;
}

export function formatAnswerDoneUi(seconds, ptLabel, locale) {
  if (normalizeUiLocale(locale) !== 'en') return ptLabel;
  const s = Math.max(0, Number(seconds) || 0);
  return `answered in ${s.toFixed(1)} s`;
}

export function formatOwnerUi(owner, locale) {
  if (normalizeUiLocale(locale) !== 'en') return owner;
  if (owner === 'eu') return 'me';
  if (owner === 'eles') return 'them';
  return owner;
}
