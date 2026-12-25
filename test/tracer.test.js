// The reference tracer against textbook results, so that it deserves to be the reference
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MeshBuilder } from '../src/mesh.js';
import { SLIDE_X } from '../src/movers.js';
import { Triangles, dopplerFactor, lorentzMatrix, slatLength, trace, viewPath } from './reference/tracer.js';

const near = (a, b, tolerance, message) => assert.ok(Math.abs(a - b) < tolerance, `${message}: ${a} vs ${b}`);

test('view directions follow the aberration formula, and light travels at c', () => {
  for (const beta of [0.3, 0.9, 0.995]) {
    const matrix = lorentzMatrix([0, 0, -beta]);
    for (let angle = 0; angle <= Math.PI; angle += 0.1) {
      const { a, b } = viewPath([Math.sin(angle), 0, -Math.cos(angle)], matrix);
      near(-a[2], (Math.cos(angle) - beta) / (1 - beta * Math.cos(angle)), 1e-9, 'cosine');
      near(b, -1, 1e-9, 'speed');
    }
  }
});

test('the outline of a sphere is always a circle', () => {
  // Directions towards the rim of a sphere at rest in the village form a cone. Seen from a
  // moving camera they must still form one, i.e. their tips must lie in a plane.
  const toCamera = lorentzMatrix([-0.5, -0.1, 0.8]);
  const tips = [];
  for (let k = 0; k < 24; k++) {
    const angle = (k / 24) * 2 * Math.PI;
    const d = [Math.cos(0.6), Math.sin(0.6) * Math.cos(angle), Math.sin(0.6) * Math.sin(angle)];
    tips.push(viewPath(d, toCamera).a);
  }
  const minus = (p, q) => p.map((v, i) => v - q[i]);
  const [u, v] = [minus(tips[8], tips[0]), minus(tips[16], tips[0])];
  const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  for (const tip of tips) {
    near(minus(tip, tips[0]).reduce((sum, x, i) => sum + x * normal[i], 0), 0, 1e-12, 'plane');
  }
});

test('a cube flying past looks rotated by asin(v/c) (Terrell)', () => {
  const half = 0.05;
  const distance = 40;
  const mesh = new MeshBuilder();
  mesh.box([-half, -half, -half], [half, half, half], 0, 0, false);
  const triangles = new Triangles(mesh.positions, mesh.indices, mesh.materials);
  const nothing = { hit: () => null };
  for (const beta of [0.5, 0.9]) {
    // The light we see now left when the cube was straight ahead
    const motion = { kind: SLIDE_X, pivot: [0, 1, -distance], phase: beta * distance };
    const body = { index: 0, motion, rate: beta, triangles };
    const [step, widths] = [0.0002, { back: 0, side: 0 }];
    for (let x = -0.2; x < 0.2; x += step) {
      const path = viewPath([x / distance, 0, -1], lorentzMatrix([0, 0, 0]));
      const hit = trace([0, 1, 0], path, nothing, [body]);
      if (hit.motion < 0) continue;
      widths[Math.abs(hit.position[0] + half) < 1e-6 ? 'back' : 'side'] += step;
    }
    near(widths.back / (2 * half), beta, 0.01, 'visible width of the rear face');
    near(widths.side / (2 * half), Math.sqrt(1 - beta * beta), 0.01, 'width of the side');
  }
});

test('Doppler factors match the textbook', () => {
  for (const beta of [0.3, 0.9]) {
    const gamma = 1 / Math.sqrt(1 - beta * beta);
    const scenery = { motion: -1 };
    const matrix = lorentzMatrix([beta, 0, 0]);
    near(dopplerFactor([1, 0, 0], matrix, scenery), Math.sqrt((1 + beta) / (1 - beta)), 1e-9, 'ahead');
    near(dopplerFactor([-1, 0, 0], matrix, scenery), Math.sqrt((1 - beta) / (1 + beta)), 1e-9, 'behind');
    near(dopplerFactor([0, 1, 0], matrix, scenery), 1 / gamma, 1e-9, 'sideways');
    // Something moving past a camera at rest shows pure time dilation
    const motion = { kind: SLIDE_X, phase: 0, strides: 0 };
    const body = { index: 0, motion, rate: beta, swing: [0, 0] };
    const hit = { motion: 0, body, s: 5, position: [0, 0, 0] };
    near(dopplerFactor([0, 0, -1], lorentzMatrix([0, 0, 0]), hit), 1 / gamma, 1e-6, 'passing');
  }
});

test('a slat on a turning windmill contracts by gamma if it is short, and a little more if long', () => {
  for (const beta of [0.3, 0.9, 0.98]) {
    const gamma = 1 / Math.sqrt(1 - beta * beta);
    near(slatLength(0.001, 5.5, beta / 5.5) / 0.001, gamma, 1e-4 * gamma, 'short');
    assert.ok(slatLength(0.5, 5.5, beta / 5.5) > 0.5 * gamma); // its outer end moves faster
  }
  near(slatLength(1.2, 0, 0.17), 1.2, 1e-9, 'at the axis it only moves sideways');
});
