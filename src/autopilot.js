/**
 * Captura automatica: decide quando uma chamada comecou e terminou olhando so
 * quais aplicativos usam microfone e som de saida. Nenhum audio passa por aqui.
 *
 * Chamada = o MESMO app com microfone e saida ativos. So microfone e gravador ou
 * ditado (o Plaud fica assim o dia todo); so saida e video ou musica.
 */

// Apps de reuniao que podem soltar o microfone no mudo ou entrar so como ouvinte.
const DEDICATED = [
  ['com.microsoft.teams', 'Teams'],
  ['us.zoom.', 'Zoom'],
  ['com.cisco.webex', 'Webex'],
  ['cisco-systems.spark', 'Webex'],
  ['com.webex.', 'Webex'],
];
const NAMED = [
  ...DEDICATED,
  ['net.whatsapp.', 'WhatsApp'],
  ['com.apple.facetime', 'FaceTime'],
  ['com.tinyspeck.slackmacgap', 'Slack'],
  ['com.hnc.discord', 'Discord'],
  ['ru.keepcoder.telegram', 'Telegram'],
  ['org.telegram.', 'Telegram'],
  ['org.whispersystems.signal', 'Signal'],
  ['com.google.chrome', 'Chrome'],
  ['com.apple.safari', 'Safari'],
  ['com.microsoft.edgemac', 'Edge'],
  ['org.mozilla.firefox', 'Firefox'],
  ['company.thebrowser.', 'Arc'],
  ['com.brave.browser', 'Brave'],
];
// Usam microfone e som sem ser reuniao: a propria Deixa, gravadores, assistentes e servicos do macOS.
const IGNORED = ['com.pierrondi.meetly', 'com.paulo.meetly', 'ai.plaud.', 'com.openai.', 'com.anthropic.', 'com.apple.siri',
  'com.apple.corespeech', 'com.apple.assistant', 'com.apple.speech', 'com.apple.voicememos', 'com.apple.quicktimeplayer',
  'com.apple.garageband', 'com.apple.logic', 'com.apple.replayd', 'com.apple.coreaudio', 'com.apple.audio.',
  'com.apple.coresimulator', 'com.obsproject.'];

// O FaceTime divide a chamada entre o app e um servico do macOS: os dois contam como um so.
const ALIASES = new Map([['com.apple.avconferenced', 'com.apple.facetime']]);

// Processo do Teams que so toca avisos (toque de chamada, entrada e saida). A chamada corre em outro processo.
const CHIMES = new Set(['com.microsoft.teams2.helper']);

const matches = (id, list) => list.find(([prefix]) => id.startsWith(prefix));
const isDedicated = (id) => Boolean(matches(id, DEDICATED));
export const meetingAppName = (id) => matches(id, NAMED)?.[1] ?? '';

/** Um app de reuniao usa varios processos: todos valem como um so, senao a mesma chamada vira varias. */
function appOf(process) {
  const name = matches(process, DEDICATED)?.[1];
  return name ? DEDICATED.find(([, label]) => label === name)[0] : ALIASES.get(process) ?? process;
}

/** Valida a leitura do detector. Null = nao da para confiar nela. */
export function readActivity(value) {
  if (!Array.isArray(value)) return null;
  const valid = value.every((item) => item && typeof item.id === 'string' && typeof item.input === 'boolean' && typeof item.output === 'boolean');
  if (!valid) return null;
  const apps = new Map();
  for (const item of value) {
    const lower = item.id.toLowerCase();
    if (IGNORED.some((prefix) => lower.startsWith(prefix))) continue;
    const id = appOf(lower);
    const known = apps.get(id) ?? { input: false, output: false, chime: false };
    const chime = CHIMES.has(lower);
    apps.set(id, { input: known.input || item.input, output: known.output || (item.output && !chime), chime: known.chime || (item.output && chime) });
  }
  // Aviso sonoro sozinho nao e chamada; com o microfone aberto, conta como som do app.
  return [...apps].map(([id, { input, output, chime }]) => ({ id, input, output: output || (chime && input) }));
}

export const PILOT_DEFAULTS = {
  confirmMs: 2000, // app desconhecido precisa sustentar o sinal; app de reuniao dispara na 1a leitura
  listenMs: 12000, // Teams/Zoom/Webex so com saida: ouvinte sem microfone (toque de aviso e mais curto)
  endGraceMs: 20000, // microfone e som parados: troca de fone e queda rapida nao encerram
  mutedGraceMs: 180000, // microfone solto e som ativo num navegador: pode ser mudo, pode ser musica
  blindMs: 300000, // detector sem resposta: depois disso nao grava as cegas
  adoptMs: 60000, // Iniciar clicado logo antes da deteccao e a mesma chamada
  blindAdoptMs: 10000, // uma leitura perdida nao e detector fora do ar
  dismissMs: 5000, // app ja ativo quando o usuario parou: vale para a chamada que ele acabou de recusar
  stableMs: 30000, // captura que durou menos que isto conta como falha repetida
  retryMs: [5000, 10000, 20000, 60000],
};

export class Autopilot {
  constructor(options = {}) {
    this.limits = { ...PILOT_DEFAULTS, ...options };
    this.enabled = false;
    this.clear();
  }

  clear() {
    this.call = null;
    this.owned = false;
    this.dismissed = false;
    this.seen = new Map();
    this.blindSince = null;
    this.failures = 0;
    this.retryAt = 0;
    this.startedAt = null;
    this.manualAt = null;
    this.dismissedAt = null;
  }

  enable() {
    this.enabled = true;
    this.dismissedAt = null;
  }

  disable() {
    const action = this.owned ? 'stop' : null;
    this.enabled = false;
    this.clear();
    return action;
  }

  /** Parou na mao: vale ate esta chamada acabar; a proxima liga sozinha. */
  dismiss(now) {
    this.owned = false;
    this.manualAt = null;
    this.dismissed = Boolean(this.call);
    this.dismissedAt = now;
  }

  /** Iniciou na mao: dentro de uma chamada o automatico assume o fim dela; fora, quem para e o usuario. */
  adopt(now) {
    this.owned = this.enabled && Boolean(this.call);
    this.dismissed = false;
    this.dismissedAt = null;
    this.manualAt = now;
  }

  failed(now) {
    const { retryMs, stableMs } = this.limits;
    if (this.startedAt !== null && now - this.startedAt >= stableMs) this.failures = 0;
    this.startedAt = null;
    this.owned = false;
    this.retryAt = now + retryMs[Math.min(this.failures, retryMs.length - 1)];
    this.failures += 1;
  }

  started(now) {
    this.owned = true;
    this.startedAt = now;
    this.retryAt = 0;
  }

  /** @returns {'start'|'stop'|null} */
  step(apps, now, capturing) {
    if (!this.enabled) return null;
    if (apps === null) return this.blind(now);
    this.recover(now);
    const starting = this.findCall(apps, now);
    if (this.call && this.ended(apps, now, starting)) {
      const stop = this.owned && capturing;
      this.call = null;
      this.owned = false;
      this.dismissed = false;
      this.failures = 0;
      this.retryAt = 0;
      if (stop) return 'stop'; // chamada seguinte entra na proxima leitura, em sessao propria
    }
    if (!this.call && starting) {
      this.call = { id: starting, name: meetingAppName(starting), micGoneAt: null, silentAt: null };
      this.classify(starting, now, capturing);
    }
    if (!this.call || this.dismissed || capturing || now < this.retryAt) return null;
    return 'start';
  }

  /** Detector voltou de uma falha longa: quem iniciou na mao durante ela ganha a janela a partir de agora. */
  recover(now) {
    const { blindSince } = this;
    this.blindSince = null;
    if (blindSince === null || this.manualAt === null) return;
    if (now - blindSince >= this.limits.blindAdoptMs && this.manualAt >= blindSince - this.limits.dismissMs) this.manualAt = now;
  }

  /** De quem e a captura quando a chamada aparece: do automatico, do usuario ou recusada. */
  classify(id, now, capturing) {
    const firstSeen = this.seen.get(id)?.any ?? now;
    if (!capturing) {
      this.dismissed = this.dismissedAt !== null && firstSeen <= this.dismissedAt + this.limits.dismissMs;
      return;
    }
    // Captura manual antiga (reuniao presencial, por exemplo) segue do usuario: o fim da chamada nao a encerra.
    this.owned = this.manualAt !== null && now - this.manualAt <= this.limits.adoptMs;
    this.dismissed = !this.owned;
  }

  blind(now) {
    this.blindSince ??= now;
    if (now - this.blindSince < this.limits.blindMs || !this.owned) return null;
    this.call = null;
    this.owned = false;
    return 'stop';
  }

  /** App com sinal de chamada sustentado; a lista de apps de reuniao tem prioridade. */
  findCall(apps, now) {
    const next = new Map();
    let found = null;
    for (const app of apps) {
      const both = app.input && app.output;
      const listening = !both && app.output && isDedicated(app.id);
      if (!both && !listening) continue;
      const before = this.seen.get(app.id);
      const since = { both: both ? before?.both ?? now : null, any: before?.any ?? now };
      next.set(app.id, since);
      const named = Boolean(meetingAppName(app.id));
      const ready = both ? named || now - since.both >= this.limits.confirmMs : now - since.any >= this.limits.listenMs;
      if (ready && (!found || (named && !meetingAppName(found)))) found = app.id;
    }
    this.seen = next;
    return found;
  }

  ended(apps, now, starting) {
    const app = apps.find((item) => item.id === this.call.id);
    if (app?.input || (app?.output && isDedicated(app.id))) {
      this.call.micGoneAt = null;
      this.call.silentAt = null;
      return false;
    }
    this.call.micGoneAt ??= now;
    this.call.silentAt = app?.output ? null : this.call.silentAt ?? now;
    if (starting && starting !== this.call.id) return true; // outra chamada comecou: esta acabou
    const quiet = this.call.silentAt !== null && now - this.call.silentAt >= this.limits.endGraceMs;
    return quiet || now - this.call.micGoneAt >= this.limits.mutedGraceMs;
  }
}

export class AutoDriver {
  constructor({ start, stop, capturing, now = Date.now, limits }) {
    this.pilot = new Autopilot(limits);
    this.start = start;
    this.stop = stop;
    this.capturing = capturing;
    this.now = now;
    this.busy = false;
    this.inflight = null;
  }

  get enabled() { return this.pilot.enabled; }
  get call() { return this.pilot.call; }

  enable() { this.pilot.enable(); }

  async disable() {
    const action = this.pilot.disable();
    const starting = this.inflight;
    if (starting) {
      try { await starting; } catch { /* falha de inicio e relatada pelo tick */ }
    }
    if (action === 'stop' || (starting && this.capturing())) await this.stop();
  }

  /** @returns {Promise<'started'|'stopped'|null>} */
  async tick(apps) {
    if (this.busy || !this.pilot.enabled) return null;
    const action = this.pilot.step(apps, this.now(), this.capturing());
    if (!action) return null;
    const call = this.pilot.call;
    this.busy = true;
    try {
      this.inflight = (async () => (action === 'start' ? this.start() : this.stop()))();
      await this.inflight;
      if (action === 'stop') return 'stopped';
      if (this.pilot.call === call && !this.pilot.dismissed) this.pilot.started(this.now());
      return 'started';
    } catch (error) {
      if (action === 'start' && (this.pilot.call !== call || this.pilot.dismissed)) return null; // o usuario cancelou
      if (action === 'start') this.pilot.failed(this.now());
      throw error;
    } finally {
      this.busy = false;
      this.inflight = null;
    }
  }
}
