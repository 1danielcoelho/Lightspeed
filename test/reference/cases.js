// Viewpoints for the comparison. `run` is the proper velocity (gamma * v) of the camera in m/s,
// `t` how long the movers have been going, `limit` the share of pixels that may be off by more
// than one (2 % by default). It is higher at 0.995c, where the sides and especially the view
// behind are magnified up to 20 times, so that flat triangles visibly stand in for curves.

import { Movers } from '../../src/movers.js';
import { EYE_HEIGHT, Player } from '../../src/player.js';

export const WIDTH = 400;
export const HEIGHT = 225;
export const FOV = 100; // horizontal

const on = { contraction: true, delay: true };
const plaza = [5, 0, 10.5];
export const CASES = {
  'standing, fast light': { at: plaza, yaw: 0.15, run: [0, 0, 0], c: 1e6 },
  'standing, c = 2': { at: plaza, yaw: 0.6, run: [0, 0, 0], c: 2 },
  'standing by the trams, c = 5': { at: [8, 0, 12.5], yaw: 3.3, run: [0, 0, 0], c: 5, t: 1.5 },
  'forward at 0.45c': { at: plaza, yaw: 0.15, run: [0, 0, -10], c: 20 },
  'forward at 0.89c': { at: plaza, yaw: 0.15, run: [0, 0, -10], c: 5 },
  'forward at 0.995c': { at: plaza, yaw: 0.15, run: [0, 0, -10], c: 1, limit: 0.05 },
  'sideways at 0.89c': { at: plaza, yaw: 0.15, run: [10, 0, 0], c: 5 },
  'backward at 0.89c': { at: [2, 0, -6], yaw: 0, run: [0, 0, 10], c: 5 },
  'backward at 0.995c': { at: [2, 0, -6], yaw: 0, run: [0, 0, 10], c: 1, limit: 0.4 },
  'jumping by the trams at 0.89c': { at: [-20, 1, 13.9], yaw: -1.8, run: [9, 4, 0], c: 5, t: 3 },
  'contraction only, 0.89c': {
    at: plaza, yaw: 0.15, run: [0, 0, -10], c: 5, effects: { contraction: true, delay: false },
  },
};

export function setUp({ at, yaw, run, c, t = 1, effects = on }) {
  const movers = new Movers();
  for (let i = 0; i < 100; i++) movers.update(t / 100, c);
  const player = new Player([], at);
  player.w = run;
  player.yaw = yaw;
  player.pitch = 0.05;
  const eye = [at[0], at[1] + EYE_HEIGHT, at[2]];
  return { movers, player, eye, c, effects };
}

/** View direction of a pixel in the camera's frame. Row 0 is the bottom, as in WebGL. */
export function pixelDirection(player, column, row) {
  const half = Math.tan((FOV * Math.PI) / 360);
  const x = ((2 * (column + 0.5)) / WIDTH - 1) * half;
  const y = (((2 * (row + 0.5)) / HEIGHT - 1) * half * HEIGHT) / WIDTH;
  const [cp, sp, cy, sy] = [
    Math.cos(player.pitch), Math.sin(player.pitch), Math.cos(player.yaw), Math.sin(player.yaw),
  ];
  const [vy, vz] = [y * cp + sp, y * sp - cp];
  const d = [x * cy + vz * sy, vy, vz * cy - x * sy];
  const length = Math.hypot(...d);
  return d.map((v) => v / length);
}
