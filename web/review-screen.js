// Controlador da tela Revisão (T5) e disparo de notificações sem roubar foco (T6, AGE-5667).
// Sem HTML bruto: toda árvore é montada com createElement / textContent / replaceChildren.
import {
  detectReadySummaries,
  formatClockOffset,
  formatCoverageNotice,
  formatItemAttribution,
  formatMeetingRowView,
  formatReviewButton,
  isReviewShortcut,
  orderMeetingsForReview,
  reviewCopy,
  summaryActionState,
} from './review-ui.js';
import { buildFollowupSection } from './client-ui.js';

const CATEGORY_KEYS = [
  ['decisions', 'decisionsHeading'],
  ['commitments', 'commitmentsHeading'],
  ['questions', 'questionsHeading'],
];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function maybeNotifyBrowser(item) {
  if (typeof Notification !== 'function' || !document.hidden) return;
  if (Notification.permission !== 'granted') return;
  try {
    const notice = new Notification(item.nativeTitle, { body: item.nativeBody, tag: `deixa-summary-${item.id}` });
    notice.onclick = () => {
      window.focus?.();
      window.dispatchEvent(new CustomEvent('deixa:open-review', { detail: { id: item.id } }));
    };
  } catch { /* ambiente sem Notification API */ }
}

function buildMeetingListItem(row, selectedId, locale, onSelect) {
  const view = formatMeetingRowView(row, locale);
  const li = el('li');
  const btn = el('button', `review-meeting-btn${row.id === selectedId ? ' selected' : ''}`);
  btn.type = 'button';
  btn.setAttribute('aria-current', row.id === selectedId ? 'true' : 'false');
  const top = el('span', 'review-meeting-top');
  top.append(el('strong', '', view.timeLabel));
  if (view.currentLabel) top.append(el('span', 'pill', view.currentLabel));
  top.append(el('span', `pill review-tone-${view.badge.tone}`, view.badge.text));
  const subText = view.countsText ? `${view.entriesLabel} · ${view.countsText}` : view.entriesLabel;
  const sub = el('span', 'review-meeting-meta', subText);
  btn.append(top, sub);
  if (view.topics.length) btn.append(el('span', 'review-meeting-topics', view.topics.join(' · ')));
  btn.addEventListener('click', () => onSelect(row.id));
  li.append(btn);
  return li;
}

function buildOverviewSection(detail, c, onToggleWrong) {
  const sentences = detail.summary?.overview ?? [];
  if (!sentences.length) return null;
  const sec = el('section', 'review-section');
  sec.append(el('h3', '', c.overviewHeading));
  const list = el('div', 'review-overview-list');
  for (const sentence of sentences) {
    const row = el('div', `review-overview-row${sentence.wrong ? ' is-wrong' : ''}`);
    const txt = el('p', 'review-overview-text', sentence.text);
    const wrongBtn = el('button', 'ghost', sentence.wrong ? c.unwrong : c.wrong);
    wrongBtn.type = 'button';
    wrongBtn.setAttribute('aria-pressed', String(Boolean(sentence.wrong)));
    wrongBtn.addEventListener('click', () => onToggleWrong(detail.id, sentence));
    row.append(txt, wrongBtn);
    list.append(row);
  }
  sec.append(list);
  return sec;
}

function buildEditForm(detail, item, c, callbacks) {
  const form = el('form', 'review-edit-form');
  const textLabel = el('label', 'review-edit-label', c.editTextLabel);
  const textarea = el('textarea', 'review-edit-input');
  textarea.rows = 3;
  textarea.maxLength = 600;
  textarea.required = true;
  textarea.value = item.text ?? '';
  textLabel.append(textarea);
  form.append(textLabel);

  let ownerInput = null;
  let dueInput = null;
  if (item.kind === 'commitment') {
    const extraRow = el('div', 'review-edit-row');
    const ownerLabel = el('label', 'review-edit-label', c.editOwnerLabel);
    ownerInput = el('input', 'review-edit-input');
    ownerInput.type = 'text';
    ownerInput.maxLength = 60;
    ownerInput.placeholder = c.editOwnerPlaceholder;
    ownerInput.value = item.ownerName ?? '';
    ownerLabel.append(ownerInput);

    const dueLabel = el('label', 'review-edit-label', c.editDueLabel);
    dueInput = el('input', 'review-edit-input');
    dueInput.type = 'text';
    dueInput.maxLength = 80;
    dueInput.placeholder = c.editDuePlaceholder;
    dueInput.value = item.due ?? '';
    dueLabel.append(dueInput);
    extraRow.append(ownerLabel, dueLabel);
    form.append(extraRow);
  }

  const actions = el('div', 'review-item-actions');
  const saveBtn = el('button', 'primary', c.save);
  saveBtn.type = 'submit';
  const cancelBtn = el('button', 'ghost', c.cancel);
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', () => callbacks.onCancel(item.id));
  actions.append(saveBtn, cancelBtn);
  form.append(actions);

  form.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      callbacks.onCancel(item.id);
    }
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = textarea.value.trim();
    if (!text) return;
    const payload = { itemId: item.id, action: 'edit', text };
    if (ownerInput) payload.ownerName = ownerInput.value.trim();
    if (dueInput) payload.due = dueInput.value.trim();
    callbacks.onSubmit(detail.id, payload);
  });
  queueMicrotask(() => textarea.focus());
  return form;
}

export function initReviewScreen(deps) {
  const { post, bridge, downloads, applyMark, exportMark, getState, getLocale, notify, copyText } = deps;
  const dialog = document.getElementById('review-dialog');
  const openBtn = document.getElementById('review-open');
  const bannerOpenBtn = document.getElementById('review-banner-open');
  const closeBtn = document.getElementById('review-close');
  const titleEl = document.getElementById('review-dialog-title');
  const autoToggle = document.getElementById('review-auto-toggle');
  const autoText = document.getElementById('review-auto-text');
  const exportLink = document.getElementById('review-export-ata');
  const mobileTabs = document.getElementById('review-mobile-tabs');
  const layoutEl = document.getElementById('review-layout');
  const listEl = document.getElementById('review-meetings');
  const detailEl = document.getElementById('review-detail');
  const transcriptPane = document.getElementById('review-transcript-pane');
  const transcriptTitle = document.getElementById('review-transcript-title');
  const transcriptClose = document.getElementById('review-transcript-close');
  const transcriptList = document.getElementById('review-transcript-list');

  if (!dialog) {
    return { open: () => {}, close: () => {}, onStatus: () => {}, onLocaleChange: () => {} };
  }

  let opener = null;
  let selectedId = null;
  let activeDetail = null;
  let activeLines = null;
  let activeLinesKey = '';
  let citedLineId = null;
  let transcriptVisible = false;
  let editingItemId = null;
  let mobilePane = 'detail';
  let lastDetailSig = '';
  let detailSeq = 0;
  let linesSeq = 0;
  const prevSummaryStates = new Map();

  const locale = () => getLocale();
  const copy = () => reviewCopy(locale());
  const meetings = () => orderMeetingsForReview(getState()?.meetings ?? []);

  async function getJson(path) {
    const response = await fetch(path, { cache: 'no-store' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.error || `HTTP ${response.status}`), { code: data.code });
    return data;
  }

  function setMobilePane(pane) {
    mobilePane = pane;
    if (layoutEl) layoutEl.dataset.reviewPane = pane;
    for (const btn of mobileTabs?.querySelectorAll('[data-review-tab]') ?? []) {
      btn.setAttribute('aria-pressed', String(btn.dataset.reviewTab === pane));
    }
  }

  function syncChrome() {
    const c = copy();
    const list = meetings();
    const btnView = formatReviewButton(list, locale());
    if (openBtn) {
      openBtn.hidden = btnView.hidden;
      openBtn.textContent = btnView.label;
      openBtn.classList.toggle('has-ready', btnView.hasReadyUnreviewed);
      openBtn.classList.toggle('is-busy', btnView.hasRunning);
    }
    if (titleEl) titleEl.textContent = c.dialogTitle;
    if (autoText) autoText.textContent = c.autoLabel;
    if (autoToggle) {
      autoToggle.checked = Boolean(getState()?.summaryAuto);
      autoToggle.closest?.('label')?.setAttribute?.('title', c.autoTitle);
    }
    if (closeBtn) {
      closeBtn.textContent = c.close;
      closeBtn.setAttribute('aria-label', c.close);
    }
    if (exportLink) exportLink.textContent = c.downloadMinutes;
    if (transcriptTitle) transcriptTitle.textContent = c.transcriptTitle;
    if (transcriptClose) {
      transcriptClose.textContent = c.close;
      transcriptClose.setAttribute('aria-label', c.hideTranscript);
    }
    const tabLabels = { list: `${c.tabList} (${list.length})`, detail: c.tabDetail, transcript: c.tabTranscript };
    for (const btn of mobileTabs?.querySelectorAll('[data-review-tab]') ?? []) {
      const key = btn.dataset.reviewTab;
      if (tabLabels[key]) btn.textContent = tabLabels[key];
      if (key === 'transcript') btn.disabled = !selectedId;
    }
    syncExportLink();
  }

  function syncExportLink() {
    if (!exportLink) return;
    const row = meetings().find((m) => m.id === selectedId);
    if (!row) {
      exportLink.setAttribute('aria-disabled', 'true');
      exportLink.removeAttribute('href');
      return;
    }
    exportLink.removeAttribute('aria-disabled');
    exportLink.href = row.current ? '/api/ata-completa' : `/api/ata/${encodeURIComponent(row.id)}`;
  }

  function renderMeetingList() {
    if (!listEl) return;
    const c = copy();
    const list = meetings();
    if (list.length === 0) {
      listEl.replaceChildren(el('p', 'placeholder review-empty', c.emptyMeetings));
      return;
    }
    const heading = el('h3', 'review-pane-title', c.meetingsHeading);
    const ul = el('ul', 'review-meeting-list');
    const onSelect = (id) => { void selectMeeting(id, { switchToDetail: true }); };
    for (const row of list) ul.append(buildMeetingListItem(row, selectedId, locale(), onSelect));
    listEl.replaceChildren(heading, ul);
  }

  const mutateItem = async (meetingId, payload) => {
    try {
      await post('/api/meetings/item', { id: meetingId, ...payload });
      editingItemId = null;
      await refreshDetail(meetingId);
    } catch (error) {
      notify({ level: 'error', message: error.message });
    }
  };

  function renderOverviewSection(detail, c) {
    return buildOverviewSection(detail, c, (meetingId, sentence) => {
      void mutateItem(meetingId, { itemId: sentence.id, action: sentence.wrong ? 'unwrong' : 'wrong' });
    });
  }

  function renderEditForm(detail, item, c) {
    return buildEditForm(detail, item, c, {
      onCancel: (id) => cancelEdit(id),
      onSubmit: (meetingId, payload) => { void mutateItem(meetingId, payload); },
    });
  }

  function cancelEdit(itemId = editingItemId) {
    editingItemId = null;
    renderDetail();
    if (itemId) {
      const sel = `[data-item-id="${CSS.escape(itemId)}"] .review-edit-trigger`;
      detailEl?.querySelector(sel)?.focus();
    }
  }

  function renderItemCard(detail, item, c, { deleted = false } = {}) {
    const attr = formatItemAttribution(item, detail.startedAt, detail.summary?.ownerFromSpeaker, locale());
    const card = el('article', `review-item${item.wrong ? ' is-wrong' : ''}${deleted ? ' is-deleted' : ''}`);
    card.dataset.itemId = item.id;
    const head = el('div', 'review-item-head');
    const clockBtn = el('button', 'ghost review-clock-btn', attr.clock);
    clockBtn.type = 'button';
    clockBtn.title = c.jumpTitle;
    clockBtn.addEventListener('click', () => { void openTranscriptAt(detail.id, item.source?.id); });
    head.append(clockBtn, el('span', 'review-meta-chip', attr.whoLabel));
    if (attr.dueLabel) head.append(el('span', 'review-meta-chip review-due-chip', attr.dueLabel));
    if (attr.editedLabel) head.append(el('span', 'review-meta-chip', attr.editedLabel));
    if (attr.wrongLabel) head.append(el('span', 'pill review-tone-warning', attr.wrongLabel));
    card.append(head);

    if (editingItemId === item.id && !deleted) {
      card.append(renderEditForm(detail, item, c));
      return card;
    }

    card.append(el('p', 'review-item-text', item.text));
    if (item.context?.text) {
      card.append(el('p', 'review-item-context', `${c.contextPrefix} (${attr.contextSpeaker}): ${item.context.text}`));
    }

    const actions = el('div', 'review-item-actions');
    if (deleted) {
      const restoreBtn = el('button', 'ghost', c.restore);
      restoreBtn.type = 'button';
      restoreBtn.addEventListener('click', () => { void mutateItem(detail.id, { itemId: item.id, action: 'restore' }); });
      actions.append(restoreBtn);
    } else {
      const editBtn = el('button', 'ghost review-edit-trigger', c.edit);
      editBtn.type = 'button';
      editBtn.addEventListener('click', () => { editingItemId = item.id; renderDetail(); });
      const wrongBtn = el('button', 'ghost', item.wrong ? c.unwrong : c.wrong);
      wrongBtn.type = 'button';
      wrongBtn.setAttribute('aria-pressed', String(Boolean(item.wrong)));
      wrongBtn.addEventListener('click', () => {
        void mutateItem(detail.id, { itemId: item.id, action: item.wrong ? 'unwrong' : 'wrong' });
      });
      const delBtn = el('button', 'ghost', c.remove);
      delBtn.type = 'button';
      delBtn.addEventListener('click', () => { void mutateItem(detail.id, { itemId: item.id, action: 'delete' }); });
      actions.append(editBtn, wrongBtn, delBtn);
    }
    card.append(actions);
    return card;
  }

  function renderCategorySection(detail, listKey, headingKey, c) {
    const all = detail.summary?.[listKey] ?? [];
    const active = all.filter((item) => !item.deleted);
    const deleted = all.filter((item) => item.deleted);
    if (!active.length && !deleted.length) return null;
    const sec = el('section', 'review-section');
    sec.append(el('h3', '', `${c[headingKey]} (${active.length})`));
    const itemsBox = el('div', 'review-items-list');
    for (const item of active) itemsBox.append(renderItemCard(detail, item, c));
    sec.append(itemsBox);
    if (deleted.length) {
      const details = el('details', 'review-deleted');
      details.append(el('summary', '', `${c.deletedToggle} (${deleted.length})`));
      const delBox = el('div', 'review-items-list');
      for (const item of deleted) delBox.append(renderItemCard(detail, item, c, { deleted: true }));
      details.append(delBox);
      sec.append(details);
    }
    return sec;
  }

  function renderAttestBar(detail, c) {
    const summary = detail.summary ?? {};
    if (!['ready', 'partial'].includes(summary.state)) return null;
    const box = el('section', 'review-attest');
    const head = el('div', 'review-attest-head');
    head.append(el('span', 'review-attest-prompt', c.attestPrompt));
    if (summary.reviewed) head.append(el('span', 'pill review-tone-ready', c.attestedBadge));
    box.append(head);

    const actions = el('div', 'review-item-actions');
    const choices = [[0, c.attestNone], [1, c.attestOne], [2, c.attestTwo]];
    for (const [missed, label] of choices) {
      const btn = el('button', 'ghost', label);
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(summary.reviewed && summary.tally?.missed === missed));
      btn.addEventListener('click', async () => {
        try {
          await post('/api/meetings/reviewed', { id: detail.id, missed });
          await refreshDetail(detail.id);
        } catch (error) {
          notify({ level: 'error', message: error.message });
        }
      });
      actions.append(btn);
    }
    if (summary.tally) {
      const copyBtn = el('button', 'ghost', c.copyTally);
      copyBtn.type = 'button';
      copyBtn.addEventListener('click', async () => {
        try {
          await copyText(JSON.stringify(summary.tally), { bridge, clipboard: navigator.clipboard });
          notify({ level: 'info', message: c.tallyCopied });
        } catch (error) {
          notify({ level: 'error', message: error.message || String(error) });
        }
      });
      actions.append(copyBtn);
    }
    box.append(actions);
    return box;
  }

  function makeSummaryActionButton(className, label, path, meetingId) {
    const btn = el('button', className, label);
    btn.type = 'button';
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        await post(path, { id: meetingId });
        await refreshDetail(meetingId);
      } catch (error) {
        notify({ level: 'error', message: error.message });
        btn.disabled = false;
      }
    });
    return btn;
  }

  function renderCoverageBar(detail, summary, c) {
    const coverage = formatCoverageNotice(summary, locale());
    const actionState = summaryActionState(summary, locale());
    const bar = el('div', `review-coverage${coverage.warn ? ' is-warn' : ''}`);
    const covText = el('div', 'review-coverage-text');
    covText.append(el('strong', '', coverage.text));
    if (coverage.detail) covText.append(el('span', '', coverage.detail));
    const barActions = el('div', 'review-coverage-actions');
    if (actionState.canGenerate) {
      barActions.append(makeSummaryActionButton('primary', actionState.generateLabel, '/api/meetings/summarize', detail.id));
    }
    if (actionState.canCancel) {
      barActions.append(makeSummaryActionButton('ghost', actionState.cancelLabel, '/api/meetings/summary/cancel', detail.id));
    }
    const trBtn = el('button', 'ghost review-transcript-trigger', transcriptVisible ? c.hideTranscript : c.showTranscript);
    trBtn.type = 'button';
    trBtn.setAttribute('aria-pressed', String(transcriptVisible));
    trBtn.addEventListener('click', () => {
      if (transcriptVisible) hideTranscript({ restoreFocus: true });
      else void openTranscriptAt(detail.id, null);
    });
    barActions.append(trBtn);
    bar.append(covText, barActions);
    return bar;
  }

  function renderDetail() {
    if (!detailEl) return;
    const c = copy();
    if (!activeDetail) {
      detailEl.replaceChildren(el('p', 'placeholder review-empty', c.selectMeeting));
      return;
    }
    const detail = activeDetail;
    const summary = detail.summary ?? {};
    const nodes = [renderCoverageBar(detail, summary, c)];

    const overviewNode = renderOverviewSection(detail, c);
    if (overviewNode) nodes.push(overviewNode);

    let hasAnyCategory = false;
    for (const [listKey, headingKey] of CATEGORY_KEYS) {
      const sec = renderCategorySection(detail, listKey, headingKey, c);
      if (sec) { hasAnyCategory = true; nodes.push(sec); }
    }
    if (!hasAnyCategory && ['ready', 'partial'].includes(summary.state)) {
      nodes.push(el('p', 'placeholder review-empty', c.noItemsSummary));
    }

    nodes.push(buildFollowupSection({ meetingId: detail.id, locale: locale(), post, copyText, bridge, notify }));

    const attestNode = renderAttestBar(detail, c);
    if (attestNode) nodes.push(attestNode);

    detailEl.replaceChildren(...nodes);
  }

  function hideTranscript({ restoreFocus = false } = {}) {
    linesSeq += 1;
    transcriptVisible = false;
    citedLineId = null;
    if (transcriptPane) transcriptPane.hidden = true;
    layoutEl?.classList.remove('has-transcript');
    if (mobilePane === 'transcript') setMobilePane('detail');
    renderDetail();
    if (restoreFocus) (detailEl?.querySelector('.review-transcript-trigger') ?? closeBtn)?.focus();
  }

  function renderTranscriptPane() {
    if (!transcriptList || !transcriptPane) return;
    const c = copy();
    transcriptPane.hidden = !transcriptVisible;
    layoutEl?.classList.toggle('has-transcript', transcriptVisible);
    if (!transcriptVisible) return;
    const lines = activeLines?.lines ?? [];
    if (!lines.length) {
      transcriptList.replaceChildren(el('p', 'placeholder review-empty', c.transcriptEmpty));
      return;
    }
    let citedNode = null;
    const items = lines.map((line) => {
      const isCited = Boolean(citedLineId && line.id === citedLineId);
      const row = el('div', `review-line ${line.speaker}${isCited ? ' is-cited' : ''}${line.read === false ? ' is-unread' : ''}`);
      row.dataset.lineId = line.id;
      const meta = el('div', 'review-line-meta');
      meta.append(
        el('span', `review-line-who ${line.speaker}`, line.speaker === 'me' ? c.speakerMe : c.speakerThem),
        el('span', 'review-line-clock', formatClockOffset(line.at, activeLines.startedAt)),
      );
      if (line.read === false) meta.append(el('span', 'review-line-unread', c.unreadLine));
      row.append(meta, el('p', 'review-line-text', line.text));
      if (isCited) citedNode = row;
      return row;
    });
    transcriptList.replaceChildren(...items);
    if (citedNode) {
      citedNode.scrollIntoView?.({ block: 'center', behavior: 'auto' });
    }
  }

  async function ensureLines(meetingId, readCount) {
    const cacheKey = `${meetingId}:${readCount}`;
    if (activeLinesKey === cacheKey && activeLines) return true;
    const seq = ++linesSeq;
    try {
      const data = await getJson(`/api/meetings/${encodeURIComponent(meetingId)}/lines`);
      if (seq !== linesSeq || selectedId !== meetingId || !transcriptVisible) return false;
      activeLines = data;
      activeLinesKey = cacheKey;
      return true;
    } catch (error) {
      if (seq === linesSeq && selectedId === meetingId) {
        transcriptVisible = false;
        citedLineId = null;
        if (transcriptPane) transcriptPane.hidden = true;
        layoutEl?.classList.remove('has-transcript');
        if (mobilePane === 'transcript') setMobilePane('detail');
        renderDetail();
        notify({ level: 'error', message: error.message });
      }
      return false;
    }
  }

  async function openTranscriptAt(meetingId, lineId) {
    transcriptVisible = true;
    citedLineId = lineId ?? null;
    setMobilePane('transcript');
    const readCount = activeDetail?.summary?.read ?? 0;
    const ok = await ensureLines(meetingId, readCount);
    if (!ok) return;
    renderDetail();
    renderTranscriptPane();
  }

  async function refreshDetail(meetingId) {
    const seq = ++detailSeq;
    const keepScroll = detailEl?.scrollTop ?? 0;
    try {
      const detail = await getJson(`/api/meetings/${encodeURIComponent(meetingId)}`);
      if (seq !== detailSeq || selectedId !== meetingId) return;
      activeDetail = detail;
      lastDetailSig = JSON.stringify([detail.id, detail.summary?.state, detail.summary?.read, detail.summary?.revision, detail.summary?.reviewed]);
      renderMeetingList();
      if (!editingItemId) {
        renderDetail();
        if (detailEl) detailEl.scrollTop = keepScroll;
      }
      if (transcriptVisible) {
        const nextRead = detail.summary?.read ?? 0;
        if (activeLinesKey !== `${detail.id}:${nextRead}`) {
          void ensureLines(detail.id, nextRead).then((ok) => { if (ok) renderTranscriptPane(); });
        } else {
          renderTranscriptPane();
        }
      }
      syncExportLink();
    } catch (error) {
      if (seq === detailSeq && selectedId === meetingId) {
        notify({ level: 'error', message: error.message });
      }
    }
  }

  async function selectMeeting(meetingId, { switchToDetail = false } = {}) {
    selectedId = meetingId;
    editingItemId = null;
    activeDetail = null;
    lastDetailSig = '';
    activeLines = null;
    activeLinesKey = '';
    citedLineId = null;
    detailSeq += 1;
    linesSeq += 1;
    if (detailEl) detailEl.scrollTop = 0;
    if (switchToDetail) {
      transcriptVisible = false;
      if (transcriptPane) transcriptPane.hidden = true;
      layoutEl?.classList.remove('has-transcript');
      setMobilePane('detail');
    }
    syncChrome();
    renderMeetingList();
    renderDetail();
    syncExportLink();
    await refreshDetail(meetingId);
  }

  async function open(preferredId = null, trigger = null) {
    const list = meetings();
    if (!dialog.open) {
      opener = trigger instanceof HTMLElement && trigger !== document.body ? trigger : document.activeElement;
    }
    const target = (preferredId && list.some((m) => m.id === preferredId)) ? preferredId : list[0]?.id ?? null;
    selectedId = target;
    editingItemId = null;
    transcriptVisible = false;
    citedLineId = null;
    if (transcriptPane) transcriptPane.hidden = true;
    layoutEl?.classList.remove('has-transcript');
    setMobilePane(target ? 'detail' : 'list');
    syncChrome();
    renderMeetingList();
    if (!dialog.open) {
      dialog.showModal();
      closeBtn?.focus();
    }
    if (target) await selectMeeting(target);
    else {
      activeDetail = null;
      renderDetail();
    }
  }

  function close() {
    if (dialog.open) dialog.close();
  }

  function emitReadyNotices(list) {
    const readyNotices = detectReadySummaries(prevSummaryStates, list, locale());
    const c = copy();
    for (const item of readyNotices) {
      notify({
        level: 'info',
        message: item.toastText,
        action: { label: c.openReviewAction, run: () => { void open(item.id); } },
      });
      if (!bridge.send('notifySummary', { id: item.id, title: item.nativeTitle, body: item.nativeBody })) {
        maybeNotifyBrowser(item);
      }
    }
  }

  function detailSigOf(row) {
    if (!row) return '';
    const s = row.summary || {};
    return JSON.stringify([row.id, s.state, s.read, s.revision, s.reviewed]);
  }

  function onStatus(state) {
    emitReadyNotices(state?.meetings ?? []);
    syncChrome();
    if (!dialog.open) return;
    const ordered = meetings();
    if (selectedId && !ordered.some((m) => m.id === selectedId)) {
      selectedId = ordered[0]?.id ?? null;
      activeDetail = null;
      editingItemId = null;
      hideTranscript();
    }
    renderMeetingList();
    if (!selectedId) { renderDetail(); return; }
    if (editingItemId) return;
    const nextSig = detailSigOf(ordered.find((m) => m.id === selectedId));
    if (nextSig && nextSig !== lastDetailSig) void refreshDetail(selectedId);
  }

  function onLocaleChange() {
    syncChrome();
    if (!dialog.open) return;
    renderMeetingList();
    renderDetail();
    if (transcriptVisible) renderTranscriptPane();
  }

  openBtn?.addEventListener('click', () => { void open(null, openBtn); });
  bannerOpenBtn?.addEventListener('click', () => { void open(getState()?.sessionId ?? null, bannerOpenBtn); });
  closeBtn?.addEventListener('click', () => close());
  transcriptClose?.addEventListener('click', () => hideTranscript({ restoreFocus: true }));

  for (const btn of mobileTabs?.querySelectorAll('[data-review-tab]') ?? []) {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.reviewTab;
      if (tab === 'transcript') {
        if (!selectedId) return;
        if (!transcriptVisible) void openTranscriptAt(selectedId, citedLineId);
        else setMobilePane('transcript');
        return;
      }
      setMobilePane(tab);
    });
  }

  autoToggle?.addEventListener('change', async () => {
    const enabled = autoToggle.checked;
    autoToggle.disabled = true;
    try {
      await post('/api/summary/auto', { enabled });
    } catch (error) {
      autoToggle.checked = !enabled;
      notify({ level: 'error', message: error.message });
    } finally {
      autoToggle.disabled = false;
    }
  });

  exportLink?.addEventListener('click', (event) => {
    const row = meetings().find((m) => m.id === selectedId);
    if (!row) { event.preventDefault(); return; }
    if (row.current) {
      const state = getState();
      if (bridge.available && state) {
        exportLink.href = downloads.current(exportMark(state));
        setTimeout(() => { syncExportLink(); });
      } else if (state) {
        applyMark(exportMark(state));
      }
    } else if (bridge.available) {
      downloads.archived(row.id, row.segments);
    } else {
      applyMark({ sessionId: row.id, segments: row.segments });
    }
  });

  dialog.addEventListener('cancel', (event) => {
    if (editingItemId) {
      event.preventDefault();
      cancelEdit(editingItemId);
    }
  });

  dialog.addEventListener('close', () => {
    editingItemId = null;
    const target = opener;
    opener = null;
    if (target?.isConnected && !target.hidden && getComputedStyle(target).display !== 'none') target.focus();
    else if (openBtn && !openBtn.hidden) openBtn.focus();
    else document.getElementById('toggle')?.focus();
  });

  document.addEventListener('keydown', (event) => {
    if (document.querySelector('dialog[open]')) return;
    if (!isReviewShortcut(event)) return;
    event.preventDefault();
    void open(null, document.activeElement);
  });

  window.addEventListener('deixa:open-review', (event) => {
    void open(event.detail?.id ?? null);
  });

  syncChrome();
  return { open, close, onStatus, onLocaleChange };
}
