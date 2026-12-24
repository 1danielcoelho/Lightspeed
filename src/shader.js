// All GLSL lives here. Both programs work in linear light and convert to sRGB at the end.

import { SLIDE_X, TURN_Y } from './movers.js';
import { FLAT_RADIUS, MATERIALS, MATERIAL_ID } from './village.js';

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
const vec3 SUN = vec3(1.0, 0.95, 0.86);
const vec3 SKY = vec3(0.30, 0.38, 0.50);

vec3 toDisplay(vec3 linear) {
  vec3 x = clamp(linear, 0.0, 1.0);
  return mix(12.92 * x, 1.055 * pow(x, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, x));
}
`;

// Variants: MOVING applies a motion to each vertex, SHADOW flattens the result onto the ground
export const worldVertex = (motionCount) => /* glsl */ `
${common}
in float material;
out vec3 vWorld;
out vec3 vNormal;
out vec2 vUv;
flat out int vMaterial;

#ifdef MOVING
in float motion;
in vec2 swing;
uniform vec4 uPivot[${motionCount}]; // xyz, kind
uniform vec2 uPhase[${motionCount}]; // phase, limb swings per turn

void move(inout vec3 p, inout vec3 n) {
  int i = int(motion + 0.5);
  float phase = uPhase[i].x;
  int kind = int(uPivot[i].w + 0.5);

  if (swing.x != 0.0) {
    float a = swing.x * sin(phase * uPhase[i].y);
    mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a));
    p.yz = turn * (p.yz - vec2(swing.y, 0.0)) + vec2(swing.y, 0.0);
    n.yz = turn * n.yz;
  }
  if (kind == ${SLIDE_X}) {
    p.x += phase;
  } else {
    mat2 turn = mat2(cos(phase), sin(phase), -sin(phase), cos(phase));
    if (kind == ${TURN_Y}) {
      p.zx = turn * p.zx;
      n.zx = turn * n.zx;
    } else {
      p.xy = turn * p.xy;
      n.xy = turn * n.xy;
    }
  }
  p += uPivot[i].xyz;
}
#endif

void main() {
  vec3 p = position;
  vec3 n = normal;
#ifdef MOVING
  move(p, n);
#endif
#ifdef SHADOW
  p -= SUN_DIRECTION * (p.y / SUN_DIRECTION.y);
  p.y = 0.012; // just above the ground
#endif
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  vNormal = n;
  vUv = uv;
  vMaterial = int(material + 0.5);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const worldFragment = /* glsl */ `
${common}
${defines}
uniform vec3 uPalette[${MATERIALS.length}];
uniform float uTime;
uniform sampler2DShadow uShadowMap; // baked once from the static village
uniform mat4 uShadowMatrix;
in vec3 vWorld;
in vec3 vNormal;
in vec2 vUv;
flat in int vMaterial;
out vec4 outColor;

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

void main() {
  vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
#ifdef GROUND
  if (length(vWorld.xz) > ${FLAT_RADIUS}.0) discard; // the hills take over
  vec3 reflectance = groundColor(vWorld.xz);
#else
  vec3 reflectance = uPalette[vMaterial];
  if (vMaterial == M_CLOCKFACE) reflectance = clockColor(vUv, uTime);
  if (vMaterial == M_HILLS) reflectance = hillColor(vWorld);
#endif

#ifdef SHADOW
  // A moving shadow is the ground drawn again without the sun
  n = vec3(0.0, 1.0, 0.0);
  float sun = 0.0;
#else
  float sun = max(dot(n, SUN_DIRECTION), 0.0) * sunVisibility(vWorld, n);
#endif
  vec3 light = SUN * sun + SKY * (0.75 + 0.25 * n.y);
  outColor = vec4(toDisplay(reflectance * light), 1.0);
}
`;

// One triangle covering the screen; the colour depends only on the view direction
export const skyVertex = /* glsl */ `
out vec3 vDirection;

void main() {
  gl_Position = vec4(position.xy, 1.0, 1.0);
  vec4 view = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0);
  vDirection = transpose(mat3(viewMatrix)) * (view.xyz / view.w);
}
`;

export const skyFragment = /* glsl */ `
${common}
in vec3 vDirection;
out vec4 outColor;

void main() {
  vec3 d = normalize(vDirection);
  vec3 color = mix(vec3(0.62, 0.74, 0.86), vec3(0.10, 0.26, 0.62), pow(max(d.y, 0.0), 0.55));
  float sun = dot(d, SUN_DIRECTION);
  color += SUN * (smoothstep(0.9994, 0.9997, sun) + 0.25 * pow(max(sun, 0.0), 200.0));
  outColor = vec4(toDisplay(color), 1.0);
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
