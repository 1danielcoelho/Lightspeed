import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';

// main.js and view.js need a browser to run, but a syntax error can be caught anywhere
test('every source file parses', () => {
  const source = new URL('../src/', import.meta.url);
  for (const file of readdirSync(source)) {
    execFileSync(process.execPath, ['--check', `src/${file}`], { cwd: new URL('..', source) });
  }
});

test('shader sources are complete', async () => {
  const shader = await import('../src/shader.js');
  for (const source of [shader.worldVertex(3), shader.worldFragment, shader.backgroundFragment]) {
    assert.match(source, /void main\(\)/);
    assert.doesNotMatch(source, /undefined|NaN|\[object/);
  }
});
