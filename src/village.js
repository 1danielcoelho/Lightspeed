// The static scenery. Units are metres, y is up, the village ground is y = 0.

import { MeshBuilder } from './mesh.js';

// Every surface uses one of these. Their spectra are in spectrum.js.
export const MATERIALS = [
  'plaster', 'brick', 'roofTile', 'slate', 'stone', 'wood', 'glass', 'leaves', 'grass', 'paving',
  'asphalt', 'whitePaint', 'blackPaint', 'redPaint', 'bluePaint', 'yellowPaint', 'greenPaint', 'skin',
  // The shader draws on these: wood patches and haze, the tram's speed, dial and hands
  'hills', 'sign', 'clockFace',
];

export const MATERIAL_ID = Object.fromEntries(MATERIALS.map((name, i) => [name, i]));
const M = MATERIAL_ID;

export function buildVillage(quality = 1) {
  const mesh = new MeshBuilder(quality);

  // [x, z, width, depth, height, walls, roof]
  const houses = [
    [-21, -20, 8, 7, 5, M.plaster, M.roofTile],
    [-8, -23, 9, 7, 5, M.brick, M.slate],
    [7, -23, 7, 7, 3, M.plaster, M.slate],
    [20, -21, 8, 8, 5, M.brick, M.roofTile],
    [-25, -6, 7, 9, 3, M.bluePaint, M.slate],
    [25, -7, 7, 8, 5, M.plaster, M.roofTile],
    [-25, 7, 7, 7, 5, M.brick, M.slate],
    [-19, 27, 8, 7, 3, M.plaster, M.roofTile],
    [-5, 28, 9, 7, 5, M.brick, M.slate],
    [9, 27, 8, 7, 5, M.bluePaint, M.roofTile],
    [22, 27, 7, 7, 3, M.plaster, M.slate],
  ];
  for (const house of houses) addHouse(mesh, ...house);

  mesh.detail = 2; // tall thin things show their corners first when they bend
  addClockTower(mesh, 0, 0, 3, 7);
  addClockTower(mesh, -14, -13, 2, 6);
  addClockTower(mesh, 14, -13, 2, 6);
  addClockTower(mesh, -14, 12, 2, 6);
  addClockTower(mesh, 14, 12, 2, 6);
  addClockTower(mesh, -36, 12, 2, 6);
  addClockTower(mesh, 36, 12, 2, 6);
  addClockTower(mesh, 0, -40, 2, 8);

  for (const [x, z] of [[-9, -9], [9, -9], [-9, 9], [9, 9]]) addLampPost(mesh, x, z);
  mesh.detail = 1;
  const trees = [
    [-16, -4], [16, -5], [17, 4], [-32, -16], [31, -17], [-1, -31], [13, -33], [-14, -34],
    [33, 3], [-34, 0], [-12, 35], [2, 36], [16, 35], [30, 30], [-30, 30], [40, -25], [-38, -28],
  ];
  trees.forEach(([x, z], i) => addTree(mesh, x, z, 1 + 0.25 * Math.sin(i * 2.4)));

  addWindmillTower(mesh, WINDMILL);
  addCarouselBase(mesh, CAROUSEL);
  mesh.lathe(CUBE.x, CUBE.z, [[0.7, 0], [0.6, 0.35], [0, 0.35]], 20, M.stone);
  mesh.collider([CUBE.x - 0.8, 0, CUBE.z - 0.8], [CUBE.x + 0.8, 2.9, CUBE.z + 0.8]);
  addWheelStand(mesh, WHEELS);
  addTramShed(mesh, 1);
  addTramShed(mesh, -1);

  return mesh;
}

// Where the moving parts in movers.js attach
export const WINDMILL = { x: 6, z: -15, axisY: 9, reach: 5.5 };
export const CAROUSEL = {
  x: -7, z: 1, radius: 3,
  poles: 2.3, // distance from the axis
  // Boxes from the pole of a horse: corners as [outwards, forwards, up]
  horse: [
    [[-0.17, -0.5, 0.95], [0.17, 0.5, 1.35]],
    [[-0.1, 0.42, 1.25], [0.1, 0.72, 1.85]],
    [[-0.09, 0.6, 1.65], [0.09, 1.0, 1.87]],
    ...[[-0.11, -0.4], [0.11, -0.4], [-0.11, 0.4], [0.11, 0.4]].map(([out, forward]) => [
      [out - 0.05, forward - 0.05, 0.5], [out + 0.05, forward + 0.05, 0.95],
    ]),
  ],
};
export const CUBE = { x: 8.6, z: 6.2, y: 1.75, side: 1.3 };
// Two wheels side by side, one on spokes and one solid. `spoke` is how thick one is.
export const WHEELS = { spoked: 6.6, solid: 9.1, y: 1.6, z: -3.5, radius: 1.15, rim: 0.18, depth: 0.16, spokes: 16, spoke: 0.04 };
export const BALL = { x: 2.6, z: 5.8, radius: 0.5, height: 2.2 };
// Dial radii in m: the central tower, the other towers, the trams and carousel. The rest are
// shares of that radius: length and half width of the red hands, and how far their round tips reach
export const CLOCK = { central: 1.75, tower: 1.25, moving: 0.65, hand: 0.78, halfWidth: 0.035, tip: 0.815 };
export const TRAM = { tracks: [15.6, 18.4], shedStart: 46, shedEnd: 60, curtain: 46.6 };

function addWindmillTower(mesh, { x, z, axisY }) {
  mesh.lathe(x, z, [[2.4, 0], [1.6, axisY], [0, axisY + 1.8]], 10, M.plaster);
  mesh.collider([x - 2.1, 0, z - 2.1], [x + 2.1, axisY, z + 2.1]);
}

function addCarouselBase(mesh, { x, z, radius }) {
  mesh.lathe(x, z, [[radius + 0.3, 0], [radius + 0.3, 0.2], [0, 0.2]], 24, M.stone);
  // Two crossed boxes are close enough to a disc
  const [long, short] = [radius + 0.2, radius * 0.6];
  mesh.collider([x - long, 0, z - short], [x + long, 3, z + short]);
  mesh.collider([x - short, 0, z - long], [x + short, 3, z + long]);
}

/** A post behind each wheel, with a ring that shows how large the wheel is at rest. */
function addWheelStand(mesh, { spoked, solid, y, z, radius, depth }) {
  const back = z - depth / 2 - 0.06;
  for (const x of [spoked, solid]) {
    mesh.box([x - 0.09, 0, back - 0.18], [x + 0.09, y + 0.09, back - 0.04], M.slate);
    mesh.box([x - 0.05, y - 0.05, back - 0.04], [x + 0.05, y + 0.05, z + depth / 2 + 0.06], M.blackPaint, M.blackPaint, false);
    const at = (k, r) => [x + r * Math.cos((k / 48) * 2 * Math.PI), y + r * Math.sin((k / 48) * 2 * Math.PI), back];
    for (let k = 0; k < 48; k++) mesh.quad(at(k, radius), at(k, radius + 0.05), at(k + 1, radius + 0.05), at(k + 1, radius), M.blackPaint);
    mesh.collider([x - radius, 0, back - 0.18], [x + radius, y + radius, z + depth / 2]);
  }
}

/** A short tunnel at each end of the track, where trams disappear behind a black curtain. */
function addTramShed(mesh, side) {
  const [near, far] = [TRAM.shedStart, TRAM.shedEnd].map((x) => x * side);
  const [x0, x1] = [Math.min(near, far), Math.max(near, far)];
  mesh.box([x0, 0, 13.4], [x1, 4.2, 14], M.brick);
  mesh.box([x0, 0, 20], [x1, 4.2, 20.6], M.brick);
  mesh.box([x0, 4.2, 13.2], [x1, 4.8, 20.8], M.slate);
  const curtain = TRAM.curtain * side;
  const [a, b] = side > 0 ? [14, 20] : [20, 14];
  mesh.quad([curtain, 0, a], [curtain, 0, b], [curtain, 4.2, b], [curtain, 4.2, a], M.blackPaint);
  mesh.collider([Math.min(curtain, far), 0, 14], [Math.max(curtain, far), 4.2, 20]);
}

function addHouse(mesh, x, z, width, depth, height, walls, roof) {
  const [x0, x1, z0, z1] = [x - width / 2, x + width / 2, z - depth / 2, z + depth / 2];

  // Doors and windows are whole wall cells (0.5 m), so they need no geometry of their own
  const facade = (hasDoor) => (column, row, columns) => {
    const middle = Math.floor(columns / 2);
    if (hasDoor && row < 4 && (column === middle || column === middle - 1)) return M.wood;
    const windowRow = row === 2 || row === 3 || row === 7 || row === 8;
    const fromEdge = Math.min(column, columns - 1 - column);
    return windowRow && (fromEdge === 2 || fromEdge === 3) ? M.glass : walls;
  };
  const facesCentre = (side) => Math.sign(side) !== Math.sign(z);
  mesh.quad([x0, 0, z1], [x1, 0, z1], [x1, height, z1], [x0, height, z1], facade(facesCentre(1)));
  mesh.quad([x1, 0, z0], [x0, 0, z0], [x0, height, z0], [x1, height, z0], facade(facesCentre(-1)));
  mesh.quad([x1, 0, z1], [x1, 0, z0], [x1, height, z0], [x1, height, z1], facade(false));
  mesh.quad([x0, 0, z0], [x0, 0, z1], [x0, height, z1], [x0, height, z0], facade(false));
  mesh.collider([x0, 0, z0], [x1, height, z1]);

  // Gable roof with the ridge along x, overhanging a little along the same slope
  const ridge = height + depth * 0.4;
  const over = 0.4;
  const eaves = height - over * 0.8;
  const [ex0, ex1, ez0, ez1] = [x0 - over, x1 + over, z0 - over, z1 + over];
  mesh.quad([ex0, eaves, ez1], [ex1, eaves, ez1], [ex1, ridge, z], [ex0, ridge, z], roof);
  mesh.quad([ex1, eaves, ez0], [ex0, eaves, ez0], [ex0, ridge, z], [ex1, ridge, z], roof);
  mesh.quad([x1, height, z1], [x1, height, z0], [x1, ridge, z], [x1, ridge, z], walls);
  mesh.quad([x0, height, z0], [x0, height, z1], [x0, ridge, z], [x0, ridge, z], walls);
}

function addClockTower(mesh, x, z, width, height) {
  const h = width / 2;
  mesh.box([x - h, 0, z - h], [x + h, height, z + h], M.stone);

  // Cube holding a clock face on each side
  const f = h + 0.25;
  const top = height + 2 * f;
  mesh.box([x - f, height, z - f], [x + f, top, z + f], M.clockFace, M.stone);

  // Pyramid roof
  const e = f + 0.25;
  const apex = [x, top + 1.6 * f, z];
  const corners = [[x - e, top, z + e], [x + e, top, z + e], [x + e, top, z - e], [x - e, top, z - e]];
  corners.forEach((corner, i) => mesh.quad(corner, corners[(i + 1) % 4], apex, apex, M.slate));
  mesh.quad(corners[3], corners[2], corners[1], corners[0], M.slate);
}

function addLampPost(mesh, x, z) {
  mesh.lathe(x, z, [[0.16, 0], [0.16, 0.3], [0.07, 0.4], [0.06, 3.4]], 8, M.blackPaint);
  mesh.sphere(x, 3.65, z, 0.28, M.whitePaint, 10, 6);
  mesh.collider([x - 0.15, 0, z - 0.15], [x + 0.15, 3.9, z + 0.15]);
}

function addTree(mesh, x, z, scale) {
  const s = scale;
  mesh.lathe(x, z, [[0.25 * s, 0], [0.18 * s, 2.2 * s]], 8, M.wood);
  mesh.sphere(x, 3.4 * s, z, 1.6 * s, M.leaves, 12, 8);
  mesh.sphere(x + 0.7 * s, 4.5 * s, z + 0.3 * s, 1.1 * s, M.leaves, 10, 6);
  mesh.collider([x - 0.25 * s, 0, z - 0.25 * s], [x + 0.25 * s, 5 * s, z + 0.25 * s]);
}

export const FLAT_RADIUS = 72; // the hills start here, just outside the player's reach

/** Rolling hills around the village with a few pines on them. Nobody can walk there. */
export function buildHills(quality = 1) {
  const mesh = new MeshBuilder(quality);
  const height = (x, z) => {
    const r = Math.hypot(x, z);
    const t = Math.min(1, Math.max(0, (r - FLAT_RADIUS) / 130));
    const ramp = t * t * (3 - 2 * t);
    const bumps =
      Math.sin(x * 0.021 + 1.3) * Math.cos(z * 0.026 - 0.6) +
      0.5 * Math.sin(x * 0.047 - z * 0.038 + 2.1) +
      0.3 * Math.sin(x * 0.09 + z * 0.075);
    return ramp * (22 + 13 * bumps) - 0.15; // starts slightly below the flat ground
  };
  const at = (k, segments, r) => {
    const angle = (k / segments) * 2 * Math.PI;
    const [x, z] = [r * Math.cos(angle), r * Math.sin(angle)];
    return [x, height(x, z), z];
  };
  // Fine, because near light speed the view behind you is magnified up to 2 gamma times
  const segments = 288;
  const growth = 1.024;
  for (let r = FLAT_RADIUS - 1; r < 300; r *= growth) {
    const outer = r * growth;
    for (let k = 0; k < segments; k++) {
      const [a, b] = [at(k + 1, segments, outer), at(k, segments, outer)];
      mesh.quad(a, b, at(k, segments, r), at(k + 1, segments, r), M.hills, Infinity);
    }
  }
  for (let i = 0; i < 110; i++) {
    // Golden angle steps scatter the trees evenly without looking like a grid
    const angle = i * 2.39996;
    const r = 84 + 110 * ((i * 0.618034) % 1);
    const [x, z] = [r * Math.cos(angle), r * Math.sin(angle)];
    const y = height(x, z) - 0.5;
    const s = 1.3 + 0.6 * Math.sin(i * 1.7);
    mesh.lathe(x, z, [[0.3 * s, y], [0.3 * s, y + 1.5 * s]], 5, M.wood, 3);
    mesh.lathe(x, z, [[1.7 * s, y + 1.4 * s], [0, y + 6.5 * s]], 7, M.leaves, 3);
  }
  return mesh;
}
