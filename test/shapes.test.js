// The shapes of turning solids, against things that can be worked out some other way
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Movers } from '../src/movers.js';
import { SHAPES } from '../src/shapes-data.js';
import { coefficients, contracted } from '../src/shapes.js';
import { WHEELS } from '../src/village.js';
import { polynomials, relax } from '../tools/solve-shape.mjs';
import { contractedPositions } from './reference/tracer.js';

const near = (a, b, tolerance, message) => assert.ok(Math.abs(a - b) < tolerance, `${message}: ${a} vs ${b}`);
const gammaAt = (beta) => 1 / Math.sqrt(1 - beta * beta);

test('nothing contracts when light is fast', () => {
  const movers = new Movers();
  movers.update(0, 299792458);
  contractedPositions(movers, 299792458).forEach((v, i) => near(v, movers.mesh.positions[i], 1e-6, `coordinate ${i}`));
});

/**
 * Radius of the rim from the balance of forces. A ring of rest radius r ends up at R(r), stretched
 * by R' outwards and by gamma R / r around. Least strain means
 *   (r (R' - 1))' = gamma^3 (gamma R / r - 1)
 * and nothing pulls on the rim, so R' = 1 there. Shoot from the inside until that is so: from the
 * centre for a solid disc, or from where the spokes push with a force of `push` per shortening.
 */
function balancedRadius(w, inner, push) {
  const STEPS = 2000;
  const step = (WHEELS.radius - inner) / STEPS;
  const shoot = (start) => {
    let [R, pull] = inner ? [start * inner, push * (start - 1)] : [0, 0]; // pull is r (R' - 1)
    const slope = (r, R, pull) => {
      if (r === 0) return [start, start - 1];
      const gamma = gammaAt(w * R);
      return [1 + pull / r, gamma ** 3 * ((gamma * R) / r - 1)];
    };
    for (let i = 0; i < STEPS; i++) {
      const r = inner + i * step;
      const k1 = slope(r, R, pull);
      const k2 = slope(r + step / 2, R + (step / 2) * k1[0], pull + (step / 2) * k1[1]);
      const k3 = slope(r + step / 2, R + (step / 2) * k2[0], pull + (step / 2) * k2[1]);
      const k4 = slope(r + step, R + step * k3[0], pull + step * k3[1]);
      R += (step / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
      pull += (step / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);
    }
    return { R, pull };
  };
  let [low, high] = [0.5, 1];
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (shoot(middle).pull < 0) low = middle;
    else high = middle;
  }
  return shoot(low).R;
}

test('both wheels balance their forces, and the one on spokes shrinks more', () => {
  const { radius, rim, depth, spokes, spoke } = WHEELS;
  // Energy of the rim per depth and radian against that of the spokes, over their length
  const push = (spokes * spoke ** 2) / (2 * Math.PI * depth);
  for (const beta of [0.1, 0.4, 0.7, 0.9]) { // of the rim, had it kept its size
    const w = beta / radius;
    const [disc, wheel] = ['disc', 'rim'].map((name) => contracted(name, [radius, 0, 0], coefficients(name, w))[0]);
    near(disc, balancedRadius(w, 0, 0), 1e-4, `disc at ${beta}c`);
    near(wheel, balancedRadius(w, radius - rim, push), 1e-4, `wheel at ${beta}c`);
    const free = radius / Math.sqrt(1 + beta * beta); // a thin ring that nothing holds
    assert.ok(free < wheel && wheel < disc && disc < radius);
  }
});

test('at low speeds the disc shrinks by an eighth of (v/c)², as Eddington found', () => {
  const beta = 0.05;
  const shrunk = 1 - contracted('disc', [WHEELS.radius, 0, 0], coefficients('disc', beta / WHEELS.radius))[0] / WHEELS.radius;
  near(shrunk / beta ** 2, 1 / 8, 0.001, 'share');
});

test('spokes end at the rim, and get narrower by gamma', () => {
  const inner = WHEELS.radius - WHEELS.rim;
  for (const q of [0.2, 0.6, 1]) {
    const w = Math.sqrt(SHAPES.rim.most * q);
    const [spoke, rim] = ['spoke', 'rim'].map((name) => coefficients(name, w));
    near(contracted('spoke', [inner, 0, 0], spoke)[0], contracted('rim', [inner, 0, 0], rim)[0], 1e-4, 'end');
    for (const r of [0.1, 0.5, inner]) {
      const [a, b] = contracted('spoke', [r, 0.02, 0], spoke);
      near(b / 0.02, 1 / gammaAt(w * a), 0.001, 'width');
    }
  }
});

test('a pole gets thinner by gamma, like anything small that moves past', () => {
  for (const q of [0.2, 0.6, 1]) {
    const w = Math.sqrt(SHAPES.pole.most * q);
    const coefs = coefficients('pole', w);
    const [r, half] = [SHAPES.pole.radius, 0.04];
    for (const h of [0.5, 1.5, 2.8]) {
      const [a, b, height] = contracted('pole', [r, half, h], coefs);
      near(b / half, 1 / gammaAt(w * a), 0.003, 'width');
      near(height, h, 0.003, 'height');
    }
  }
});

test('the solver finds the bottom: a small box far out contracts by gamma without strain', () => {
  const [beta, radius, size] = [0.9, 100, 0.01];
  const samples = [-1, 0, 1].flatMap((a) => [-1, 0, 1].flatMap((b) => [-1, 0, 1].map((h) => ({ x: [a, b, h].map((v) => v * size), volume: 1 }))));
  const basis = polynomials(1, size);
  const rest = basis.map(() => 0);
  rest[0] = radius;
  [3, 7, 11].forEach((i) => (rest[i] = size));
  const { coefs, strain } = relax(samples, basis, rest, beta / radius, rest, basis.map((_, i) => i < 3 || i === 6));
  near(coefs[7] / size, 1 / gammaAt(beta), 1e-3, 'length');
  near(coefs[3] / size, 1, 1e-3, 'width');
  assert.ok(strain < 1e-3);
});
