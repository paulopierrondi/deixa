// Ciclos 16–17: contadores vivos + indicador de resposta nova em #panel-tabs e restauração de foco nos 4 modais.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { formatPanelTabLabels } from '../web/meeting-ui.js';

const root = new URL('..', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('formatPanelTabLabels exibe contadores compactos e ponto de resposta não lida em PT-BR e EN', () => {
  assert.deepEqual(
    formatPanelTabLabels({ turns: 0, hasUnreadAnswer: false, radarCount: 0 }, 'pt-BR'),
    { all: 'Tudo', transcript: 'Falas', answer: 'Resposta', radar: 'Radar' },
  );
  assert.deepEqual(
    formatPanelTabLabels({ turns: 14, hasUnreadAnswer: true, radarCount: 5 }, 'pt-BR'),
    { all: 'Tudo', transcript: 'Falas (14)', answer: 'Resposta ●', radar: 'Radar (5)' },
  );
  assert.deepEqual(
    formatPanelTabLabels({ turns: 20, hasUnreadAnswer: true, radarCount: 6 }, 'en'),
    { all: 'All', transcript: 'Turns (20)', answer: 'Answer ●', radar: 'Radar (6)' },
  );
});

test('todos os 4 diálogos (<dialog>) restauram o foco ao controle de origem ao fechar', () => {
  const app = read('web/app.js');
  const feat = read('web/features-ui.js');
  const css = read('web/styles.css');
  assert.match(app, /elements\.shortcutsDialog\?\.addEventListener\('close'/);
  assert.match(app, /agentEls\.dialog\.addEventListener\('close'/);
  assert.match(feat, /refs\.engineDialog\.addEventListener\('close'/);
  assert.match(feat, /refs\.visualDialog\.addEventListener\('close'/);
  assert.match(css, /\.panel-tabs button\.has-unread \{/);
});
