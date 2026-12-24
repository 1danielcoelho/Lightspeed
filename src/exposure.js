// Eyes and cameras adapt to brightness. Without that, beaming would leave nothing on screen but
// white at speed.

import { readLookup } from './spectrum.js';
import { MATERIAL_ID } from './village.js';

const BRIGHT_SHARE = 0.7; // this share of the view may be darker than usual, the rest brighter

export class Exposure {
  constructor(lookup) {
    this.lookup = lookup;
    this.value = 1;
    this.usual = this.brightness(1, { doppler: true, beaming: true });
  }

  /** How bright a sunlit stone wall looks at Doppler factor D. */
  brightness(D, { doppler, beaming }) {
    const s = doppler ? D : 1;
    const row = 3 * MATERIAL_ID.stone;
    const [sun, sky, heat] = [0, 1, 2].map((k) => {
      const [r, g, b] = readLookup(this.lookup, row + k, s);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    });
    return (0.6 * sun + sky + heat) * (beaming ? D ** 4 : 1);
  }

  /** `directions` are view directions in the camera's frame, spread over the screen. */
  update(dt, directions, beta, gamma, effects) {
    const seen = directions
      .map((d) => 1 / (gamma * (1 - beta[0] * d[0] - beta[1] * d[1] - beta[2] * d[2])))
      .map((D) => this.brightness(D, effects))
      .sort((a, b) => a - b);
    const level = seen[Math.floor(BRIGHT_SHARE * (seen.length - 1))] / this.usual;
    const target = Math.min(32, 1 / Math.max(level, 1e-30));
    // Adapt in stops, over about half a second
    this.value *= (target / this.value) ** (1 - Math.exp(-5 * dt));
    return this.value;
  }
}
