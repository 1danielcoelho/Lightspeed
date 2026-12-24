import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROWS, TO_RGB, buildLookup, planck, readLookup, shiftedXYZ } from '../src/spectrum.js';
import { MATERIALS, MATERIAL_ID } from '../src/village.js';

const lookup = buildLookup();
const toRGB = (xyz) => TO_RGB.map((row) => row[0] * xyz[0] + row[1] * xyz[1] + row[2] * xyz[2]);
const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

test('the lookup agrees with integrating the full spectrum', () => {
  for (let row = 0; row < ROWS.length; row++) {
    for (const D of [0.6, 0.83, 1, 1.21, 2.5, 4.36, 20, 150]) {
      const exact = toRGB(shiftedXYZ(ROWS[row], D, 0.5));
      const size = Math.max(...exact.map(Math.abs));
      if (size < 1e-9) continue; // too dark to ever matter
      readLookup(lookup, row, D).forEach((v, k) =>
        assert.ok(Math.abs(v - exact[k]) < 0.04 * size, `row ${row}, D = ${D}: ${v} vs ${exact[k]}`));
    }
  }
});

test('a black body seen at D is a black body at D times the temperature', () => {
  for (const D of [0.5, 3, 20]) {
    const seen = shiftedXYZ((w) => planck(w, 300 * 4), D).map((v) => v * D ** 4);
    const hot = shiftedXYZ((w) => planck(w, 300 * 4 * D), 1);
    seen.forEach((v, k) => assert.ok(Math.abs(v / hot[k] - 1) < 1e-9));
  }
});

test('materials look as expected in daylight', () => {
  const colour = (name) => readLookup(lookup, 3 * MATERIAL_ID[name], 1);
  for (const name of MATERIALS) assert.ok(luminance(colour(name)) > 0 && luminance(colour(name)) < 1.4, name);
  const [r, g, b] = colour('grass');
  assert.ok(g > r && g > b);
  const white = colour('whitePaint');
  assert.ok(Math.max(...white) / Math.min(...white) < 1.25);
  assert.ok(colour('redPaint')[0] > 4 * colour('redPaint')[1]);
});

test('grass outshines paving when shifted out of the infrared', () => {
  const at = (name, D) => luminance(readLookup(lookup, 3 * MATERIAL_ID[name], D));
  assert.ok(at('grass', 1) < 0.5 * at('paving', 1));
  assert.ok(at('grass', 1.6) > 1.5 * at('paving', 1.6));
});
