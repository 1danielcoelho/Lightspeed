// Footsteps, jumps and landings, made from short bursts of filtered noise.

/** Watches the player and says what should be heard: 'step', 'jump', 'land' or null. */
export class Footsteps {
  constructor() {
    this.stride = 0; // progress towards the next step, 0 to 1
    this.airTime = 0;
  }

  /** `dt` is the player's own time, in which they cover `w` metres of village per second. */
  update(dt, { grounded, w }) {
    if (!grounded) {
      const jumped = this.airTime === 0 && w[1] > 0;
      this.airTime += dt;
      return jumped ? 'jump' : null;
    }
    const landed = this.airTime > 0.15;
    this.airTime = 0;
    if (landed) {
      this.stride = 0;
      return 'land';
    }
    const speed = Math.hypot(w[0], w[2]);
    if (speed < 0.3) {
      this.stride = 0.7; // the first step comes soon after setting off
      return null;
    }
    this.stride += (speed * dt) / (1.2 + 0.2 * speed); // steps get longer when running
    if (this.stride < 1) return null;
    this.stride %= 1;
    return 'step';
  }
}

// Filter frequency at the start and the end in Hz, loudness, length in s
const SOUNDS = {
  step: [420, 180, 0.35, 0.09],
  jump: [250, 700, 0.25, 0.16],
  land: [260, 70, 0.9, 0.18],
};

export class Sound {
  constructor() {
    this.context = null;
    // Browsers only allow sound once the user has done something
    const start = () => {
      this.context ??= new AudioContext();
      this.context.resume();
    };
    for (const type of ['keydown', 'pointerup']) addEventListener(type, start);
  }

  play(name) {
    const { context } = this;
    if (context?.state !== 'running') return;
    this.noise ??= createNoise(context);
    const [from, to, loudness, length] = SOUNDS[name];
    const now = context.currentTime;
    const pitch = 0.85 + 0.3 * Math.random(); // no two steps are the same

    const source = context.createBufferSource();
    source.buffer = this.noise;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(from * pitch, now);
    filter.frequency.exponentialRampToValueAtTime(to * pitch, now + length);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(loudness, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, now + length);
    source.connect(filter).connect(gain).connect(context.destination);
    source.start(now, Math.random() * 0.5, length);
  }
}

function createNoise(context) {
  const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = 2 * Math.random() - 1;
  return buffer;
}
