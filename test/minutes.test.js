import assert from 'node:assert/strict';
import test from 'node:test';

import { buildAnswersExport, buildMinutes, minutesFilename } from '../src/minutes.js';
import { emptyState, mergeInsights } from '../src/insights.js';

const INICIO = new Date('2026-08-11T15:00:00').getTime();
const emMinutos = (m) => INICIO + m * 60_000;

const sessao = () => ({
  state: mergeInsights(emptyState(), {
    topics: [{ label: 'arquitetura de instancias' }],
    decisions: ['O banco decidira entre compartilhada ou dedicada'],
    commitments: [{ text: 'liberar o ambiente de homologacao', owner: 'eles', due: 'sexta' }],
    actions: [{ text: 'mapear as integracoes', owner: 'eu' }],
    risks: ['janela de manutencao bate com o fechamento contabil'],
    openQuestions: ['quem paga a infraestrutura do piloto'],
  }, emMinutos(12)).state,
  transcript: [
    { speaker: 'remote', text: 'boa tarde', at: INICIO },
    { speaker: 'me', text: 'boa tarde, vamos comecar', at: emMinutos(108) },
  ],
  answers: [
    {
      question: 'qual o prazo de implantacao',
      text: 'Oito semanas no padrao.',
      sources: ['produto.md', 'produto.md'],
      at: emMinutos(30),
    },
  ],
  briefings: [
    {
      topic: 'streaming de dados',
      headline: 'O limite pratico e por tenant.',
      points: ['12 mil eventos/s por tenant [produto.md]'],
      authority: '12 mil eventos/s',
      trap: 'achar que o limite e por cluster',
      askBack: 'qual o pico atual?',
      grounded: true,
    },
  ],
});

test('a ata traz decisao, compromisso com dono e prazo, e o relogio da reuniao', () => {
  const md = buildMinutes(sessao());

  assert.match(md, /\*\*Duração:\*\* 1h48/);
  assert.match(md, /## Decisões \(1\)/);
  assert.match(md, /- O banco decidira entre compartilhada ou dedicada _\(\+12:00\)_/);
  assert.match(md, /liberar o ambiente de homologacao _\(dono: eles · prazo: sexta · \+12:00\)_/);
  assert.ok(!md.includes('## Ações'), 'acoes sairam do Radar e da ata na 0.2.6');
  assert.ok(!md.includes('mapear as integracoes'), 'chave antiga actions e ignorada');
  assert.doesNotMatch(md, /Armadilha|Devolva|limite e por cluster|pico atual/, 'trap e askBack sairam do cartao na 0.2.8');
  assert.match(md, /\*\*Autoridade:\*\* 12 mil eventos\/s/);
  assert.match(md, /## Riscos e objeções \(1\)/);
  assert.match(md, /## Perguntas em aberto \(1\)/);
});

test('as secoes vem na ordem de utilidade depois da reuniao', () => {
  const md = buildMinutes(sessao());
  const posicao = (titulo) => md.indexOf(titulo);
  assert.ok(posicao('## Decisões') < posicao('## Compromissos'));
  assert.ok(posicao('## Compromissos') < posicao('## Riscos'));
  assert.ok(posicao('## Riscos') < posicao('## Perguntas em aberto'));
});

test('a ata guarda o que o copiloto respondeu, com fonte', () => {
  const md = buildMinutes(sessao());
  assert.match(md, /### \+30:00 · qual o prazo de implantacao/);
  assert.match(md, /Oito semanas no padrao\./);
  assert.match(md, /_base: produto\.md_/, 'fonte repetida nao duplica');
});

test('secao vazia nao entra: ata nao inventa nem enche linguica', () => {
  const md = buildMinutes({
    state: emptyState(),
    transcript: [{ speaker: 'me', text: 'oi', at: INICIO }],
    answers: [],
    briefings: [],
  });
  for (const titulo of ['## Decisões', '## Compromissos', '## Ações', '## Riscos', '## Cartões de assunto']) {
    assert.ok(!md.includes(titulo), `nao deveria ter ${titulo} numa reuniao sem nada`);
  }
  assert.match(md, /# Ata da reunião/, 'mas o cabecalho sai mesmo assim');
});

test('a ata sobrevive a sessao sem transcricao (nada quebra no relogio)', () => {
  const md = buildMinutes({ state: emptyState(), transcript: [], answers: [], briefings: [] });
  assert.match(md, /# Ata da reunião/);
  assert.ok(!md.includes('NaN'), 'sem transcricao nao pode virar NaN na tela');
  assert.ok(!md.includes('Invalid Date'));
});

test('o nome do arquivo e ordenavel e nao depende de locale', () => {
  assert.equal(minutesFilename(new Date('2026-08-11T09:05:00').getTime()), 'ata-20260811-0905.md');
});

test('o export de respostas leva so o que o copiloto disse, com tempo e fonte', () => {
  const md = buildAnswersExport(sessao());
  assert.match(md, /# Respostas do copiloto/);
  assert.match(md, /1 resposta\(s\)/);
  assert.match(md, /## \+30:00 · qual o prazo de implantacao/);
  assert.match(md, /Oito semanas no padrao\./);
  assert.match(md, /_base: produto\.md_/);
  assert.ok(!md.includes('## Decisões'));
});

test('sessao sem resposta gera export honesto em vez de arquivo vazio', () => {
  const md = buildAnswersExport({ answers: [], transcript: [] });
  assert.match(md, /Nenhuma resposta nesta sessão/);
  assert.ok(!md.includes('NaN'));
});

const fonte = (speaker, m, id = `seg-${m}`) => ({ id, at: emMinutos(m), speaker });
const itemResumo = (kind, m, extra = {}) => ({ id: `${kind[0]}-${m}`, kind, text: `fala ${kind} ${m}`, source: fonte('remote', m), context: null,
  ownerName: null, due: null, edited: false, ...extra });
const resumo = (extra = {}) => ({ read: 8, total: 10, ownerFromSpeaker: false, overview: [{ text: 'Ficou combinado o envio.', origin: 'model' }],
  decisions: [itemResumo('decision', 2)],
  commitments: [itemResumo('commitment', 5, { ownerName: 'Ana', due: 'sexta', edited: true,
    context: { id: 'seg-4', at: emMinutos(4), speaker: 'me', text: 'voce manda?' } })],
  questions: [], ...extra });
const base = () => ({ transcript: sessao().transcript });
const curto = '_Gerado pela Deixa a partir do que foi efetivamente dito._';
const longo = '_Gerado pela Deixa a partir do que foi efetivamente dito. As listas foram escolhidas pelo modelo local e cada item é a fala original. Confira antes de usar._';

test('o resumo entra logo depois do cabecalho, com o relogio da fala de origem', () => {
  const md = buildMinutes({ ...base(), state: sessao().state, summary: resumo() });
  assert.ok(md.indexOf('## Resumo (modelo local)') < md.indexOf('## Decisões (1)'));
  assert.ok(md.indexOf('Falas transcritas') < md.indexOf('## Resumo (modelo local)'));
  assert.ok(md.includes('Ficou combinado o envio.\n\n_Leu 8 de 10 falas. Pode faltar item._'));
  assert.ok(md.includes('### Decisões (1)\n\n- fala decision 2 _(dito por: eles · +2:00)_'));
  assert.ok(md.includes('### Compromissos (1)\n\n- fala commitment 5 _(dono: Ana · prazo: sexta · +5:00 · editado)_\n  - Fala anterior (eu): voce manda?'));
  assert.ok(!md.includes('### Perguntas em aberto'), 'lista vazia nao entra');
  const en = buildMinutes({ ...base(), summary: resumo(), locale: 'en' });
  assert.ok(en.includes('## Summary (local model)'));
  assert.ok(en.includes('_Read 8 of 10 lines. Items may be missing._'));
  assert.ok(en.includes('_(owner: Ana · due: sexta · +5:00 · edited)_'));
  assert.ok(en.includes('- Previous line (me): voce manda?'));
  const semNome = buildMinutes({ ...base(), summary: resumo({ commitments: [itemResumo('commitment', 5)], ownerFromSpeaker: true }) });
  assert.ok(semNome.includes('- fala commitment 5 _(dono: eles · +5:00)_'));
});

test('o relogio dos itens do Radar usa a hora da fala quando existe', () => {
  const md = buildMinutes({ ...base(), state: { decisions: [{ text: 'x', at: emMinutos(30), segmentAt: emMinutos(3) }] } });
  assert.ok(md.includes('- x _(+3:00)_'));
});

test('tres rodapes: sem lista escolhida, com lista ou resumo e com visao geral do modelo', () => {
  assert.ok(buildMinutes(base()).includes(curto));
  assert.ok(buildMinutes({ ...base(), locale: 'en' }).includes('_Generated by Deixa from what was actually said._'));
  assert.ok(buildMinutes(sessao()).includes(longo));
  const fixo = resumo({ overview: [{ text: 'Reuniao de 9 min.', origin: 'template' }] });
  assert.ok(buildMinutes({ ...base(), summary: fixo }).includes(longo));
  const md = buildMinutes({ ...base(), summary: resumo() });
  assert.ok(md.includes('é a fala original. A visão geral foi escrita pelo modelo. Confira antes de usar._'));
  assert.ok(buildMinutes({ ...base(), summary: resumo(), locale: 'en' }).includes('the original line. The overview was written by the model. Check before you use them._'));
});
