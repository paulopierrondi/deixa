/** Reunioes anteriores desta abertura do app: so em memoria, nunca em disco. */
export const ARCHIVE_LIMIT = 50;

/** A ata traz so o resumo; aqui entram as falas inteiras, porque a tela ja foi limpa. */
export function transcriptSection(transcript, locale = 'pt-BR') {
  const en = locale === 'en';
  const lines = transcript.map(({ speaker, text, at }) => {
    const time = new Date(at).toLocaleTimeString(en ? 'en-US' : 'pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const who = speaker === 'me' ? (en ? 'Me' : 'Eu') : (en ? 'Them' : 'Eles');
    return `**${time} · ${who}:** ${text.replace(/\s+/g, ' ')}`;
  });
  return `## ${en ? 'Transcript' : 'Transcrição'}\n\n${lines.join('\n\n')}\n`;
}

export class MeetingArchive {
  constructor(limit = ARCHIVE_LIMIT) {
    this.limit = limit;
    this.items = [];
  }

  add({ id, segments, transcript, markdown, filename, locale }) {
    const item = { id, segments, markdown: `${markdown.trimEnd()}\n\n${transcriptSection(transcript, locale)}`, filename, entries: transcript.length, startedAt: transcript[0].at, endedAt: transcript.at(-1).at };
    this.items = [...this.items.filter((other) => other.id !== id), item].slice(-this.limit);
  }

  remove(id) { this.items = this.items.filter((item) => item.id !== id); }
  get(id) { return this.items.find((item) => item.id === id) ?? null; }
  list() { return this.items.map(({ id, segments, entries, startedAt, endedAt }) => ({ id, segments, entries, startedAt, endedAt })); }
  clear() { this.items = []; }
}
