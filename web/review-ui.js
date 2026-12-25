// Regras puras da tela Revisão e notificação de resumo pronto (AGE-5667).
// Zero DOM, zero rede, zero disco: 100% testável em Node e importado por web/review-screen.js.

const TEXT_FIELD = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]),textarea,select,[contenteditable]';
const RESTARTABLE_STATES = new Set(['none', 'partial', 'failed']);
const IN_FLIGHT_STATES = new Set(['queued', 'running']);
const READY_STATES = new Set(['ready', 'partial']);

const isEn = (locale) => String(locale ?? '').trim().toLowerCase().startsWith('en');

const COPY_PT = Object.freeze({
  dialogTitle: 'Revisão de reuniões',
  reviewButton: 'Revisão',
  autoLabel: 'Resumo automático',
  autoTitle: 'Gera o resumo local automaticamente quando a reunião termina. Começa desligado.',
  close: 'Fechar',
  downloadMinutes: 'Baixar ata',
  meetingsHeading: 'Reuniões desta abertura',
  emptyMeetings: 'Nenhuma reunião encerrada nesta abertura ainda. Quando você parar uma captura ou abrir a call de exemplo, ela aparece aqui.',
  selectMeeting: 'Escolha uma reunião à esquerda para conferir o resumo.',
  currentBadge: 'Atual',
  tabList: 'Reuniões',
  tabDetail: 'Resumo',
  tabTranscript: 'Transcrição',
  showTranscript: 'Ver transcrição',
  hideTranscript: 'Ocultar transcrição',
  transcriptTitle: 'Transcrição citada',
  transcriptEmpty: 'Sem falas disponíveis para esta reunião.',
  unreadLine: 'não lida',
  generate: 'Gerar resumo',
  resume: 'Continuar resumo',
  retry: 'Tentar de novo',
  cancel: 'Cancelar',
  overviewHeading: 'Síntese',
  decisionsHeading: 'Decisões',
  commitmentsHeading: 'Compromissos',
  questionsHeading: 'Dúvidas em aberto',
  noItemsInSection: 'Nenhum item nesta seção.',
  noItemsSummary: 'Nenhuma decisão, compromisso ou dúvida encontrada nas falas lidas.',
  deletedToggle: 'Itens apagados',
  edit: 'Editar',
  save: 'Salvar',
  wrong: 'Errado',
  unwrong: 'Desfazer errado',
  wrongBadge: 'marcado como errado',
  editedBadge: 'editado',
  remove: 'Apagar',
  restore: 'Restaurar',
  jumpTitle: 'Abrir transcrição nesta fala',
  contextPrefix: 'Fala anterior',
  ownerLabel: 'dono',
  saidByLabel: 'dito por',
  dueLabel: 'prazo',
  speakerMe: 'eu',
  speakerThem: 'eles',
  editTextLabel: 'Texto do item',
  editOwnerLabel: 'Responsável (opcional)',
  editDueLabel: 'Prazo (opcional)',
  editOwnerPlaceholder: 'Nome dito na fala',
  editDuePlaceholder: 'Ex.: sexta-feira',
  attestPrompt: 'Faltou algo importante?',
  attestNone: 'Nada (0)',
  attestOne: '1 item',
  attestTwo: '2+ itens',
  attestedBadge: 'Conferido ✓',
  copyTally: 'Copiar placar',
  tallyCopied: 'Placar copiado (sem texto nem nomes).',
  openReviewAction: 'Abrir Revisão',
  readyTitle: 'Resumo pronto',
  partialTitle: 'Resumo parcial pronto',
  stateReady: 'Pronto',
  statePartial: 'Parcial',
  stateRunning: 'Resumindo…',
  stateQueued: 'Na fila',
  statePausedCall: 'Pausado pela call',
  stateFailed: 'Falhou',
  stateNone: 'Sem resumo',
  reasons: Object.freeze({
    auto_off: 'Resumo automático desligado. Clique em Gerar resumo quando quiser rodar localmente.',
    short: 'Reunião curta para resumo automático. Você ainda pode gerar manualmente.',
    provider: 'O resumo final só roda com o modelo local configurado.',
    memory: 'Memória do Mac sob pressão; o resumo foi pausado para preservar o sistema.',
    model_missing: 'Modelo local não encontrado na pista dedicada.',
    lane_unavailable: 'Pista local de IA indisponível agora. Tente novamente em instantes.',
    call: 'Resumo pausado enquanto há uma chamada ativa. Retoma sozinho ao encerrar.',
    busy: 'Aguardando a resposta interativa do copiloto terminar.',
    cancelled: 'Resumo cancelado antes de concluir.',
    timeout: 'O modelo local demorou além do limite em algum trecho.',
    error: 'Não foi possível concluir o resumo local.',
  }),
});

const COPY_EN = Object.freeze({
  dialogTitle: 'Meeting review',
  reviewButton: 'Review',
  autoLabel: 'Auto-summarize',
  autoTitle: 'Automatically generates a local summary when a meeting ends. Starts off.',
  close: 'Close',
  downloadMinutes: 'Download minutes',
  meetingsHeading: 'Meetings in this session',
  emptyMeetings: 'No finished meetings in this session yet. Once you stop a capture or load the sample call, it appears here.',
  selectMeeting: 'Pick a meeting on the left to review its summary.',
  currentBadge: 'Current',
  tabList: 'Meetings',
  tabDetail: 'Summary',
  tabTranscript: 'Transcript',
  showTranscript: 'Show transcript',
  hideTranscript: 'Hide transcript',
  transcriptTitle: 'Cited transcript',
  transcriptEmpty: 'No transcript turns available for this meeting.',
  unreadLine: 'unread',
  generate: 'Generate summary',
  resume: 'Continue summary',
  retry: 'Try again',
  cancel: 'Cancel',
  overviewHeading: 'Overview',
  decisionsHeading: 'Decisions',
  commitmentsHeading: 'Commitments',
  questionsHeading: 'Open questions',
  noItemsInSection: 'No items in this section.',
  noItemsSummary: 'No decisions, commitments, or open questions found in the turns read.',
  deletedToggle: 'Deleted items',
  edit: 'Edit',
  save: 'Save',
  wrong: 'Wrong',
  unwrong: 'Undo wrong',
  wrongBadge: 'marked wrong',
  editedBadge: 'edited',
  remove: 'Delete',
  restore: 'Restore',
  jumpTitle: 'Open transcript at this turn',
  contextPrefix: 'Previous turn',
  ownerLabel: 'owner',
  saidByLabel: 'said by',
  dueLabel: 'due',
  speakerMe: 'me',
  speakerThem: 'them',
  editTextLabel: 'Item text',
  editOwnerLabel: 'Owner (optional)',
  editDueLabel: 'Due (optional)',
  editOwnerPlaceholder: 'Name stated in turn',
  editDuePlaceholder: 'e.g. Friday',
  attestPrompt: 'Anything important missed?',
  attestNone: 'None (0)',
  attestOne: '1 item',
  attestTwo: '2+ items',
  attestedBadge: 'Reviewed ✓',
  copyTally: 'Copy score',
  tallyCopied: 'Score copied (counts only, no speech or names).',
  openReviewAction: 'Open review',
  readyTitle: 'Summary ready',
  partialTitle: 'Partial summary ready',
  stateReady: 'Ready',
  statePartial: 'Partial',
  stateRunning: 'Summarizing…',
  stateQueued: 'Queued',
  statePausedCall: 'Paused by call',
  stateFailed: 'Failed',
  stateNone: 'No summary',
  reasons: Object.freeze({
    auto_off: 'Auto-summarize is off. Click Generate summary whenever you want to run it locally.',
    short: 'Meeting too short for auto-summarize. You can still generate it manually.',
    provider: 'Post-call summaries run strictly on the local model.',
    memory: 'Mac memory is under pressure; summary paused to keep the system responsive.',
    model_missing: 'Local model is not installed for the dedicated lane.',
    lane_unavailable: 'Dedicated local AI lane is unavailable right now. Try again shortly.',
    call: 'Summary paused while a call is active. It resumes automatically when the call ends.',
    busy: 'Waiting for your interactive copilot answer to finish.',
    cancelled: 'Summary cancelled before completion.',
    timeout: 'The local model timed out on one or more chunks.',
    error: 'Could not complete the local summary.',
  }),
});

export function reviewCopy(locale = 'pt-BR') {
  return isEn(locale) ? COPY_EN : COPY_PT;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Ordena reuniões com a mais recente (ou atual) no topo da lista da Revisão. */
export function orderMeetingsForReview(meetings = []) {
  return [...(Array.isArray(meetings) ? meetings : [])].reverse();
}

/** Atalho ⌘⇧R / Ctrl+Shift+R fora de campos de texto abre a tela de Revisão. */
export function isReviewShortcut(event) {
  if (!event || !(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey || event.repeat) return false;
  if (String(event.key ?? '').toLowerCase() !== 'r') return false;
  return !event.target?.closest?.(TEXT_FIELD);
}

/** Rótulo e destaque discreto do botão Revisão no cabeçalho principal. */
export function formatReviewButton(meetings = [], locale = 'pt-BR') {
  const list = Array.isArray(meetings) ? meetings : [];
  const copy = reviewCopy(locale);
  const count = list.length;
  const hasReadyUnreviewed = list.some((m) => READY_STATES.has(m?.summary?.state) && !m?.summary?.reviewed);
  const hasRunning = list.some((m) => IN_FLIGHT_STATES.has(m?.summary?.state));
  return {
    hidden: count === 0,
    count,
    hasReadyUnreviewed,
    hasRunning,
    label: count > 0 ? `${copy.reviewButton} (${count})` : copy.reviewButton,
  };
}

/** Relógio relativo `+m:ss` ou `+h:mm:ss` ancorado no início da reunião. */
export function formatClockOffset(at, startedAt) {
  if (!Number.isFinite(at) || !Number.isFinite(startedAt)) return '+0:00';
  const total = Math.max(0, Math.floor((at - startedAt) / 1000));
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (v) => String(v).padStart(2, '0');
  return hours > 0 ? `+${hours}:${pad(mins)}:${pad(secs)}` : `+${mins}:${pad(secs)}`;
}

/** Hora legível do início da reunião (`HH:mm`). */
export function formatMeetingTime(ts, locale = 'pt-BR') {
  if (!Number.isFinite(ts) || ts <= 0) return '--:--';
  const d = new Date(ts);
  const pad = (v) => String(v).padStart(2, '0');
  if (isEn(locale)) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const SUMMARY_COUNT_SPECS = [
  ['decisions', 'decisão', 'decisões', 'decision', 'decisions'],
  ['commitments', 'compromisso', 'compromissos', 'commitment', 'commitments'],
  ['questions', 'dúvida', 'dúvidas', 'open question', 'open questions'],
];

/** Contagem compacta usada tanto na linha da lista quanto na notificação sem texto sensível. */
export function formatSummaryCounts(counts = {}, locale = 'pt-BR') {
  const en = isEn(locale);
  const parts = [];
  for (const [key, ptS, ptP, enS, enP] of SUMMARY_COUNT_SPECS) {
    const n = Number(counts?.[key] ?? 0);
    if (n > 0) parts.push(en ? plural(n, enS, enP) : plural(n, ptS, ptP));
  }
  return parts.length > 0 ? parts.join(' · ') : (en ? 'No items extracted' : 'Nenhum item extraído');
}

export function formatSummaryStateBadge(summary = {}, locale = 'pt-BR') {
  const copy = reviewCopy(locale);
  const state = summary?.state ?? 'none';
  if (state === 'ready') return { text: copy.stateReady, tone: 'ready' };
  if (state === 'partial') return { text: copy.statePartial, tone: 'warning' };
  if (state === 'running') {
    const read = Number(summary?.read ?? 0);
    const total = Number(summary?.total ?? 0);
    return { text: total > 0 ? `${copy.stateRunning} ${read}/${total}` : copy.stateRunning, tone: 'busy' };
  }
  if (state === 'queued') {
    return summary?.reason === 'call'
      ? { text: copy.statePausedCall, tone: 'warning' }
      : { text: copy.stateQueued, tone: 'busy' };
  }
  if (state === 'failed') return { text: copy.stateFailed, tone: 'danger' };
  return { text: copy.stateNone, tone: 'muted' };
}

export function formatMeetingRowView(row, locale = 'pt-BR') {
  const copy = reviewCopy(locale);
  const en = isEn(locale);
  const entries = Number(row?.entries ?? 0);
  const summary = row?.summary ?? {};
  const badge = formatSummaryStateBadge(summary, locale);
  return {
    id: row?.id ?? '',
    timeLabel: formatMeetingTime(row?.startedAt, locale),
    entriesLabel: en ? plural(entries, 'turn', 'turns') : plural(entries, 'fala', 'falas'),
    currentLabel: row?.current ? copy.currentBadge : '',
    topics: (row?.topics ?? []).slice(0, 3),
    badge,
    countsText: READY_STATES.has(summary.state) ? formatSummaryCounts(summary.counts, locale) : '',
    reviewed: Boolean(summary.reviewed),
  };
}

function formatGapNote(pruned, lost, en) {
  const gaps = [];
  if (pruned > 0) gaps.push(en ? `${pruned} pruned from memory cap` : `${pruned} saíram do limite de memória`);
  if (lost > 0) gaps.push(en ? `${lost} untranscribed` : `${lost} sem transcrição`);
  return gaps.length ? ` (${gaps.join(', ')})` : '';
}

function formatReadyCoverage(meta, en) {
  if (meta.state === 'ready' && meta.read >= meta.total && meta.pruned === 0 && meta.lost === 0) {
    const text = en
      ? `Read all ${meta.total} turns · Local model${meta.model}`
      : `Leu todas as ${meta.total} falas · Modelo local${meta.model}`;
    return { text, detail: '', warn: false };
  }
  const gapNote = formatGapNote(meta.pruned, meta.lost, en);
  const text = en
    ? `Read ${meta.read} of ${meta.total} turns — items may be missing${gapNote}.`
    : `Leu ${meta.read} de ${meta.total} falas — pode faltar item${gapNote}.`;
  return { text, detail: meta.reasonText, warn: true };
}

function coverageMeta(summary, copy) {
  const s = summary || {};
  const reason = s.reason || '';
  return {
    state: s.state || 'none',
    read: Number(s.read || 0),
    total: Number(s.total || 0),
    pruned: Number(s.pruned || 0),
    lost: Number(s.lost || 0),
    model: s.model ? ` · ${s.model}` : '',
    reason,
    reasonText: reason ? (copy.reasons[reason] || '') : '',
  };
}

/** Aviso explícito de cobertura: se faltar trecho, informa quanto foi lido. */
export function formatCoverageNotice(summary = {}, locale = 'pt-BR') {
  const copy = reviewCopy(locale);
  const en = isEn(locale);
  const meta = coverageMeta(summary, copy);
  if (meta.state === 'running') {
    const text = en
      ? `Reading ${meta.read} of ${meta.total} turns locally${meta.model}…`
      : `Lendo ${meta.read} de ${meta.total} falas localmente${meta.model}…`;
    return { text, detail: meta.reasonText, warn: false };
  }
  if (meta.state === 'queued') {
    const paused = meta.reason === 'call';
    return { text: paused ? copy.statePausedCall : copy.stateQueued, detail: meta.reasonText, warn: paused };
  }
  if (READY_STATES.has(meta.state)) return formatReadyCoverage(meta, en);
  const text = en ? `${meta.total} turns recorded · Not summarized yet.` : `${meta.total} falas registradas · Ainda sem resumo.`;
  return { text, detail: meta.reasonText, warn: meta.state === 'failed' };
}

export function summaryActionState(summary = {}, locale = 'pt-BR') {
  const copy = reviewCopy(locale);
  const state = summary?.state ?? 'none';
  const read = Number(summary?.read ?? 0);
  const canGenerate = RESTARTABLE_STATES.has(state) && summary?.reason !== 'provider';
  const generateLabel = state === 'partial' && read > 0
    ? copy.resume
    : state === 'failed'
      ? copy.retry
      : copy.generate;
  return {
    canGenerate,
    generateLabel,
    canCancel: IN_FLIGHT_STATES.has(state),
    cancelLabel: copy.cancel,
  };
}

export function formatItemAttribution(item, startedAt, ownerFromSpeaker = false, locale = 'pt-BR') {
  const copy = reviewCopy(locale);
  const speaker = item?.source?.speaker === 'me' ? copy.speakerMe : copy.speakerThem;
  const whoLabel = item?.kind === 'commitment' && item?.ownerName
    ? `${copy.ownerLabel}: ${item.ownerName}`
    : item?.kind === 'commitment' && ownerFromSpeaker
      ? `${copy.ownerLabel}: ${speaker}`
      : `${copy.saidByLabel}: ${speaker}`;
  return {
    clock: formatClockOffset(item?.source?.at, startedAt),
    whoLabel,
    dueLabel: item?.due ? `${copy.dueLabel}: ${item.due}` : '',
    editedLabel: item?.edited ? copy.editedBadge : '',
    wrongLabel: item?.wrong ? copy.wrongBadge : '',
    contextSpeaker: item?.context ? (item.context.speaker === 'me' ? copy.speakerMe : copy.speakerThem) : '',
  };
}

/**
 * T6: detecta transições `queued|running -> ready|partial` para notificar sem roubar foco.
 * Nunca dispara em carga inicial ou preset de exemplo; o corpo nativo leva apenas contagens (zero fala bruta).
 */
export function detectReadySummaries(prevStatesMap, meetings = [], locale = 'pt-BR') {
  const copy = reviewCopy(locale);
  const en = isEn(locale);
  const list = Array.isArray(meetings) ? meetings : [];
  const notifications = [];
  const seen = new Set();

  for (const row of list) {
    if (!row?.id) continue;
    seen.add(row.id);
    const nextState = row.summary?.state ?? 'none';
    const prevState = prevStatesMap.get(row.id);
    if (IN_FLIGHT_STATES.has(prevState) && READY_STATES.has(nextState)) {
      const counts = formatSummaryCounts(row.summary?.counts, locale);
      const time = formatMeetingTime(row.startedAt, locale);
      const partial = nextState === 'partial';
      const title = partial ? copy.partialTitle : copy.readyTitle;
      const coverage = partial
        ? (en ? ` (${row.summary?.read ?? 0}/${row.summary?.total ?? 0})` : ` (${row.summary?.read ?? 0}/${row.summary?.total ?? 0})`)
        : '';
      notifications.push({
        id: row.id,
        state: nextState,
        toastText: `${title} (${time}${coverage}) · ${counts}`,
        nativeTitle: `${title} · ${time}`,
        nativeBody: `${counts}${coverage}`,
      });
    }
    prevStatesMap.set(row.id, nextState);
  }
  for (const id of [...prevStatesMap.keys()]) {
    if (!seen.has(id)) prevStatesMap.delete(id);
  }
  return notifications;
}
