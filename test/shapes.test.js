// The shapes of turning solids, against things that can be worked out some other way
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Movers } from '../src/movers.js';
import { SHAPES } from '../src/shapes-data.js';
import { coefficients, contracted, shapeId } from '../src/shapes.js';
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

test('the solid disc balances its own forces', () => {
  // A ring of rest radius r ends up at R(r). It is stretched by R' outwards and by gamma R / r
  // around. Least strain means (r (R' - 1))' = gamma^3 (gamma R / r - 1), and nothing pulls on
  // the rim, so R' = 1 there. Shoot from the centre until that is so.
  const STEPS = 2000;
  const { radius } = WHEELS;
  const shoot = (w, start) => {
    let [R, pull] = [0, 0]; // pull is r (R' - 1)
    const step = radius / STEPS;
    const slope = (r, R, pull) => {
      if (r === 0) return [start, start - 1];
      const gamma = gammaAt(w * R);
      return [1 + pull / r, gamma ** 3 * ((gamma * R) / r - 1)];
    };
    for (let i = 0; i < STEPS; i++) {
      const r = i * step;
      const k1 = slope(r, R, pull);
      const k2 = slope(r + step / 2, R + (step / 2) * k1[0], pull + (step / 2) * k1[1]);
      const k3 = slope(r + step / 2, R + (step / 2) * k2[0], pull + (step / 2) * k2[1]);
      const k4 = slope(r + step, R + step * k3[0], pull + step * k3[1]);
      R += (step / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
      pull += (step / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);
    }
    return { R, pull };
  };
  for (const beta of [0.1, 0.4, 0.7, 0.9]) { // of the rim, had it kept its size
    const w = beta / radius;
    let [low, high] = [0.5, 1];
    for (let i = 0; i < 40; i++) {
      const middle = (low + high) / 2;
      if (shoot(w, middle).pull < 0) low = middle;
      else high = middle;
    }
    const [rim] = contracted('disc', [radius, 0, 0], coefficients('disc', w));
    near(rim, shoot(w, low).R, 1e-4, `radius at ${beta}c`);
    assert.ok(rim < radius && rim > radius / gammaAt(beta), 'shrinks, but less than a free rim would');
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

test('gaps open between the bricks, while the disc has none and shrinks', () => {
  const movers = new Movers();
  movers.update(0, 1);
  const positions = contractedPositions(movers, 1);
  const outline = (motion, name) => {
    const points = [];
    movers.mesh.shapes.forEach((shape, i) => {
      if (movers.mesh.motions[i] === motion && shape === shapeId(name)) points.push(positions.slice(3 * i, 3 * i + 2));
    });
    const reach = points.reduce((most, p) => Math.max(most, Math.hypot(...p)), 0);
    const angles = points.filter((p) => Math.hypot(...p) > 0.9 * reach).map(([x, y]) => Math.atan2(y, x)).sort((a, b) => a - b);
    return { reach, gap: Math.max(...angles.slice(1).map((v, i) => v - angles[i])) };
  };
  const bricks = outline(movers.solids.wheel, 'brick');
  const disc = outline(movers.solids.disc, 'disc');
  assert.ok(bricks.reach >= WHEELS.radius && disc.reach < 0.9 * WHEELS.radius);
  assert.ok(bricks.gap > 0.4 * ((2 * Math.PI) / WHEELS.spokes));
  assert.ok(disc.gap < 0.3 * ((2 * Math.PI) / WHEELS.spokes));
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
