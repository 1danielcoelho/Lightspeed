// Everything that moves. Each motion is an explicit function of a single phase, evaluated in
// the vertex shader. That is how the shader can ask where any vertex was when its light left.

import { MeshBuilder } from './mesh.js';
import { SLAT, coefficients, contracted, shapeId } from './shapes.js';
import { BALL, CAROUSEL, CLOCK, CUBE, MATERIAL_ID as M, TRAM, WHEELS, WINDMILL } from './village.js';

export const SLIDE_X = 0; // phase is a distance in metres
export const TURN_Y = 1; // phase is an angle; vertices are relative to the pivot
export const TURN_Z = 2;
export const BOUNCE = 3; // phase counts bounces; the pivot is the lowest position

const TAU = 2 * Math.PI;
const TRAM_LENGTH = 10;
// The speed display, in half-metre wall cells: 4 x 1 m, and below the windows
export const SIGN_START = 11;
export const SIGN_LENGTH = 8;
export const TRAM_RANGE = TRAM.curtain + TRAM_LENGTH / 2 + 1; // fully behind the curtains

// How much harder the motor of a clock can push than its red hand normally needs
const CLOCK_MOTOR = 2;

/**
 * How many turns per second the red hand on a dial of this radius makes, by the clock's own time.
 * A regulator holds it at one. But the motor can only give the tip so much momentum, and near
 * light speed more momentum hardly adds speed, so with slow light the clock falls behind.
 */
export function clockSpeed(c, radius) {
  const perTurn = TAU * CLOCK.tip * radius; // m
  const push = CLOCK_MOTOR * perTurn;
  return Math.min(1, push / Math.sqrt(1 + (push / c) ** 2) / perTurn);
}

export class Movers {
  constructor(quality = 1) {
    this.mesh = new MeshBuilder(quality);
    // kind, pivot, phase
    // speed, radius: intended speed in m/s, measured at this radius
    // strides: limb swings per turn
    // height: of a bounce
    // limit: top speed as a fraction of c, 1 unless there's a reason
    // reach: how far the object's fastest point moves per unit of phase
    // clockArm: how far its clock, if any, moves per unit of phase
    // clockAt: where that clock is on the carousel, as [outwards, forwards, up]
    // rate: current phase per second of village time
    // turns: what its clock shows, in turns of the red hand
    // lap: trams only, see addTram
    this.motions = [];
    this.solids = {}; // index of the motion of each turning solid that shapes.js knows
    this.turns = { central: 0, tower: 0 }; // what the tower clocks show, in turns of the red hand

    for (const lap of [0, 1, 2]) {
      this.addTram(TRAM.tracks[0], 1, M.redPaint, -20, lap);
      this.addTram(TRAM.tracks[1], -1, M.yellowPaint, 25, lap);
    }
    this.addWindmill(WINDMILL);
    this.addCarousel(CAROUSEL);
    this.addCube(CUBE);
    this.addBall(BALL);

    const walkers = [
      // [loop centre x, z, loop radius, direction, start, clothes, trousers]
      [0, 0, 11.4, 1, 0.3, M.redPaint, M.slate],
      [0, 0, 11.4, 1, 0.42, M.bluePaint, M.wood],
      [0, 0, 12.1, -1, 2.6, M.greenPaint, M.slate],
      [0, 0, 11.7, 1, 4.4, M.yellowPaint, M.blackPaint],
      [0, 0, 3.2, -1, 1.0, M.whitePaint, M.slate],
      [6.5, 2, 2.2, 1, 0.0, M.greenPaint, M.wood],
      [6.5, 2, 2.2, 1, 3.1, M.redPaint, M.blackPaint],
      [17, 4, 2.2, -1, 0.8, M.yellowPaint, M.slate],
      [0, -16.5, 1.8, 1, 2.0, M.bluePaint, M.blackPaint],
      [3, 22, 1.4, -1, 5.0, M.whitePaint, M.wood],
    ];
    for (const walker of walkers) this.addWalker(...walker);
    this.addWheels(WHEELS);
    this.measureReach();
  }

  measureReach() {
    const { positions, motions, swings } = this.mesh;
    motions.forEach((index, i) => {
      const motion = this.motions[index];
      const [x, y, z] = positions.slice(3 * i, 3 * i + 3);
      const [amplitude, pivotHeight] = swings.slice(2 * i, 2 * i + 2);
      const arm = { [SLIDE_X]: 1, [TURN_Y]: Math.hypot(x, z), [TURN_Z]: Math.hypot(x, y) }[motion.kind]
        ?? 4 * motion.height; // a parabola is steepest where it hits the ground
      const limb = Math.abs(amplitude) * motion.strides * Math.hypot(y - pivotHeight, z);
      motion.reach = Math.max(motion.reach, arm + limb);
    });
  }

  /** Advance every motion by `dt` seconds of village time. */
  update(dt, c, { dilation = true, contraction = true } = {}) {
    for (const size in this.turns) this.turns[size] += clockSpeed(c, CLOCK[size]) * dt;
    const turns = clockSpeed(c, CLOCK.moving) * dt;
    for (const motion of this.motions) {
      // Cap the fastest point (a sail tip, a swinging foot) below c, and the rest follows
      const fastest = (motion.speed / motion.radius) * motion.reach;
      motion.rate = fastest / Math.sqrt(1 + (fastest / (c * motion.limit)) ** 2) / motion.reach;
      motion.phase += motion.rate * dt;
      if (motion.clockAt) {
        const coefs = coefficients('clock', contraction ? motion.rate / c : 0);
        motion.clockArm = Math.hypot(...contracted('clock', motion.clockAt, coefs).slice(0, 2));
      }
      motion.clockRate = dilation ? Math.sqrt(1 - ((motion.rate * motion.clockArm) / c) ** 2) : 1;
      motion.turns += motion.clockRate * turns;
      const range = { [SLIDE_X]: TRAM_RANGE, [BOUNCE]: 0.5 }[motion.kind] ?? TAU / 2;
      if (motion.phase > range) motion.phase -= 2 * range;
      if (motion.phase < -range) motion.phase += 2 * range;
    }
  }

  begin(motion) {
    this.mesh.motion = this.motions.length;
    this.motions.push({
      strides: 0, radius: 1, phase: 0, reach: 0, clockArm: 0, rate: 0, turns: 0, lap: null, height: 0, limit: 1,
      ...motion,
    });
  }

  /**
   * With slow light you can still see a tram's previous trip after it has started the next one.
   * So each tram is drawn three times, one trip apart, and the shader hides whatever is
   * outside the street.
   */
  addTram(z, direction, paint, phase, lap) {
    this.begin({ kind: SLIDE_X, pivot: [0, 0, z], speed: 12 * direction, phase, lap, clockArm: 1 });
    const [mesh, half, side] = [this.mesh, TRAM_LENGTH / 2, 1.1];
    mesh.box([-half + 0.3, 0.12, -0.9], [half - 0.3, 0.5, 0.9], M.blackPaint, M.blackPaint, false);
    const wall = (column, row, columns) => {
      if (row < 2 && column >= SIGN_START && column < SIGN_START + SIGN_LENGTH) return M.sign;
      const door = column === 9 || column === 10;
      const pillar = column % 4 === 0 || column === columns - 1;
      return row >= 2 && row <= 3 && !pillar ? M.glass : door ? M.slate : paint;
    };
    const [y0, y1] = [0.5, 3.0];
    mesh.quad([-half, y0, side], [half, y0, side], [half, y1, side], [-half, y1, side], wall);
    mesh.quad([half, y0, -side], [-half, y0, -side], [-half, y1, -side], [half, y1, -side], wall);
    const front = (column, row) => (row >= 2 && row <= 3 ? M.glass : paint);
    mesh.quad([half, y0, side], [half, y0, -side], [half, y1, -side], [half, y1, side], front);
    mesh.quad([-half, y0, -side], [-half, y0, side], [-half, y1, side], [-half, y1, -side], front);
    mesh.box([-half, y1, -side], [half, y1 + 0.15, side], M.whitePaint, M.whitePaint, false);
    // A clock on the roof, readable from both sides of the street
    mesh.box([-0.7, y1 + 0.15, -0.3], [0.7, y1 + 1.55, 0.3], M.blackPaint, M.blackPaint, false);
    const [low, high] = [y1 + 0.2, y1 + 1.5];
    mesh.quad([-0.65, low, 0.32], [0.65, low, 0.32], [0.65, high, 0.32], [-0.65, high, 0.32], M.clockFace);
    mesh.quad([0.65, low, -0.32], [-0.65, low, -0.32], [-0.65, high, -0.32], [0.65, high, -0.32], M.clockFace);
  }

  addWindmill({ x, z, axisY, reach }) {
    this.begin({ kind: TURN_Z, pivot: [x, axisY, z + 2.3], speed: 5, radius: reach });
    const mesh = this.mesh;
    mesh.box([-0.2, -0.2, -0.9], [0.2, 0.2, 0.2], M.wood, M.wood, false);
    for (let i = 0; i < 4; i++) {
      const [cos, sin] = [Math.cos((i * TAU) / 4), Math.sin((i * TAU) / 4)];
      mesh.transform = ([px, py, pz]) => [px * cos - py * sin, px * sin + py * cos, pz];
      mesh.spar = [-sin, cos];
      mesh.shape = SLAT;
      mesh.box([-0.08, 0, -0.08], [0.08, reach, 0.08], M.wood, M.wood, false);
      // Sail made of slats, so that bending is easy to see
      const sail = (column, row) => (row % 2 ? M.whitePaint : M.redPaint);
      mesh.quad([0.08, 1, 0], [1.2, 1, 0], [1.2, reach, 0], [0.08, reach, 0], sail);
    }
    mesh.shape = 0;
    mesh.transform = (point) => point;
  }

  /** Balanced on a corner, with a different colour on each side. */
  addCube({ x, y, z, side }) {
    const radius = (side / 2) * Math.SQRT2;
    this.begin({ kind: TURN_Y, pivot: [x, y, z], speed: 1.2, radius });
    this.solids.cube = this.mesh.motion;
    const mesh = this.mesh;
    mesh.shape = shapeId('cube');
    mesh.spar = [1, 0];
    const h = side / 2;
    // Tip the cube's diagonal upright: 45 degrees about x, then atan(1/sqrt(2)) about z
    const [a, b] = [Math.SQRT1_2, Math.atan(Math.SQRT1_2)];
    mesh.transform = ([px, py, pz]) => {
      const [qy, qz] = [a * (py - pz), a * (py + pz)];
      return [px * Math.cos(b) - qy * Math.sin(b), px * Math.sin(b) + qy * Math.cos(b), qz];
    };
    mesh.detail = 2;
    const paints = [M.redPaint, M.greenPaint, M.bluePaint, M.yellowPaint, M.whitePaint, M.brick];
    paints.forEach((paint, i) => {
      // A face looking along +-x, y or z, with a dark frame
      const axis = i >> 1;
      const sign = i % 2 ? -1 : 1;
      const corner = (u, v) => {
        const p = [0, 0, 0];
        [p[axis], p[(axis + 1) % 3], p[(axis + 2) % 3]] = [sign * h, u * sign * h, v * h];
        return p;
      };
      const frame = (column, row, columns, rows) =>
        column % (columns - 1) && row % (rows - 1) ? paint : M.blackPaint;
      mesh.quad(corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), frame, side / 8);
    });
    mesh.shape = 0;
    mesh.detail = 1;
    mesh.transform = (point) => point;
  }

  addBall({ x, z, radius, height }) {
    // The ball is contracted according to its speed at each moment. Near light speed that would
    // make parts of it outrun light when it turns around, so it stays a bit slower.
    this.begin({ kind: BOUNCE, pivot: [x, radius, z], speed: 5, radius: 4 * height, height, limit: 0.85 });
    const paints = [M.redPaint, M.whitePaint, M.bluePaint, M.whitePaint, M.yellowPaint, M.whitePaint];
    this.mesh.normalAt = (p) => p;
    this.mesh.sphere(0, 0, 0, radius, (k, i) => (i === 0 || i === 15 ? M.redPaint : paints[k >> 2]), 24, 16);
    this.mesh.normalAt = null;
  }

  addCarousel({ x, z, radius, poles, horse }) {
    this.begin({ kind: TURN_Y, pivot: [x, 0, z], speed: 2.5, radius, clockAt: [poles + 0.57, 0, 1.6] });
    this.solids.carousel = this.mesh.motion;
    const mesh = this.mesh;
    mesh.shape = shapeId('frame');
    mesh.lathe(0, 0, [[radius, 0.22], [radius, 0.32], [0, 0.32]], 24, M.wood);
    mesh.lathe(0, 0, [[0.35, 0.32], [0.35, 3.1]], 10, M.yellowPaint);
    for (let k = 0; k < 24; k++) {
      // Striped roof
      const [a, b] = [(k / 24) * TAU, ((k + 1) / 24) * TAU];
      const edge = (angle, y) => [(radius + 0.2) * Math.cos(angle), y, (radius + 0.2) * Math.sin(angle)];
      const paint = k % 2 ? M.redPaint : M.whitePaint;
      mesh.quad(edge(b, 3), edge(a, 3), [0, 4.3, 0], [0, 4.3, 0], paint);
      mesh.quad(edge(b, 2.75), edge(a, 2.75), edge(a, 3), edge(b, 3), paint);
    }
    const paints = [M.whitePaint, M.bluePaint, M.blackPaint, M.redPaint, M.greenPaint];
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * TAU;
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      mesh.transform = ([px, py, pz]) => [px * cos + pz * sin, py, -px * sin + pz * cos];
      const r = poles;
      mesh.spar = [cos, -sin];
      mesh.shape = shapeId('pole');
      mesh.lathe(r, 0, [[0.04, 0.32], [0.04, 3]], 6, M.yellowPaint);
      if (i === 0) {
        // One place holds a clock instead of a horse
        mesh.shape = shapeId('clock');
        mesh.box([r - 0.1, 0.9, -0.7], [r + 0.55, 2.3, 0.7], M.blackPaint, M.blackPaint, false);
        mesh.quad([r + 0.57, 0.95, 0.65], [r + 0.57, 0.95, -0.65], [r + 0.57, 2.25, -0.65], [r + 0.57, 2.25, 0.65], M.clockFace);
        continue;
      }
      // Horses face -z, the direction of travel
      const paint = paints[i - 1];
      mesh.shape = shapeId('horse');
      for (const [[a0, b0, h0], [a1, b1, h1]] of horse) mesh.box([r + a0, h0, -b1], [r + a1, h1, -b0], paint, paint, false);
    }
    mesh.shape = 0;
    mesh.transform = (point) => point;
  }

  /**
   * The bricks of the spoked wheel can all get shorter, so gaps open between them. The solid disc
   * can't do that. Its whole rim has to shrink, against the resistance of everything inside it.
   */
  addWheels({ spoked, solid, y, z, radius, rim, depth, spokes }) {
    const mesh = this.mesh;
    const half = depth / 2;
    const at = (r, angle, height) => [r * Math.sin(angle), r * Math.cos(angle), height];
    const step = TAU / spokes;

    this.begin({ kind: TURN_Z, pivot: [spoked, y, z], speed: -2.5, radius });
    this.solids.wheel = mesh.motion;
    for (let k = 0; k < spokes; k++) {
      const [cos, sin] = [Math.cos(k * step), Math.sin(k * step)];
      mesh.spar = [sin, cos];
      mesh.shape = SLAT; // thin across, so it gets narrower the same way
      mesh.transform = ([px, py, pz]) => [px * cos + py * sin, py * cos - px * sin, pz];
      mesh.box([-0.02, 0.05, -0.02], [0.02, radius - rim, 0.02], M.wood, M.wood, false);
      mesh.transform = (point) => point;
      mesh.shape = shapeId('brick');
      this.addArc(at, radius - rim, radius, (k - 0.5) * step, (k + 0.5) * step, half, 4, k % 2 ? M.redPaint : M.whitePaint, true);
    }

    this.begin({ kind: TURN_Z, pivot: [solid, y, z], speed: -2.5, radius });
    this.solids.disc = mesh.motion;
    mesh.spar = [0, 1];
    mesh.shape = shapeId('disc');
    const edge = (radius - rim) / 3;
    for (let k = 0; k < spokes; k++) {
      // Painted like the other wheel
      const [from, to] = [(k - 0.5) * step, (k + 0.5) * step];
      const paint = k % 2 ? M.redPaint : M.whitePaint;
      this.addArc(at, radius - rim, radius, from, to, half, 4, paint, false);
      for (let ring = 0; ring < 3; ring++) {
        this.addArc(at, Math.max(0.001, ring * edge), (ring + 1) * edge, from, to, half, 4, k % 2 ? M.bluePaint : M.yellowPaint, false);
      }
    }
    mesh.shape = 0;
  }

  /** Part of a flat ring. `open` ones have ends, others only the outside. */
  addArc(at, inner, outer, from, to, half, pieces, paint, open) {
    const mesh = this.mesh;
    const width = (to - from) / pieces;
    for (let i = 0; i < pieces; i++) {
      const [p, q] = [from + i * width, from + (i + 1) * width];
      mesh.quad(at(outer, q, half), at(outer, p, half), at(inner, p, half), at(inner, q, half), paint, 0.25);
      mesh.quad(at(outer, p, -half), at(outer, q, -half), at(inner, q, -half), at(inner, p, -half), paint, 0.25);
      mesh.quad(at(outer, q, -half), at(outer, p, -half), at(outer, p, half), at(outer, q, half), paint, 0.25);
      if (open) mesh.quad(at(inner, p, -half), at(inner, q, -half), at(inner, q, half), at(inner, p, half), paint, 0.25);
    }
    if (!open) return;
    mesh.quad(at(inner, from, half), at(outer, from, half), at(outer, from, -half), at(inner, from, -half), paint, 0.25);
    mesh.quad(at(outer, to, half), at(inner, to, half), at(inner, to, -half), at(outer, to, -half), paint, 0.25);
  }

  /** Walking in a circle is just turning about its centre, plus swinging limbs. */
  addWalker(x, z, radius, direction, phase, shirt, trousers) {
    const strideLength = 1.5;
    const strides = Math.round((TAU * radius) / strideLength); // whole number, so the loop is seamless
    this.begin({ kind: TURN_Y, pivot: [x, 0, z], speed: 1.3 * direction, radius, strides, phase });
    const mesh = this.mesh;
    mesh.detail = 2; // people get close, and each side is only one cell
    // Positive turns move towards -z, so that is where a clockwise walker faces
    mesh.transform = ([px, py, pz]) => [radius + px * direction, py, pz * direction];
    const part = (min, max, material) => mesh.box(min, max, material, material, false);

    const [hip, shoulder] = [0.85, 1.4];
    for (const side of [-1, 1]) {
      mesh.swing = [0.5 * side, hip];
      part([side * 0.11 - 0.08, 0.02, -0.09], [side * 0.11 + 0.08, hip, 0.09], trousers);
      mesh.swing = [-0.45 * side, shoulder];
      part([side * 0.29 - 0.06, 0.8, -0.06], [side * 0.29 + 0.06, shoulder, 0.06], shirt);
    }
    mesh.swing = [0, 0];
    part([-0.22, hip, -0.12], [0.22, 1.45, 0.12], shirt);
    part([-0.12, 1.48, -0.13], [0.12, 1.76, 0.12], M.skin);
    part([-0.13, 1.7, -0.11], [0.13, 1.8, 0.14], M.wood); // hair
    mesh.detail = 1;
    mesh.transform = (point) => point;
  }
}
