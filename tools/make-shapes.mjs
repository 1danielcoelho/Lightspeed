// Writes src/shapes-data.js: how the turning solids of the village change shape with speed.
// Only needed after changing one of these solids or how fast it turns. Takes about ten seconds.
//
// Usage: node tools/make-shapes.mjs
//
// Free to do anything, a rigid disc would avoid most of its strain by buckling into a saddle, and
// the cube by leaning to one side. Here the discs are held flat, as if between guides, and
// every solid keeps its own symmetries. The carousel's pillar and poles hold each of its layers at
// its height: they don't contract, because they stand at right angles to their motion.

import { writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { Movers } from '../src/movers.js';
import { CAROUSEL, CUBE, WHEELS } from '../src/village.js';
import { boxSamples, gauss, polynomials, powers, relax, roundPolynomials, symmetric } from './solve-shape.mjs';

const TAU = 2 * Math.PI;
const NODES = 9; // speeds to solve for

const sum = (basis, coefs, x) => {
  const y = [0, 0, 0];
  basis.forEach((f, i) => f(x).y.forEach((v, k) => (y[k] += coefs[i] * v)));
  return y;
};

// The strain is only measured at sample points, so there must be at least as many of them in every
// direction as the degree of the shape. With fewer, the solid deforms for free in between. Mirrored
// solids only need the points on one side.

// --- Solids. Each returns the coefficients at a list of increasing speeds -------------------

/** A solid of revolution held at its height: only the radii change. */
function round(samples, degreeR, degreeH, scale, speeds) {
  const basis = roundPolynomials(degreeR, degreeH, scale);
  let coefs = basis.map(() => 0);
  coefs[0] = 1;
  if (degreeH === 0) {
    basis.push(() => ({ y: [0, 0, 0], F: Float64Array.from([0, 0, 0, 0, 0, 0, 0, 0, 1]) }));
    coefs.push(1);
  } else coefs[3] = scale;
  const rest = coefs;
  const fixed = basis.map((_, i) => i % 2 === 1 || i === 2 * (degreeR + 1) * (degreeH + 1));
  return speeds.map((w) => {
    const solved = relax(samples, basis, coefs, w, rest, fixed);
    coefs = solved.coefs;
    const radii = Array.from({ length: (degreeR + 1) * (degreeH + 1) }, (_, i) => [coefs[2 * i]]);
    return { terms: radii, strain: solved.strain, steps: solved.steps };
  });
}

/**
 * A solid fixed to something at a = radius, whatever its h. `axis` is how that line moves.
 * It can't turn around that line either.
 * `mirrored` lists the coordinates in which a solid is symmetric. It stays that way instead of
 * swinging round: 1 for b, 2 for h.
 */
function attached(samples, degree, radius, scale, speeds, { axis = () => [radius], mirrored = [] } = {}) {
  const local = samples.map(({ x, volume }) => ({ x: [x[0] - radius, x[1], x[2]], volume }));
  const basis = polynomials(degree, scale);
  const powersOfH = []; // index of h^k
  for (let d = 0, first = 0; d <= degree; first += ((d + 1) * (d + 2)) / 2, d++) powersOfH.push(first + ((d + 1) * (d + 2)) / 2 - 1);
  let coefs = basis.map(() => 0);
  coefs[0] = radius;
  [3, 7, 11].forEach((i) => (coefs[i] = scale)); // y = x
  const rest = [...coefs];
  const exponents = powers(degree);
  const fixed = basis.map((_, i) => {
    const term = Math.floor(i / 3);
    const lopsided = mirrored.some((k) => exponents[term][k] % 2 !== (i % 3 === k ? 1 : 0));
    const turning = i % 3 === 0 && exponents[term][0] === 0 && exponents[term][1] === 1;
    return powersOfH.includes(term) || turning || lopsided;
  });
  return speeds.map((w, n) => {
    const line = axis(n);
    line.forEach((v, k) => (coefs[3 * powersOfH[k]] = v * scale ** k));
    const solved = relax(local, basis, coefs, w, rest, fixed);
    coefs = solved.coefs;
    const terms = Array.from({ length: basis.length / 3 }, (_, i) => [...coefs.slice(3 * i, 3 * i + 3)]);
    return { terms, strain: solved.strain, steps: solved.steps };
  });
}

function cube(speeds) {
  const h = CUBE.side / 2;
  const b = Math.atan(Math.SQRT1_2);
  const place = ([px, py, pz]) => {
    const [qy, qz] = [Math.SQRT1_2 * (py - pz), Math.SQRT1_2 * (py + pz)];
    return [px * Math.cos(b) - qy * Math.sin(b), qz, px * Math.sin(b) + qy * Math.cos(b)];
  };
  const [c, s] = [-0.5, Math.sqrt(3) / 2];
  const symmetries = [
    (x) => [c * x[0] - s * x[1], s * x[0] + c * x[1], x[2]], // a third of a turn
    (x) => [x[0], -x[1], x[2]],
    (x) => x.map((v) => -v),
  ];
  const { basis, expand } = symmetric(7, 1, symmetries);
  const samples = boxSamples([-h, -h, -h], [h, h, h], [7, 7, 7], place);
  let coefs = basis.start;
  return speeds.map((w) => {
    const solved = relax(samples, basis, coefs, w, basis.start);
    coefs = solved.coefs;
    const all = expand(coefs);
    return { terms: Array.from({ length: all.length / 3 }, (_, i) => [...all.slice(3 * i, 3 * i + 3)]), strain: solved.strain, steps: solved.steps };
  });
}

const ROOF = { rim: CAROUSEL.radius + 0.2, low: 3, top: 4.3, thickness: 0.1 };
const FRAME = { degreeR: 5, degreeH: 4, scale: ROOF.rim };

function frame(speeds) {
  const samples = [];
  const add = (radii, heights, width) => {
    for (const [r, dr] of radii) for (const [h, dh] of heights(r)) samples.push({ x: [r, 0, h], volume: dr * dh * width(r) });
  };
  const ring = (r) => TAU * r;
  add(gauss(8, 0, CAROUSEL.radius), () => gauss(2, 0.22, 0.32), ring);
  add(gauss(2, 0, 0.35), () => gauss(5, 0.32, 3.1), ring);
  const under = (r) => ROOF.top - (r / ROOF.rim) * (ROOF.top - ROOF.low);
  add(gauss(8, 0, ROOF.rim), (r) => gauss(2, under(r) - ROOF.thickness, under(r)), ring);
  add([[ROOF.rim, 0.04]], () => gauss(3, 2.75, 3), ring);
  add([[CAROUSEL.poles, 1]], () => gauss(5, 0.32, 3), () => 6 * Math.PI * 0.04 ** 2);
  return round(samples, FRAME.degreeR, FRAME.degreeH, FRAME.scale, speeds);
}

/** Radius of the frame along the line of a pole, as a polynomial in h. */
function poleLine(frames) {
  const { degreeR, degreeH, scale } = FRAME;
  return (n) => Array.from({ length: degreeH + 1 }, (_, k) => {
    let value = 0;
    for (let i = 0; i <= degreeR; i++) value += frames[n].terms[i * (degreeH + 1) + k][0] * (CAROUSEL.poles / scale) ** (2 * i);
    return (value * CAROUSEL.poles) / scale ** k;
  });
}

const r = CAROUSEL.poles;
const SOLIDS = {
  frame: { motion: 'carousel', kind: 'round', ...FRAME, solve: frame },
  pole: {
    motion: 'carousel', kind: 'solid', degree: 4, scale: 1.5, radius: r, needs: 'frame',
    solve: (speeds, frames) => attached(boxSamples([r - 0.04, 0, 0.32], [r + 0.04, 0.04, 3], [4, 2, 8]), 4, r, 1.5, speeds, { axis: poleLine(frames), mirrored: [1] }),
  },
  horse: {
    motion: 'carousel', kind: 'solid', degree: 5, scale: 1.5, radius: r, needs: 'frame',
    solve: (speeds, frames) => {
      // b points along the motion, which is where horses look
      const samples = CAROUSEL.horse.flatMap(([min, max], i) => boxSamples(min, max, [5, 5, 5], (x) => [x[0] + r, x[1], x[2]]));
      return attached(samples, 5, r, 1.5, speeds, { axis: poleLine(frames) });
    },
  },
  clock: {
    motion: 'carousel', kind: 'solid', degree: 5, scale: 1.5, radius: r, needs: 'frame',
    solve: (speeds, frames) => attached(boxSamples([r - 0.1, 0, 0.9], [r + 0.55, 0.7, 2.3], [5, 4, 5]), 5, r, 1.5, speeds, { axis: poleLine(frames), mirrored: [1] }),
  },
  cube: { motion: 'cube', kind: 'solid', degree: 7, scale: 1, radius: 0, solve: cube },
  disc: {
    motion: 'disc', kind: 'round', degreeR: 6, degreeH: 0, scale: WHEELS.radius,
    solve: (speeds) => round(gauss(12, 0, WHEELS.radius).map(([x, v]) => ({ x: [x, 0, 0], volume: v * x })), 6, 0, WHEELS.radius, speeds),
  },
  brick: {
    motion: 'wheel', kind: 'solid', degree: 5, scale: 0.4, radius: WHEELS.radius - WHEELS.rim / 2,
    solve: (speeds) => {
      const { radius, rim, depth, spokes } = WHEELS;
      const samples = [];
      for (const [x, dx] of gauss(6, radius - rim, radius)) {
        for (const [angle, da] of gauss(5, 0, Math.PI / spokes)) {
          for (const [h, dh] of gauss(3, 0, depth / 2)) samples.push({ x: [x * Math.cos(angle), x * Math.sin(angle), h], volume: x * dx * da * dh });
        }
      }
      return attached(samples, 5, radius - rim / 2, 0.4, speeds, { mirrored: [1, 2] });
    },
  },
};

// --- Main ------------------------------------------------------------------------------------

/** Turning rates divided by c, from 0 to the one at the slowest light. Evenly spread in w² by Chebyshev. */
function speedsFor(name) {
  const movers = new Movers();
  movers.update(0, 1);
  const { rate } = movers.motions[movers.solids[SOLIDS[name].motion]];
  const most = (1.0001 * Math.abs(rate)) ** 2;
  return Array.from({ length: NODES }, (_, i) => Math.sqrt((most * (1 - Math.cos((Math.PI * i) / (NODES - 1)))) / 2));
}

if (!isMainThread) {
  const { name, needed } = workerData;
  parentPort.postMessage(SOLIDS[name].solve(speedsFor(name), needed));
} else {
  const running = {};
  const run = (name) => (running[name] ??= (async () => {
    const { needs } = SOLIDS[name];
    const needed = needs && (await run(needs));
    const worker = new Worker(new URL(import.meta.url), { workerData: { name, needed } });
    return new Promise((done, fail) => worker.once('message', done).once('error', fail));
  })());
  for (const name of Object.keys(SOLIDS)) run(name);
  const lines = [];
  for (const [name, { kind, degree, degreeR, degreeH, scale, radius = 0 }] of Object.entries(SOLIDS)) {
    const solved = await run(name);
    console.log(name.padEnd(6), 'strain at each speed:', solved.map((s) => s.strain.toFixed(4)).join(' '), ' steps:', solved.map((s) => s.steps).join(' '));
    const speeds = speedsFor(name);
    const number = (v) => (Math.abs(v) < 5e-8 ? 0 : Number(v.toPrecision(7)));
    const size = kind === 'round' ? { degreeR, degreeH } : { degree };
    // Only the differences from the resting shape, one list per speed after 0
    const rest = solved[0].terms;
    const change = solved.slice(1).map(({ terms }) => terms.flatMap((t, i) => t.map((v, k) => number(v - rest[i][k]))));
    const header = { kind, ...size, scale, radius, most: speeds.at(-1) ** 2 };
    lines.push(`  ${name}: {\n    ...${JSON.stringify(header)},\n    rest: ${JSON.stringify(rest.flat().map(number))},\n    change: [\n${change.map((c) => `      ${JSON.stringify(c)},`).join('\n')}\n    ],\n  },`);
  }
  const text = `// Generated by tools/make-shapes.mjs. See src/shapes.js for how to read it.\nexport const SHAPES = {\n${lines.join('\n')}\n};\n`;
  writeFileSync(new URL('../src/shapes-data.js', import.meta.url), text);
  console.log(`${(text.length / 1024).toFixed(0)} KB`);
}
