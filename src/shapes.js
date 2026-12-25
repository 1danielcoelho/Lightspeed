// How the turning solids change shape with speed. shapes-data.js has the shape of least strain
// at a few speeds, see tools/make-shapes.mjs. In between it is interpolated.
//
// Points of a solid are given by a (outwards), b (along the motion) and h (along the axis).
// A 'round' solid is squeezed towards its axis by a polynomial in radius² and h. Any other solid
// has a polynomial in a, b and h for each coordinate.

import { SHAPES } from './shapes-data.js';

export const SLAT = 1; // of the windmill: has an exact formula, see the shader
const NAMES = Object.keys(SHAPES);
export const shapeId = (name) => NAMES.indexOf(name) + 2;

/** Coefficients at turning rate `w` (divided by c, in 1/m), three or one per term. */
export function coefficients(name, w) {
  const { rest, change, most } = SHAPES[name];
  const t = Math.min(w * w, most);
  const n = change.length;
  // Barycentric interpolation between Chebyshev points. Nothing changes at the first one, t = 0.
  const result = new Float64Array(rest.length);
  let total = 0;
  for (let i = 0; i <= n; i++) {
    const node = (most * (1 - Math.cos((Math.PI * i) / n))) / 2;
    if (Math.abs(t - node) < 1e-12 * most) return rest.map((v, k) => v + (i ? change[i - 1][k] : 0));
    const weight = ((i % 2 ? -1 : 1) * (i === 0 || i === n ? 0.5 : 1)) / (t - node);
    total += weight;
    if (i) for (let k = 0; k < rest.length; k++) result[k] += weight * change[i - 1][k];
  }
  return rest.map((v, k) => v + result[k] / total);
}

/** Where the point [a, b, h] of a solid at rest is when it turns. */
export function contracted(name, [a, b, h], coefs) {
  const { kind, degree, degreeR, degreeH, scale, radius } = SHAPES[name];
  let n = 0;
  if (kind === 'round') {
    let squeeze = 0;
    for (let i = 0; i <= degreeR; i++) {
      for (let k = 0; k <= degreeH; k++) squeeze += coefs[n++] * ((a * a + b * b) / scale ** 2) ** i * (h / scale) ** k;
    }
    return [a * squeeze, b * squeeze, h];
  }
  const y = [0, 0, 0];
  for (let d = 0; d <= degree; d++) {
    for (let i = d; i >= 0; i--) {
      for (let j = d - i; j >= 0; j--) {
        const term = ((a - radius) / scale) ** i * (b / scale) ** j * (h / scale) ** (d - i - j);
        for (let k = 0; k < 3; k++) y[k] += coefs[n++] * term;
      }
    }
  }
  return y;
}

export const TEXTURE_WIDTH = 1 + Math.max(...Object.values(SHAPES).map(({ kind, rest }) => (kind === 'round' ? rest.length : rest.length / 3)));
export const TEXTURE_HEIGHT = NAMES.length + 2;

/**
 * All shapes for the shader, one per row, by shapeId. First come the degrees, scale and radius,
 * with a degree in h of -1 for solids that aren't round, and then the terms.
 * `rateOf(name)` is the turning rate of a solid divided by c.
 */
export function packShapes(rateOf, data = new Float32Array(4 * TEXTURE_WIDTH * TEXTURE_HEIGHT)) {
  for (const name of NAMES) {
    const { kind, degree, degreeR, degreeH, scale, radius } = SHAPES[name];
    const row = 4 * TEXTURE_WIDTH * shapeId(name);
    const coefs = coefficients(name, rateOf(name));
    if (kind === 'round') {
      data.set([degreeR, degreeH, scale, radius], row);
      coefs.forEach((v, i) => (data[row + 4 + 4 * i] = v));
    } else {
      data.set([degree, -1, scale, radius], row);
      coefs.forEach((v, i) => (data[row + 4 + 4 * Math.floor(i / 3) + (i % 3)] = v));
    }
  }
  return data;
}
