// Viewpoints for the comparison. `run` is the proper velocity (gamma * v) of the camera in m/s,
// `t` how long the movers have been going.

import { Movers } from '../../src/movers.js';
import { Player } from '../../src/player.js';

export const WIDTH = 400;
export const HEIGHT = 225;
export const FOV = 100; // horizontal

const on = { contraction: true, delay: true, doppler: true, beaming: true };
const plaza = [5, 0, 10.5];
export const CASES = {
  'standing, fast light': { at: plaza, yaw: 0.15, run: [0, 0, 0], c: 1e6 },
  'standing, c = 2': { at: plaza, yaw: 0.6, run: [0, 0, 0], c: 2 },
  'standing by the trams, c = 5': { at: [8, 0, 12.5], yaw: 3.3, run: [0, 0, 0], c: 5, t: 1.5 },
  'forward at 0.45c': { at: plaza, yaw: 0.15, run: [0, 0, -10], c: 20 },
  'forward at 0.89c': { at: plaza, yaw: 0.15, run: [0, 0, -10], c: 5 },
  'forward at 0.995c': { at: plaza, yaw: 0.15, run: [0, 0, -10], c: 1 },
  'sideways at 0.89c': { at: plaza, yaw: 0.15, run: [10, 0, 0], c: 5 },
  'backward at 0.89c': { at: [2, 0, -6], yaw: 0, run: [0, 0, 10], c: 5 },
  'backward at 0.995c': { at: [2, 0, -6], yaw: 0, run: [0, 0, 10], c: 1 },
  'cube and ball, c = 3': { at: [5.5, 0, 9.5], yaw: 0.05, run: [2, 0, -3], c: 3, t: 2.1 },
  // The nearest part is seen to bounce first
  'ball halfway through a bounce, c = 5': { at: [2.6, 0, 7.6], yaw: 0, pitch: -0.55, run: [0, 0, 0], c: 5, t: 0.4 },
  'under the windmill, c = 2.4': { at: [6.5, 0, -10.8], yaw: 0.1, pitch: 0.9, run: [0, 0, 0], c: 2.4, t: 5 },
  'running past the windmill, c = 1': { at: [9, 0, -7], yaw: 0.35, pitch: 0.6, run: [-1, 0, -1], c: 1, t: 9 },
  'by the carousel, c = 1': { at: [-3.2, 0, 7.4], yaw: 0.75, run: [0, 0, 0], c: 1, t: 3 },
  'by the carousel, c = 3': { at: [-3.2, 0, 7.4], yaw: 0.75, run: [0, 0, 0], c: 3, t: 3 },
  'by the cube, c = 1': { at: [6.2, 0, 6.6], yaw: -1.5, pitch: 0.1, run: [0, 0, 0], c: 1, t: 2.1 },
  'by the wheels, c = 1': { at: [7.8, 0, -0.6], yaw: 0, run: [0, 0, 0], c: 1, t: 3 },
  'by the wheels, c = 3': { at: [7.8, 0, -0.6], yaw: 0, run: [0, 0, 0], c: 3, t: 3 },
  'jumping by the trams at 0.89c': { at: [-20, 1, 13.9], yaw: -1.8, run: [9, 4, 0], c: 5, t: 3 },
  'contraction only, 0.89c': {
    at: plaza, yaw: 0.15, run: [0, 0, -10], c: 5, effects: { ...on, delay: false },
  },
};

export function setUp({ at, yaw, pitch = 0.05, run, c, t = 1, effects = on }, quality) {
  const movers = new Movers(quality);
  for (let i = 0; i < 100; i++) movers.update(t / 100, c);
  const player = new Player([], at);
  player.w = run;
  player.eyeW = run[1];
  player.yaw = yaw;
  player.pitch = pitch;
  return { movers, player, eye: player.eye, c, effects };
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
