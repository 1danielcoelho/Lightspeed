import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Player, SPRINT } from '../src/player.js';
import { buildVillage } from '../src/village.js';

const still = { forward: 0, right: 0, sprint: false, jump: false };
const sprint = { ...still, forward: 1, sprint: true };
const speed = (player, c) => Math.hypot(...player.velocity(c));

test('sprinting approaches c but never reaches it', () => {
  for (const c of [1, 3, 20, 299792458]) {
    const player = new Player([]);
    for (let i = 0; i < 300; i++) {
      player.update(1 / 60, { ...sprint, jump: i % 50 === 0 }, c);
      assert.ok(speed(player, c) < c);
    }
  }
});

test('speed is the usual one when light is fast, and w / gamma when it is slow', () => {
  for (const c of [1, 299792458]) {
    const player = new Player([]);
    for (let i = 0; i < 300; i++) player.update(1 / 60, sprint, c);
    const expected = SPRINT / Math.sqrt(1 + (SPRINT / c) ** 2);
    assert.ok(Math.abs(speed(player, c) - expected) < 1e-3 * expected);
  }
});

test('diagonal movement is not faster', () => {
  const player = new Player([]);
  for (let i = 0; i < 300; i++) player.update(1 / 60, { ...sprint, right: 1 }, 1e6);
  assert.ok(Math.abs(speed(player, 1e6) - SPRINT) < 0.01);
});

test('jumping leaves the ground and lands again', () => {
  const player = new Player([]);
  player.update(1 / 60, still, 20);
  let peak = 0;
  for (let i = 0; i < 120; i++) {
    player.update(1 / 60, { ...still, jump: i === 0 }, 20);
    peak = Math.max(peak, player.position[1]);
  }
  assert.ok(peak > 0.7 && peak < 1.5, `peak ${peak}`);
  assert.equal(player.position[1], 0);
  assert.ok(player.grounded);
});

test('the view never changes speed abruptly, however slow light is', () => {
  for (const c of [1, 3, 8, 30]) {
    const player = new Player([]);
    player.update(1 / 60, still, c);
    let before = [...player.velocity(c)];
    for (let i = 0; i < 240; i++) {
      const input = i > 20 && i < 120 ? { ...sprint, jump: i > 60 } : still;
      player.update(1 / 60, input, c);
      const after = player.velocity(c);
      // Relative speed of the camera between two frames
      const [a, b] = [before, after].map((v) => v.map((x) => x / c));
      const g = (v) => 1 / Math.sqrt(1 - v.reduce((sum, x) => sum + x * x, 0));
      const relative = g(a) * g(b) * (1 - a.reduce((sum, x, k) => sum + x * b[k], 0));
      const change = Math.sqrt(Math.max(0, 1 - 1 / relative ** 2));
      assert.ok(change < 0.4, `${change.toFixed(2)}c in one frame at c = ${c}`);
      before = [...after];
    }
  }
});

test('village time runs ahead of yours by a factor gamma, unless dilation is off', () => {
  const player = new Player([]);
  const c = 5;
  player.w = [0, 0, -10];
  let village = 0;
  for (let i = 0; i < 300; i++) village += player.update(1 / 60, sprint, c);
  assert.ok(Math.abs(village / 5 - Math.hypot(1, SPRINT / c)) < 0.01);
  assert.ok(Math.abs(player.update(1, sprint, c, false) - 1) < 1e-9);
});

test('running around the village at random never ends up inside anything', () => {
  const { colliders } = buildVillage();
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const c of [2, 1e6]) {
    const player = new Player(colliders, [0, 0, 11]);
    for (let i = 0; i < 20000; i++) {
      if (i % 40 === 0) player.yaw = random() * 7;
      player.update(1 / 30, { ...sprint, jump: random() < 0.1 }, c);
      const [x, y, z] = player.position;
      const inside = colliders.some(({ min, max }) =>
        x > min[0] && x < max[0] && y > min[1] - 1.7 && y < max[1] && z > min[2] && z < max[2]);
      assert.ok(!inside && y >= 0, `at ${player.position}`);
    }
  }
});
