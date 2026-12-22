import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from '../src/config.js';
import { createRuntime } from '../src/runtime.js';
import { EgressGuard } from '../src/egress-guard.js';

// Revisao de seguranca da 0.4.2: nada da base confidencial sai para o DeepSeek por selecao, pergunta ou motor forcado.

const SECRET = 'O orçamento Zebra aprovado para a migração é de 42 milhões em 2027.';
const QUESTION = 'qual o orçamento Zebra aprovado para a migração?';

function fakeProvider(box, text) {
  return { label: 'fake', apiKeyEnv: null,
    async stream(prompt, onDelta) { box.push(prompt.user); onDelta(text); return { text, usage: {} }; },
    async complete(prompt) { box.push(prompt.user); return { text: JSON.stringify({ kind: 'flowchart', title: 'T', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }], pulse: 'p' }), usage: {} }; } };
}

async function remoteMeeting(t, { sensitiveFile = '' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-egress-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'confidencial'));
  writeFileSync(join(dir, 'confidencial', 'plano.md'), `# Plano Zebra 2027\n${SECRET}`);
  const local = [];
  const remote = [];
  const events = [];
  const capture = Object.assign(new EventEmitter(), { start() {}, stop() {} });
  const whisper = { async ensureRunning() { return { started: false }; }, async transcribe() { return ''; }, stop() {} };
  const runtime = createRuntime({ ...config, knowledge: { ...config.knowledge, paths: [dir], publicPaths: [] },
    copilot: { ...config.copilot, provider: 'ollama', model: 'm' }, remote: { ...config.remote, sensitiveGuardFile: sensitiveFile } },
  { capture, whisper, provider: fakeProvider(local, 'S1'), remoteProvider: fakeProvider(remote, 'Leitura do motor remoto sobre filas.') });
  t.after(() => runtime.close());
  runtime.on('event', (name, data) => events.push({ name, data }));
  await runtime.start();
  const say = (text, speaker = 'remote') => runtime.session.addTranscript({ id: randomUUID(), speaker, text, at: Date.now() });
  say('A fila de pedidos atrasou de novo ontem à noite.');
  say('Vamos trocar o broker em janeiro.', 'me');
  runtime.consent({ confirmed: true, dataClass: 'public', engine: 'deepseek', sessionId: runtime.session.id, sessionEpoch: runtime.session.epoch });
  const lastEnd = () => events.filter(event => event.name === 'answer:end').at(-1).data;
  return { runtime, local, remote, events, lastEnd };
}
const leaked = remote => remote.some(text => /42 milhões|Zebra/.test(text));

test('egresso: engine local com DeepSeek ativo nunca chega ao remoto', async (t) => {
  const { runtime, local, remote, lastEnd } = await remoteMeeting(t);
  await runtime.runAnswer({ question: QUESTION, engine: 'local' });
  assert.equal(remote.length, 0);
  assert.ok(local.some(text => text.includes('42 milhões')), 'a base confidencial continua servindo ao modelo local');
  assert.equal(lastEnd().engine, 'local');
});

test('egresso: trecho da base confidencial selecionado na tela fica local em resposta, diagrama e Conduzir', async (t) => {
  const { runtime, local, remote, events, lastEnd } = await remoteMeeting(t);
  await runtime.ask('', { action: 'rebut', selectedText: SECRET });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(lastEnd().engine, 'local');
  assert.equal(lastEnd().fallbackReason, 'confidential_source');
  assert.ok(events.some(event => event.name === 'log' && /confidencial/i.test(event.data.message)), 'a tela explica por que ficou local');
  const { visual } = await runtime.generateVisual({ prompt: 'desenhe isso', selectedText: 'aprovado para a migração é de 42 milhões' });
  assert.equal(visual.engine, 'local');
  await runtime.generateVisual({ prompt: 'mais simples', refineId: visual.id });
  await runtime.steerNow({ selectedText: 'orçamento Zebra' });
  assert.equal(remote.length, 0);
  assert.equal(local.length, 4);
});

test('egresso: fala da reuniao e resposta do proprio DeepSeek selecionadas seguem para o remoto', async (t) => {
  const { runtime, remote, lastEnd } = await remoteMeeting(t);
  await runtime.runAnswer({ question: 'resume', action: 'summarize' });
  for (const selectedText of ['fila de pedidos atrasou', 'Eles\nA fila de pedidos atrasou de novo ontem à noite.\nEu\nVamos trocar o broker', '10:32 eles A fila de pedidos atrasou', 'motor remoto sobre filas']) {
    const before = remote.length;
    await runtime.runAnswer({ question: 'explica', action: 'insight', selection: runtime.resolveSelection([], selectedText) });
    assert.equal(lastEnd().engine, 'deepseek', selectedText);
    assert.equal(remote.length, before + 1);
  }
});

test('egresso: misturar uma linha falada com uma confidencial nao libera a selecao', async (t) => {
  const { runtime, remote } = await remoteMeeting(t);
  await runtime.runAnswer({ question: 'explica', action: 'insight', selection: runtime.resolveSelection([runtime.session.transcript[0].id], `A fila de pedidos atrasou\n${SECRET}`) });
  await runtime.runAnswer({ question: 'explica', action: 'insight', selection: { text: SECRET } });
  assert.equal(remote.length, 0, 'selecao sem origem marcada tambem e conferida');
});

test('egresso: titulo ou trecho confidencial na pergunta digitada fica local; pergunta comum segue', async (t) => {
  const { runtime, remote } = await remoteMeeting(t);
  await runtime.runAnswer({ question: 'Plano Zebra 2027?', trigger: 'manual' });
  await runtime.runAnswer({ question: `resuma: ${SECRET.toUpperCase()}`, trigger: 'manual' });
  await runtime.generateVisual({ prompt: `diagrama de ${SECRET}` });
  assert.equal(leaked(remote), false);
  assert.equal(remote.length, 0);
  await runtime.runAnswer({ question: 'como trocar o broker sem parar a fila?', trigger: 'manual' });
  assert.equal(remote.length, 1);
});

test('egresso: lista de termos invalida bloqueia o remoto; ausente avisa no estado', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-terms-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = (name, content) => { const path = join(dir, name); writeFileSync(path, content); return path; };
  const good = file('ok.txt', '# nomes\nProjeto Omega\n');
  const link = join(dir, 'link.txt');
  symlinkSync(good, link);
  const invalid = [link, dir, file('grande.txt', `Projeto Omega\n${'xx\n'.repeat(30_000)}`),
    file('muitos.txt', Array.from({ length: 201 }, (_, i) => `termo${i}`).join('\n')), file('utf16.txt', Buffer.from('\ufeffProjeto Omega\n', 'utf16le'))];
  const prompt = { system: 's', user: 'eles: conversa publica' };
  for (const path of invalid) {
    const guard = new EgressGuard({ sensitiveFile: path });
    assert.deepEqual([guard.prepare(prompt).allowed, guard.prepare(prompt).reason, guard.blocklist().status], [false, 'guard_invalid', 'invalid'], path);
  }
  assert.deepEqual(new EgressGuard({ sensitiveFile: good }).blocklist(), { status: 'ok', count: 1 });
  for (const path of ['', join(dir, 'nao-existe.txt'), file('vazio.txt', '# so comentario\n')]) {
    const guard = new EgressGuard({ sensitiveFile: path });
    assert.deepEqual(guard.blocklist(), { status: 'missing', count: 0 });
    assert.equal(guard.prepare(prompt).allowed, true);
  }
  const { runtime, remote, lastEnd } = await remoteMeeting(t, { sensitiveFile: link });
  assert.equal(runtime.status().engine.blocklist.status, 'invalid');
  await runtime.runAnswer({ question: 'resume', action: 'summarize' });
  assert.equal(remote.length, 0);
  assert.equal(lastEnd().fallbackReason, 'guard_invalid');
});

test('egresso revisao: cartao de assunto com trecho confidencial selecionado fica local', async (t) => {
  const { runtime, local, remote } = await remoteMeeting(t);
  runtime.publicKnowledge.chunks = [{ id: 'p', source: 'publico.md', heading: 'Migração', text: 'A migração Zebra aprovada é pública e conhecida.' }];
  runtime.publicKnowledge.search = () => runtime.publicKnowledge.chunks;
  await runtime.brief('orçamento Zebra', { selectedText: 'orçamento Zebra' });
  await runtime.brief(SECRET.slice(0, 60));
  assert.equal(remote.length, 0);
  assert.equal(local.length, 2);
  await runtime.brief('troca do broker');
  assert.equal(remote.length, 1, 'assunto comum segue no DeepSeek');
});

test('egresso revisao: diagrama feito no modelo local continua local ao refinar com o DeepSeek ativo', async (t) => {
  const { runtime, remote } = await remoteMeeting(t);
  runtime.consent({ engine: 'local' });
  const { visual } = await runtime.generateVisual({ prompt: 'desenhe', selectedText: SECRET });
  runtime.consent({ confirmed: true, dataClass: 'public', engine: 'deepseek', sessionId: runtime.session.id, sessionEpoch: runtime.session.epoch });
  const refined = await runtime.generateVisual({ prompt: 'mais simples', refineId: visual.id });
  assert.equal(refined.visual.engine, 'local');
  assert.equal(remote.length, 0);
  const fresh = await runtime.generateVisual({ prompt: 'fila de pedidos' });
  await runtime.generateVisual({ prompt: 'menor', refineId: fresh.visual.id });
  assert.equal(remote.length, 2, 'diagrama do DeepSeek segue refinavel nele');
});

test('egresso revisao: selecao restrita sem trecho da base tambem fica local', async (t) => {
  const { runtime, remote } = await remoteMeeting(t);
  await runtime.runAnswer({ question: 'xyzw', action: 'insight', selection: runtime.resolveSelection([], 'nome interno Quokka') });
  assert.equal(remote.length, 0);
});

test('egresso revisao: numero ou horario parecido com fala nao libera a selecao', async (t) => {
  const { runtime } = await remoteMeeting(t);
  runtime.session.addTranscript({ id: randomUUID(), speaker: 'remote', text: 'Isso fica para 2042, às 10:32.', at: Date.now() });
  const local = text => runtime.keepLocal({ selection: runtime.resolveSelection([], text) });
  assert.deepEqual(['42', '204', '12,50', '10 45'].map(local), [true, true, true, true]);
  assert.deepEqual(['2042', '10:45', 'Eles 10:45', 'isso fica para 20'].map(local), [false, false, false, false]);
});

test('egresso revisao: raiz da base dentro de confidencial/ e contexto da reuniao tambem sao conferidos', async (t) => {
  const { runtime, remote } = await remoteMeeting(t);
  for (const chunk of runtime.knowledge.chunks) chunk.source = 'plano.md';
  runtime.context.update({ theme: 'filas', goal: SECRET, agenda: ['broker', SECRET] });
  await runtime.runAnswer({ question: 'resume', action: 'summarize' });
  assert.equal(remote.length, 1);
  assert.match(remote[0], /filas/);
  assert.equal(leaked(remote), false);
  await runtime.runAnswer({ question: SECRET });
  assert.equal(remote.length, 1);
});

test('egresso revisao: lista de termos que some no meio da sessao bloqueia ate nova autorizacao', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-terms-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'termos.txt');
  writeFileSync(file, 'Projeto Omega\rConta Alfa\r');
  const { runtime, remote, lastEnd } = await remoteMeeting(t, { sensitiveFile: file });
  await runtime.runAnswer({ question: 'fale do Projeto Omega', action: 'insight' });
  assert.equal(lastEnd().fallbackReason, 'sensitive_term', 'quebra de linha CR separa os termos');
  rmSync(file);
  await runtime.runAnswer({ question: 'resume', action: 'summarize' });
  assert.equal(lastEnd().fallbackReason, 'guard_invalid');
  assert.equal(remote.length, 0);
  runtime.consent({ engine: 'local' });
  assert.equal(runtime.status().engine.blocklist.status, 'missing', 'voltar ao local libera nova autorizacao, com aviso');
});

test('egresso revisao: a tela manda a origem do assunto selecionado', async () => {
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync('web/features-ui.js', 'utf8'), /briefInput\.dataset\.selectedText = /);
  assert.match(readFileSync('web/app.js', 'utf8'), /requestBriefing\(topic, elements\.briefInput\.dataset\.selectedText\)/);
});

test('egresso revisao 2: cartao restrito que so casa com nota publica fica local', async (t) => {
  const { runtime, remote } = await remoteMeeting(t);
  runtime.publicKnowledge.search = () => [{ id: 'p', source: 'publico.md', heading: 'Quokka', text: 'O nome Quokka aparece aqui na nota publica.' }];
  runtime.knowledge.search = runtime.publicKnowledge.search;
  await runtime.brief('nome Quokka', { selectedText: 'nome Quokka' });
  assert.equal(remote.length, 0);
});

test('egresso revisao 2: item manual do Radar e contexto confidenciais nao entram em Radar, Conduzir nem diagrama', async (t) => {
  const { runtime, remote } = await remoteMeeting(t);
  for (const [field, extra] of [['topics', { kind: 'tecnico' }], ['decisions', {}], ['risks', {}], ['openQuestions', {}]]) {
    runtime.mutateRadarItem({ action: 'add', field, text: SECRET, ...extra });
    runtime.mutateRadarItem({ action: 'add', field, text: `item comum ${field}`, ...extra });
  }
  runtime.context.update({ goal: SECRET });
  runtime.context.clarifications = [{ id: '1', question: 'Contexto adicional', answer: SECRET }];
  await runtime.steerNow({}).catch(() => {});
  await runtime.insights.run(runtime.session.transcript);
  await runtime.generateVisual({ prompt: 'fila de pedidos' });
  assert.equal(remote.length, 3);
  assert.equal(leaked(remote), false);
  assert.match(remote[0], /item comum risks/);
  assert.match(remote[1], /item comum topics/);
  assert.throws(() => runtime.mutateRadarItem({ action: 'add', field: 'topics', text: 'Zebra', kind: 'tecnico', selectedText: 'orçamento Zebra' }), /confidencial/);
});

test('egresso revisao 2: autorizar de novo com a lista sumida nao reabre o remoto', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'deixa-terms-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'termos.txt');
  writeFileSync(file, 'Projeto Omega\n');
  const { runtime, remote } = await remoteMeeting(t, { sensitiveFile: file });
  rmSync(file);
  runtime.consent({ confirmed: true, dataClass: 'public', engine: 'deepseek', sessionId: runtime.session.id, sessionEpoch: runtime.session.epoch });
  await runtime.runAnswer({ question: 'fale do Projeto Omega', action: 'insight' });
  assert.equal(remote.length, 0);
});
