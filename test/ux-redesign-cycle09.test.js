// Ciclos 09–10: Shift+Click em intervalo sem bloqueio pela seleção nativa + pílula flutuante #resume-follow sem salto no cabeçalho.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('..', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('Shift+Click previne seleção nativa no mousedown e não é abortado no click', () => {
  const feat = read('web/features-ui.js');
  assert.match(feat, /line\.addEventListener\('mousedown', \(event\) => \{\s*if \(event\.shiftKey/);
  assert.match(feat, /\(!event\.shiftKey && window\.getSelection\(\)\?\.toString\(\)\.trim\(\)\)/);
  assert.match(feat, /if \(event\.shiftKey\) window\.getSelection\(\)\?\.removeAllRanges\(\)/);
});

test('#resume-follow flutua dentro de .transcript-wrap sem quebrar o .panel-head', () => {
  const html = read('web/index.html');
  const css = read('web/styles.css');
  assert.match(html, /class="transcript-wrap"[\s\S]*?id="transcript"[\s\S]*?id="resume-follow"/);
  assert.match(css, /\.transcript-wrap \{ position: relative;/);
  assert.match(css, /#resume-follow \{[^}]*position: absolute;/);
});

test('grid principal usa minmax(0, ...) e .visual-head .head-tools quebra linha sem overflow em 150% de zoom', () => {
  const css = read('web/styles.css');
  assert.match(css, /grid-template-columns: minmax\(0, 4fr\) minmax\(0, 3fr\) minmax\(0, 3fr\)/);
  assert.match(css, /grid-template-columns: minmax\(0, 5fr\) minmax\(0, 4fr\)/);
  assert.match(css, /\.visual-head \.head-tools \{[^}]*flex-wrap: wrap;/);
});
