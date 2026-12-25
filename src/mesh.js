// Builds one big finely subdivided mesh. The relativistic view bends straight edges, and
// only vertices can move, so no triangle may be large.

const MAX_EDGE = 0.5; // m

export class MeshBuilder {
  /** `quality` multiplies how finely everything is split. The shapes stay the same. */
  constructor(quality = 1) {
    this.quality = quality;
    this.positions = [];
    this.normals = [];
    this.uvs = []; // per vertex: u and v, from -1 to 1 across the quad
    this.halfWidths = []; // per vertex: half the quad's width in m
    this.materials = [];
    this.indices = [];
    this.colliders = [];
    this.motions = []; // per vertex: index into the list of motions
    this.swings = []; // per vertex: [amplitude, pivot height] of swinging limbs
    this.shapes = []; // per vertex: how it contracts when turning, see shapes.js. 0 for not at all
    this.spars = []; // per vertex: direction of whatever holds it, outwards from the axis

    // Applied to everything added from now on
    this.motion = 0;
    this.detail = 1; // splits every cell into detail x detail
    this.swing = [0, 0];
    this.shape = 0;
    this.spar = [0, 0];
    this.transform = (point) => point;
    this.normalAt = null; // position => normal, for smooth shapes
  }

  /**
   * Quad with corners a, b, c, d (counter-clockwise from outside), split into cells.
   * `material` is an id, or a function (column, row, columns, rows) => id.
   * Collapsing c and d into one point makes a triangle.
   */
  quad(a, b, c, d, material, maxEdge = MAX_EDGE) {
    [a, b, c, d] = [a, b, c, d].map(this.transform);
    const columns = Math.max(1, Math.ceil(Math.max(dist(a, b), dist(d, c)) / maxEdge - 1e-6));
    const rows = Math.max(1, Math.ceil(Math.max(dist(a, d), dist(b, c)) / maxEdge - 1e-6));
    const n = normalize(cross(sub(b, a), sub(d, a)));
    const halfWidth = dist(a, b) / 2;
    const point = (u, v) =>
      a.map((_, k) => (a[k] * (1 - u) + b[k] * u) * (1 - v) + (d[k] * (1 - u) + c[k] * u) * v);

    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const id = typeof material === 'function' ? material(column, row, columns, rows) : material;
        const first = this.positions.length / 3;
        const splits = this.detail * this.quality;
        const side = splits + 1;
        for (let j = 0; j < side; j++) {
          for (let i = 0; i < side; i++) {
            const u = (column + i / splits) / columns;
            const v = (row + j / splits) / rows;
            const p = point(u, v);
            this.positions.push(...p);
            this.normals.push(...(this.normalAt ? normalize(this.normalAt(p)) : n));
            this.uvs.push(u * 2 - 1, v * 2 - 1);
            this.halfWidths.push(halfWidth);
            this.materials.push(id);
            this.motions.push(this.motion);
            this.swings.push(...this.swing);
            this.shapes.push(this.shape);
            this.spars.push(...this.spar);
            if (i === 0 || j === 0) continue;
            const k = first + j * side + i; // top right corner of a finished square
            this.indices.push(k - side - 1, k - side, k, k - side - 1, k, k - 1);
          }
        }
      }
    }
  }

  /** Axis-aligned box. `sides` is the material of the four walls, `top` of the lid. */
  box([x0, y0, z0], [x1, y1, z1], sides, top = sides, solid = true) {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], sides);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], sides);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], sides);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], sides);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top);
    if (y0 > 0) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], top);
    if (solid) this.collider([x0, y0, z0], [x1, y1, z1]);
  }

  /**
   * Surface of revolution around a vertical axis. `profile` is [[radius, y], ...] upwards.
   * `material` is an id, or a function (segment, band) => id.
   */
  lathe(x, z, profile, segments, material, maxEdge = MAX_EDGE) {
    const at = (k, [r, y]) => {
      const angle = (k / segments) * 2 * Math.PI;
      return [x + r * Math.cos(angle), y, z + r * Math.sin(angle)];
    };
    for (let i = 0; i + 1 < profile.length; i++) {
      // Start from the wider ring so that `quad` gets a usable first edge
      const [low, high] = [profile[i], profile[i + 1]];
      for (let k = 0; k < segments; k++) {
        const id = typeof material === 'function' ? material(k, i) : material;
        if (low[0] > 0) this.quad(at(k + 1, low), at(k, low), at(k, high), at(k + 1, high), id, maxEdge);
        else this.quad(at(k, high), at(k + 1, high), at(k + 1, low), at(k, low), id, maxEdge);
      }
    }
  }

  sphere(x, y, z, radius, material, segments = 12, bands = 7) {
    const profile = [];
    for (let i = 0; i <= bands; i++) {
      const angle = (i / bands) * Math.PI;
      const r = i === 0 || i === bands ? 0 : radius * Math.sin(angle);
      profile.push([r, y - radius * Math.cos(angle)]);
    }
    this.lathe(x, z, profile, segments, material);
  }

  collider(min, max) {
    this.colliders.push({ min, max });
  }
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dist = (a, b) => Math.hypot(...sub(a, b));
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const normalize = (a) => a.map((x) => x / Math.hypot(...a));
