// All GLSL lives here. Colours are linear until display().

import { BOUNCE, SIGN_LENGTH, SIGN_START, SLIDE_X, TURN_Y } from './movers.js';
import { SLAT } from './shapes.js';
import { EMITTER_ROW, OCTAVES, PER_OCTAVE } from './spectrum.js';
import { CLOCK, FLAT_RADIUS, MATERIAL_ID, TRAM } from './village.js';

// Direction towards the sun, not normalized
export const SUN_DIRECTION = [0.62, 0.75, 0.42];

const defines = [
  ...Object.entries(MATERIAL_ID).map(([name, id]) => `#define M_${name.toUpperCase()} ${id}`),
  ...Object.entries(EMITTER_ROW).map(([name, row]) => `#define E_${name.toUpperCase()} ${row}`),
].join('\n');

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

// Frequency seen divided by frequency sent, for light arriving from village direction d and
// sent by something moving with velocity u (in units of c)
float dopplerFactor(vec3 d, vec3 u) {
  float rest = sqrt(max(1.0 - dot(u, u), 1e-6));
  return uGamma * (1.0 + dot(uBeta, d)) * rest / max(1.0 + dot(u, d), 1e-6);
}
`;

// Variants: MOVING applies a motion to each vertex, SHADOW flattens the result onto the
// ground, and CHECK outputs raw positions for the comparison with the reference renderer.
export const worldVertex = (motionCount) => /* glsl */ `
${common}
${relativity}
in float material;
in float halfWidth; // of the quad this belongs to, in m
out vec3 vWorld; // in the village, when the light left
out vec3 vBody; // same, before any motion
out vec3 vNormal;
out vec3 vVelocity; // in units of c
out vec2 vUv;
out float vDelay;
flat out int vMaterial;
flat out int vMotion; // -1 for the static village
flat out int vSlides;
// In turns of the red hand: reading now, change per metre of delay, change per metre forward
// along the moving object. Then the speed of that hand at the edge of the dial, in units of c.
flat out vec4 vClock;
flat out vec3 vBounce; // uPhase of a bouncing object, all 0 for anything else

uniform vec4 uClock[2]; // central tower, other towers

#ifdef MOVING
in float motion;
in vec2 swing;
in vec2 spar;
in float shape;
uniform highp sampler2D uShapes;
uniform vec4 uPivot[${motionCount}]; // xyz, kind
// phase now, limb swings per turn or height of bounce, phase per metre of delay, 1/gamma
uniform vec4 uPhase[${motionCount}];
uniform vec4 uMotionClock[${motionCount}];

vec3 flatten(vec3 p) {
#ifdef SHADOW
  p -= SUN_DIRECTION * (p.y / SUN_DIRECTION.y);
  p.y = 0.012; // just above the ground
#endif
  return p;
}

mat2 rotation(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }

// Length contraction of a thin slat fixed at one point and otherwise free to get shorter, like
// those of the windmill's sails. At height h on its spar it has a rest length of
//   integral of sqrt((1 - w²s²) / (1 - w²(h² + s²))) ds
// along it, with w the turning rate in units of c. That is an elliptic integral, E(angle, k) / w
// with s = k / w * sin(angle). Its inverse is a series in w * length, which is at most 0.2: the
// terms left out are worth micrometres.
vec2 contractSlat(vec2 p, float w) {
  vec2 across = vec2(spar.y, -spar.x);
  float h = dot(p, spar);
  float q = w * dot(p, across);
  float k2 = 1.0 - w * w * h * h;
  float q2 = q * q;
  float angle = q * (1.0 + q2 * k2 * (1.0 / 6.0 + q2 * (13.0 * k2 - 4.0) / 120.0));
  float s = abs(w) < 1e-6 ? dot(p, across) : sqrt(k2) / w * sin(angle);
  return h * spar + s * across;
}

// Same as contracted() in shapes.js, for p = (plane of turning, height along the axis). head
// has the degree, the degree in h, the scale and the radius.
vec3 contractRound(int row, vec4 head, vec3 p) {
  int n = 1;
  float squeeze = 0.0;
  float r2 = 1.0;
  for (int i = 0; i <= int(head.x); i++) {
    float h = 1.0;
    for (int k = 0; k <= int(head.y); k++) {
      squeeze += texelFetch(uShapes, ivec2(n++, row), 0).x * r2 * h;
      h *= p.z / head.z;
    }
    r2 *= dot(p.xy, p.xy) / (head.z * head.z);
  }
  return vec3(p.xy * squeeze, p.z);
}

vec3 contractSolid(int row, vec4 head, vec3 p) {
  int degree = int(head.x);
  int n = 1;
  vec2 across = vec2(spar.y, -spar.x);
  vec3 x = vec3(dot(p.xy, spar) - head.w, dot(p.xy, across), p.z) / head.z;
  vec3 powers[8];
  powers[0] = vec3(1.0);
  for (int k = 1; k <= degree; k++) powers[k] = powers[k - 1] * x;
  vec3 y = vec3(0.0);
  for (int d = 0; d <= degree; d++) {
    for (int i = d; i >= 0; i--) {
      for (int j = d - i; j >= 0; j--) {
        y += texelFetch(uShapes, ivec2(n++, row), 0).xyz * powers[i].x * powers[j].y * powers[d - i - j].z;
      }
    }
  }
  return vec3(y.x * spar + y.y * across, y.z);
}

// The vertex in the turning frame, where contraction doesn't depend on time
vec3 contractTurning(int i) {
  int row = int(shape + 0.5);
  bool upright = int(uPivot[i].w + 0.5) == ${TURN_Y};
  vec3 p = upright ? position.xzy : position;
  vec4 head = texelFetch(uShapes, ivec2(0, row), 0);
  if (!uContraction) row = 0;
  if (row == ${SLAT}) p.xy = contractSlat(p.xy, uPhase[i].z);
  else if (row > ${SLAT} && head.y >= 0.0) p = contractRound(row, head, p);
  else if (row > ${SLAT}) p = contractSolid(row, head, p);
  return upright ? p.xzy : p;
}

vec3 turning; // set once in main

// Where this vertex was in the village, a given delay ago
vec3 place(int i, float delay, inout vec3 n) {
  vec3 p = turning;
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
  } else if (kind == ${BOUNCE}) {
    float height = uPhase[i].y;
    float t = fract(phase);
    float speed = 4.0 * height * (1.0 - 2.0 * t) * uPhase[i].z;
    if (uContraction) p.y *= sqrt(1.0 - speed * speed);
    p.y += 4.0 * height * t * (1.0 - t);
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

  // Anything else stays within an arm's length of its pivot, which brackets the solution.
  // Plain Newton iteration can diverge here, hence bisection and then the Illinois method.
  float rise = int(uPivot[i].w + 0.5) == ${BOUNCE} ? 0.5 * uPhase[i].y : 0.0;
  vec3 centre = flatten(uPivot[i].xyz + vec3(0.0, rise, 0.0)) - cameraPosition;
  float middle = uDelay ? length(centre) : -dot(uBeta, centre);
  float arm = length(turning) + rise + (swing.x != 0.0 ? 0.4 : 0.0);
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
  turning = contractTurning(i);
  vDelay = findDelay(i);
  vec3 p = place(i, vDelay, n);
  vMotion = i;
  vSlides = int(uPivot[i].w + 0.5) == ${SLIDE_X} ? 1 : 0;
  vClock = uMotionClock[i];
  vBounce = int(uPivot[i].w + 0.5) == ${BOUNCE} ? uPhase[i].xyz : vec3(0.0);
  vVelocity = (place(i, vDelay - 0.02) - place(i, vDelay + 0.02)) / 0.04;
#ifdef SHADOW
  vVelocity = vec3(0.0); // what we see is the ground
  vBounce = vec3(0.0);
#endif
#else
  vec3 p = position;
  vec3 offset = p - cameraPosition;
  vDelay = uDelay ? length(offset) : uContraction ? -dot(uBeta, offset) : 0.0;
  vMotion = -1;
  vSlides = 0;
  vClock = uClock[halfWidth > ${(CLOCK.central + CLOCK.tower) / 2} ? 0 : 1];
  vBounce = vec3(0.0);
  vVelocity = vec3(0.0);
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
uniform sampler2D uSpectra; // see spectrum.js: colour by row and log2 of the Doppler factor
uniform bool uDoppler;
uniform bool uBeaming;
uniform float uExposure; // the brightness slider
uniform sampler2DShadow uShadowMap; // baked once from the static village
uniform mat4 uShadowMatrix;
uniform sampler2D uSign; // white text on black
out vec4 outColor;

// The current pixel's light, set by startPixel()
float gSun;
float gSky;
float gColumn;
float gGain;

void setDoppler(float D) {
  float shift = uDoppler ? D : 1.0;
  float column = (log2(shift) + ${OCTAVES}.0) * ${PER_OCTAVE}.0;
  gColumn = clamp(column, 0.0, ${2 * OCTAVES * PER_OCTAVE - 1}.99);
  // The lookup keeps each spectrum's total power; beaming is the rest
  gGain = uExposure * (uBeaming ? D * D * D * D : 1.0);
}

void startPixel(float D, vec3 n, float sun) {
  gSun = sun;
  gSky = 0.75 + 0.25 * n.y;
  setDoppler(D);
}

vec3 spectrum(int row) {
  int column = int(gColumn);
  return mix(texelFetch(uSpectra, ivec2(column, row), 0).rgb,
             texelFetch(uSpectra, ivec2(column + 1, row), 0).rgb, fract(gColumn));
}

// Colour of a material in the current light. Light adds up, so mixing these is exact.
vec3 look(int material) {
  int row = 3 * material;
  return gSun * spectrum(row) + gSky * spectrum(row + 1) + spectrum(row + 2);
}
const float TAU = 6.28318530718;

// +1/-1 checkerboard that fades to 0 once the squares get smaller than a pixel
float checker(vec2 p) {
  vec2 cell = 2.0 * step(0.5, fract(p * 0.5)) - 1.0;
  float blur = max(fwidth(p.x), fwidth(p.y));
  return cell.x * cell.y * (1.0 - smoothstep(0.3, 1.0, blur));
}

vec3 groundColor(vec2 p) {
  vec3 color;
  if (abs(p.y - 17.0) < 3.0) {
    // Two tram tracks, each a pair of rails
    float rail = abs(abs(abs(p.y - 17.0) - 1.4) - 0.7);
    float aa = fwidth(p.y);
    color = mix(look(M_STONE), look(M_ASPHALT), smoothstep(0.05 - aa, 0.05 + aa, rail));
  } else if (length(p) < 13.0 || (abs(p.x) < 1.5 && abs(p.y) < 40.0)) {
    color = look(M_PAVING) * (1.0 + 0.22 * checker(p));
  } else {
    color = look(M_GRASS) * (1.0 + 0.10 * checker(p * 0.5));
  }
  return color;
}

// Patches of wood, then haze with distance from the village
vec3 hillColor(vec3 p) {
  float patches = sin(p.x * 0.06 + 1.0) * sin(p.z * 0.05) + 0.4 * sin(p.x * 0.13 - p.z * 0.11);
  vec3 color = mix(look(M_HILLS), look(M_LEAVES), smoothstep(0.15, 0.35, patches));
  float haze = 0.55 * smoothstep(${FLAT_RADIUS}.0, 300.0, length(p.xz));
  return mix(color, spectrum(E_HORIZON), haze);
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

// Moving sideways makes a hand narrower. squash is by how much at p.
float hand(vec2 p, float turns, float len, float halfWidth, float squash, float aa) {
  float angle = TAU * turns;
  vec2 direction = vec2(sin(angle), cos(angle));
  float along = dot(p, direction);
  vec2 offset = vec2(along - clamp(along, -0.12, len), dot(p, vec2(direction.y, -direction.x)));
  float distance = length(offset / vec2(1.0, squash));
  // Share of the pixel that is covered, also right if the hand is thinner than a pixel
  aa *= max(1.0, length(offset / vec2(1.0, squash * squash)) / max(distance, 1e-6));
  return clamp((min(distance + aa, halfWidth) - max(distance - aa, -halfWidth)) / (2.0 * aa), 0.0, 1.0);
}

// How the pixel's light changes if it comes from a hand that turns on the dial, which may
// itself be moving. All of this is in the frame of the dial.
struct Dial {
  float D; // Doppler factor of the dial itself
  vec3 d; // direction the dial is seen in
  vec3 right;
  vec3 up;
  float spin; // speed of the red hand in units of c, at the edge of the dial
};

// Paints a hand over the color so far. It turns this many times slower than the red hand.
vec3 addHand(vec3 color, int material, vec2 p, float turns, float len, float halfWidth, float slower, Dial dial, float aa) {
  vec2 w = dial.spin / slower * vec2(p.y, -p.x);
  w *= min(1.0, 0.9999 / max(length(w), 1e-6)); // only past the tip
  float shrink = sqrt(1.0 - dot(w, w));
  float cover = hand(p, turns / slower, len, halfWidth, uContraction ? shrink : 1.0, aa);
  float gain = gGain;
  setDoppler(dial.D * shrink / (1.0 + dot(w.x * dial.right + w.y * dial.up, dial.d)));
  vec3 paint = look(material) * (gGain / gain); // display() applies the dial's gain
  setDoppler(dial.D);
  return mix(color, paint, cover);
}

// A fast clock, so that differences in rate are easy to see: the long red hand goes around once
// per second while its motor can keep up, and the short black one is geared to move on by one
// mark each time.
// Every pixel shows the time its light left, which is how a flat, solid hand would look.
vec3 clockColor(vec2 p, float turns, Dial dial) {
  float aa = max(fwidth(p.x), fwidth(p.y));
  float r = length(p);
  float ink = smoothstep(0.88 - aa, 0.88 + aa, r);
  float tick = abs(fract(atan(p.x, p.y) / TAU * 12.0 + 0.5) - 0.5) / 12.0 * TAU * r;
  ink = max(ink, (1.0 - smoothstep(0.03 - aa, 0.03 + aa, tick)) * step(0.72, r));
  vec3 color = mix(look(M_CLOCKFACE), look(M_BLACKPAINT), ink);
  color = addHand(color, M_BLACKPAINT, p, turns, 0.48, 0.06, 12.0, dial, aa);
  color = addHand(color, M_REDPAINT, p, turns, ${CLOCK.hand}, ${CLOCK.halfWidth}, 1.0, dial, aa);
  return r > 0.95 ? look(M_STONE) : color; // a round dial on a square of stone
}

const vec3 LUMINANCE = vec3(0.2126, 0.7152, 0.0722);

vec4 display(vec3 color) {
  color *= gGain;
  // Pure spectral colours are outside what a screen can show: fade them until they fit
  float grey = max(dot(color, LUMINANCE), 0.0);
  float low = min(color.r, min(color.g, color.b));
  if (low < 0.0) color = max(mix(vec3(grey), color, grey / max(grey - low, 1e-30)), 0.0);

  // Leave normal brightness alone and ease the rest towards white (Khronos PBR Neutral)
  float peak = max(color.r, max(color.g, color.b));
  const float start = 0.76;
  if (peak > start) {
    float room = 1.0 - start;
    float squeezed = 1.0 - room * room / (peak + room - start);
    color = mix(color * (squeezed / peak), vec3(squeezed), 1.0 - 1.0 / (0.15 * (peak - squeezed) + 1.0));
  }
  return vec4(mix(12.92 * color, 1.055 * pow(color, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, color)), 1.0);
}
`;

export const worldFragment = /* glsl */ `
${common}
${relativity}
${shading}
#ifdef CHECK
uniform int uCheck; // 1: surface position, 2: Doppler factor
#endif
in vec3 vWorld;
in vec3 vBody;
in vec3 vNormal;
in vec3 vVelocity;
in vec2 vUv;
in float vDelay;
flat in int vMaterial;
flat in int vMotion;
flat in int vSlides;
flat in vec4 vClock;
flat in vec3 vBounce;

// A bounce flips the velocity at once. Blending it between vertices would show a ring that
// seems to stand still, so this is worked out per pixel. It is the derivative of place().
vec3 velocity() {
  if (vBounce.y == 0.0) return vVelocity;
  float t = fract(vBounce.x - vBounce.z * vDelay);
  float speed = 4.0 * vBounce.y * (1.0 - 2.0 * t) * vBounce.z;
  float change = -8.0 * vBounce.y * vBounce.z * vBounce.z;
  float squash = uContraction ? -vBody.y * speed * change / sqrt(1.0 - speed * speed) : 0.0;
  return vec3(0.0, speed + squash, 0.0);
}

void main() {
  // Trams exist only between the curtains of their sheds
  if (vSlides == 1 && abs(vWorld.x) > ${TRAM.curtain}) discard;

  vec3 d = normalize(vWorld - cameraPosition);
  float D = dopplerFactor(d, velocity());

#ifdef CHECK
  outColor = uCheck == 1 ? vec4(vBody, float(vMaterial + 100 * (vMotion + 1))) : vec4(D);
#elif defined(SHADOW)
  // A moving shadow is the ground drawn again without the sun
  startPixel(D, vec3(0.0, 1.0, 0.0), 0.0);
  outColor = display(groundColor(vWorld.xz));
#else
  vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  startPixel(D, n, max(dot(n, SUN_DIRECTION), 0.0) * sunVisibility(vWorld, n));
  vec3 color = look(vMaterial);
  if (vMaterial == M_CLOCKFACE) {
    // Trams face +x, and the carousel's clock travels towards its own -z
    float forward = vSlides == 1 ? vBody.x : -vBody.z;
    // The view direction in the frame of the dial, which moves with velocity u
    vec3 u = vVelocity;
    float g = 1.0 / sqrt(max(1.0 - dot(u, u), 1e-6));
    vec3 seen = normalize(d + (g * g / (g + 1.0) * dot(u, d) + g) * u);
    vec3 up = vec3(0.0, 1.0, 0.0);
    Dial dial = Dial(D, seen, normalize(cross(up, vNormal)), up, vClock.w);
    color = clockColor(vUv, vClock.x - vDelay * vClock.y - forward * vClock.z, dial);
  }
  if (vMaterial == M_SIGN) {
    // vUv spans the whole tram wall, 20 x 5 cells
    vec2 cell = (vUv + 1.0) * vec2(10.0, 2.5);
    vec2 p = vec2((cell.x - ${SIGN_START}.0) / ${SIGN_LENGTH}.0, cell.y / 2.0);
    color += texture(uSign, vec2(p.x, (p.y - 0.5) * 1.25 + 0.5)).r * spectrum(E_LED);
  }
  if (vMaterial == M_HILLS) color = hillColor(vWorld);
  outColor = display(color);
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

#ifdef CHECK
uniform int uCheck;
#endif

vec3 skyColor(vec3 d) {
  vec3 color = mix(spectrum(E_HORIZON), spectrum(E_ZENITH), pow(max(d.y, 0.0), 0.55));
  float sun = dot(d, SUN_DIRECTION);
  return color + smoothstep(0.9994, 0.9997, sun) * spectrum(E_SUNDISC)
    + 0.25 * pow(max(sun, 0.0), 200.0) * spectrum(E_SUNGLOW);
}

void main() {
  vec3 d = toVillage(normalize(vDirection));
  vec3 p = cameraPosition - d * (cameraPosition.y / min(d.y, -1e-6));
  bool ground = d.y < 0.0 && length(p.xz) < ${FLAT_RADIUS}.0; // the hills take over from there
  vec3 up = vec3(0.0, 1.0, 0.0);
  float D = dopplerFactor(d, vec3(0.0));
  startPixel(D, up, SUN_DIRECTION.y * sunVisibility(p, up));
  vec3 groundLook = groundColor(p.xz);
#ifdef CHECK
  outColor = uCheck == 2 ? vec4(D) : ground ? vec4(p, -2.0) : vec4(d, -1.0);
#else
  outColor = display(ground ? groundLook : skyColor(d));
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
