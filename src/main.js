import { Movers } from './movers.js';
import { Player } from './player.js';
import { UI } from './ui.js';
import { View } from './view.js';
import { buildHills, buildVillage } from './village.js';

const canvas = document.getElementById('view');
// Near light speed, coarse meshes show their corners. Phones get by with less.
const quality = matchMedia('(pointer: coarse)').matches ? 1 : 2;
const village = buildVillage(quality);
const movers = new Movers(quality);
const player = new Player(village.colliders, [5, 0, 10.5]);
player.yaw = 0.15;
const view = new View(canvas, village, movers, buildHills(quality));
const ui = new UI((settings) => view.resize(settings.fov));
addEventListener('resize', () => view.resize(ui.settings.fov));

// --- Input: keys move, dragging the scene looks around ------------------------------------

const keys = new Set();
const inControl = (event) => event.target.closest?.('input, summary');

addEventListener('keydown', (event) => {
  // Leave a focused slider its arrow keys, and never swallow browser shortcuts
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (inControl(event) && !/^(Key|Shift)/.test(event.code)) return;
  keys.add(event.code);
  if (event.code === 'Space' || event.code.startsWith('Arrow')) event.preventDefault();
});
addEventListener('keyup', (event) => keys.delete(event.code));
addEventListener('blur', () => keys.clear());
// After using a slider with the mouse, hand Space and the arrows back to the player
addEventListener('pointerup', () => document.activeElement?.blur());
addEventListener('click', (event) => inControl(event) && document.activeElement?.blur());

let drag = null; // {id, x, y} of the pointer that is looking around
canvas.addEventListener('pointerdown', (event) => {
  if (drag) return;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', (event) => {
  if (drag?.id !== event.pointerId) return;
  const scale = 0.004 * ui.settings.sensitivity;
  player.look((event.clientX - drag.x) * scale, (event.clientY - drag.y) * scale);
  drag.x = event.clientX;
  drag.y = event.clientY;
});
canvas.addEventListener('lostpointercapture', (event) => {
  if (drag?.id === event.pointerId) drag = null;
});
canvas.addEventListener('contextmenu', (event) => event.preventDefault());
canvas.addEventListener('wheel', (event) => ui.nudgeC(-Math.sign(event.deltaY) * 0.01), {
  passive: true,
});

function readInput() {
  const pressed = (...codes) => codes.some((code) => keys.has(code));
  return {
    forward: pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown'),
    right: pressed('KeyD', 'ArrowRight') - pressed('KeyA', 'ArrowLeft'),
    sprint: pressed('ShiftLeft', 'ShiftRight'),
    jump: pressed('Space'),
  };
}

// --- Loop --------------------------------------------------------------------------------

const midnight = new Date().setHours(0, 0, 0, 0);
let time = (Date.now() - midnight) / 1000; // what the village clocks show, s since local midnight
let last = performance.now();
view.renderer.setAnimationLoop(() => {
  const now = performance.now();
  const elapsed = (now - last) / 1000;
  const dt = Math.min(elapsed, 0.1); // nothing leaps ahead after a stall, except the clocks
  last = now;
  const { c, effects } = ui.settings;
  const villageDt = player.update(dt, readInput(), c, effects.dilation);
  movers.update(villageDt, c, effects.dilation);
  time += elapsed - dt + villageDt;
  const { adaptation, exposure } = ui.settings;
  view.adapt(elapsed, player, c, effects, adaptation, exposure);
  view.draw(player, time, c, effects);
  ui.updateHud(Math.hypot(...player.velocity(c)), player.gamma(c));
});
