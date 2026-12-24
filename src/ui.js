// The panel with the readouts and the options.

const REAL_C = 299792458;
const $ = (id) => document.getElementById(id);

// Slider position 0..1 to 1 m/s..real c. Squaring gives the interesting slow end more room.
// It stops at 1 m/s because at c = 0 nothing could move and no light would ever arrive.
const sliderToC = (s) => (s >= 1 ? REAL_C : Math.pow(REAL_C, s * s));
const cToSlider = (c) => Math.sqrt(Math.log(c) / Math.log(REAL_C));

export class UI {
  constructor(onChange) {
    this.settings = { c: 20, fov: 100, sensitivity: 1, crosshair: true, effects: {} };
    this.onChange = onChange;

    $('c').value = cToSlider(this.settings.c);
    $('fov').value = this.settings.fov;
    $('sensitivity').value = this.settings.sensitivity;
    $('crosshair-toggle').checked = this.settings.crosshair;
    $('panel').addEventListener('input', () => this.read());
    $('options').open = innerWidth > 700; // small screens start with just the readouts
    this.read();
  }

  read() {
    this.settings.c = sliderToC($('c').valueAsNumber);
    this.settings.fov = $('fov').valueAsNumber;
    this.settings.sensitivity = $('sensitivity').valueAsNumber;
    this.settings.crosshair = $('crosshair-toggle').checked;
    for (const name of ['contraction', 'delay', 'dilation']) {
      this.settings.effects[name] = $(name).checked;
    }
    $('c-value').textContent = formatSpeed(this.settings.c);
    $('fov-value').textContent = `${this.settings.fov}°`;
    $('sensitivity-value').textContent = this.settings.sensitivity.toFixed(1);
    $('crosshair').hidden = !this.settings.crosshair;
    this.onChange(this.settings);
  }

  /** Move the light speed slider, e.g. from the mouse wheel. */
  nudgeC(amount) {
    $('c').value = $('c').valueAsNumber + amount;
    this.read();
  }

  updateHud(speed, gamma, watch, time) {
    const { c } = this.settings;
    $('speed').textContent = `${speed.toFixed(1)} m/s`;
    $('fraction').textContent = formatFraction(speed / c);
    $('gamma').textContent = gamma.toFixed(2);
    $('watch').textContent = formatTime(watch);
    $('village').textContent = formatTime(time);
    const lost = time - watch;
    $('lost').textContent = lost < 0.05 ? '' : `Your watch is ${formatDuration(lost)} behind`;
  }
}

function formatSpeed(v) {
  if (v < 100) return `${v.toFixed(1)} m/s`;
  if (v < 10000) return `${Math.round(v)} m/s`;
  return `${Math.round(v / 1000).toLocaleString('en')} km/s`;
}

function formatTime(seconds) {
  const s = Math.floor(seconds) % 86400;
  return [s / 3600, (s / 60) % 60, s % 60].map((x) => String(Math.floor(x)).padStart(2, '0')).join(':');
}

function formatDuration(seconds) {
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  return `${Math.floor(seconds / 60)} min ${Math.floor(seconds % 60)} s`;
}

function formatFraction(beta) {
  // Round down, so the display never claims 1.00c, and show more digits when it gets close
  const scale = beta < 0.99 ? 100 : 10000;
  return `${(Math.floor(beta * scale) / scale).toFixed(beta < 0.99 ? 2 : 4)}c`;
}
