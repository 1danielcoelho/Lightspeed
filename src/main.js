import { Ambience } from './ambience.js';
import { Footsteps, Sound } from './audio.js';
import { Input } from './input.js';
import { Movers } from './movers.js';
import { Player } from './player.js';
import { UI } from './ui.js';
import { View } from './view.js';
import { buildHills, buildVillage } from './village.js';

const canvas = document.getElementById('view');
// Near light speed, coarse meshes show their corners. Phones get by with less.
const phone = matchMedia('(pointer: coarse)').matches;
const quality = phone ? 1 : 2;
const village = buildVillage(quality);
const movers = new Movers(quality);
const player = new Player(village.colliders, [5, 0, 10.5]);
player.yaw = 0.15;
const view = new View(canvas, village, movers, buildHills(quality), { shadowMapSize: phone ? 2048 : 4096 });
const ui = new UI((settings) => view.resize(settings.fov));
addEventListener('resize', () => view.resize(ui.settings.fov));

const input = new Input(
  canvas,
  (dx, dy) => player.look(0.004 * ui.settings.sensitivity * dx, 0.004 * ui.settings.sensitivity * dy),
  (steps) => ui.nudgeC(0.01 * steps),
);
const footsteps = new Footsteps();
const ambience = new Ambience(movers);
const sound = new Sound();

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
  const villageDt = player.update(dt, input.read(), c, effects.dilation);
  const heard = footsteps.update(dt, player);
  movers.update(villageDt, c, effects.dilation);
  sound.enabled = ui.settings.sound;
  if (heard) sound.play(heard);
  sound.update(ambience.update(dt, player, c, effects), Math.hypot(...player.w));
  time += elapsed - dt + villageDt;
  view.keepPace(elapsed);
  view.draw(player, time, c, effects, ui.settings.exposure);
  ui.updateHud(Math.hypot(...player.velocity(c)), player.gamma(c));
});
