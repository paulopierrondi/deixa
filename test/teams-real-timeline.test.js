import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Autopilot, readActivity } from '../src/autopilot.js';

// Horarios reais do Teams observados numa sessao real, deslocados (so quais processos usam microfone e som; nenhum audio).
// Ids como o meetly-call-probe entrega: tudo vira o app principal, menos o processo de avisos.
// M = processo da chamada com microfone e som; m = so microfone; h = processo de avisos so com som.
const REAL = [['10:00:00', 'M'], ['10:00:01', 'Mh'], ['10:00:11', 'h'], ['10:00:22', ''], ['10:00:26', 'M'], ['10:00:27', 'Mh'], ['10:00:38', 'M'],
  ['10:35:42', 'Mh'], ['10:36:32', 'h'], ['10:36:43', ''], ['10:36:47', 'h'], ['10:36:58', ''],
  ['10:43:30', 'm'], ['10:43:31', 'Mh'], ['10:43:42', 'M'], ['11:13:37', 'h'], ['11:13:49', '']];
const PROCESS = {
  M: { id: 'com.microsoft.teams2', input: true, output: true },
  m: { id: 'com.microsoft.teams2', input: true, output: false },
  h: { id: 'com.microsoft.teams2.helper', input: false, output: true },
};
const PLAUD = { id: 'ai.plaud.desktop.plaud', input: true, output: false };
const seconds = (text) => text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);

function replay(rows, from, to, phase = 0) {
  const pilot = new Autopilot();
  pilot.enable();
  const events = [];
  let capturing = false;
  for (let t = seconds(from) + phase; t <= seconds(to); t += 2) {
    const row = rows.filter(([at]) => seconds(at) <= t).at(-1)?.[1] ?? '';
    const action = pilot.step(readActivity([PLAUD, ...[...row].map((key) => PROCESS[key])]), t * 1000, capturing);
    if (!action) continue;
    capturing = action === 'start';
    if (capturing) pilot.started(t * 1000);
    events.push({ action, at: t });
  }
  return events;
}

test('duas chamadas reais do Teams viram exatamente duas gravacoes, sem corte e sem sobra', () => {
  for (const phase of [0, 1]) {
    const events = replay(REAL, '09:54:49', '11:26:49', phase);
    assert.deepEqual(events.map((event) => event.action), ['start', 'stop', 'start', 'stop']);
    const [start1, stop1, start2, stop2] = events.map((event) => event.at);
    assert.ok(start1 - seconds('10:00:00') <= 2);
    assert.ok(stop1 - seconds('10:36:32') <= 22 && stop1 > seconds('10:36:32'));
    assert.ok(start2 - seconds('10:43:30') <= 3);
    assert.ok(stop2 - seconds('11:13:37') <= 22 && stop2 > seconds('11:13:37'));
  }
});

test('Teams tocando sem ninguem atender nao inicia a captura', () => {
  assert.deepEqual(replay([['10:00:00', 'h'], ['10:00:45', '']], '09:59:50', '10:02:00'), []);
});

test('processos do mesmo app de reuniao contam como um so', () => {
  const split = [{ id: 'us.zoom.xos', input: true, output: false }, { id: 'us.zoom.CptHost', input: false, output: true }];
  const [zoom, ...rest] = readActivity(split);
  assert.deepEqual(rest, []);
  assert.deepEqual([zoom.input, zoom.output], [true, true]);
  const teams = readActivity([PROCESS.m, PROCESS.h]);
  assert.deepEqual(teams.map((app) => [app.input, app.output]), [[true, true]]);
  const webex = readActivity([{ id: 'com.cisco.webexmeetingsapp', input: true, output: false }, { id: 'Cisco-Systems.Spark', input: false, output: true }]);
  assert.equal(webex.length, 1);
});

test('ouvinte do Teams sem microfone continua entrando depois da espera', () => {
  const listener = { ...PROCESS.M, input: false };
  const pilot = new Autopilot();
  pilot.enable();
  assert.equal(pilot.step(readActivity([listener]), 0, false), null);
  assert.equal(pilot.step(readActivity([listener]), 12000, false), 'start');
});

test('o detector separa os mesmos processos de aviso que o automatico conhece', () => {
  const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
  const ids = (source, name) => [...source.match(new RegExp(`${name}[^\\[]*\\[([^\\]]*)\\]`))[1].matchAll(/["']([^"']+)["']/g)].map((match) => match[1]);
  const probe = ids(read('../macos/CallProbe.swift'), 'let chimes: Set<String> =');
  assert.ok(probe.length > 0);
  assert.deepEqual(probe, ids(read('../src/autopilot.js'), 'const CHIMES = new Set'));
});
