import test from 'node:test';
import assert from 'node:assert/strict';
import { Autopilot, AutoDriver, PILOT_DEFAULTS, meetingAppName, readActivity } from '../src/autopilot.js';

const both = (id) => ({ id, input: true, output: true });
const mic = (id) => ({ id, input: true, output: false });
const sound = (id) => ({ id, input: false, output: true });
const TEAMS = 'com.microsoft.teams2';
const CHROME = 'com.google.chrome';
const WHATS = 'net.whatsapp.whatsapp';

/** Roda leituras a cada 2 s, como o app, e devolve as ações com o instante. */
function play(pilot, frames, { capturing = false } = {}) {
  let on = capturing;
  let now = 0;
  const actions = [];
  for (const [apps, seconds] of frames) {
    for (const end = now + seconds * 1000; now < end; now += 2000) {
      const action = pilot.step(apps, now, on);
      if (action === 'start') { on = true; pilot.started(now); }
      if (action === 'stop') on = false;
      if (action) actions.push([action, now / 1000]);
    }
  }
  return actions;
}
function armed(options) { const pilot = new Autopilot(options); pilot.enable(); return pilot; }

test('desligado nunca inicia', () => {
  assert.deepEqual(play(new Autopilot(), [[[both(TEAMS)], 60]]), []);
});

for (const [id, name] of [[TEAMS, 'Teams'], ['us.zoom.xos', 'Zoom'], [WHATS, 'WhatsApp'], ['com.apple.facetime', 'FaceTime'],
  ['com.tinyspeck.slackmacgap', 'Slack'], ['com.hnc.discord', 'Discord'], [CHROME, 'Chrome'], ['com.apple.safari', 'Safari'],
  ['com.microsoft.edgemac', 'Edge'], ['org.mozilla.firefox', 'Firefox']]) {
  test(`chamada no ${name} inicia na primeira leitura e para 20 s depois do fim`, () => {
    assert.equal(meetingAppName(id), name);
    assert.deepEqual(play(armed(), [[[], 10], [[both(id)], 60], [[], 60]]), [['start', 10], ['stop', 90]]);
  });
}

test('app desconhecido também inicia, depois de confirmar o sinal', () => {
  assert.deepEqual(play(armed(), [[[both('br.com.novo.app')], 20]]), [['start', 2]]);
});

test('só microfone (ditado, áudio do WhatsApp) e só som (vídeo, música) não iniciam', () => {
  assert.deepEqual(play(armed(), [[[mic(WHATS)], 120], [[sound(CHROME)], 600], [[mic(CHROME), sound(WHATS)], 120]]), []);
});

test('Plaud, a própria Deixa e assistentes de voz são ignorados mesmo com som', () => {
  const apps = readActivity(['ai.plaud.desktop.plaud', 'com.pierrondi.meetly.local', 'com.openai.chat', 'com.apple.Siri'].map(both));
  assert.deepEqual(apps, []);
});

test('aviso sonoro curto do Teams não inicia; ouvinte sem microfone inicia', () => {
  assert.deepEqual(play(armed(), [[[sound(TEAMS)], 6], [[], 30], [[sound(TEAMS)], 6]]), []);
  assert.deepEqual(play(armed(), [[[sound(TEAMS)], 40]]), [['start', 12]]);
});

test('mudo longo no Teams e queda curta não encerram a captura', () => {
  assert.deepEqual(play(armed(), [[[both(TEAMS)], 30], [[sound(TEAMS)], 3600], [[], 10], [[both(TEAMS)], 30]]), [['start', 0]]);
});

test('no navegador, música depois da chamada não prende a captura para sempre', () => {
  const actions = play(armed(), [[[both(CHROME)], 30], [[sound(CHROME)], 3600]]);
  assert.deepEqual(actions, [['start', 0], ['stop', 30 + PILOT_DEFAULTS.mutedGraceMs / 1000]]);
});

test('reunião colada em outro app vira sessão própria, sem esperar a carência', () => {
  assert.deepEqual(play(armed(), [[[both(TEAMS)], 30], [[both(WHATS)], 30]]), [['start', 0], ['stop', 30], ['start', 32]]);
});

test('chamada de outro app durante uma reunião ativa não a interrompe', () => {
  assert.deepEqual(play(armed(), [[[both(TEAMS)], 30], [[both(TEAMS), both(WHATS)], 30], [[both(TEAMS)], 30]]), [['start', 0]]);
});

test('parar na mão vale até a chamada acabar; a próxima inicia sozinha', () => {
  const pilot = armed();
  assert.equal(pilot.step([both(TEAMS)], 0, false), 'start');
  pilot.started(0);
  pilot.dismiss(1000);
  assert.equal(pilot.step([both(TEAMS)], 60000, false), null);
  assert.equal(pilot.step([], 62000, false), null);
  assert.equal(pilot.step([], 90000, false), null);
  assert.equal(pilot.step([both(TEAMS)], 92000, false), 'start');
});

test('captura manual fora de chamada não é encerrada pelo fim de uma chamada', () => {
  assert.deepEqual(play(armed(), [[[both(WHATS)], 30], [[], 60]], { capturing: true }), []);
});

test('iniciar na mão dentro da chamada: o automático encerra no fim', () => {
  const pilot = armed();
  pilot.step([both(TEAMS)], 0, false);
  pilot.dismiss(1000);
  pilot.adopt(2000);
  assert.equal(pilot.step([], 10000, true), null);
  assert.equal(pilot.step([], 30000, true), 'stop');
});

test('detector fora do ar não desliga o automático nem corta a reunião na hora', () => {
  const pilot = armed();
  pilot.step([both(TEAMS)], 0, false);
  pilot.started(0);
  assert.equal(pilot.step(null, 2000, true), null);
  assert.equal(pilot.step(null, 200000, true), null);
  assert.equal(pilot.step(null, 302000, true), 'stop', 'não grava às cegas indefinidamente');
  assert.equal(pilot.enabled, true);
  assert.equal(pilot.step([both(TEAMS)], 304000, false), 'start');
});

test('leitura inválida vira null, nunca ausência de chamada', () => {
  for (const value of [null, {}, [1], ['us.zoom.xos'], [{ id: 'x' }]]) assert.equal(readActivity(value), null);
  assert.deepEqual(readActivity([{ ...both('US.Zoom.XOS') }, { ...both('Net.WhatsApp.WhatsApp') }]), [both('us.zoom.'), both('net.whatsapp.whatsapp')]);
});

test('falha ao iniciar espera e tenta de novo na mesma chamada', async () => {
  let now = 0;
  let starts = 0;
  let on = false;
  const driver = new AutoDriver({ now: () => now, capturing: () => on, stop: () => {},
    start: async () => { starts += 1; if (starts === 1) throw Error('permissão'); on = true; } });
  driver.enable();
  await assert.rejects(driver.tick([both(TEAMS)]));
  now = 2000;
  assert.equal(await driver.tick([both(TEAMS)]), null);
  now = 6000;
  assert.equal(await driver.tick([both(TEAMS)]), 'started');
  assert.equal(starts, 2);
  assert.equal(driver.enabled, true);
});

test('desligar durante a inicialização espera e encerra a captura', async () => {
  let resume;
  let stops = 0;
  let on = false;
  const driver = new AutoDriver({ start: () => new Promise((resolve) => { resume = () => { on = true; resolve(); }; }),
    stop: async () => { stops += 1; on = false; }, capturing: () => on });
  driver.enable();
  const starting = driver.tick([both(TEAMS)]);
  const stopping = driver.disable();
  resume();
  await Promise.all([starting, stopping]);
  assert.equal(stops, 1);
  assert.equal(on, false);
  assert.equal(driver.enabled, false);
});

test('FaceTime dividido entre o app e o serviço do macOS conta como uma chamada', () => {
  assert.deepEqual(readActivity([mic('com.apple.avconferenced'), sound('com.apple.FaceTime')]), [both('com.apple.facetime')]);
});

test('Iniciar clicado logo antes da detecção: a chamada assume e a captura para no fim', () => {
  const pilot = armed();
  pilot.step([], 0, false);
  pilot.adopt(1000);
  assert.equal(pilot.step([both(TEAMS)], 2000, true), null);
  assert.equal(pilot.owned, true);
  assert.equal(pilot.step([], 60000, true), null);
  assert.equal(pilot.step([], 80000, true), 'stop');
});

test('Iniciar com o detector fora do ar: a primeira chamada vista assume', () => {
  const pilot = armed();
  pilot.step(null, 0, false);
  pilot.adopt(1000);
  pilot.step([both(TEAMS)], 200000, true);
  assert.equal(pilot.owned, true);
});

test('captura presencial antiga não é encerrada por uma ligação no meio', () => {
  const pilot = armed();
  pilot.step([], 0, false);
  pilot.adopt(0);
  pilot.step([both(WHATS)], 600000, true);
  assert.equal(pilot.step([], 630000, true), null);
  assert.equal(pilot.step([], 660000, true), null);
});

test('parar antes de a chamada ser confirmada também vale para ela', () => {
  const pilot = armed();
  pilot.step([sound(TEAMS)], 0, false);
  pilot.adopt(1000);
  pilot.dismiss(4000);
  assert.equal(pilot.step([sound(TEAMS)], 20000, false), null);
  pilot.step([], 22000, false);
  pilot.step([], 43000, false);
  assert.equal(pilot.step([both(TEAMS)], 46000, false), 'start');
});

test('helper que cai logo após iniciar espera cada vez mais', () => {
  const pilot = armed();
  const starts = [];
  for (let now = 0; now <= 240000; now += 2000) {
    if (pilot.step([both(TEAMS)], now, false) === 'start') { starts.push(now / 1000); pilot.started(now); pilot.failed(now + 1000); }
  }
  assert.deepEqual(starts, [0, 6, 18, 40, 102, 164, 226]);
});

test('uma leitura perdida na hora do Iniciar não faz uma ligação futura encerrar a reunião presencial', () => {
  const pilot = armed();
  pilot.step(null, 0, false);
  pilot.adopt(1000);
  pilot.step([], 2000, true);
  pilot.step([both(WHATS)], 3600000, true);
  assert.equal(pilot.owned, false);
});
