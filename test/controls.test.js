import assert from 'node:assert/strict';
import test from 'node:test';
import { Footsteps } from '../src/audio.js';
import { joystick } from '../src/input.js';
import { Player } from '../src/player.js';
import { Resolution } from '../src/resolution.js';

test('the joystick goes from standing to walking to sprinting', () => {
  assert.equal(Math.hypot(joystick(0, 0).right, joystick(0, 0).forward), 0);
  const slow = joystick(0, -20);
  assert.ok(slow.forward > 0 && slow.forward < 0.5 && !slow.sprint);
  const walk = joystick(40, -40);
  assert.ok(Math.abs(Math.hypot(walk.right, walk.forward) - 1) < 1e-9 && !walk.sprint);
  assert.ok(joystick(-90, 0).sprint && joystick(-90, 0).right === -1);
});

function listen(seconds, input, c) {
  const [player, footsteps, heard] = [new Player([]), new Footsteps(), []];
  for (let i = 0; i < seconds * 60; i++) {
    player.update(1 / 60, typeof input === 'function' ? input(i / 60) : input, c);
    heard.push(footsteps.update(1 / 60, player));
  }
  return (name) => heard.filter((h) => h === name).length;
}

test('steps sound at a natural pace at any speed of light', () => {
  const still = { forward: 0, right: 0, sprint: false, jump: false };
  for (const c of [1, 5, 299792458]) {
    assert.equal(listen(4, still, c)('step'), 0);
    const walking = listen(10, { ...still, forward: 1 }, c)('step') / 10;
    const sprinting = listen(10, { ...still, forward: 1, sprint: true }, c)('step') / 10;
    assert.ok(walking > 1.3 && walking < 2.2, `${walking} steps/s walking at c = ${c}`);
    assert.ok(sprinting > 2.5 && sprinting < 3.6, `${sprinting} steps/s sprinting at c = ${c}`);
  }
});

test('one jump makes one jump sound and one landing', () => {
  for (const c of [1, 20]) {
    const heard = listen(3, (t) => ({ forward: 0, right: 0, sprint: false, jump: t > 1 && t < 1.1 }), c);
    assert.deepEqual([heard('jump'), heard('land'), heard('step')], [1, 1, 0]);
  }
});

/** Runs frames at rate(ratio) per second and returns the pixel ratio it ends up with. */
function settle(start, rate) {
  const resolution = new Resolution(start);
  for (let t = 0; t < 20; t += 1 / rate(resolution.ratio)) resolution.update(1 / rate(resolution.ratio));
  return resolution.ratio;
}

test('resolution drops only when that helps', () => {
  assert.equal(settle(2, () => 60), 2);
  assert.equal(settle(2, () => 30), 2); // capped by something else
  const limited = settle(2, (ratio) => 80 / ratio ** 2); // limited by pixels
  assert.ok(limited >= 1 && limited < 1.5, `${limited}`);
});
