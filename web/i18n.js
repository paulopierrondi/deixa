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
  'governor-profile': { 'aria-label': 'Mac resource profile', title: 'Controls local model RAM, CPU, and idle unload behavior' },
  'lane-unload': { text: 'Free RAM', title: 'Unload the local model from RAM immediately without ending the meeting' },
  'translate-lang': { 'aria-label': 'Translation language', title: 'Target language for local translation' },
  'copy-client-answer': { text: 'for client', title: 'Copies client-ready text without internal citations or warnings' },
  'answer-translate-label': { text: 'Translate answer:' },
  'search-open': { title: 'Search transcript, answers, and Radar (⌘K)', 'aria-label': 'Search meeting' },
  'search-input': { placeholder: 'Search transcript, answers, and Radar…', 'aria-label': 'Search meeting' },
  'search-prev': { title: 'Previous match (Shift+Enter)', 'aria-label': 'Previous match' },
  'search-next': { title: 'Next match (Enter)', 'aria-label': 'Next match' },
  'search-close': { text: 'Close', 'aria-label': 'Close search' },
  'header-more': { title: 'Show or hide session modes and switches' },
  'call-timer': { 'aria-label': 'Capture duration' },
  'shortcuts-open': { title: 'Keyboard shortcuts (?)', 'aria-label': 'Keyboard shortcuts' },
  'review-open': { title: 'Review summaries from meetings in this session (⌘⇧R)' },
  'review-banner-open': { text: 'Open summary' },
  'review-mobile-tabs': { 'aria-label': 'Review sections' },
  'review-meetings': { 'aria-label': 'Meetings in this session' },
  'review-detail': { 'aria-label': 'Selected meeting summary' },
  'review-transcript-pane': { 'aria-label': 'Cited meeting transcript' },
  'shortcuts-title': { text: 'Keyboard shortcuts' },
  'shortcuts-close': { text: 'Close', 'aria-label': 'Close' },
  'answer-stop': { text: 'Stop', title: 'Stop generating this answer' },
  'panel-tabs': { 'aria-label': 'Panel view' },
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
  'radar-brief-edit': { text: 'Edit', title: 'Edit meeting topic and goal' },
  'radar-tabs': { 'aria-label': 'Filter Radar sections' },
  'insight-add-field': { 'aria-label': 'Note type' },
  'insight-add-input': { placeholder: 'Add a decision, commitment, or risk…', 'aria-label': 'Add meeting note' },
  'insight-add-submit': { text: 'Add note' },
  'visual-kind-select': { 'aria-label': 'Diagram type' },
  'radar-clarify-skip': { text: 'Skip' },
  'radar-clarify-mute': { text: 'Mute', title: 'Do not ask again in this meeting' },
  'radar-clarify-input': { placeholder: 'Or reply in one short sentence…', 'aria-label': 'Answer Radar calibration' },
  'radar-clarify-send': { text: 'Send' },
  'steer-now': { text: 'Refresh', title: 'Suggest the next sharp question and topic bridge now' },
  'context-title': { text: 'Live context' },
  'brief-input': { placeholder: 'Topic or subject…', 'aria-label': 'Prepare topic card or pin topic' },
  'brief-add-topic': { text: '+ Topic', title: 'Add and pin this topic in Radar' },
  'brief-submit': { text: 'Prepare' },
  'agent-title': { text: 'Send to agent' },
  'agent-close': { text: 'Close', 'aria-label': 'Close' },
  'agent-instruction': { placeholder: 'e.g. draft a follow-up proposal from our decisions' },
  'agent-minutes': { 'aria-label': 'Transcript minutes' },
  'agent-preview-button': { text: 'Preview handoff' },
  'agent-cancel': { text: 'Cancel' },
  'agent-launch': { text: 'Open in Terminal' },
  'engine-dialog-title': { text: 'AI engine for this meeting' },
  'engine-close': { text: 'Close', 'aria-label': 'Close' },
  'engine-back-local': { text: 'Back to Local' },
  'engine-activate': { text: 'Enable DeepSeek for this session' },
  'visual-copy-png': { text: 'Copy PNG' },
  'visual-download-svg': { text: 'Download SVG' },
  'visual-open-window': { text: 'Clean window' },
  'visual-close': { text: 'Close' },
  'visual-refine-input': { placeholder: 'Refine diagram (e.g. simplify to 4 boxes, highlight risks)…', 'aria-label': 'Refine diagram' },
  'visual-refine-submit': { text: 'Refine' },
  'transcript-filter': { 'aria-label': 'Filter turns' },
  'attachments-strip': { 'aria-label': 'Meeting attachments' },
  transcript: { 'aria-label': 'Meeting turns' },
  'selection-bar': { 'aria-label': 'Actions on selection' },
  'visuals-rail': { 'aria-label': 'Generated diagrams' },
  answer: { 'aria-label': 'Answer text' },
  'ask-presets': { 'aria-label': 'Quick actions' },
  'radar-body': { 'aria-label': 'Topic cards and meeting summary' },
  'agent-body': { 'aria-label': 'Agent request' },
  'agent-prompt': { 'aria-label': 'Prompt the agent will receive' },
  'agent-context': { 'aria-label': 'CONTEXTO.md file contents' },
  'selection-popover': { 'aria-label': 'Actions for selected text' },
  'visual-stage-canvas': { 'aria-label': 'Diagram area' },
};

export const EN_STATIC_BY_SELECTOR = [
  ['.brand .tagline', { text: 'Transcribes your call and gives you the right answer — all on your Mac.' }],
  ['section.panel-transcript', { 'aria-label': 'Live transcript' }],
  ['section.panel-transcript .panel-head h2', { text: 'Transcript' }],
  ['#transcript-filter [data-filter="all"]', { text: 'All' }],
  ['#transcript-filter [data-filter="remote"]', { text: 'Them' }],
  ['#transcript-filter [data-filter="me"]', { text: 'Me' }],
  ['#transcript-filter [data-filter="starred"]', { text: '★ Starred' }],
  ['#transcript-filter [data-filter="attachment"]', { text: 'Files' }],
  ['#toggle-live-translate + span', { text: 'Translate turns' }],
  ['label.switch:has(#toggle-live-translate)', { title: 'Automatically translates new turns on your Mac (starts off)' }],
  ['#panel-tabs [data-panel-view="all"]', { title: 'Show all panels (⌘1)' }],
  ['#panel-tabs [data-panel-view="transcript"]', { title: 'Focus transcript (⌘2)' }],
  ['#panel-tabs [data-panel-view="answer"]', { title: 'Focus answer (⌘3)' }],
  ['#panel-tabs [data-panel-view="radar"]', { title: 'Focus Radar (⌘4)' }],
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
  ['#ask-presets [data-preset="client_reply"]', { text: 'Client reply', title: 'Craft a fast, assertive response for the client (⌘⇧C)' }],
  ['#ask-presets [data-preset="steer"]', { text: 'What to ask', title: 'Suggest the next sharp move or question' }],
  ['#ask-presets [data-preset="insight"]', { text: 'Insight now', title: 'Generate a tactical insight for this moment or selection' }],
  ['#ask-presets [data-preset="visual"]', { text: 'Diagram', title: 'Create a clean executive diagram to share on the call' }],
  ['#ask-presets [data-preset="rebut"]', { text: 'Handle objection', title: 'Help respond to an objection from the other party' }],
  ['#ask-presets [data-preset="summarize"]', { text: 'Summarize', title: 'Summarize what has been aligned so far' }],
  ['#selection-bar [data-sel-action="client_reply"]', { text: 'Client' }],
  ['#selection-bar [data-sel-action="answer"]', { text: 'Answer' }],
  ['#selection-bar [data-sel-action="rebut"]', { text: 'Rebut' }],
  ['#selection-bar [data-sel-action="translate"]', { text: 'Translate' }],
  ['#selection-bar [data-sel-action="visual"]', { text: 'Diagram' }],
  ['#selection-bar [data-sel-action="brief"]', { text: 'Card' }],
  ['#selection-bar [data-sel-action="ask-custom"]', { text: 'Ask…' }],
  ['#selection-bar [data-sel-action="agent"]', { text: 'Agent' }],
  ['#selection-bar [data-sel-action="clear"]', { 'aria-label': 'Clear selection' }],
  ['#selection-popover [data-pop-action="client_reply"]', { text: 'Client' }],
  ['#selection-popover [data-pop-action="answer"]', { text: 'Answer' }],
  ['#selection-popover [data-pop-action="translate"]', { text: 'Translate' }],
  ['#selection-popover [data-pop-action="steer"]', { text: 'Steer' }],
  ['#selection-popover [data-pop-action="visual"]', { text: 'Diagram' }],
  ['#selection-popover [data-pop-action="ask-custom"]', { text: 'Ask…' }],
  ['#radar-brief-card h3', { text: 'Topic & focus' }],
  ['#radar-brief-form button[type="submit"]', { text: 'Save' }],
  ['#insight-add-field option[value="decisions"]', { text: 'Decision' }],
  ['#insight-add-field option[value="commitments"]', { text: 'Commitment' }],
  ['#insight-add-field option[value="openQuestions"]', { text: 'Open' }],
  ['#insight-add-field option[value="risks"]', { text: 'Risk' }],
  ['#visual-kind-select option[value="auto"]', { text: 'Auto' }],
  ['#visual-kind-select option[value="flowchart"]', { text: 'Flow' }],
  ['#visual-kind-select option[value="sequence"]', { text: 'Sequence' }],
  ['#visual-kind-select option[value="table"]', { text: 'Table' }],
  ['#visual-kind-select option[value="matrix"]', { text: 'Matrix' }],
  ['#visual-kind-select option[value="phases"]', { text: 'Phases' }],
  ['#radar-clarify h3', { text: 'Radar needs context' }],
  ['#steer-section h3', { text: 'Steer' }],
  ['#signals-section h3', { text: 'Live signals' }],
  ['#briefings', { parentHeading: 'Topic cards' }],
  ['#insights-section h3', { text: 'What this meeting produced' }],
  ['#agent-dialog label[for="agent-instruction"]', { text: 'What should the agent do' }],
  ['#agent-dialog fieldset:nth-of-type(1) > legend', { text: 'Agent' }],
  ['#agent-dialog fieldset:nth-of-type(2) > legend', { text: 'Include' }],
  ['#agent-dialog fieldset:nth-of-type(3) > legend', { text: 'Folder' }],
  ['#agent-inc-radar + span .inc-label', { text: 'Radar summary' }],
  ['#agent-inc-answers + span .inc-label', { text: 'Copilot answers' }],
  ['#agent-inc-transcript + span .inc-label', { text: 'Recent turns' }],
  ['#agent-inc-context + span .inc-label', { text: 'Live context references' }],
  ['#agent-preview > h3', { text: 'Prompt to agent' }],
  ['#agent-accept + span', { text: 'I understand and want to send' }],
  ['#engine-confirm-check + span', { text: 'I confirm this session is public with no confidential data' }],
  ['#engine-dialog .agent-egress p:nth-of-type(1)', { text: 'DeepSeek safety: this engine uses a remote model. Enable only for public meetings with no confidential client data or secrets.' }],
  ['#engine-dialog .agent-egress p:nth-of-type(2)', { text: 'Notes in confidencial/ are blocked automatically, spoken credentials are redacted, and any failure falls back to the local model.' }],
  ['#shortcuts-dialog [data-sc="g1"]', { text: 'Call & copilot' }],
  ['#shortcuts-dialog [data-sc="g2"]', { text: 'Search & panels' }],
  ['#shortcuts-dialog [data-sc="g3"]', { text: 'Transcript, attachments & agents' }],
  ['#shortcuts-dialog [data-sc="ask"]', { text: 'Answer their last turn (or send your question)' }],
  ['#shortcuts-dialog [data-sc="client-reply"]', { text: 'Craft a fast, assertive reply for the client' }],
  ['#shortcuts-dialog [data-sc="star-moment"]', { text: 'Highlight an important moment in the transcript (★)' }],
  ['#shortcuts-dialog [data-sc="focus-ask"]', { text: 'Jump straight to Ask input' }],
  ['#shortcuts-dialog [data-sc="search"]', { text: 'Unified search across Transcript, Answer, and Radar' }],
  ['#shortcuts-dialog [data-sc="search-nav"]', { text: 'Jump to next / previous search match' }],
  ['#shortcuts-dialog [data-sc="panels"]', { text: 'Switch narrow-window view (All, Transcript, Answer, Radar)' }],
  ['#shortcuts-dialog [data-sc="select"]', { text: 'Select a turn or a range of turns for targeted actions' }],
  ['#shortcuts-dialog [data-sc="click-kbd"]', { text: 'Click' }],
  ['#shortcuts-dialog [data-sc="paste"]', { text: 'Paste a screenshot or image into context with local OCR' }],
  ['section.panel-answer', { 'aria-label': 'Suggested answer' }],
  ['section.panel-radar', { 'aria-label': 'Meeting Radar' }],
  ['.switches', { 'aria-label': 'Meeting options' }],
  ['label.switch:has(#toggle-auto-answer)', { title: 'Deixa answers automatically when the other party asks a question. Applies to this meeting only; starts off.' }],
  ['label.switch:has(#toggle-radar)', { title: 'Deixa tracks the call and prepares topic cards automatically. Applies to this meeting only; starts off.' }],
  ['label.switch:has(#toggle-context)', { title: 'Searches your notes live as the call progresses. Local, no LLM.' }],
  ['label.switch:has(#toggle-steering)', { title: 'Suggests sharp follow-up questions and topic bridges live. Applies to this meeting only.' }],
  ['label.switch:has(#toggle-light)', { title: 'Uses a smaller local model to save memory. Slightly lower accuracy. Stays on until you quit.' }],
  ['#engine-dialog .dialog-body', { 'aria-label': 'AI engine configuration' }],
  ['#shortcuts-dialog .dialog-body', { 'aria-label': 'Keyboard shortcuts list' }],
  ['.toasts', { 'aria-label': 'Notifications' }],
  ['#shortcuts-dialog [data-sc="agent"]', { text: 'Send a scoped task to Claude Code, Codex, or Antigravity' }],
  ['#shortcuts-dialog [data-sc="review"]', { text: 'Open the Meeting Review screen for this session' }],
  ['#shortcuts-dialog [data-sc="esc"]', { text: 'Clear selection or close search / modal' }],
  ['#shortcuts-dialog [data-sc="help"]', { text: 'Open this keyboard shortcuts guide' }],
];

const ptSnapshot = new WeakMap();
const ATTRS = ['title', 'placeholder', 'aria-label'];

function captureNode(node, patch) {
  if (!node) return;
  const saved = ptSnapshot.get(node) ?? {};
  if ('text' in patch && !('text' in saved)) saved.text = node.textContent;
  for (const attr of ATTRS) {
    if (attr in patch && !(attr in saved)) saved[attr] = node.hasAttribute(attr) ? node.getAttribute(attr) : null;
  }
  ptSnapshot.set(node, saved);
}

function restoreNode(node) {
  const saved = ptSnapshot.get(node);
  if (!saved) return;
  if ('text' in saved) node.textContent = saved.text;
  for (const attr of ATTRS) {
    if (!(attr in saved)) continue;
    if (saved[attr] === null) node.removeAttribute(attr);
    else node.setAttribute(attr, saved[attr]);
  }
}

function applyPatch(node, patch, en) {
  if (!node) return;
  if (patch.parentHeading) {
    const heading = node.parentElement?.querySelector('h3');
    if (heading) applyPatch(heading, { text: patch.parentHeading }, en);
    return;
  }
  captureNode(node, patch);
  if (!en) {
    restoreNode(node);
    return;
  }
  if ('text' in patch) node.textContent = patch.text;
  for (const attr of ATTRS) {
    if (attr in patch) node.setAttribute(attr, patch[attr]);
  }
}

function applySpecialChrome(doc, en) {
  const agentOpen = doc.getElementById('agent-open');
  const icon = agentOpen?.querySelector('.agent-icon');
  if (icon) agentOpen.replaceChildren(icon, en ? ' Agent' : ' Agente');
  const box = doc.getElementById('autoscroll');
  if (box?.parentElement) box.parentElement.replaceChildren(box, en ? ' follow' : ' acompanhar');
}

/** Applies EN or restores PT-BR static chrome across the document (lossless, pure DOM). */
export function applyDomLocale(doc, locale) {
  if (!doc) return;
  const en = normalizeUiLocale(locale) === 'en';
  if (doc.documentElement) doc.documentElement.lang = en ? 'en' : 'pt-BR';
  doc.title = en ? 'Deixa — local meeting copilot' : 'Deixa — copiloto de reunião';
  for (const [id, patch] of Object.entries(EN_STATIC_BY_ID)) applyPatch(doc.getElementById(id), patch, en);
  for (const [selector, patch] of EN_STATIC_BY_SELECTOR) applyPatch(doc.querySelector(selector), patch, en);
  applySpecialChrome(doc, en);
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

function statusPhaseEn(state) {
  if (state?.demo) return 'sample call (RAM)';
  if (state?.phase === 'preparing') return 'preparing local transcription…';
  if (state?.nextCapturing) return 'capturing the next one, finishing the previous';
  if (state?.finishing) return 'microphone closed, transcribing the last lines';
  return state?.capturing ? 'capturing' : 'idle';
}

export function formatStatusUi(state, ptLine, locale) {
  if (normalizeUiLocale(locale) !== 'en') return ptLine;
  const stats = state?.stats ?? {};
  const parts = [statusPhaseEn(state)];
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

function vaultIndexNoteEn(vault) {
  if (!vault?.enabled) return '';
  if (vault.error) return 'Vault index unavailable';
  if (vault.indexing) return 'indexing Vault…';
  if ((vault.files ?? 0) > 0) return `Vault: ${Number(vault.files).toLocaleString('en-US')} notes`;
  if ((vault.chunks ?? 0) > 0) return `Vault: ${vault.chunks} ${vault.chunks === 1 ? 'chunk' : 'chunks'}`;
  return '';
}

function vaultSyncNoteEn(sync, now = Date.now()) {
  if (sync?.error) return sync.enabled ? 'Vault sync error — last copy' : 'Vault sources config error';
  if (!sync?.enabled) return '';
  if (sync.running || sync.syncing) return 'syncing Vault…';
  const syncedAt = sync.lastRunAt ?? sync.lastSyncAt;
  if (!syncedAt) return '';
  if (sync.sources?.some(source => source.status !== 'ok')) return 'Vault unavailable — last copy';
  const mins = Math.max(0, Math.floor((now - syncedAt) / 60000));
  if (mins < 1) return 'Vault synced just now';
  if (mins < 60) return `Vault synced ${mins} min ago`;
  const hours = Math.floor(mins / 60);
  return hours < 24 ? `Vault synced ${hours}h ago` : `Vault synced ${Math.floor(hours / 24)}d ago`;
}

export function formatFooterUi(state, ptLine, locale) {
  if (normalizeUiLocale(locale) !== 'en') return ptLine;
  const cfg = state?.config ?? {};
  const chunks = state?.knowledgeChunks ?? 0;
  const model = cfg.provider === 'ollama' ? `Local model ${cfg.model}${localModelNoteUi(cfg)}` : `Model ${cfg.provider}:${cfg.model}`;
  const base = chunks === 0 ? 'no notes loaded' : `${chunks} ${chunks === 1 ? 'note chunk' : 'note chunks'}`;
  const echoes = state?.stats?.echoSuppressed;
  const vault = vaultIndexNoteEn(state?.vault) || vaultSyncNoteEn(state?.knowledgeSync);
  return `${model} · ${base}${vault ? ` · ${vault}` : ''} · local transcription${echoes ? ` · ${echoes} speaker echo(es) filtered` : ''}`;
}

export function formatAnswerWaitUi(seconds, modelState, ptLabel, locale) {
  if (normalizeUiLocale(locale) !== 'en') return ptLabel;
  const s = Math.max(0, Math.floor(seconds));
  const step = modelState === 'loading' ? 'loading model…' : 'checking your notes…';
  return s < 1 ? step : `${step} ${s} s`;
}

function translateAnswerOutcomeMsgEn(message) {
  if (!message) return message;
  const msgMap = {
    'A resposta demorou mais de 30 s.': 'The answer took longer than 30 s.',
    'Não consegui gerar a resposta.': 'Could not generate an answer.',
    'Modelo indisponível — mostrando o trecho literal da base.': 'Model unavailable — showing literal note excerpt.',
    'Ollama local inacessível — abra o Ollama ou rode ollama serve no Terminal. Transcrição Whisper e OCR locais seguem ativos.':
      'Local Ollama is unreachable — open Ollama or run ollama serve in Terminal. Local Whisper transcription and OCR remain active.',
    'Ollama local inacessível — mostrando o trecho literal da base. Abra o Ollama ou rode ollama serve no Terminal (transcrição Whisper e OCR seguem ativos).':
      'Local Ollama is unreachable — showing literal note excerpt. Open Ollama or run ollama serve in Terminal (local Whisper transcription and OCR remain active).',
  };
  if (msgMap[message]) return msgMap[message];
  const degradedMissing = /^Modelo local ([A-Za-z0-9._:/-]+) não encontrado — mostrando o trecho literal da base\. No Terminal, rode: ollama pull \1 \(transcrição Whisper e OCR seguem ativos\)\.$/.exec(message);
  if (degradedMissing) {
    return `Local model ${degradedMissing[1]} was not found — showing literal note excerpt. In Terminal, run: ollama pull ${degradedMissing[1]} (local Whisper transcription and OCR remain active).`;
  }
  const directMissing = /^Modelo local ([A-Za-z0-9._:/-]+) não encontrado — no Terminal, rode: ollama pull \1\. Transcrição Whisper e OCR locais seguem ativos\.$/.exec(message);
  if (directMissing) {
    return `Local model ${directMissing[1]} was not found — in Terminal, run: ollama pull ${directMissing[1]}. Local Whisper transcription and OCR remain active.`;
  }
  return message;
}

export function formatAnswerOutcomeUi(outcome, locale) {
  if (normalizeUiLocale(locale) !== 'en' || !outcome) return outcome;
  const metaMap = { 'demorou demais': 'timed out', erro: 'error', cancelado: 'cancelled' };
  return {
    ...outcome,
    meta: outcome.meta ? (metaMap[outcome.meta] ?? outcome.meta) : outcome.meta,
    message: translateAnswerOutcomeMsgEn(outcome.message),
  };
}

export function formatHeaderMoreUi(activeCount, expanded, locale) {
  const en = normalizeUiLocale(locale) === 'en';
  const base = en ? 'Options' : 'Ajustes';
  const arrow = expanded ? '▴' : '▾';
  return activeCount > 0 ? `${base} · ${activeCount} ${arrow}` : `${base} ${arrow}`;
}

export function formatSearchCountUi(counts, locale) {
  if (!counts?.query) return '';
  const en = normalizeUiLocale(locale) === 'en';
  const parts = [];
  if (counts.transcript > 0) parts.push(en ? `${counts.transcript} ${counts.transcript === 1 ? 'turn' : 'turns'}` : `${counts.transcript} ${counts.transcript === 1 ? 'fala' : 'falas'}`);
  if (counts.answer > 0) parts.push(en ? 'Answer' : 'Resposta');
  if (counts.radar > 0) parts.push(en ? `${counts.radar} in Radar` : `${counts.radar} no Radar`);
  if (parts.length === 0) return en ? 'No matches' : 'Nenhum resultado';
  const base = parts.join(' · ');
  if (counts.total > 0 && counts.activeIndex >= 0) return `${counts.activeIndex + 1}/${counts.total} · ${base}`;
  return base;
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
  preview: 'Preview',
  hidePreview: 'Hide',
  answer: 'Answer',
  rebut: 'Rebut',
  copyLine: 'Copy',
  followUp: 'Follow up…',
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
  const map = { Cliente: 'Client', Insight: 'Insight', Objeção: 'Objection', Resumo: 'Summary', Pedido: 'Request', Resposta: 'Answer' };
  return map[tag] ?? tag;
}

export function formatAnswerDoneUi(seconds, ptLabel, locale) {
  if (normalizeUiLocale(locale) !== 'en') return ptLabel;
  const s = Math.max(0, Number(seconds) || 0);
  return `answered in ${s.toFixed(1)} s`;
}

export function formatOwnerUi(owner, locale) {
  if (normalizeUiLocale(locale) !== 'en') return owner;
  const map = { eu: 'me', eles: 'them', 'não definido': 'not set' };
  return map[owner] ?? owner;
}

export function formatContextItemUi(view, locale) {
  if (normalizeUiLocale(locale) !== 'en') {
    return {
      why: view.why,
      ask: 'Perguntar',
      askTitle: 'Põe o assunto no campo de pergunta; não envia sozinho',
      toggleTitle: 'Mostrar ou recolher o trecho',
      confidential: 'confidencial',
    };
  }
  const why = String(view.why ?? '').replace(/^porque ouvi:/i, 'because I heard:');
  return {
    why,
    ask: 'Ask',
    askTitle: 'Places this topic in the question box without sending automatically',
    toggleTitle: 'Show or hide excerpt',
    confidential: 'confidential',
  };
}

export function formatContextMoreUi(total, expanded, ptLabel, locale) {
  if (normalizeUiLocale(locale) !== 'en' || !ptLabel) return ptLabel;
  if (expanded) return 'Show fewer';
  const hidden = Math.max(0, total - 3);
  return hidden > 0 ? `Show ${hidden} more` : '';
}

export function formatSelectionChipUi({ ids = [], text = '', attachmentIds = [] }, ptLabel, locale) {
  if (normalizeUiLocale(locale) !== 'en') return ptLabel;
  const parts = [];
  if (ids.length) parts.push(`${ids.length} ${ids.length === 1 ? 'turn' : 'turns'}`);
  if (attachmentIds.length) parts.push(`${attachmentIds.length} ${attachmentIds.length === 1 ? 'file' : 'files'}`);
  if (!parts.length && text) parts.push('excerpt');
  return parts.join(' + ') || 'selection';
}

export function formatSignalLabelUi(kind, locale) {
  const pt = { objecao: 'Objeção', contradicao: 'Contradição', oportunidade: 'Oportunidade', ponto_cego: 'Ponto cego' };
  const en = { objecao: 'Objection', contradicao: 'Contradiction', oportunidade: 'Opportunity', ponto_cego: 'Blind spot' };
  const map = normalizeUiLocale(locale) === 'en' ? en : pt;
  return map[kind] ?? (normalizeUiLocale(locale) === 'en' ? 'Signal' : 'Sinal');
}

export function formatAsrStalledUi(stalledPt, restarting, locale) {
  if (normalizeUiLocale(locale) !== 'en') {
    return { message: stalledPt, action: restarting ? 'Reiniciando…' : 'Reiniciar transcrição' };
  }
  return {
    message: 'Transcription stopped: new speech is not arriving.',
    action: restarting ? 'Restarting…' : 'Restart transcription',
  };
}

export function formatAgentPreviewBtnUi(view, locale) {
  if (normalizeUiLocale(locale) !== 'en') return view;
  return { ...view, label: view.label.includes('…') ? 'Building preview…' : 'Preview handoff' };
}

export function formatAgentPrimaryUi(view, locale) {
  if (normalizeUiLocale(locale) !== 'en') return view;
  return { ...view, label: view.busy ? 'Opening…' : 'Open in Terminal' };
}

export function formatEngineTagUi(engine, fallbackReason, ptLabel, locale) {
  if (normalizeUiLocale(locale) !== 'en') return ptLabel;
  if (engine === 'deepseek') return 'DeepSeek';
  if (['sensitive_term', 'confidential_source', 'guard_invalid'].includes(fallbackReason)) return 'Local (protected)';
  if (fallbackReason === 'remote_error' || fallbackReason === 'cooldown') return 'Local (fallback)';
  if (fallbackReason === 'vision_local') return 'Local (vision)';
  return 'Local';
}

export function formatAgentButtonTitleUi(view, locale) {
  if (normalizeUiLocale(locale) !== 'en') return view.title;
  if (view.disabled) return 'No agent found in your shell. Configure Claude Code, Codex, or Antigravity.';
  return 'Send a task to Claude Code, Codex, or Antigravity. Shortcut: ⌘⇧A';
}

function formatAgentSectionNotesEn(preview) {
  const out = [];
  const secs = preview.sections;
  if (Array.isArray(secs)) {
    for (const section of secs) {
      if (section.omittedConfidential > 0) out.push(`${section.omittedConfidential} confidential omitted`);
      if (section.dropped > 0) out.push(`${section.dropped} older ${section.dropped === 1 ? 'turn' : 'turns'} trimmed`);
      else if (section.truncated) out.push('truncated to limit');
    }
    if (preview.truncated && !out.includes('truncated to limit')) out.push('truncated to limit');
    return out;
  }
  const map = secs && typeof secs === 'object' ? secs : {};
  if (map.omittedConfidential > 0) out.push(`${map.omittedConfidential} confidential omitted`);
  if (map.transcript?.dropped > 0) out.push(`${map.transcript.dropped} older ${map.transcript.dropped === 1 ? 'turn' : 'turns'} trimmed`);
  if (preview.truncated || Object.values(map).some(s => s && typeof s === 'object' && s.truncated)) out.push('truncated to limit');
  return out;
}

export function formatAgentNotesUi(preview, ptNotes, locale) {
  if (normalizeUiLocale(locale) !== 'en') return ptNotes;
  const bytes = preview.bytes ?? 0;
  const size = bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB total` : `${bytes} B total`;
  const out = [size];
  if (preview.redacted > 0) out.push(`${preview.redacted} ${preview.redacted === 1 ? 'secret line' : 'secret lines'} redacted`);
  return [...out, ...formatAgentSectionNotesEn(preview)];
}

export function formatEgressWarningUi(agentLabel, ptWarning, locale) {
  if (normalizeUiLocale(locale) !== 'en') return ptWarning;
  return `Meeting content leaves this Mac via ${agentLabel}. Review the preview above before opening.`;
}

export function formatAgentPersistenceUi(persistence, locale) {
  const note = persistence?.note ?? '';
  if (!note || normalizeUiLocale(locale) !== 'en') return note;
  const dir = persistence.folder ?? persistence.displayDir ?? '';
  const files = Array.isArray(persistence.files) ? persistence.files.join(', ') : '';
  return `Writes to disk${dir ? ` (${dir})` : ''}${files ? `: ${files}` : ''}. Remains in this folder after the session ends until you delete it.`;
}

const DYNAMIC_ROLE_LABELS = {
  'copy-card': ['copiar', 'copy'],
  ungrounded: ['sem fonte na sua base', 'not in your knowledge base'],
  authority: ['Autoridade: ', 'Authority: '],
  'follow-up': ['Aprofundar…', 'Follow up…'],
  'prev-answer': ['Resposta anterior', 'Previous answer'],
  'prov-base': ['Da sua base', 'From your notes'],
  'prov-ai': ['Análise IA', 'AI analysis'],
  'preview-now': ['da sua base, agora:', EN_SNIPPETS.previewNow],
  retry: ['Tentar de novo', 'Try again'],
};

const DYNAMIC_ROLE_HANDLERS = {
  sources: (d, _loc, en) => (d.sources ? `${en ? 'source' : 'base'}: ${d.sources}` : null),
  consulted: (d, _loc, en) => (d.count ? (en ? `Consulted notes (${d.count})` : `Trechos consultados (${d.count})`) : null),
  'action-tag': (d, locale) => (d.actionPt ? formatActionTagUi(d.actionPt, locale) : null),
  'engine-tag': (d, locale) => (d.engine ? formatEngineTagUi(d.engine, d.fallbackReason || '', d.ptLabel || 'Local', locale) : null),
  'answer-notice': (d, locale) => (d.noticePt ? formatAnswerOutcomeUi({ message: d.noticePt }, locale).message : null),
  'answer-meta-status': (d, locale) => (d.metaPt ? formatAnswerOutcomeUi({ meta: d.metaPt }, locale).meta : null),
  'answer-done': (d, locale, en) => {
    const sec = Number(d.elapsedSec);
    if (!Number.isFinite(sec)) return null;
    const pt = `respondida em ${sec.toFixed(1).replace('.', ',')} s`;
    return en ? formatAnswerDoneUi(sec, pt, locale) : pt;
  },
  'question-head': (d, locale, en) => {
    if (!d.question) return null;
    const tag = d.actionPt ? formatActionTagUi(d.actionPt, locale) : '';
    const autoLabel = en ? EN_SNIPPETS.detected : 'Detectado';
    const askLabel = tag || (en ? EN_SNIPPETS.youAsked : 'Você perguntou');
    return `${d.trigger === 'auto' ? autoLabel : askLabel}: ${d.question}`;
  },
};

function reLocalizeNode(node, locale, en) {
  const role = node.dataset.i18nRole;
  const fixed = DYNAMIC_ROLE_LABELS[role];
  if (fixed) { node.textContent = fixed[en ? 1 : 0]; return; }
  const handler = DYNAMIC_ROLE_HANDLERS[role];
  const next = handler?.(node.dataset, locale, en);
  if (next !== null && next !== undefined) node.textContent = next;
}

/** Re-localiza nós dinâmicos já renderizados (#answer e #briefings) ao alternar PT <-> EN. */
export function reLocalizeDynamicNodes(doc, locale) {
  if (!doc?.querySelectorAll) return;
  const en = normalizeUiLocale(locale) === 'en';
  for (const node of doc.querySelectorAll('[data-i18n-role]')) reLocalizeNode(node, locale, en);
}

export function formatVisualMoreUi(extraCount, expanded, locale) {
  const en = normalizeUiLocale(locale) === 'en';
  if (expanded) return en ? 'Hide earlier ▴' : 'Ocultar anteriores ▴';
  if (en) return `+ ${extraCount} earlier ${extraCount === 1 ? 'diagram' : 'diagrams'} ▾`;
  return `+ ${extraCount} ${extraCount === 1 ? 'diagrama anterior' : 'diagramas anteriores'} ▾`;
}
