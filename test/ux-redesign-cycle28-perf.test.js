// Ciclo 28: otimização O(1) de poda em 2000 falas e coalescência rAF de chrome/rolagem em addTranscript.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('..', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('addTranscript usa poda O(1) (querySelector) e coalescência requestAnimationFrame para evitar O(N²) em calls longas', () => {
  const app = read('web/app.js');
  assert.match(app, /function scheduleTranscriptSync\(\)/);
  assert.match(app, /requestAnimationFrame\(\(\) => \{/);
  assert.match(app, /if \(transcriptIds\.size > 2000\)/);
  assert.match(app, /elements\.transcript\.querySelector\('\.line:not\(\.draft\)'\)/);
  assert.match(app, /features\?\.dropLineId\?\.\(oldId\)/);
});
