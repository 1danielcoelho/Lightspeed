// All GLSL lives here. Colours are linear until toDisplay().

import { SIGN_LENGTH, SIGN_START, SLIDE_X, TURN_Y } from './movers.js';
import { FLAT_RADIUS, MATERIALS, MATERIAL_ID, TRAM } from './village.js';

// Direction towards the sun, not normalized
export const SUN_DIRECTION = [0.62, 0.75, 0.42];

const defines = Object.entries(MATERIAL_ID)
  .map(([name, id]) => `#define M_${name.toUpperCase()} ${id}`)
  .join('\n');

const common = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2DShadow;

const vec3 SUN_DIRECTION = normalize(vec3(${SUN_DIRECTION.join(', ')}));
`;

// How a moving camera sees the village. Offsets are relative to the camera, in metres, and
// time is measured in metres of light travel, so c never appears here.
//
// A delay s means "s metres of light travel ago". With both effects on this is a Lorentz
// transform of the event on the camera's past light cone. The other cases are for teaching:
//   contraction only: what exists "now" in the camera's frame, ignoring how light gets to us
//   delay only:       light delay as Newton would have it, with nothing contracted
const relativity = /* glsl */ `
uniform vec3 uBeta; // camera velocity / c
uniform float uGamma;
uniform bool uDelay;
uniform bool uContraction;

// Village offset of an event to where it appears. Only the direction matters on screen, so the
// length is kept as it was, which leaves the depth buffer with well-behaved village distances.
vec3 toCamera(vec3 r) {
  float along = dot(uBeta, r);
  float stretch = uGamma * uGamma / (uGamma + 1.0) * along;
  vec3 q = r;
  if (uDelay && uContraction) {
    q += (stretch + uGamma * length(r)) * uBeta;
  } else if (uContraction) {
    q += (stretch - uGamma * along) * uBeta;
  } else if (uDelay) {
    // Solves |r + R beta| = R, written so that neither sign of along loses precision
    float root = sqrt(along * along + dot(r, r) / (uGamma * uGamma));
    float R = along > 0.0 ? uGamma * uGamma * (along + root) : dot(r, r) / (root - along);
    q += R * uBeta;
  }
  return q * (length(r) / max(length(q), 1e-9));
}

// The inverse, for a view direction
vec3 toVillage(vec3 d) {
  float stretch = uGamma * uGamma / (uGamma + 1.0) * dot(uBeta, d);
  if (uDelay && uContraction) d += (stretch - uGamma) * uBeta;
  else if (uContraction) d += stretch * uBeta;
  else if (uDelay) d -= uBeta;
  return normalize(d);
}
`;

// Variants: MOVING applies a motion to each vertex, SHADOW flattens the result onto the
// ground, and CHECK outputs raw positions for the comparison with the reference renderer.
export const worldVertex = (motionCount) => /* glsl */ `
${common}
${relativity}
in float material;
out vec3 vWorld; // in the village, when the light left
out vec3 vBody; // same, before any motion
out vec3 vNormal;
out vec2 vUv;
out float vDelay;
flat out int vMaterial;
flat out int vMotion; // -1 for the static village
flat out int vSlides;
flat out vec2 vClock; // reading now, seconds per metre of delay

uniform vec2 uClock;

#ifdef MOVING
in float motion;
in vec2 swing;
uniform vec4 uPivot[${motionCount}]; // xyz, kind
uniform vec4 uPhase[${motionCount}]; // phase now, limb swings per turn, phase per metre of delay, 1/gamma
uniform vec2 uMotionClock[${motionCount}];

vec3 flatten(vec3 p) {
#ifdef SHADOW
  p -= SUN_DIRECTION * (p.y / SUN_DIRECTION.y);
  p.y = 0.012; // just above the ground
#endif
  return p;
}

mat2 rotation(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }

// Where this vertex was in the village, a given delay ago
vec3 place(int i, float delay, inout vec3 n) {
  vec3 p = position;
  float phase = uPhase[i].x - uPhase[i].z * delay;
  int kind = int(uPivot[i].w + 0.5);

  if (swing.x != 0.0) {
    mat2 turn = rotation(swing.x * sin(phase * uPhase[i].y));
    p.yz = turn * (p.yz - vec2(swing.y, 0.0)) + vec2(swing.y, 0.0);
    n.yz = turn * n.yz;
  }
  if (kind == ${SLIDE_X}) {
    if (uContraction) p.x *= uPhase[i].w;
    p.x += phase;
  } else {
    mat2 turn = rotation(phase);
    if (kind == ${TURN_Y}) {
      p.zx = turn * p.zx;
      n.zx = turn * n.zx;
    } else {
      p.xy = turn * p.xy;
      n.xy = turn * n.xy;
    }
  }
  return flatten(p + uPivot[i].xyz);
}

vec3 place(int i, float delay) {
  vec3 ignored = vec3(0.0);
  return place(i, delay, ignored);
}

// Positive if the light (or the camera's "now") reaches the vertex at an even larger delay
float mismatch(int i, float delay) {
  vec3 r = place(i, delay) - cameraPosition;
  return (uDelay ? length(r) : -dot(uBeta, r)) - delay;
}

float findDelay(int i) {
  if (!uDelay && !uContraction) return 0.0;

  if (int(uPivot[i].w + 0.5) == ${SLIDE_X}) {
    // Constant velocity has an exact solution
    vec3 r = place(i, 0.0) - cameraPosition;
    float u = uPhase[i].z;
    float rest = uPhase[i].w * uPhase[i].w; // 1 - u²
    if (!uDelay) return -dot(uBeta, r) / (1.0 - u * uBeta.x);
    return (sqrt(u * u * r.x * r.x + rest * dot(r, r)) - u * r.x) / rest;
  }

  // Anything turning stays within an arm's length of its pivot, which brackets the solution.
  // Plain Newton iteration can diverge here, hence bisection and then the Illinois method.
  vec3 centre = flatten(uPivot[i].xyz) - cameraPosition;
  float middle = uDelay ? length(centre) : -dot(uBeta, centre);
  float arm = (length(position) + (swing.x != 0.0 ? 0.4 : 0.0));
#ifdef SHADOW
  arm *= 1.5;
#endif
  float low = middle - arm;
  float high = middle + arm;
  for (int k = 0; k < 5; k++) {
    float delay = 0.5 * (low + high);
    if (mismatch(i, delay) > 0.0) low = delay; else high = delay;
  }
  float atLow = mismatch(i, low);
  float atHigh = mismatch(i, high);
  for (int k = 0; k < 4; k++) {
    if (atLow - atHigh < 1e-6) break;
    float delay = (high * atLow - low * atHigh) / (atLow - atHigh);
    float value = mismatch(i, delay);
    if (value > 0.0) { low = delay; atLow = value; atHigh *= 0.5; }
    else { high = delay; atHigh = value; atLow *= 0.5; }
  }
  return atLow - atHigh < 1e-6 ? low : (high * atLow - low * atHigh) / (atLow - atHigh);
}
#endif

void main() {
  vec3 n = normal;
#ifdef MOVING
  int i = int(motion + 0.5);
  vDelay = findDelay(i);
  vec3 p = place(i, vDelay, n);
  vMotion = i;
  vSlides = int(uPivot[i].w + 0.5) == ${SLIDE_X} ? 1 : 0;
  vClock = uMotionClock[i];
#else
  vec3 p = position;
  vec3 offset = p - cameraPosition;
  vDelay = uDelay ? length(offset) : uContraction ? -dot(uBeta, offset) : 0.0;
  vMotion = -1;
  vSlides = 0;
  vClock = uClock;
#endif
  vWorld = p;
  vBody = position;
  vNormal = n;
  vUv = uv;
  vMaterial = int(material + 0.5);
  // The camera only ever turns in its own frame, after the relativistic part
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * toCamera(p - cameraPosition), 1.0);
}
`;

// Colours and light, shared by everything that is drawn
const shading = /* glsl */ `
${defines}
uniform vec3 uPalette[${MATERIALS.length}];
uniform sampler2DShadow uShadowMap; // baked once from the static village
uniform mat4 uShadowMatrix;
uniform sampler2D uSign; // white text on black
out vec4 outColor;

const vec3 SUN = vec3(1.0, 0.95, 0.86);
const vec3 SKY = vec3(0.30, 0.38, 0.50);
const float TAU = 6.28318530718;

// +1/-1 checkerboard that fades to 0 once the squares get smaller than a pixel
float checker(vec2 p) {
  vec2 cell = 2.0 * step(0.5, fract(p * 0.5)) - 1.0;
  float blur = max(fwidth(p.x), fwidth(p.y));
  return cell.x * cell.y * (1.0 - smoothstep(0.3, 1.0, blur));
}

vec3 groundColor(vec2 p) {
  if (abs(p.y - 17.0) < 3.0) {
    // Two tram tracks, each a pair of rails
    float rail = abs(abs(abs(p.y - 17.0) - 1.4) - 0.7);
    float aa = fwidth(p.y);
    return mix(uPalette[M_STONE], uPalette[M_ASPHALT], smoothstep(0.05 - aa, 0.05 + aa, rail));
  }
  bool plaza = length(p) < 13.0;
  bool path = abs(p.x) < 1.5 && abs(p.y) < 40.0;
  if (plaza || path) return uPalette[M_PAVING] * (1.0 + 0.22 * checker(p));
  return uPalette[M_GRASS] * (1.0 + 0.10 * checker(p * 0.5));
}

// Patches of wood, then haze with distance from the village
vec3 hillColor(vec3 p) {
  float patches = sin(p.x * 0.06 + 1.0) * sin(p.z * 0.05) + 0.4 * sin(p.x * 0.13 - p.z * 0.11);
  vec3 color = mix(uPalette[M_HILLS], uPalette[M_LEAVES], smoothstep(0.15, 0.35, patches));
  float haze = 0.55 * smoothstep(${FLAT_RADIUS}.0, 300.0, length(p.xz));
  return mix(color, vec3(0.45, 0.58, 0.72), haze);
}

// Fraction of the sun that gets past the static village
float sunVisibility(vec3 p, vec3 n) {
  vec3 s = (uShadowMatrix * vec4(p + n * 0.1, 1.0)).xyz;
  // Four samples, each already a blend of its neighbours, make a soft edge
  float t = 0.75 / float(textureSize(uShadowMap, 0).x);
  float visible = 0.25 * (
    texture(uShadowMap, s + vec3(-t, -t, 0.0)) + texture(uShadowMap, s + vec3(t, -t, 0.0)) +
    texture(uShadowMap, s + vec3(-t, t, 0.0)) + texture(uShadowMap, s + vec3(t, t, 0.0)));
  bool outside = any(lessThan(s, vec3(0.0))) || any(greaterThan(s, vec3(1.0)));
  return outside ? 1.0 : visible;
}

float hand(vec2 p, float turns, float len, float halfWidth, float aa) {
  float angle = TAU * turns;
  vec2 direction = vec2(sin(angle), cos(angle));
  float along = clamp(dot(p, direction), -0.12, len);
  return 1.0 - smoothstep(halfWidth - aa, halfWidth + aa, length(p - direction * along));
}

// An ordinary clock. The time is in seconds since midnight, and the second hand sweeps smoothly
vec3 clockColor(vec2 p, float time) {
  float aa = max(fwidth(p.x), fwidth(p.y));
  float r = length(p);
  if (r > 0.95) return uPalette[M_STONE];

  float ink = smoothstep(0.88 - aa, 0.88 + aa, r);
  float tick = abs(fract(atan(p.x, p.y) / TAU * 12.0 + 0.5) - 0.5) / 12.0 * TAU * r;
  ink = max(ink, (1.0 - smoothstep(0.03 - aa, 0.03 + aa, tick)) * step(0.72, r));
  ink = max(ink, hand(p, fract(time / 43200.0), 0.42, 0.06, aa));
  ink = max(ink, hand(p, fract(time / 3600.0), 0.68, 0.04, aa));
  vec3 color = mix(uPalette[M_CLOCKFACE], uPalette[M_BLACKPAINT], ink);
  return mix(color, uPalette[M_REDPAINT], hand(p, fract(time / 60.0), 0.78, 0.022, aa));
}

vec3 lit(vec3 reflectance, vec3 n, float sun) {
  return reflectance * (SUN * sun + SKY * (0.75 + 0.25 * n.y));
}

vec3 toDisplay(vec3 linear) {
  vec3 x = clamp(linear, 0.0, 1.0);
  return mix(12.92 * x, 1.055 * pow(x, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, x));
}
`;

export const worldFragment = /* glsl */ `
${common}
${shading}
in vec3 vWorld;
in vec3 vBody;
in vec3 vNormal;
in vec2 vUv;
in float vDelay;
flat in int vMaterial;
flat in int vMotion;
flat in int vSlides;
flat in vec2 vClock;

void main() {
  // Trams exist only between the curtains of their sheds
  if (vSlides == 1 && abs(vWorld.x) > ${TRAM.curtain}) discard;

#ifdef CHECK
  outColor = vec4(vBody, float(vMaterial + 100 * (vMotion + 1)));
#elif defined(SHADOW)
  // A moving shadow is the ground drawn again without the sun
  outColor = vec4(toDisplay(lit(groundColor(vWorld.xz), vec3(0.0, 1.0, 0.0), 0.0)), 1.0);
#else
  vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 reflectance = uPalette[vMaterial];
  vec3 glow = vec3(0.0);
  if (vMaterial == M_CLOCKFACE) reflectance = clockColor(vUv, vClock.x - vDelay * vClock.y);
  if (vMaterial == M_SIGN) {
    // vUv spans the whole tram wall, 20 x 5 cells
    vec2 cell = (vUv + 1.0) * vec2(10.0, 2.5);
    vec2 p = vec2((cell.x - ${SIGN_START}.0) / ${SIGN_LENGTH}.0, cell.y / 2.0);
    float text = texture(uSign, vec2(p.x, (p.y - 0.5) * 1.25 + 0.5)).r;
    reflectance = uPalette[M_BLACKPAINT];
    glow = 1.2 * text * uPalette[M_YELLOWPAINT];
  }
  if (vMaterial == M_HILLS) reflectance = hillColor(vWorld);
  float sun = max(dot(n, SUN_DIRECTION), 0.0) * sunVisibility(vWorld, n);
  outColor = vec4(toDisplay(lit(reflectance, n, sun) + glow), 1.0);
#endif
}
`;

// Sky and flat ground: one triangle covering the screen. Each pixel's view ray is followed
// back into the village, so this part is exact at any speed and needs no mesh.
export const backgroundVertex = /* glsl */ `
out vec3 vDirection;

void main() {
  gl_Position = vec4(position.xy, 1.0, 1.0);
  vec4 view = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0);
  vDirection = transpose(mat3(viewMatrix)) * (view.xyz / view.w);
}
`;

export const backgroundFragment = /* glsl */ `
${common}
${relativity}
${shading}
in vec3 vDirection;

vec3 skyColor(vec3 d) {
  vec3 color = mix(vec3(0.62, 0.74, 0.86), vec3(0.10, 0.26, 0.62), pow(max(d.y, 0.0), 0.55));
  float sun = dot(d, SUN_DIRECTION);
  return color + SUN * (smoothstep(0.9994, 0.9997, sun) + 0.25 * pow(max(sun, 0.0), 200.0));
}

void main() {
  vec3 d = toVillage(normalize(vDirection));
  vec3 p = cameraPosition - d * (cameraPosition.y / min(d.y, -1e-6));
  bool ground = d.y < 0.0 && length(p.xz) < ${FLAT_RADIUS}.0; // the hills take over from there
  vec3 up = vec3(0.0, 1.0, 0.0);
  vec3 groundLight = lit(groundColor(p.xz), up, SUN_DIRECTION.y * sunVisibility(p, up));
#ifdef CHECK
  outColor = ground ? vec4(p, -2.0) : vec4(d, -1.0);
#else
  outColor = vec4(toDisplay(ground ? groundLight : skyColor(d)), 1.0);
#endif
}
`;

// Depth only, for baking the static shadows
export const bakeVertex = /* glsl */ `
void main() {
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

export const bakeFragment = /* glsl */ `
out highp vec4 unused; // WebGL wants an output even though only depth matters
void main() { unused = vec4(0.0); }
`;
