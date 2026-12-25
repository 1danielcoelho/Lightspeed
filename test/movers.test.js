import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOUNCE, Movers, SLIDE_X, TURN_Y, clockSpeed } from '../src/movers.js';
import { CLOCK, MATERIAL_ID, buildHills, buildVillage } from '../src/village.js';
import { contractedPositions } from './reference/tracer.js';

// Same as place() in the vertex shader
function place([x, y, z], [amplitude, pivotHeight], motion, phase, c) {
  const a = amplitude * Math.sin(phase * motion.strides);
  const [dy, dz] = [y - pivotHeight, z];
  if (amplitude) [y, z] = [pivotHeight + dy * Math.cos(a) - dz * Math.sin(a), dy * Math.sin(a) + dz * Math.cos(a)];
  const [cos, sin] = [Math.cos(phase), Math.sin(phase)];
  if (motion.kind === SLIDE_X) return [x + phase, y, z];
  if (motion.kind === BOUNCE) {
    const t = phase - Math.floor(phase);
    const beta = (4 * motion.height * (1 - 2 * t) * motion.rate) / c;
    return [x, y * Math.sqrt(1 - beta * beta) + 4 * motion.height * t * (1 - t), z];
  }
  if (motion.kind === TURN_Y) return [z * sin + x * cos, y, z * cos - x * sin];
  return [x * cos - y * sin, x * sin + y * cos, z];
}

test('no part of any mover reaches light speed, limbs included', () => {
  for (const c of [1, 5, 1e6]) {
    const movers = new Movers();
    const { motions, swings } = movers.mesh;
    movers.update(0, c);
    const shapes = { resting: movers.mesh.positions, contracted: contractedPositions(movers, c) };
    const dt = 1e-5;
    for (let sample = 0; sample < 12; sample++) {
      const before = movers.motions.map((m) => m.phase);
      movers.update(dt, c);
      motions.forEach((index, i) => {
        const motion = movers.motions[index];
        const swing = swings.slice(2 * i, 2 * i + 2);
        for (const [name, positions] of Object.entries(shapes)) {
          const point = positions.slice(3 * i, 3 * i + 3);
          const [p, q] = [before[index], motion.phase].map((phase) => place(point, swing, motion, phase, c));
          const speed = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) / dt;
          assert.ok(speed < c, `motion ${index} moves at ${speed} with c = ${c} when ${name}`);
        }
      });
      for (const motion of movers.motions) motion.phase += 0.037; // look at another pose
    }
  }
});

test('clocks keep time until their own motor fails, and no hand reaches light speed', () => {
  const sizes = (mesh) => [...new Set(mesh.halfWidths.filter((_, i) => mesh.materials[i] === MATERIAL_ID.clockFace))];
  assert.deepEqual(sizes(buildVillage()), [CLOCK.central, CLOCK.tower]);
  assert.deepEqual(sizes(new Movers().mesh), [CLOCK.moving]);
  for (const radius of [CLOCK.central, CLOCK.tower, CLOCK.moving]) {
    const tip = (c) => (2 * Math.PI * CLOCK.tip * radius * clockSpeed(c, radius)) / c;
    const limit = 2 * Math.PI * CLOCK.tip * radius / Math.sqrt(0.75); // where the tip needs twice its usual momentum
    for (const c of [limit * 1.001, 20, 299792458]) assert.equal(clockSpeed(c, radius), 1);
    let last = tip(limit);
    for (let c = limit * 0.99; c >= 1; c *= 0.95) {
      assert.ok(clockSpeed(c, radius) < 1 && tip(c) > last && tip(c) < 1);
      last = tip(c);
    }
  }
});

test('a clock at rest and a moving one differ by time dilation alone while both keep time', () => {
  const movers = new Movers();
  for (let i = 0; i < 1000; i++) movers.update(0.01, 12);
  const carousel = movers.motions[movers.solids.carousel];
  const beta = (carousel.rate * carousel.clockArm) / 12;
  assert.ok(Math.abs(movers.turns.tower - 10) < 1e-9);
  assert.ok(Math.abs(carousel.turns / movers.turns.tower - Math.sqrt(1 - beta * beta)) < 1e-9);
});

test('meshes contain only finite numbers', () => {
  for (const mesh of [buildVillage(), buildHills(), new Movers().mesh]) {
    assert.ok([...mesh.positions, ...mesh.normals].every(Number.isFinite));
  }
});
