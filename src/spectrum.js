// What every surface looks like at every Doppler shift.
//
// RGB can't be shifted: it says nothing about the light just outside the visible range. So
// each material has a reflectance curve from ultraviolet to infrared. For every shift D, the
// whole spectrum it sends out is moved by D and only then turned into a colour. The results
// go into a small texture, which makes this full spectral rendering at a few reads per pixel.
//
// Wavelengths are in nm, radiances in W/m2/sr/nm.

import {
  DIFFUSE, DIRECT, REFLECTANCE, REFLECTANCE_FIRST, SPACE, SUN_FIRST,
} from './spectra-data.js';
import { MATERIALS } from './village.js';

export const PER_OCTAVE = 64; // columns per doubling of D
export const OCTAVES = 9; // D from 2^-9 to 2^9
const WIDTH = 2 * OCTAVES * PER_OCTAVE + 1;

const AIR_TEMPERATURE = 300; // K, of everything on the ground
const BOUNCE = 2; // the sky's share of the light, raised because the surroundings reflect some too
const BRIGHTNESS = 1.9; // of a white surface in full sun

function sample(table, first, wavelength) {
  const x = 32 * Math.log2(wavelength / 256) - first;
  const i = Math.max(0, Math.min(table.length - 2, Math.floor(x)));
  const t = Math.max(0, Math.min(1, x - i));
  return table[i] * (1 - t) + table[i + 1] * t;
}

/** Black body radiance. */
export function planck(wavelength, temperature) {
  return 1.191043e20 / wavelength ** 5 / Math.expm1(1.438777e7 / (wavelength * temperature));
}

/** Curves that aren't in the measured library, as [nm, reflectance] points. */
const DRAWN = {
  glass: [[300, 0.05], [2500, 0.05]],
  // Typical light skin: blood absorbs green, water absorbs beyond 1400 nm
  skin: [
    [350, 0.07], [400, 0.12], [450, 0.2], [500, 0.25], [575, 0.27], [600, 0.4], [650, 0.5], [700, 0.55],
    [850, 0.6], [1100, 0.5], [1200, 0.42], [1300, 0.4], [1450, 0.1], [1650, 0.25], [1950, 0.05],
    [2200, 0.15], [2500, 0.05],
  ],
};
const SAME_AS = { hills: 'grass', sign: 'blackPaint' };

export function reflectance(material, wavelength) {
  material = SAME_AS[material] ?? material;
  let value;
  if (DRAWN[material]) {
    const points = DRAWN[material];
    const i = points.findIndex(([w]) => w >= wavelength);
    if (i <= 0) value = points.at(i)[1];
    else {
      const [[w0, r0], [w1, r1]] = [points[i - 1], points[i]];
      value = r0 + ((r1 - r0) * (wavelength - w0)) / (w1 - w0);
    }
  } else value = sample(REFLECTANCE[material], REFLECTANCE_FIRST, wavelength);
  // Nearly everything except metal is close to black in the far infrared
  const t = Math.max(0, Math.min(1, (wavelength - 2500) / 500));
  return value * (1 - t) + 0.06 * t;
}

const SUN_SOLID_ANGLE = 6.8e-5; // sr

/** Sunlight on the ground. Below 279 nm the ozone layer lets nothing through. */
function sunlight(wavelength) {
  if (wavelength < 279) return 0;
  if (wavelength > 4000) return 0.8 * SUN_SOLID_ANGLE * planck(wavelength, 5778);
  return sample(DIRECT, SUN_FIRST, wavelength);
}

function skylight(wavelength) {
  return wavelength < 279 || wavelength > 4000 ? 0 : BOUNCE * sample(DIFFUSE, SUN_FIRST, wavelength);
}

/** The sky in some direction: sunlight scattered by `air` (Rayleigh) and `haze`, plus its heat. */
function sky(wavelength, air, haze, temperature) {
  const heat = 0.7 * planck(wavelength, temperature);
  if (wavelength < 279 || wavelength > 4000) return heat;
  const um = wavelength / 1000;
  const scattered = 1 - Math.exp(-air * 0.00857 * um ** -4 - haze * 0.05 * um ** -1.3);
  // Ozone and water vapour: what is missing on the ground beyond the effect of scattering
  const space = sample(SPACE, SUN_FIRST, wavelength);
  const clear = Math.exp(-1.5 * (0.00857 * um ** -4 + 0.084 * um ** -1.3));
  const absorbed = Math.min(1, sample(DIRECT, SUN_FIRST, wavelength) / (space * clear));
  return heat + ((space * absorbed) / Math.PI) * scattered * 0.6;
}

/** Radiances that aren't materials. The rows after the materials' in the texture. */
export const EMITTERS = {
  zenith: (w) => sky(w, 1, 0.5, 240),
  horizon: (w) => sky(w, 3, 6, 285),
  sunDisc: (w) => (40 * sunlight(w)) / Math.PI, // the real one is 1000 times brighter
  sunGlow: (w) => sunlight(w) / Math.PI,
  // Amber LEDs of the tram displays
  led: (w) => 0.62 * Math.exp(-0.5 * ((w - 592) / 14) ** 2) * 2.6,
};

/** Three rows per material (lit by the sun, lit by the sky, own heat), then the emitters. */
export const ROWS = [
  ...MATERIALS.flatMap((name) => [
    (w) => (reflectance(name, w) * sunlight(w)) / Math.PI,
    (w) => (reflectance(name, w) * skylight(w)) / Math.PI,
    (w) => (1 - reflectance(name, w)) * planck(w, AIR_TEMPERATURE),
  ]),
  ...Object.values(EMITTERS),
];
export const EMITTER_ROW = Object.fromEntries(
  Object.keys(EMITTERS).map((name, i) => [name, 3 * MATERIALS.length + i]),
);

/** CIE 1931 colour matching functions, as fitted by Wyman, Sloan and Shirley (2013). */
function observer(w) {
  const g = (mean, left, right) => Math.exp(-0.5 * ((w - mean) * (w < mean ? left : right)) ** 2);
  return [
    0.362 * g(442, 0.0624, 0.0374) + 1.056 * g(599.8, 0.0264, 0.0323) - 0.065 * g(501.1, 0.049, 0.0382),
    0.821 * g(568.8, 0.0213, 0.0247) + 0.286 * g(530.9, 0.0613, 0.0322),
    1.217 * g(437, 0.0845, 0.0278) + 0.681 * g(459, 0.0385, 0.0725),
  ];
}

const VISIBLE = [380, 780];

/**
 * XYZ of a radiance seen at Doppler factor D, with its total power kept: light observed at w
 * was sent out at D * w. Beaming, another factor D^4, is applied in the shader.
 */
export function shiftedXYZ(radiance, D, step = 1) {
  const xyz = [0, 0, 0];
  for (let w = VISIBLE[0] + step / 2; w < VISIBLE[1]; w += step) {
    const l = radiance(D * w) * D * step;
    observer(w).forEach((v, k) => (xyz[k] += v * l));
  }
  return xyz;
}

const multiply = (m, v) => m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
const product = (a, b) => a.map((row) => [0, 1, 2].map((k) => row.reduce((s, v, i) => s + v * b[i][k], 0)));

/** Linear sRGB for eyes used to this daylight, so that a white wall in the sun looks white. */
export const TO_RGB = (() => {
  const bradford = [[0.8951, 0.2664, -0.1614], [-0.7502, 1.7135, 0.0367], [0.0389, -0.0685, 1.0296]];
  const inverse = [
    [0.9869929, -0.1470543, 0.1599627], [0.4323053, 0.5183603, 0.0492912], [-0.0085287, 0.0400428, 0.9684867],
  ];
  const srgb = [[3.2406, -1.5372, -0.4986], [-0.9689, 1.8758, 0.0415], [0.0557, -0.204, 1.057]];
  const white = shiftedXYZ((w) => (sunlight(w) + skylight(w)) / Math.PI, 1, 5);
  const from = multiply(bradford, white);
  const to = multiply(bradford, [0.9505, 1, 1.089]);
  const scale = [0, 1, 2].map((i) => [0, 1, 2].map((k) => (i === k ? (BRIGHTNESS * to[i]) / from[i] : 0)));
  return product(srgb, product(inverse, product(scale, bradford)));
})();

/** The texture: linear RGB (may be negative) for each row and each log2(D). */
export function buildLookup() {
  // On a logarithmic wavelength grid, a Doppler shift is just an offset
  const visible = Math.ceil(PER_OCTAVE * Math.log2(VISIBLE[1] / VISIBLE[0]));
  const wavelength = (i) => VISIBLE[0] * 2 ** (i / PER_OCTAVE);
  const weights = Array.from({ length: visible + 1 }, (_, i) => {
    const w = wavelength(i);
    return multiply(TO_RGB, observer(w)).map((v) => (v * w * Math.LN2) / PER_OCTAVE);
  });
  const half = OCTAVES * PER_OCTAVE;
  const data = new Float32Array(4 * WIDTH * ROWS.length);
  ROWS.forEach((radiance, row) => {
    const spectrum = Float64Array.from({ length: WIDTH + visible }, (_, i) => radiance(wavelength(i - half)));
    for (let column = 0; column < WIDTH; column++) {
      const D = 2 ** ((column - half) / PER_OCTAVE);
      const at = 4 * (row * WIDTH + column);
      for (let i = 0; i <= visible; i++) {
        const l = spectrum[column + i] * D;
        for (let k = 0; k < 3; k++) data[at + k] += weights[i][k] * l;
      }
      data[at + 3] = 1;
    }
  });
  return { width: WIDTH, height: ROWS.length, data };
}

/** Linear RGB at any D, read from the lookup the same way the shader does. */
export function readLookup({ data }, row, D) {
  const x = Math.max(0, Math.min(WIDTH - 1.01, (Math.log2(D) + OCTAVES) * PER_OCTAVE));
  const at = 4 * (row * WIDTH + Math.floor(x));
  const t = x % 1;
  return [0, 1, 2].map((k) => data[at + k] * (1 - t) + data[at + 4 + k] * t);
}
