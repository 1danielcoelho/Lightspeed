// Which shape does a solid take when it turns so fast that length contraction matters?
//
// Every small piece wants its normal lengths in the frame it is momentarily at rest in. In a
// turning solid the pieces can't all have that, because the rim should shrink and the radius
// shouldn't. An infinitely rigid material settles for the least strain it can have: all other
// forces are nothing compared to its own. That is what this finds.
//
// Coordinates are a (outwards), b (along the motion) and h (along the axis). The shape is a sum
// of smooth basis functions, and strain is measured at sample points spread over the solid.
// With y the place of the piece in the turning frame and F = dy/dx, the distances the piece
// itself measures are those of A = S F, where S stretches by gamma along the motion. The strain
// is the distance between A and the nearest rotation, squared. Rigid turning at a steady rate
// makes all of this independent of time.

function dot(a, b) {
  let [s, t, u] = [0, 0, 0];
  for (let k = 0; k < a.length; k += 3) {
    s += a[k] * b[k];
    t += a[k + 1] * b[k + 1];
    u += a[k + 2] * b[k + 2];
  }
  return s + t + u;
}

/** The rotation nearest to A. */
function nearestRotation(A) {
  let R = Float64Array.from(A);
  for (let n = 0; n < 60; n++) {
    const [a, b, c, d, e, f, g, h, i] = R;
    const cof = [e * i - f * h, f * g - d * i, d * h - e * g, c * h - b * i, a * i - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d];
    const det = a * cof[0] + b * cof[1] + c * cof[2];
    let change = 0;
    const next = R.map((v, k) => (v + cof[k] / det) / 2);
    for (let k = 0; k < 9; k++) change = Math.max(change, Math.abs(next[k] - R[k]));
    R = next;
    if (change < 1e-15) break;
  }
  return R;
}

/** Solves M x = r for a symmetric positive definite M, in place. */
function solve(M, r, n) {
  for (let j = 0; j < n; j++) {
    for (let k = 0; k < j; k++) {
      const f = M[j * n + k];
      for (let i = j; i < n; i++) M[i * n + j] -= M[i * n + k] * f;
    }
    const root = Math.sqrt(M[j * n + j]);
    for (let i = j; i < n; i++) M[i * n + j] /= root;
  }
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < i; k++) r[i] -= M[i * n + k] * r[k];
    r[i] /= M[i * n + i];
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let k = i + 1; k < n; k++) r[i] -= M[k * n + i] * r[k];
    r[i] /= M[i * n + i];
  }
  return r;
}

const TINY = 1e-12;

/**
 * `samples` are {x: [a, b, h], volume}. `basis` are functions x => {y: 3 numbers, F: 9 numbers,
 * row by row}. `coefs` is the start and gets improved; those with fixed[i] stay as they are.
 * `rest` are the coefficients of the shape at rest.
 * `w` is the turning rate divided by c, in 1/m. Returns {coefs, strain}, strain being the root
 * mean square over the volume.
 */
export function relax(samples, basis, coefs, w, rest, fixed = []) {
  const n = basis.length;
  const total = samples.reduce((sum, s) => sum + s.volume, 0);
  const free = basis.map((_, i) => i).filter((i) => !fixed[i]);
  const m = free.length;
  // Values and slopes of all basis functions, 12 numbers for each at each sample
  const table = new Float64Array(12 * n * samples.length);
  samples.forEach(({ x }, q) => basis.forEach((f, i) => {
    const { y, F } = f(x);
    table.set(y, 12 * (n * q + i));
    table.set(F, 12 * (n * q + i) + 3);
  }));

  const evaluate = (x, wanted) => {
    let energy = 0;
    const r = new Float64Array(m);
    // A thin solid barely determines some of the terms. This keeps those at rest.
    free.forEach((i, j) => {
      energy += TINY * (x[i] - rest[i]) ** 2;
      r[j] = -TINY * (x[i] - rest[i]);
    });
    // How A changes with each coefficient, and how much of that the rotation follows, by sample
    const change = wanted && Array.from({ length: m }, () => new Float64Array(9 * samples.length));
    const follow = wanted && Array.from({ length: m }, () => new Float64Array(3 * samples.length));
    // Products of these two are what the bending of S itself, d²S, adds
    const moves = wanted && Array.from({ length: m }, () => new Float64Array(3 * samples.length));
    const pulls = wanted && Array.from({ length: m }, () => new Float64Array(3 * samples.length));
    const D = new Float64Array(9);
    const here = new Float64Array(12); // y and F
    for (let q = 0; q < samples.length; q++) {
      here.fill(0);
      for (let i = 0; i < n; i++) {
        if (x[i] === 0) continue;
        const at = 12 * (n * q + i);
        for (let k = 0; k < 12; k++) here[k] += x[i] * table[at + k];
      }
      const F = here.subarray(3);
      // S = 1 + g t t^T, with t the direction of motion times the radius
      const s2 = 1 - w * w * (here[0] ** 2 + here[1] ** 2);
      if (s2 <= 0) return { energy: Infinity };
      const s = Math.sqrt(s2);
      const g = (w * w) / (s + s2);
      const slope = (w ** 4 * (1 + 2 * s)) / (2 * s * (s + s2) ** 2); // dg / d(radius²)
      const [t0, t1] = [-here[1], here[0]];
      const [S00, S01, S11] = [1 + g * t0 * t0, g * t0 * t1, 1 + g * t1 * t1];
      const A = new Float64Array(9);
      for (let k = 0; k < 3; k++) {
        A[k] = S00 * F[k] + S01 * F[3 + k];
        A[3 + k] = S01 * F[k] + S11 * F[3 + k];
        A[6 + k] = F[6 + k];
      }
      const R = nearestRotation(A);
      const weight = Math.sqrt(samples[q].volume / total);
      const off = A.map((v, k) => v - R[k]);
      for (let k = 0; k < 9; k++) energy += (weight * off[k]) ** 2;
      if (!wanted) continue;
      // The nearest rotation follows any change of A, and what it follows costs nothing. With
      // U = Rt A, that is a change by v, seen as an axis, costs v (trace(U) - U)^-1 v less.
      // Here is L in L Lt = trace(U) - U, so that this is |L^-1 v|².
      const U = (a, b) => R[a] * A[b] + R[3 + a] * A[3 + b] + R[6 + a] * A[6 + b];
      const [u00, u11, u22] = [U(0, 0), U(1, 1), U(2, 2)];
      const L00 = Math.sqrt(u11 + u22);
      const L10 = -U(1, 0) / L00;
      const L20 = -U(2, 0) / L00;
      const L11 = Math.sqrt(u00 + u22 - L10 * L10);
      const L21 = (-U(2, 1) - L20 * L10) / L11;
      const L22 = Math.sqrt(u00 + u11 - L20 * L20 - L21 * L21);
      // The part of the energy that comes from d²S is gauge = g (y C y), with C from W = off Ft
      const W = (a, b) => off[3 * a] * F[3 * b] + off[3 * a + 1] * F[3 * b + 1] + off[3 * a + 2] * F[3 * b + 2];
      const [c00, c01, c11] = [W(1, 1), -(W(0, 1) + W(1, 0)) / 2, W(0, 0)];
      const [e0, e1] = [here[0], here[1]];
      const [Cy0, Cy1] = [c00 * e0 + c01 * e1, c01 * e0 + c11 * e1];
      const yCy = e0 * Cy0 + e1 * Cy1;
      const slope2 = (w ** 6 * (3 + 9 * s + 8 * s2)) / (4 * s ** 5 * (1 + s) ** 3); // d²g / d(radius²)²
      const Q00 = 2 * g * c00 + 8 * slope * e0 * Cy0 + yCy * (2 * slope + 4 * slope2 * e0 * e0);
      const Q01 = 2 * g * c01 + 4 * slope * (e0 * Cy1 + e1 * Cy0) + yCy * 4 * slope2 * e0 * e1;
      const Q11 = 2 * g * c11 + 8 * slope * e1 * Cy1 + yCy * (2 * slope + 4 * slope2 * e1 * e1);
      for (let j = 0; j < m; j++) {
        const at = 12 * (n * q + free[j]);
        const [y0, y1] = [table[at], table[at + 1]];
        const dg = slope * 2 * (here[0] * y0 + here[1] * y1);
        const d00 = dg * t0 * t0 - 2 * g * y1 * t0;
        const d01 = dg * t0 * t1 + g * (y0 * t0 - y1 * t1);
        const d11 = dg * t1 * t1 + 2 * g * y0 * t1;
        for (let k = 0; k < 3; k++) {
          const [f0, f1] = [table[at + 3 + k], table[at + 6 + k]];
          D[k] = S00 * f0 + S01 * f1 + d00 * F[k] + d01 * F[3 + k];
          D[3 + k] = S01 * f0 + S11 * f1 + d01 * F[k] + d11 * F[3 + k];
          D[6 + k] = table[at + 9 + k];
        }
        const row = change[j];
        for (let k = 0; k < 9; k++) {
          row[9 * q + k] = weight * D[k];
          r[j] -= weight * weight * D[k] * off[k];
        }
        // off * dF, against the slopes of S in both directions
        const w00 = off[0] * table[at + 3] + off[1] * table[at + 4] + off[2] * table[at + 5];
        const w01 = off[0] * table[at + 6] + off[1] * table[at + 7] + off[2] * table[at + 8]
          + off[3] * table[at + 3] + off[4] * table[at + 4] + off[5] * table[at + 5];
        const w11 = off[3] * table[at + 6] + off[4] * table[at + 7] + off[5] * table[at + 8];
        const stretch = 2 * slope * (e1 * e1 * w00 - e0 * e1 * w01 + e0 * e0 * w11);
        const p0 = e0 * stretch + g * (2 * e0 * w11 - e1 * w01);
        const p1 = e1 * stretch + g * (2 * e1 * w00 - e0 * w01);
        moves[j].set([weight * y0, weight * y1], 3 * q);
        pulls[j].set([weight * (p0 + (Q00 * y0 + Q01 * y1) / 2), weight * (p1 + (Q01 * y0 + Q11 * y1) / 2)], 3 * q);
        const z0 = (R[2] * D[1] + R[5] * D[4] + R[8] * D[7] - R[1] * D[2] - R[4] * D[5] - R[7] * D[8]) / L00;
        const z1 = (R[0] * D[2] + R[3] * D[5] + R[6] * D[8] - R[2] * D[0] - R[5] * D[3] - R[8] * D[6] - L10 * z0) / L11;
        const z2 = (R[1] * D[0] + R[4] * D[3] + R[7] * D[6] - R[0] * D[1] - R[3] * D[4] - R[6] * D[7] - L20 * z0 - L21 * z1) / L22;
        follow[j].set([weight * z0, weight * z1, weight * z2], 3 * q);
      }
    }
    if (!wanted) return { energy };
    const M = new Float64Array(m * m);
    const safe = new Float64Array(m * m); // same, but with the rotations held
    for (let i = 0; i < m; i++) {
      for (let j = 0; j <= i; j++) {
        safe[i * m + j] = dot(change[i], change[j]);
        M[i * m + j] = safe[i * m + j] - dot(follow[i], follow[j]) + dot(moves[i], pulls[j]) + dot(pulls[i], moves[j]);
      }
      safe[i * m + i] += TINY;
      M[i * m + i] += TINY;
    }
    return { energy, M, safe, r };
  };

  let x = Float64Array.from(coefs);
  let now = evaluate(x, true);
  let caution = 0;
  let steps = 0;
  for (; steps < 200; steps++) {
    const { energy, M, safe, r } = now;
    // Newton's method, mixed with a slower but safe one wherever that isn't going downhill
    let next = null;
    for (; caution < 1e4 && !next; caution = Math.max(10 * caution, 1e-9)) {
      const mixed = M.map((v, k) => v + caution * safe[k]);
      const d = solve(mixed, Float64Array.from(r), m);
      if (!d.every(Number.isFinite)) continue;
      const tried = Float64Array.from(x);
      free.forEach((i, j) => (tried[i] += d[j]));
      if (evaluate(tried, false).energy < energy) next = tried;
    }
    if (!next) break; // as low as rounding allows
    x = next;
    now = evaluate(x, true);
    if (energy - now.energy < 1e-13 * energy) break;
    caution = caution < 1e-8 ? 0 : caution / 100;
  }
  return { coefs: x, strain: Math.sqrt(now.energy), steps };
}

// --- Basis functions ----------------------------------------------------------------------

/** Exponents of a, b and h, in the order the shader goes through them. */
export function powers(degree) {
  const list = [];
  for (let d = 0; d <= degree; d++) for (let i = d; i >= 0; i--) for (let j = d - i; j >= 0; j--) list.push([i, j, d - i - j]);
  return list;
}

const power = (x, n) => (n < 0 ? 0 : x ** n);

/** Any smooth shape: three polynomials in a, b and h. */
export function polynomials(degree, scale) {
  return powers(degree).flatMap(([i, j, k]) => [0, 1, 2].map((axis) => (x) => {
    const [a, b, h] = x.map((v) => v / scale);
    const y = [0, 0, 0];
    const F = new Float64Array(9);
    y[axis] = a ** i * b ** j * h ** k;
    F[3 * axis] = (i * power(a, i - 1) * b ** j * h ** k) / scale;
    F[3 * axis + 1] = (j * a ** i * power(b, j - 1) * h ** k) / scale;
    F[3 * axis + 2] = (k * a ** i * b ** j * power(h, k - 1)) / scale;
    return { y, F };
  }));
}

/** Shapes that stay round: the radius times one polynomial, and the height is another. */
export function roundPolynomials(degreeR, degreeH, scale) {
  const list = [];
  for (let i = 0; i <= degreeR; i++) {
    for (let k = 0; k <= degreeH; k++) {
      const parts = ([a, b, h]) => {
        const [u, v] = [(a * a + b * b) / scale ** 2, h / scale];
        const value = u ** i * v ** k;
        const du = (i * power(u, i - 1) * v ** k * 2) / scale ** 2;
        return { value, slope: [du * a, du * b, (k * u ** i * power(v, k - 1)) / scale] };
      };
      list.push((x) => {
        const { value, slope } = parts(x);
        const F = new Float64Array(9);
        for (let p = 0; p < 2; p++) for (let q = 0; q < 3; q++) F[3 * p + q] = x[p] * slope[q] + (p === q ? value : 0);
        return { y: [x[0] * value, x[1] * value, 0], F };
      });
      list.push((x) => {
        const { value, slope } = parts(x);
        return { y: [0, 0, value], F: Float64Array.from([0, 0, 0, 0, 0, 0, ...slope]) };
      });
    }
  }
  return list;
}

// --- Sample points -------------------------------------------------------------------------

/** Gauss-Legendre points and weights on [from, to]. */
export function gauss(n, from, to) {
  return Array.from({ length: n }, (_, i) => {
    let x = Math.cos((Math.PI * (i + 0.75)) / (n + 0.5));
    let slope = 0;
    for (let k = 0; k < 50; k++) {
      let [p, q] = [1, 0];
      for (let j = 1; j <= n; j++) [p, q] = [((2 * j - 1) * x * p - (j - 1) * q) / j, p];
      slope = (n * (x * p - q)) / (x * x - 1);
      x -= p / slope;
    }
    return [(from + to) / 2 + ((to - from) / 2) * x, (to - from) / ((1 - x * x) * slope * slope)];
  });
}

/** Points in a box, optionally moved elsewhere by a rigid `move`. */
export function boxSamples(min, max, n, move = (x) => x) {
  const [A, B, H] = [0, 1, 2].map((k) => gauss(n[k], min[k], max[k]));
  return A.flatMap(([a, wa]) => B.flatMap(([b, wb]) => H.map(([h, wh]) => ({ x: move([a, b, h]), volume: wa * wb * wh }))));
}

/**
 * Only those polynomial shapes that keep all symmetries of the solid. `generators` are the
 * symmetries as functions on points. Much smaller than all polynomials, with the same result.
 * Returns {basis, matrix}: basis function j is the sum of matrix[i][j] * polynomials()[i].
 */
export function symmetric(degree, scale, generators) {
  const list = powers(degree);
  const n = list.length;
  // How a symmetry g acts on polynomials: p(g x) has coefficients G p. Fit it from point values.
  const points = Array.from({ length: 3 * n }, (_, i) => [Math.SQRT2, Math.sqrt(3), Math.sqrt(5)].map((k) => 2 * ((k * (i + 1)) % 1) - 1));
  const values = (x) => list.map(([i, j, k]) => x[0] ** i * x[1] ** j * x[2] ** k);
  const V = points.map(values);
  const normal = new Float64Array(n * n);
  for (const row of V) for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) normal[i * n + j] += row[i] * row[j];
  const actions = generators.map((g) => {
    const W = points.map((x) => values(g(x)));
    const G = [];
    for (let q = 0; q < n; q++) {
      const r = new Float64Array(n);
      for (let p = 0; p < W.length; p++) for (let i = 0; i < n; i++) r[i] += V[p][i] * W[p][q];
      G.push(solve(Float64Array.from(normal), r, n)); // G[q][i]: monomial q after g, in monomials i
    }
    const turn = [0, 1, 2].map((k) => g([0, 1, 2].map((m) => +(m === k)))); // images of the axes
    return { G, turn };
  });
  // A field f is symmetric if g(f(x)) = f(g(x)) for each generator. Averaging both sides over and
  // over leaves only the symmetric part of whatever we start from.
  const average = (f) => {
    for (let round = 0; round < 400; round++) {
      let change = 0;
      for (const { G, turn } of actions) {
        const moved = new Float64Array(3 * n); // inverse of g applied to f(g x); turn is orthogonal
        for (let q = 0; q < n; q++) {
          for (let k = 0; k < 3; k++) {
            const value = turn[k][0] * f[3 * q] + turn[k][1] * f[3 * q + 1] + turn[k][2] * f[3 * q + 2];
            if (value) for (let i = 0; i < n; i++) moved[3 * i + k] += G[q][i] * value;
          }
        }
        for (let i = 0; i < 3 * n; i++) {
          change = Math.max(change, Math.abs(moved[i] - f[i]));
          f[i] = (f[i] + moved[i]) / 2;
        }
      }
      if (change < 1e-14) break;
    }
    return f;
  };
  const columns = [];
  for (let i = 0; i < 3 * n; i++) {
    const f = average(Float64Array.from({ length: 3 * n }, (_, k) => +(k === i)));
    for (let twice = 0; twice < 2; twice++) {
      for (const c of columns) {
        const dot = c.reduce((sum, v, k) => sum + v * f[k], 0);
        for (let k = 0; k < f.length; k++) f[k] -= dot * c[k];
      }
    }
    const size = Math.hypot(...f);
    if (size > 1e-6) columns.push(f.map((v) => (Math.abs(v) < 1e-14 ? 0 : v / size)));
  }
  const raw = polynomials(degree, scale);
  const basis = columns.map((c) => {
    const used = [...c.keys()].filter((i) => c[i] !== 0);
    return (x) => {
      const y = [0, 0, 0];
      const F = new Float64Array(9);
      for (const i of used) {
        const part = raw[i](x);
        for (let k = 0; k < 3; k++) y[k] += c[i] * part.y[k];
        for (let k = 0; k < 9; k++) F[k] += c[i] * part.F[k];
      }
      return { y, F };
    };
  });
  const still = new Float64Array(3 * n); // y = x
  list.forEach((p, i) => p.forEach((e, k) => { if (e === 1 && p[0] + p[1] + p[2] === 1) still[3 * i + k] = scale; }));
  basis.start = Float64Array.from(columns, (c) => c.reduce((sum, v, k) => sum + v * still[k], 0));
  return { basis, expand: (coefs) => still.map((_, k) => columns.reduce((sum, c, j) => sum + c[k] * coefs[j], 0)) };
}
