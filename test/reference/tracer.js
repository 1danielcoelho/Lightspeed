// Reference renderer: slow, simple, and deliberately different from the real one.
//
// The page moves vertices to where they appear. This goes the other way: it takes a pixel's
// view ray in the camera's frame, turns it into a path through the village's space and time
// with a Lorentz matrix, and follows it until it hits a triangle. There is no subdivision
// error and no solving for emission times. Lengths are metres, times are metres of light
// travel, and the camera is at time 0.

import { BOUNCE, SLIDE_X, TURN_Y, TRAM_RANGE } from '../../src/movers.js';
import { SHAPES } from '../../src/shapes-data.js';
import { SLAT, coefficients, contracted, shapeId } from '../../src/shapes.js';
import { FLAT_RADIUS, TRAM } from '../../src/village.js';

const add = (a, b, s = 1) => [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const FAR = 1000;

/** Matrix taking (t, x, y, z) from the frame moving with velocity `beta` to the village. */
export function lorentzMatrix(beta) {
  const b2 = dot(beta, beta);
  const g = 1 / Math.sqrt(1 - b2);
  const m = [[g, g * beta[0], g * beta[1], g * beta[2]]];
  for (let i = 0; i < 3; i++) {
    m.push([g * beta[i]]);
    for (let j = 0; j < 3; j++) {
      m[i + 1].push((i === j ? 1 : 0) + (b2 > 0 ? ((g - 1) * beta[i] * beta[j]) / b2 : 0));
    }
  }
  return m;
}

/**
 * Path seen along camera direction `d`, as {a, b}: the point at distance s is `a * s` away from
 * the camera, at time `b * s`. With `delay` it is a light ray (b = -1), without it the
 * camera's "now".
 */
export function viewPath(d, matrix, delay = true) {
  const event = [delay ? -1 : 0, ...d];
  const [t, ...x] = matrix.map((row) => row.reduce((sum, m, i) => sum + m * event[i], 0));
  const length = Math.hypot(...x);
  return { a: x.map((v) => v / length), b: t / length };
}

/** Triangles in a bounding volume hierarchy. `rest` are the positions before any contraction. */
export class Triangles {
  constructor(positions, indices, materials, rest = positions) {
    Object.assign(this, { positions, indices, materials, rest });
    const count = indices.length / 3;
    const corner = (tri, k) => positions.slice(3 * indices[3 * tri + k], 3 * indices[3 * tri + k] + 3);
    const boxes = [];
    this.data = new Float64Array(9 * count); // corner, edge 1, edge 2
    for (let i = 0; i < count; i++) {
      const [p, q, r] = [0, 1, 2].map((k) => corner(i, k));
      this.data.set([...p, ...add(q, p, -1), ...add(r, p, -1)], 9 * i);
      boxes.push([0, 1, 2].flatMap((k) => [Math.min(p[k], q[k], r[k]), Math.max(p[k], q[k], r[k])]));
    }
    const build = (items) => {
      const box = [0, 1, 2].flatMap((k) => [
        items.reduce((m, i) => Math.min(m, boxes[i][2 * k]), Infinity) - 1e-7,
        items.reduce((m, i) => Math.max(m, boxes[i][2 * k + 1]), -Infinity) + 1e-7,
      ]);
      if (items.length <= 4) return { box, items };
      const size = [0, 1, 2].map((k) => box[2 * k + 1] - box[2 * k]);
      const k = size.indexOf(Math.max(...size));
      items.sort((i, j) => boxes[i][2 * k] + boxes[i][2 * k + 1] - boxes[j][2 * k] - boxes[j][2 * k + 1]);
      const half = items.length >> 1;
      return { box, children: [build(items.slice(0, half)), build(items.slice(half))] };
    };
    this.root = build([...Array(count).keys()]);
    const b = this.root.box;
    this.centre = [0, 1, 2].map((k) => (b[2 * k] + b[2 * k + 1]) / 2);
    this.radius = Math.hypot(b[1] - b[0], b[3] - b[2], b[5] - b[4]) / 2;
  }

  /**
   * First hit of o + d * s for s in [min, max], as {s, material, position, place} or null.
   * `place` is the point itself, `position` is where it would be without contraction.
   */
  hit(o, d, min, max) {
    let best = max;
    let found = -1;
    const stack = [this.root];
    while (stack.length) {
      const node = stack.pop();
      let [near, far] = [min, best];
      for (let k = 0; k < 3; k++) {
        const inverse = 1 / d[k];
        let s0 = (node.box[2 * k] - o[k]) * inverse;
        let s1 = (node.box[2 * k + 1] - o[k]) * inverse;
        if (s0 > s1) [s0, s1] = [s1, s0];
        if (s0 > near) near = s0;
        if (s1 < far) far = s1;
      }
      if (near > far) continue;
      if (node.children) stack.push(...node.children);
      else {
        for (const tri of node.items) {
          const s = this.hitTriangle(9 * tri, o, d);
          if (s >= min && s <= best) [best, found] = [s, tri];
        }
      }
    }
    if (found < 0) return null;
    const place = add(o, d, best);
    const position = this.rest === this.positions ? place : this.atRest(found, place);
    return { s: best, material: this.materials[this.indices[3 * found]], position, place };
  }

  atRest(tri, place) {
    const t = this.data.subarray(9 * tri, 9 * tri + 9);
    const [u, v] = [t.subarray(3, 6), t.subarray(6, 9)];
    const p = add(place, t, -1);
    const [uu, uv, vv, pu, pv] = [dot(u, u), dot(u, v), dot(v, v), dot(p, u), dot(p, v)];
    const det = uu * vv - uv * uv;
    const [i, j] = [(pu * vv - pv * uv) / det, (pv * uu - pu * uv) / det];
    const [a, b, c] = [0, 1, 2].map((k) => this.rest.slice(3 * this.indices[3 * tri + k], 3 * this.indices[3 * tri + k] + 3));
    return add(add(a, add(b, a, -1), i), add(c, a, -1), j);
  }

  hitTriangle(i, o, d) {
    const t = this.data;
    const [ax, ay, az] = [t[i + 3], t[i + 4], t[i + 5]];
    const [bx, by, bz] = [t[i + 6], t[i + 7], t[i + 8]];
    const px = d[1] * bz - d[2] * by, py = d[2] * bx - d[0] * bz, pz = d[0] * by - d[1] * bx;
    const det = ax * px + ay * py + az * pz;
    if (det === 0) return NaN;
    const x = o[0] - t[i], y = o[1] - t[i + 1], z = o[2] - t[i + 2];
    const u = (x * px + y * py + z * pz) / det;
    if (u < 0 || u > 1) return NaN;
    const qx = y * az - z * ay, qy = z * ax - x * az, qz = x * ay - y * ax;
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
    if (v < 0 || u + v > 1) return NaN;
    return (bx * qx + by * qy + bz * qz) / det;
  }
}

/** Splits a mover mesh into bodies that share a motion and a limb swing. */
export function toBodies(movers, c) {
  const { mesh, motions } = movers;
  const groups = new Map();
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const v = mesh.indices[i];
    if (motions[mesh.motions[v]].lap) continue; // copies for the page's benefit
    const swing = mesh.swings.slice(2 * v, 2 * v + 2);
    const key = `${mesh.motions[v]} ${swing}`;
    if (!groups.has(key)) groups.set(key, { index: mesh.motions[v], swing, indices: [] });
    groups.get(key).indices.push(...mesh.indices.slice(i, i + 3));
  }
  const positions = contractedPositions(movers, c);
  return [...groups.values()].map(({ index, swing, indices }) => ({
    index,
    swing,
    motion: motions[index],
    rate: motions[index].rate / c,
    triangles: new Triangles(positions, indices, mesh.materials, mesh.positions),
  }));
}

/** Vertices of all turning solids, moved to where they are while turning. */
export function contractedPositions({ mesh, motions }, c) {
  const names = Object.keys(SHAPES);
  const positions = [...mesh.positions];
  const known = {}; // coefficients of each shape
  mesh.shapes.forEach((shape, i) => {
    if (!shape) return;
    const { kind, rate } = motions[mesh.motions[i]];
    const upright = kind === TURN_Y;
    const [x, y, z] = positions.slice(3 * i, 3 * i + 3);
    const [plane, height] = upright ? [[x, z], y] : [[x, y], z];
    const spar = mesh.spars.slice(2 * i, 2 * i + 2);
    let [out, across] = onSpar(plane, spar);
    let h = height;
    if (shape === SLAT) across = slatEnd(across, out, rate / c);
    else {
      const name = names.find((n) => shapeId(n) === shape);
      known[name] ??= coefficients(name, rate / c);
      [out, across, h] = contracted(name, [out, across, h], known[name]);
    }
    const [p, q] = offSpar(out, across, spar);
    positions.splice(3 * i, 3, ...(upright ? [p, h, q] : [p, q, h]));
  });
  return positions;
}

/** First thing on the path from `eye`: {s, material, motion, position}, position in body space. */
export function trace(eye, path, staticTriangles, bodies) {
  let best = { s: FAR, material: -1, motion: -1, position: path.a };
  const consider = (hit, motion, body) => {
    if (hit && hit.s < best.s) best = { ...hit, motion, body };
  };
  if (path.a[1] < 0) {
    const s = -eye[1] / path.a[1];
    const position = add(eye, path.a, s);
    if (Math.hypot(position[0], position[2]) < FLAT_RADIUS) consider({ s, material: -2, position }, -1);
  }
  consider(staticTriangles.hit(eye, path.a, 0, best.s), -1);
  for (const body of bodies) {
    if (body.motion.kind === SLIDE_X) traceSliding(eye, path, body, best.s, consider);
    else consider(traceTurning(eye, path, body, best.s), body.index, body);
  }
  return best;
}

/** In a tram's own frame the tram is at rest and the path is still a straight line. */
function traceSliding(eye, { a, b }, body, max, consider) {
  const { motion, rate, triangles, index } = body;
  const gamma = 1 / Math.sqrt(1 - rate * rate);
  // Only the part of the path between the sheds
  let [min, end] = [0, max];
  const ends = [(-TRAM.curtain - eye[0]) / a[0], (TRAM.curtain - eye[0]) / a[0]].sort((p, q) => p - q);
  min = Math.max(min, ends[0]);
  end = Math.min(end, ends[1]);
  for (let trip = -4; trip <= 4 && min < end; trip++) {
    const x = eye[0] - (motion.phase + trip * 2 * TRAM_RANGE);
    const origin = [gamma * x, eye[1] - motion.pivot[1], eye[2] - motion.pivot[2]];
    const direction = [gamma * (a[0] - rate * b), a[1], a[2]];
    consider(triangles.hit(origin, direction, min, end), index, body);
  }
}

/** Height of a bouncing ball and its flattening due to its speed. */
function bounce(motion, rate, phase) {
  const t = phase - Math.floor(phase);
  const beta = 4 * motion.height * (1 - 2 * t) * rate;
  return { y: 4 * motion.height * t * (1 - t), squash: Math.sqrt(1 - beta * beta) };
}

/**
 * Length of a slat on a turning windmill, as measured by the slat itself, from the spar to where
 * it is `s` away from it in the village. `h` is how far up the spar it is fixed. Every small
 * piece is measured in the frame it is momentarily at rest in.
 */
export function slatLength(s, h, rate) {
  const STEPS = 16;
  let sum = 0;
  for (let i = 0; i <= STEPS; i++) {
    const x = (s * i) / STEPS;
    const along = rate * h; // the part of the velocity along the slat
    const gamma2 = 1 / Math.max(1 - rate * rate * (h * h + x * x), 1e-6);
    sum += Math.sqrt(1 + gamma2 * along * along) * (i === 0 || i === STEPS ? 1 : i % 2 ? 4 : 2);
  }
  return (sum * s) / (3 * STEPS);
}

/** The inverse: how far from the spar a slat reaches that is `length` long at rest. */
function slatEnd(length, h, rate) {
  let [low, high] = [Math.min(0, length), Math.max(0, length)];
  for (let i = 0; i < 50; i++) {
    const s = (low + high) / 2;
    if (slatLength(s, h, rate) < length) low = s;
    else high = s;
  }
  return low;
}

/** Splits a point of a sail into its place along the spar and across it. */
function onSpar([x, y], [sx, sy]) {
  return [x * sx + y * sy, x * sy - y * sx];
}

function offSpar(h, s, [sx, sy]) {
  return [h * sx + s * sy, h * sy - s * sx];
}

/** Seen from an accelerating body the path is curved, so follow it in short straight pieces. */
function traceTurning(eye, { a, b }, { motion, rate, swing, triangles }, max) {
  const STEP = 0.04;
  // How fast path and body can approach, relative to light. The ball is measured unsquashed,
  // which makes distances look up to twice as long.
  const closing = motion.kind === BOUNCE ? 4.4 : 2.2;
  const start = add(eye, motion.pivot, -1);
  const toBody = (s) => {
    const phase = motion.phase + rate * b * s;
    let [x, y, z] = add(start, a, s);
    const [cos, sin] = [Math.cos(phase), Math.sin(phase)];
    if (motion.kind === BOUNCE) {
      const { y: height, squash } = bounce(motion, rate, phase);
      y = (y - height) / squash;
    } else if (motion.kind === TURN_Y) [z, x] = [z * cos + x * sin, x * cos - z * sin];
    else [x, y] = [x * cos + y * sin, y * cos - x * sin];
    if (swing[0]) {
      const angle = swing[0] * Math.sin(phase * motion.strides);
      const [c, s2, dy] = [Math.cos(angle), Math.sin(angle), y - swing[1]];
      [y, z] = [swing[1] + dy * c + z * s2, z * c - dy * s2];
    }
    return [x, y, z];
  };
  // The whole body stays within `reach` of its pivot, so only that part of the path matters
  const reach = Math.hypot(...triangles.centre) + triangles.radius + motion.height + 1;
  const middle = -dot(start, a);
  const half = Math.sqrt(reach * reach - dot(start, start) + middle * middle);
  if (Number.isNaN(half)) return null;
  max = Math.min(max, middle + half);

  let s = Math.max(0, middle - half);
  while (s < max) {
    const p = toBody(s);
    const gap = Math.hypot(...add(p, triangles.centre, -1)) - triangles.radius;
    if (gap > 0) {
      s += Math.max(gap / closing, 1e-3);
      continue;
    }
    const [from, to] = [p, toBody(s + STEP)];
    const hit = triangles.hit(from, add(to, from, -1), 0, 1);
    if (hit) return { ...hit, s: s + hit.s * STEP };
    s += STEP;
  }
  return null;
}

/** Where a contracted point of a body is in the village when the phase is `phase`. */
function placeInVillage([x, y, z], { motion, rate, swing }, phase) {
  if (swing[0]) {
    const angle = swing[0] * Math.sin(phase * motion.strides);
    const dy = y - swing[1];
    [y, z] = [swing[1] + dy * Math.cos(angle) - z * Math.sin(angle), dy * Math.sin(angle) + z * Math.cos(angle)];
  }
  const [cos, sin] = [Math.cos(phase), Math.sin(phase)];
  if (motion.kind === SLIDE_X) x += phase;
  else if (motion.kind === BOUNCE) {
    const { y: height, squash } = bounce(motion, rate, phase);
    y = y * squash + height;
  } else if (motion.kind === TURN_Y) [z, x] = [z * cos - x * sin, z * sin + x * cos];
  else [x, y] = [x * cos - y * sin, x * sin + y * cos];
  return [x, y, z];
}

/**
 * Frequency seen over frequency sent, from the invariant product of the light's four-momentum
 * with the four-velocity of whatever sent it.
 */
export function dopplerFactor(d, matrix, hit) {
  const [energy, ...momentum] = matrix.map((row) => row[0] - row[1] * d[0] - row[2] * d[1] - row[3] * d[2]);
  let velocity = [0, 0, 0];
  if (hit.motion >= 0) {
    const { body } = hit;
    const phase = body.motion.phase - body.rate * hit.s;
    const h = 1e-4;
    const [p, q] = [h, -h].map((dt) => placeInVillage(hit.place, body, phase + body.rate * dt));
    velocity = add(p, q, -1).map((v) => v / (2 * h));
  }
  const gamma = 1 / Math.sqrt(1 - dot(velocity, velocity));
  return 1 / (gamma * (energy - dot(momentum, velocity)));
}
