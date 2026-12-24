// What the village sounds like from where the player is: who takes a step, when the ball
// bounces, and how the trams rumble. No audio in here, that's audio.js.
//
// Nothing can be heard before it is seen, so with slow light ordinary sound would make no
// sense. Here sound travels with the light: you hear a bounce exactly when you see it.

import { BOUNCE, SLIDE_X, TRAM_RANGE } from './movers.js';
import { TRAM } from './village.js';

const FAINTEST = 0.02; // quieter events are skipped
const SHORTEST_GAP = 0.05; // s between two events of the same source
const RAIL = 12; // m between the joints that make trams go clack
const BOGIES = [-3.2, 3.2]; // where a tram's wheels are

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** Turns a steadily changing number into a tick every time it passes a whole number. */
class Ticker {
  tick(value, dt) {
    const fraction = value - Math.floor(value);
    // A jump to the other end. This also ignores phases wrapping around.
    const passed = this.last !== undefined && Math.abs(fraction - this.last) > 0.5;
    this.last = fraction;
    this.wait = Math.max(0, (this.wait ?? 0) - dt);
    if (!passed || this.wait > 0) return false;
    this.wait = SHORTEST_GAP;
    return true;
  }
}

export class Ambience {
  constructor({ motions }) {
    this.sources = motions
      .filter((m) => m.strides > 0 || m.kind === BOUNCE)
      .map((motion) => ({ motion, ticker: new Ticker(), delay: 0 }));
    const trams = motions.filter((m) => m.kind === SLIDE_X);
    this.trams = [...new Set(trams.map((m) => m.pivot[2]))].map((track) => ({
      laps: trams.filter((m) => m.pivot[2] === track),
      tickers: BOGIES.map(() => new Ticker()),
    }));
  }

  /**
   * Returns {events: [{name, gain, pan}], trams: [{gain, pan, pitch}]}. `dt` is the player's
   * time since the last call.
   */
  update(dt, player, c, { delay, contraction }) {
    this.eye = player.eye;
    this.beta = player.velocity(c).map((v) => v / c);
    this.gamma = player.gamma(c);
    this.right = [Math.cos(player.yaw), 0, -Math.sin(player.yaw)];
    this.moved = delay && contraction; // directions change with the player's speed
    const events = [];
    for (const source of this.sources) {
      const { motion } = source;
      // The movers never reach c, so repeating this converges. It continues where it left off.
      let phase;
      let r;
      for (let i = 0; i < 8; i++) {
        phase = motion.phase - (motion.rate * source.delay) / c;
        r = minus(place(motion, phase), this.eye);
        source.delay = delay ? Math.hypot(...r) : 0;
      }
      const ball = motion.kind === BOUNCE;
      // Feet land when the legs are furthest apart, twice per stride
      const ticks = ball ? phase : (phase * motion.strides) / Math.PI + 0.5;
      if (!source.ticker.tick(ticks, dt)) continue;
      const heard = this.hear(r, ball ? 3 : 2);
      if (heard.gain > FAINTEST) events.push({ name: ball ? 'bounce' : 'footfall', ...heard });
    }
    const trams = this.trams.map((tram) => this.hearTram(tram, dt, c, delay, events));
    return { events, trams };
  }

  /** `size` is the distance at which something is half as loud as from right next to it. */
  hear(r, size) {
    const distance = Math.hypot(...r);
    let seen = r;
    if (this.moved) {
      // Same as toCamera() in the shader
      const along = (this.gamma ** 2 / (this.gamma + 1)) * dot(this.beta, r) + this.gamma * distance;
      seen = r.map((v, i) => v + along * this.beta[i]);
    }
    return {
      gain: 1 / (1 + (distance / size) ** 2),
      pan: dot(seen, this.right) / Math.max(Math.hypot(...seen), 1e-6),
    };
  }

  hearTram({ laps, tickers }, dt, c, delay, events) {
    let best = { gain: 0, pan: 0, pitch: 1 };
    let x = null;
    for (const { phase, speed, lap, rate, pivot } of laps) {
      // See View.draw() and findDelay() in the shader
      const now = phase + Math.sign(speed) * (lap - (delay ? 0 : 1)) * 2 * TRAM_RANGE;
      const r = minus([now, 1, pivot[2]], this.eye);
      const u = rate / c;
      const rest = 1 - u * u;
      const s = delay ? (Math.sqrt((u * r[0]) ** 2 + rest * dot(r, r)) - u * r[0]) / rest : 0;
      if (Math.abs(now - u * s) > TRAM.curtain) continue;
      r[0] -= u * s;
      const heard = this.hear(r, 5);
      if (heard.gain <= best.gain) continue;
      x = now - u * s;
      // The Doppler factor: everything about the tram is heard this much faster
      const d = r.map((v) => v / Math.hypot(...r));
      const D = (this.gamma * (1 + dot(this.beta, d)) * Math.sqrt(rest)) / (1 + u * d[0]);
      best = { ...heard, pitch: delay ? D : 1 };
    }
    if (x === null) return best;
    BOGIES.forEach((offset, i) => {
      if (tickers[i].tick((x + offset) / RAIL, dt) && best.gain > FAINTEST) {
        events.push({ name: 'clack', gain: best.gain, pan: best.pan });
      }
    });
    return best;
  }
}

/** Where a walker's feet or the ball's centre are at some phase. */
function place({ kind, pivot, radius, height }, phase) {
  if (kind === BOUNCE) {
    const t = phase - Math.floor(phase);
    return [pivot[0], pivot[1] + 4 * height * t * (1 - t), pivot[2]];
  }
  return [pivot[0] + radius * Math.cos(phase), 0, pivot[2] - radius * Math.sin(phase)];
}
