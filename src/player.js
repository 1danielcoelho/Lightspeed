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
const FULL_JUMP_C = 8; // m/s; with slower light, jumps get lower but take as long
const GROUND_RESPONSE = 6; // how quickly w approaches its target, 1/s
const AIR_RESPONSE = 1.5;
const KNEES = 10; // 1/s, how quickly the eyes follow the feet when jumping and landing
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

    // Feet can stop dead, but eyes can't: knees soften jumps and landings. What you see depends
    // on how the eyes move, so everything below reports their motion.
    this.eyeY = position[1] + EYE_HEIGHT;
    this.eyeW = 0;
  }

  get eye() {
    return [this.position[0], this.eyeY, this.position[2]];
  }

  gamma(c) {
    return Math.sqrt(1 + (this.w[0] ** 2 + this.eyeW ** 2 + this.w[2] ** 2) / (c * c));
  }

  velocity(c) {
    const g = this.gamma(c);
    return [this.w[0] / g, this.eyeW / g, this.w[2] / g];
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
    // Blend rapidities rather than w. It's the same thing when light is fast, but with slow
    // light it spreads the change in the view evenly instead of cramming it into one frame.
    const from = toRapidity(this.w[0], this.w[2], c);
    const to = toRapidity(targetX, targetZ, c);
    [this.w[0], this.w[2]] = fromRapidity(
      from[0] + (to[0] - from[0]) * blend, from[1] + (to[1] - from[1]) * blend, c,
    );
    const slowLight = Math.min(1, c / FULL_JUMP_C);
    this.w[1] -= GRAVITY * slowLight * dt;
    if (input.jump && this.grounded) this.w[1] = JUMP * slowLight;

    // Distance covered per unit of proper velocity
    const villageTime = dilation ? dt * this.gamma(c) : dt;
    const scale = villageTime / this.gamma(c);
    this.grounded = false;
    for (const axis of [0, 2, 1]) this.moveAxis(axis, this.w[axis] * scale);

    // Critically damped spring
    const offset = this.position[1] + EYE_HEIGHT - this.eyeY;
    this.eyeW += (KNEES * KNEES * offset + 2 * KNEES * (this.w[1] - this.eyeW)) * dt;
    this.eyeY += this.eyeW * scale;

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

function toRapidity(x, z, c) {
  const w = Math.hypot(x, z);
  const k = w > 0 ? (c * Math.asinh(w / c)) / w : 1;
  return [x * k, z * k];
}

function fromRapidity(x, z, c) {
  const r = Math.hypot(x, z);
  const k = r > 0 ? (c * Math.sinh(r / c)) / r : 1;
  return [x * k, z * k];
}
