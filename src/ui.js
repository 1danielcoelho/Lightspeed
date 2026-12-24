// The panel with the readouts and the options.

const REAL_C = 299792458;
const $ = (id) => document.getElementById(id);

// Slider position 0..1 to 1 m/s..real c. Squaring gives the interesting slow end more room.
// It stops at 1 m/s because at c = 0 nothing could move and no light would ever arrive.
const sliderToC = (s) => (s >= 1 ? REAL_C : Math.pow(REAL_C, s * s));
const cToSlider = (c) => Math.sqrt(Math.log(c) / Math.log(REAL_C));

export class UI {
  constructor(onChange) {
    this.settings = { c: 20, fov: 100, sensitivity: 1, crosshair: true };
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

  updateHud(speed, gamma) {
    const { c } = this.settings;
    $('speed').textContent = `${speed.toFixed(1)} m/s`;
    $('fraction').textContent = formatFraction(speed / c);
    $('gamma').textContent = gamma.toFixed(2);
  }
}

function formatSpeed(v) {
  if (v < 100) return `${v.toFixed(1)} m/s`;
  if (v < 10000) return `${Math.round(v)} m/s`;
  return `${Math.round(v / 1000).toLocaleString('en')} km/s`;
}

function formatFraction(beta) {
  if (beta > 0 && beta < 0.001) return '<0.1% of c';
  // Round down, so the display never claims 100%
  return `${(Math.floor(beta * 1000) / 10).toFixed(1)}% of c`;
}
