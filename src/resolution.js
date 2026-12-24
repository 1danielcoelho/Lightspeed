// Lowers the resolution when the frame rate is poor, which mostly helps phones.

const SLOW = 45; // frames per second
const PERIOD = 1.5; // s to measure for
const LOWEST = 1; // pixel ratio

export class Resolution {
  constructor(ratio) {
    this.ratio = ratio;
    this.previous = null; // {ratio, rate} before the last reduction
    this.settled = false;
    this.time = -PERIOD; // the first moments are slow because everything is still loading
    this.frames = 0;
  }

  /** Call every frame. Returns true if `ratio` changed. */
  update(elapsed) {
    if (this.settled) return false;
    if (elapsed > 0.5) this.time = this.frames = 0; // the page was in the background
    else this.time += elapsed;
    if (this.time > 0) this.frames++;
    if (this.time < PERIOD) return false;

    const rate = this.frames / this.time;
    this.time = this.frames = 0;
    if (this.previous && rate < 1.1 * this.previous.rate) {
      // Fewer pixels didn't help, so something else sets the pace, such as a battery saver
      this.ratio = this.previous.ratio;
      return (this.settled = true);
    }
    if (rate > SLOW || this.ratio <= LOWEST) {
      this.previous = null;
      return false;
    }
    this.previous = { ratio: this.ratio, rate };
    this.ratio = Math.max(LOWEST, 0.75 * this.ratio);
    return true;
  }
}
