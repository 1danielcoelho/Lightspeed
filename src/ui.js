// The panel with the readouts and the options.

import { formatFraction, formatSpeed, formatStops } from './format.js';

const REAL_C = 299792458;
const $ = (id) => document.getElementById(id);

// Slider position 0..1 to 1 m/s..real c. Squaring gives the interesting slow end more room.
// It stops at 1 m/s because at c = 0 nothing could move and no light would ever arrive.
const sliderToC = (s) => (s >= 1 ? REAL_C : Math.pow(REAL_C, s * s));
const cToSlider = (c) => Math.sqrt(Math.log(c) / Math.log(REAL_C));

export class UI {
  constructor(onChange) {
    this.settings = { c: 20, fov: 100, sensitivity: 1, crosshair: true, sound: true, exposure: 0, effects: {} };
    this.onChange = onChange;

    $('c').value = cToSlider(this.settings.c);
    $('fov').value = this.settings.fov;
    $('sensitivity').value = this.settings.sensitivity;
    $('crosshair-toggle').checked = this.settings.crosshair;
    $('panel').addEventListener('input', () => this.read());
    // On a phone the open options cover the joystick, so touching the village closes them
    const phone = matchMedia('(max-width: 600px), (max-height: 600px)');
    $('options').open = !phone.matches;
    $('view').addEventListener('pointerdown', () => {
      // Not at once: this touch must not land on a joystick that wasn't visible
      if (phone.matches) setTimeout(() => ($('options').open = false));
    });
    this.read();
  }

  read() {
    this.settings.c = sliderToC($('c').valueAsNumber);
    this.settings.fov = $('fov').valueAsNumber;
    this.settings.sensitivity = $('sensitivity').valueAsNumber;
    this.settings.crosshair = $('crosshair-toggle').checked;
    for (const name of ['contraction', 'delay', 'dilation', 'doppler', 'beaming']) {
      this.settings.effects[name] = $(name).checked;
    }
    this.settings.exposure = $('exposure').valueAsNumber;
    this.settings.sound = $('sound').checked;
    $('exposure-value').textContent = formatStops(this.settings.exposure);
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
    $('speed').textContent = formatSpeed(speed);
    $('fraction').textContent = formatFraction(speed / c);
    $('gamma').textContent = gamma.toFixed(2);
  }
}
