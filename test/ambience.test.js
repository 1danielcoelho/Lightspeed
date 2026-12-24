import assert from 'node:assert/strict';
import test from 'node:test';
import { Ambience } from '../src/ambience.js';
import { BOUNCE, Movers } from '../src/movers.js';
import { Player } from '../src/player.js';
import { BALL } from '../src/village.js';

const on = { delay: true, contraction: true };

/** Stands still at `at` and collects what there is to hear, with times. */
function listen(at, c, seconds, effects = on, w = [0, 0, 0]) {
  const [movers, player] = [new Movers(), new Player([], at)];
  const ambience = new Ambience(movers);
  player.w = w;
  const [events, trams] = [[], []];
  const dt = 1 / 120;
  for (let time = 0; time < seconds; time += dt) {
    movers.update(dt, c);
    const heard = ambience.update(dt, player, c, effects);
    events.push(...heard.events.map((e) => ({ ...e, time })));
    trams.push(heard.trams);
  }
  return { events, trams, movers };
}

test('the ball is heard bouncing when it is seen bouncing', () => {
  const [c, distance] = [5, 4];
  const { events, movers } = listen([BALL.x, 0, BALL.z + distance], c, 9);
  const times = events.filter((e) => e.name === 'bounce').map((e) => e.time);
  const ball = movers.motions.find((m) => m.kind === BOUNCE);
  assert.ok(times.length >= 2);
  const delay = Math.hypot(distance, 1.65 - BALL.radius) / c;
  // It starts on the ground
  times.forEach((t, i) => assert.ok(Math.abs(t - i / ball.rate - delay) < 0.03, `${t}`));
});

test('people around take about two steps a second each', () => {
  const steps = listen([6.5, 0, 2], 1e6, 10).events.filter((e) => e.name === 'footfall');
  // Two people circle 2.2 m from here, a few more pass by further away
  const close = steps.filter((e) => e.gain > 0.3).length / 10;
  assert.ok(close > 3 && close < 4.5, `${close} steps/s`);
  assert.ok(steps.length / 10 < 16, `${steps.length / 10} steps/s in all`);
});

test('a passing tram changes from high to low pitch and from one side to the other', () => {
  const { trams } = listen([0, 0, 10.5], 20, 9);
  const audible = trams.map(([first]) => first).filter((t) => t.gain > 0.02);
  const [before, after] = [audible[0], audible.at(-1)];
  const beta = 12 / Math.hypot(12, 20);
  assert.ok(before.pitch > 1.4 && before.pitch < Math.sqrt((1 + beta) / (1 - beta)) + 0.01, `${before.pitch}`);
  assert.ok(after.pitch < 0.7, `${after.pitch}`);
  assert.ok(before.pan * after.pan < -0.5);
});

test('sounds stay finite in extreme cases', () => {
  for (const effects of [on, { delay: false, contraction: true }, { delay: false, contraction: false }]) {
    const { events, trams } = listen([0, 0, 14], 1, 4, effects, [10, 0, 0]);
    const numbers = [...events, ...trams.flat()].flatMap(({ gain, pan, pitch = 1 }) => [gain, pan, pitch]);
    assert.ok(numbers.every(Number.isFinite));
  }
});
