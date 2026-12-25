import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Escolhas do usuario que valem entre aberturas. So liga/desliga: nunca audio, fala ou nome de app. */
export class Preferences {
  constructor(file = '') {
    this.file = file;
    this.values = {};
    if (!file) return;
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      const flags = ['autopilot', 'summaryAuto'].filter(name => typeof saved?.[name] === 'boolean');
      this.values = Object.fromEntries(flags.map(name => [name, saved[name]]));
    } catch { /* primeiro uso ou arquivo ilegivel: vale o padrao, desligado */ }
  }

  get autopilot() { return this.values.autopilot === true; }

  /** undefined = nunca escolheu: vale a configuracao. */
  get summaryAuto() { return this.values.summaryAuto; }

  /** @returns {boolean} false quando a escolha vale so ate fechar o app */
  set(name, value) {
    this.values = { ...this.values, [name]: value };
    if (!this.file) return true;
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      const temp = `${this.file}.tmp`;
      writeFileSync(temp, `${JSON.stringify(this.values)}\n`, { mode: 0o600 });
      renameSync(temp, this.file);
      return true;
    } catch { return false; }
  }
}
