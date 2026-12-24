// All sounds are made here, from noise and simple tones. There are no audio files.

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

// Noise bursts. Filter frequency at the start and the end in Hz, loudness, length in s
const BURSTS = {
  step: [420, 180, 0.35, 0.09],
  jump: [250, 700, 0.25, 0.16],
  land: [260, 70, 0.9, 0.18],
  footfall: [520, 200, 0.4, 0.07],
  bounce: [900, 150, 0.3, 0.06],
  clack: [1400, 300, 0.35, 0.05],
};
// Tones on top of the noise. Pitch at the start and the end in Hz, loudness, length in s
const TONES = { bounce: [210, 95, 0.6, 0.2] };

const WIND = 0.04; // loudness of an average gust
const RUMBLE = 0.5; // of a tram right next to you

export class Sound {
  constructor() {
    this.context = null;
    this.enabled = true;
    // Browsers only allow sound once the user has done something
    const start = () => {
      if (!this.context) this.build(new AudioContext());
      if (!document.hidden) this.context.resume();
    };
    for (const type of ['keydown', 'pointerup', 'touchend']) addEventListener(type, start);
    // Wind and trams would carry on in a background tab
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.context?.suspend();
      else this.context?.resume();
    });
  }

  build(context) {
    this.context = context;
    this.master = context.createGain();
    this.master.connect(context.destination);
    this.noise = createLoop(context, () => 2 * Math.random() - 1);
    this.trams = [];
    this.wind = this.addLoop(this.noise);
    this.wind.filter = context.createBiquadFilter();
    this.wind.filter.type = 'bandpass';
    this.wind.source.disconnect();
    // Phone speakers play little but the hiss, which sounds like waves on a beach
    const hiss = context.createBiquadFilter();
    hiss.type = 'lowpass';
    hiss.frequency.value = 450;
    this.wind.source.connect(this.wind.filter).connect(hiss).connect(this.wind.gain);
  }

  addLoop(buffer) {
    const { context } = this;
    const [source, gain, panner] = [
      context.createBufferSource(), context.createGain(), context.createStereoPanner(),
    ];
    source.buffer = buffer;
    source.loop = true;
    gain.gain.value = 0;
    source.connect(gain).connect(panner).connect(this.master);
    source.start();
    return { source, gain, panner };
  }

  /** Call every frame with what Ambience.update() returned and the player's proper speed in m/s. */
  update({ events, trams }, speed) {
    const { context } = this;
    if (context?.state !== 'running') return;
    const now = context.currentTime;
    const ease = (param, value) => param.setTargetAtTime(value, now, 0.05);
    ease(this.master.gain, this.enabled ? 1 : 0);
    if (!this.enabled) return;

    // Slow, gentle gusts, and some more air when running
    const gust = 1 + 0.14 * Math.sin(0.37 * now) + 0.1 * Math.sin(0.91 * now + 1);
    ease(this.wind.gain.gain, WIND * (gust + speed / 30));
    ease(this.wind.filter.frequency, 300 + 60 * gust + 8 * speed);

    trams.forEach(({ gain, pan, pitch }, i) => {
      this.rumble ??= createRumble(context);
      const loop = (this.trams[i] ??= this.addLoop(this.rumble));
      ease(loop.gain.gain, RUMBLE * gain);
      ease(loop.panner.pan, pan);
      ease(loop.source.playbackRate, Math.min(20, pitch));
    });
    for (const { name, gain, pan } of events) this.play(name, gain, pan);
  }

  play(name, loudness = 1, pan = 0) {
    const { context } = this;
    if (context?.state !== 'running' || !this.enabled) return;
    const variation = 0.85 + 0.3 * Math.random(); // no two steps are the same
    const panner = context.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(this.master);

    const [from, to, peak, length] = BURSTS[name];
    const source = context.createBufferSource();
    source.buffer = this.noise;
    const filter = context.createBiquadFilter();
    slide(filter.frequency, from * variation, to * variation, length, context);
    source.connect(filter).connect(fade(context, peak * loudness, length)).connect(panner);
    source.start(context.currentTime, Math.random(), length);

    if (!TONES[name]) return;
    const [high, low, volume, duration] = TONES[name];
    const tone = context.createOscillator();
    slide(tone.frequency, high, low, duration, context);
    tone.connect(fade(context, volume * loudness, duration)).connect(panner);
    tone.start();
    tone.stop(context.currentTime + duration);
  }
}

function slide(param, from, to, length, { currentTime }) {
  param.setValueAtTime(from, currentTime);
  param.exponentialRampToValueAtTime(to, currentTime + length);
}

function fade(context, peak, length) {
  const node = context.createGain();
  node.gain.setValueAtTime(0, context.currentTime);
  node.gain.linearRampToValueAtTime(peak, context.currentTime + 0.006);
  node.gain.exponentialRampToValueAtTime(0.001 * peak, context.currentTime + length);
  return node;
}

/** Two seconds of sound that repeat without a click if `sample(t)` does. */
function createLoop(context, sample) {
  const buffer = context.createBuffer(1, 2 * context.sampleRate, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = sample(i / context.sampleRate);
  return buffer;
}

/** Wheels on rails: low noise and the hum of a motor. */
function createRumble(context) {
  const buffer = createLoop(context, () => 2 * Math.random() - 1);
  const samples = buffer.getChannelData(0);
  const noise = samples.slice();
  const smooth = 1 - Math.exp((-2 * Math.PI * 160) / context.sampleRate);
  let [a, b] = [0, 0];
  for (let i = -samples.length; i < samples.length; i++) {
    // The first round only settles the filter, so that the end fits the beginning
    const k = (i + samples.length) % samples.length;
    a += (noise[k] - a) * smooth;
    b += (a - b) * smooth;
    if (i < 0) continue;
    const angle = (2 * Math.PI * i) / context.sampleRate;
    samples[k] = 5 * b + 0.06 * Math.sin(110 * angle) + 0.04 * Math.sin(220 * angle) + 0.02 * Math.sin(330 * angle);
  }
  return buffer;
}
