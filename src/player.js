// First-person movement. No DOM or three.js in here, so it can be tested in Node.
//
// The player's state is the proper velocity w = gamma * v rather than v itself. Forces
// change w without limit, while v = w / sqrt(1 + w²/c²) always stays below c.

export const WALK = 3; // m/s, as proper velocity
export const SPRINT = 10;
export const EYE_HEIGHT = 1.65;

const HEIGHT = 1.8;
const HALF_WIDTH = 0.3;
const GRAVITY = 14; // a bit more than real, so jumps don't feel floaty
const JUMP = 5.5;
const GROUND_RESPONSE = 6; // how quickly w approaches its target, 1/s
const AIR_RESPONSE = 1.5;
const MAX_STEP = 1 / 120; // s, keeps each move much smaller than any collider
const WORLD_RADIUS = 70;

export class Player {
  constructor(colliders, position = [0, 0, 0]) {
    this.colliders = colliders; // [{min: [x, y, z], max: [x, y, z]}]
    this.position = [...position]; // centre of the feet
    this.w = [0, 0, 0];
    this.yaw = 0;
    this.pitch = 0;
    this.grounded = false;
  }

  gamma(c) {
    return Math.sqrt(1 + dot(this.w, this.w) / (c * c));
  }

  velocity(c) {
    const g = this.gamma(c);
    return this.w.map((x) => x / g);
  }

  look(dx, dy) {
    this.yaw -= dx;
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - dy));
  }

  /**
   * Advance by `dt` seconds of the player's own time and return how much time passed in the
   * village: gamma times as much, or the same if `dilation` is off.
   * input: {forward, right} in [-1, 1], plus {sprint, jump} booleans. c in m/s.
   */
  update(dt, input, c, dilation = true) {
    const steps = Math.max(1, Math.ceil(dt / MAX_STEP));
    let villageTime = 0;
    for (let i = 0; i < steps; i++) villageTime += this.step(dt / steps, input, c, dilation);
    return villageTime;
  }

  step(dt, input, c, dilation) {
    const length = Math.hypot(input.forward, input.right);
    const speed = (input.sprint ? SPRINT : WALK) / Math.max(1, length);
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const targetX = (input.right * cos - input.forward * sin) * speed;
    const targetZ = (-input.right * sin - input.forward * cos) * speed;

    const blend = 1 - Math.exp(-dt * (this.grounded ? GROUND_RESPONSE : AIR_RESPONSE));
    this.w[0] += (targetX - this.w[0]) * blend;
    this.w[2] += (targetZ - this.w[2]) * blend;
    this.w[1] -= GRAVITY * dt;
    if (input.jump && this.grounded) this.w[1] = JUMP;

    const v = this.velocity(c);
    this.grounded = false;
    const villageTime = dilation ? dt * this.gamma(c) : dt;
    for (const axis of [0, 2, 1]) this.moveAxis(axis, v[axis] * villageTime);

    const r = Math.hypot(this.position[0], this.position[2]);
    if (r > WORLD_RADIUS) {
      this.position[0] *= WORLD_RADIUS / r;
      this.position[2] *= WORLD_RADIUS / r;
    }
    return villageTime;
  }

  moveAxis(axis, delta) {
    if (delta === 0) return;
    const p = this.position;
    p[axis] += delta;

    // Extent of the player's box on each side of `position`
    const below = axis === 1 ? 0 : HALF_WIDTH;
    const above = axis === 1 ? HEIGHT : HALF_WIDTH;
    let hit = false;
    for (const { min, max } of this.colliders) {
      const overlaps =
        p[0] + HALF_WIDTH > min[0] && p[0] - HALF_WIDTH < max[0] &&
        p[1] + HEIGHT > min[1] && p[1] < max[1] &&
        p[2] + HALF_WIDTH > min[2] && p[2] - HALF_WIDTH < max[2];
      if (!overlaps) continue;
      p[axis] = delta > 0 ? min[axis] - above : max[axis] + below;
      hit = true;
    }
    if (axis === 1 && p[1] <= 0) {
      p[1] = 0;
      hit = true;
    }
    if (hit) {
      this.w[axis] = 0;
      if (axis === 1 && delta < 0) this.grounded = true;
    }
  }
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
