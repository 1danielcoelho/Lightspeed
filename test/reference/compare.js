// Renders every case with the real page (in headless Chrome) and with the reference tracer,
// then measures how far apart they are on screen. Usage: npm run compare [part of a case name]
// QUALITY sets how finely the meshes are split: 2 is what desktops get and the default, 1 is
// for phones. Errors that shrink as it goes up are the mesh's fault, not the physics'. Set CHROME if the browser isn't found. Pictures go to test/reference/out/.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { availableParallelism, tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { deflateSync, crc32 } from 'node:zlib';
import { MATERIALS, buildHills, buildVillage } from '../../src/village.js';
import { ROWS, TO_RGB, shiftedXYZ } from '../../src/spectrum.js';
import { CASES, HEIGHT, WIDTH, pixelDirection, setUp } from './cases.js';
import { Triangles, dopplerFactor, lorentzMatrix, toBodies, trace, viewPath } from './tracer.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const BAND = 15; // rows per piece of work
const QUALITY = Number(process.env.QUALITY ?? 2);

// --- Reference ---------------------------------------------------------------------------

/** Worker: renders bands and compares images as asked, until told to stop. */
function serveJobs() {
  const [village, hills] = [buildVillage(QUALITY), buildHills(QUALITY)];
  const offset = village.positions.length / 3;
  const scenery = new Triangles(
    village.positions.concat(hills.positions),
    village.indices.concat(hills.indices.map((i) => i + offset)),
    village.materials.concat(hills.materials),
  );
  parentPort.on('message', (job) => {
    if (!job) parentPort.close();
    else if (job.page) parentPort.postMessage(screenErrors(job.page, job.reference));
    else parentPort.postMessage(renderBand(CASES[job.name], job.first, scenery));
  });
}

/** Five numbers per pixel: body position, material and motion, Doppler factor. */
function renderBand(options, first, scenery) {
  const { movers, player, eye, c, effects } = setUp(options, QUALITY);
  const bodies = toBodies(movers, c);
  const matrix = lorentzMatrix(player.velocity(c).map((v) => v / c));
  const rows = Math.min(BAND, HEIGHT - first);
  const pixels = new Float32Array(WIDTH * rows * 5);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < WIDTH; column++) {
      const d = pixelDirection(player, column, first + row);
      const hit = trace(eye, viewPath(d, matrix, effects.delay), scenery, bodies);
      const id = hit.material < 0 ? hit.material : hit.material + 100 * (hit.motion + 1);
      const shift = effects.delay ? dopplerFactor(d, matrix, hit, bodies) : NaN;
      pixels.set([...hit.position, id, shift], 5 * (row * WIDTH + column));
    }
  }
  return pixels;
}

// --- Comparison --------------------------------------------------------------------------

/**
 * For each pixel: how far, in pixels, the page's surface point is from where the reference
 * has it. The reference's neighbouring pixels tell how the surface runs across the screen.
 */
function screenErrors(page, reference) {
  const errors = new Float32Array(WIDTH * HEIGHT);
  const at = (image, column, row) => image.subarray(4 * (row * WIDTH + column), 4 * (row * WIDTH + column) + 4);
  const minus = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  for (let row = 1; row < HEIGHT - 1; row++) {
    for (let column = 1; column < WIDTH - 1; column++) {
      const p = at(page, column, row);
      let best = 9; // "not found nearby"
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const [x, y] = [column + dx, row + dy];
          const q = at(reference, x, y);
          if (q[3] !== p[3]) continue;
          const slope = (sx, sy) => {
            for (const sign of [1, -1]) {
              const [nx, ny] = [x + sign * sx, y + sign * sy];
              if (nx < 0 || ny < 0 || nx >= WIDTH || ny >= HEIGHT) continue;
              const n = at(reference, nx, ny);
              if (n[3] === q[3]) return minus(n, q).map((v) => v * sign);
            }
            return null;
          };
          const [u, v] = [slope(1, 0), slope(0, 1)];
          if (!u || !v) {
            best = Math.min(best, Math.hypot(dx, dy) || 0.5); // a sliver: same object, that's all we know
            continue;
          }
          // Least squares: which screen offset explains the difference in position?
          const e = minus(p, q);
          const [uu, uv, vv, ue, ve] = [dot(u, u), dot(u, v), dot(v, v), dot(u, e), dot(v, e)];
          const det = uu * vv - uv * uv;
          if (det < 1e-9 * uu * vv) continue;
          const [ox, oy] = [(ue * vv - ve * uv) / det, (ve * uu - ue * uv) / det];
          const off = Math.hypot(...minus(e, [0, 1, 2].map((k) => u[k] * ox + v[k] * oy)));
          if (off > 2 * Math.sqrt(uu + vv)) continue; // a different surface of the same object
          best = Math.min(best, Math.hypot(dx + ox, dy + oy));
        }
      }
      errors[row * WIDTH + column] = best;
    }
  }
  return errors;
}

// --- Page --------------------------------------------------------------------------------

async function startServer() {
  const root = resolve(here, '../..');
  const types = { '.html': 'text/html', '.js': 'text/javascript' };
  const server = createServer((request, response) => {
    const file = resolve(join(root, decodeURIComponent(new URL(request.url, 'http://x').pathname)));
    if (!file.startsWith(root + sep) || !existsSync(file)) return response.writeHead(404).end();
    response.writeHead(200, { 'content-type': types[extname(file)] ?? 'text/plain' });
    response.end(readFileSync(file));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return server;
}

async function openPage(url) {
  const chrome = [
    process.env.CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].find((path) => path && existsSync(path));
  if (!chrome) throw new Error('Chrome not found, set CHROME to its path');
  const profile = mkdtempSync(join(tmpdir(), 'lightspeed-'));
  const child = spawn(chrome, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', url,
  ]);
  const port = await new Promise((done, fail) => {
    let log = '';
    child.stderr.on('data', (data) => {
      log += data;
      const match = log.match(/ws:\/\/127\.0\.0\.1:(\d+)/);
      if (match) done(match[1]);
    });
    child.on('exit', () => fail(new Error(`Chrome quit early: ${log}`)));
  });
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const socket = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((done) => (socket.onopen = done));
  const waiting = new Map();
  let nextId = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    waiting.get(message.id)?.(message.result);
  };
  const evaluate = async (expression) => {
    const id = ++nextId;
    const result = await new Promise((done) => {
      waiting.set(id, done);
      socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
    });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception.description);
    return result.result.value;
  };
  for (let i = 0; (await evaluate('typeof window.capture')) !== 'function'; i++) {
    if (i > 200) throw new Error('The page did not load');
    await new Promise((done) => setTimeout(done, 50));
  }
  const close = async () => {
    const gone = new Promise((done) => child.on('exit', done));
    child.kill();
    await gone;
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  };
  return { evaluate, close };
}

// --- Pictures ----------------------------------------------------------------------------

const PALETTE = MATERIALS.map((_, i) => {
  const xyz = shiftedXYZ(ROWS[3 * i], 1, 10);
  return TO_RGB.map((row) => Math.sqrt(Math.max(0, row[0] * xyz[0] + row[1] * xyz[1] + row[2] * xyz[2])));
});

/** False colours: one per material, with a 1 m grid so that shapes are easy to follow. */
function colour([x, y, z, id]) {
  if (id === -1) return [150, 185, 225];
  const rgb = id === -2 ? [0.3, 0.33, 0.3] : PALETTE[Math.round(id) % 100];
  const odd = (Math.floor(x + 1e-3) + Math.floor(y + 1e-3) + Math.floor(z + 1e-3)) & 1;
  return rgb.map((v) => 255 * Math.min(1, v) * (odd ? 0.8 : 1));
}

/** Page, reference and difference side by side. */
function writePicture(file, page, reference, errors) {
  const stride = 3 * WIDTH * 3 + 1;
  const raw = Buffer.alloc(stride * HEIGHT);
  for (let row = 0; row < HEIGHT; row++) {
    for (let column = 0; column < WIDTH; column++) {
      const i = row * WIDTH + column;
      const error = Math.min(1, errors[i] / 2);
      const panels = [
        colour(page.subarray(4 * i, 4 * i + 4)),
        colour(reference.subarray(4 * i, 4 * i + 4)),
        [255 * error, 255 * Math.max(0, error - 0.5), 0],
      ];
      panels.forEach((rgb, k) => raw.set(rgb, (HEIGHT - 1 - row) * stride + 1 + 3 * (k * WIDTH + column)));
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [length, crc] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(3 * WIDTH, 0);
  header.writeUInt32BE(HEIGHT, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const chunks = [chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))];
  writeFileSync(file, Buffer.concat([signature, ...chunks]));
}

// --- Workers ------------------------------------------------------------------------------

function startPool(size) {
  const queue = [];
  const workers = Array.from({ length: size }, () => new Worker(new URL(import.meta.url)));
  const idle = [...workers];
  const next = () => {
    while (idle.length && queue.length) {
      const [worker, { job, done }] = [idle.pop(), queue.shift()];
      worker.once('message', (result) => {
        idle.push(worker);
        done(result);
        next();
      });
      worker.postMessage(job);
    }
  };
  return {
    run: (job) => new Promise((done) => (queue.push({ job, done }), next())),
    close: () => workers.forEach((worker) => worker.postMessage(null)),
  };
}

// --- Main --------------------------------------------------------------------------------

async function main() {
  const names = Object.keys(CASES).filter((name) => name.includes(process.argv[2] ?? ''));
  const pool = startPool(Math.max(1, Math.floor(availableParallelism() / 2))); // leave the machine usable
  const references = {};
  const shifts = {};
  const tracing = names.flatMap((name) => {
    references[name] = new Float32Array(WIDTH * HEIGHT * 4);
    shifts[name] = new Float32Array(WIDTH * HEIGHT);
    const firstRows = Array.from({ length: Math.ceil(HEIGHT / BAND) }, (_, i) => i * BAND);
    return firstRows.map(async (first) => {
      const band = await pool.run({ name, first });
      for (let i = 0; i < band.length / 5; i++) {
        references[name].set(band.subarray(5 * i, 5 * i + 4), 4 * (first * WIDTH + i));
        shifts[name][first * WIDTH + i] = band[5 * i + 4];
      }
    });
  });

  const server = await startServer();
  const pages = {};
  const pageShifts = {};
  let page;
  try {
    page = await openPage(`http://127.0.0.1:${server.address().port}/test/reference/page.html?quality=${QUALITY}`);
    for (const name of names) {
      const bytes = Buffer.from(await page.evaluate(`capture(${JSON.stringify(name)})`), 'base64');
      const both = new Float32Array(new Uint8Array(bytes).buffer);
      pages[name] = both.slice(0, WIDTH * HEIGHT * 4);
      pageShifts[name] = both.slice(WIDTH * HEIGHT * 4);
    }
  } finally {
    await page?.close();
    server.close();
  }
  await Promise.all(tracing);
  const compared = await Promise.all(
    names.map((name) => pool.run({ page: pages[name], reference: references[name] })),
  );
  pool.close();

  const out = join(here, 'out');
  mkdirSync(out, { recursive: true });
  console.log(`${'case'.padEnd(32)} median px   p99 px   off by >1 px   p99 Doppler error`);
  let failed = false;
  for (const [i, name] of names.entries()) {
    const errors = compared[i];
    writePicture(join(out, `${name.replace(/[^\w.]+/g, '-')}.png`), pages[name], references[name], errors);
    const sorted = errors.toSorted();
    const quantile = (q) => sorted[Math.floor(q * (sorted.length - 1))].toFixed(3).padStart(8);
    const bad = errors.reduce((n, e) => n + (e > 1), 0) / errors.length;
    // Doppler factors, wherever both see the same thing
    const relative = [];
    errors.forEach((e, k) => {
      if (e < 0.5) relative.push(Math.abs(pageShifts[name][4 * k] / shifts[name][k] - 1));
    });
    relative.sort((a, b) => a - b);
    const doppler = relative[Math.floor(0.99 * relative.length)];
    failed ||= bad > 0.02 || doppler > 0.01;
    console.log(`${name.padEnd(32)} ${quantile(0.5)} ${quantile(0.99)} ${(100 * bad).toFixed(2).padStart(10)} %` +
      `${Number.isNaN(doppler) ? '' : `${(100 * doppler).toFixed(3).padStart(14)} %`}`);
  }
  if (failed) {
    console.error('\nMore than 2 % of some image is off by over a pixel, or its Doppler factors by over 1 %.');
    process.exitCode = 1;
  }
}

if (isMainThread) await main();
else serveJobs();
