// Everything three.js: turns the scene modules into meshes and draws them.

import * as THREE from 'three';
import { formatFraction, formatSpeed } from './format.js';
import { BOUNCE, TRAM_RANGE } from './movers.js';
import {
  SUN_DIRECTION, backgroundFragment, backgroundVertex, bakeFragment, bakeVertex, worldFragment,
  worldVertex,
} from './shader.js';
import { buildLookup } from './spectrum.js';
import { Exposure } from './exposure.js';

const SHADOW_MAP_SIZE = 4096;
const SHADOW_MAP_RADIUS = 64; // m, covers the village and the tram sheds

export class View {
  /** `check` draws raw positions instead of colours, to compare with the reference renderer. */
  constructor(canvas, village, movers, hills, check = false) {
    this.check = check;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.05, 1000);
    this.camera.rotation.order = 'YXZ';
    this.movers = movers;

    const { motions } = movers;
    this.uniforms = {
      uSpectra: { value: null },
      uDoppler: { value: true },
      uBeaming: { value: true },
      uExposure: { value: 1 },
      uAdaptation: { value: 0 },
      uUsual: { value: 1 },
      uCorrection: { value: 1 },
      uCheck: { value: 1 },
      uBeta: { value: new THREE.Vector3() },
      uGamma: { value: 1 },
      uDelay: { value: true },
      uContraction: { value: true },
      uClock: { value: new THREE.Vector2() },
      uPivot: { value: motions.map((m) => new THREE.Vector4(...m.pivot, m.kind)) },
      uPhase: { value: motions.map(() => new THREE.Vector4()) },
      uMotionClock: { value: motions.map(() => new THREE.Vector2()) },
      uSign: { value: createSign() },
      uShadowMap: { value: null },
      uShadowMatrix: { value: new THREE.Matrix4() },
    };

    const lookup = buildLookup();
    this.exposure = new Exposure(lookup);
    this.uniforms.uSpectra.value = new THREE.DataTexture(
      lookup.data, lookup.width, lookup.height, THREE.RGBAFormat, THREE.FloatType,
    );
    this.uniforms.uSpectra.value.needsUpdate = true;
    this.uniforms.uUsual.value = this.exposure.usual;

    const villageGeometry = toGeometry(village);
    const moversGeometry = toGeometry(movers.mesh);
    this.bakeShadows(villageGeometry);
    this.add(villageGeometry);
    this.add(toGeometry(hills));
    this.add(moversGeometry, { MOVING: 1 });
    if (!check) this.add(moversGeometry, { MOVING: 1, SHADOW: 1 });
    this.addBackground();
  }

  add(geometry, defines = {}) {
    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: worldVertex(this.movers.motions.length),
      fragmentShader: worldFragment,
      side: THREE.DoubleSide,
      uniforms: this.uniforms,
      defines: this.check ? { ...defines, CHECK: 1 } : defines,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false; // three.js would test the undistorted positions
    this.scene.add(mesh);
    return mesh;
  }

  addBackground() {
    // One triangle that covers the screen
    const geometry = new THREE.BufferGeometry();
    const corners = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
    geometry.setAttribute('position', new THREE.BufferAttribute(corners, 3));
    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: backgroundVertex,
      fragmentShader: backgroundFragment,
      uniforms: this.uniforms,
      defines: this.check ? { CHECK: 1 } : {},
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
    });
    const background = new THREE.Mesh(geometry, material);
    background.frustumCulled = false;
    background.renderOrder = 1; // last, so hidden pixels are never shaded
    this.scene.add(background);
  }

  /**
   * Render the village's depth as seen from the sun, once. Surfaces look their shadow up by
   * where they are in the village, so the shadows will stay right under any distortion.
   */
  bakeShadows(geometry) {
    const size = Math.min(SHADOW_MAP_SIZE, this.renderer.capabilities.maxTextureSize);
    const target = new THREE.WebGLRenderTarget(size, size);
    target.depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
    target.depthTexture.compareFunction = THREE.LessEqualCompare;
    target.depthTexture.minFilter = target.depthTexture.magFilter = THREE.LinearFilter;

    const r = SHADOW_MAP_RADIUS;
    const sun = new THREE.OrthographicCamera(-r, r, r, -r, 0, 2 * r);
    sun.position.set(...SUN_DIRECTION).normalize().multiplyScalar(r);
    sun.lookAt(0, 0, 0);
    sun.updateMatrixWorld();

    const scene = new THREE.Scene();
    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: bakeVertex,
      fragmentShader: bakeFragment,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    this.renderer.setRenderTarget(target);
    this.renderer.render(scene, sun);
    this.renderer.setRenderTarget(null);
    material.dispose();

    this.uniforms.uShadowMap.value = target.depthTexture;
    this.uniforms.uShadowMatrix.value
      .makeTranslation(0.5, 0.5, 0.5)
      .multiply(new THREE.Matrix4().makeScale(0.5, 0.5, 0.5))
      .multiply(sun.projectionMatrix)
      .multiply(sun.matrixWorldInverse);
  }

  /**
   * `fov` is the angle along the longer side of the screen, so that phones held upright get
   * neither an extreme vertical angle nor a narrow slit.
   */
  resize(fov) {
    const { renderer, camera } = this;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    const half = Math.tan((fov * Math.PI) / 360);
    camera.fov = (Math.atan(half / Math.max(1, camera.aspect)) * 360) / Math.PI;
    camera.updateProjectionMatrix();
  }

  /** `time` is what the village clocks show, in s. `effects` holds the on/off switches. */
  draw(player, time, c, effects) {
    const { contraction, delay } = effects;
    this.camera.position.set(...player.eye);
    this.camera.rotation.set(player.pitch, player.yaw, 0);

    const { uniforms } = this;
    uniforms.uBeta.value.set(...player.velocity(c)).divideScalar(c);
    uniforms.uGamma.value = player.gamma(c);
    uniforms.uContraction.value = contraction;
    uniforms.uDelay.value = delay;
    uniforms.uDoppler.value = effects.doppler;
    uniforms.uBeaming.value = effects.beaming;

    // Clocks wrap after 12 hours. Small numbers keep the second hand precise.
    const reading = (t) => ((t % 43200) + 43200) % 43200;
    uniforms.uClock.value.set(reading(time), 1 / c);
    this.movers.motions.forEach((m, i) => {
      // Light delay shows past trips of a tram; without it, the camera's "now" may be ahead
      const trip = Math.sign(m.speed) * (m.lap - (delay ? 0 : 1)) * 2 * TRAM_RANGE;
      const phase = m.phase + (m.lap === null ? 0 : trip);
      const beta = m.rate / c;
      uniforms.uPhase.value[i].set(phase, m.kind === BOUNCE ? m.height : m.strides, beta, Math.sqrt(Math.max(0, 1 - beta * beta)));
      uniforms.uMotionClock.value[i].set(reading(time - m.lag), m.clockRate / c);
    });
    const tram = Math.abs(this.movers.motions[0].rate);
    this.writeSign(`${formatSpeed(tram)}  ${formatFraction(tram / c)}`);
    this.renderer.render(this.scene, this.camera);
  }

  /** Adapt to the brightness of the view. `stops` is the user's correction. */
  adapt(dt, player, c, effects, automatic, stops) {
    const beta = player.velocity(c).map((v) => v / c);
    const directions = [];
    for (let x = -0.9; x < 1; x += 0.225) {
      for (let y = -0.9; y < 1; y += 0.3) {
        const d = new THREE.Vector3(x, y, 0.5).unproject(this.camera).sub(this.camera.position);
        directions.push(d.normalize().toArray());
      }
    }
    const value = this.exposure.update(dt, directions, beta, player.gamma(c), effects);
    this.uniforms.uExposure.value = automatic ? value : 1;
    this.uniforms.uAdaptation.value = automatic ? 0.45 : 0;
    this.uniforms.uCorrection.value = 2 ** stops;
  }

  /** The display on the side of the trams. */
  writeSign(text) {
    if (text === this.signText) return;
    this.signText = text;
    const texture = this.uniforms.uSign.value;
    const context = texture.image.getContext('2d');
    const { width, height } = texture.image;
    context.fillStyle = '#000';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#fff';
    context.font = '600 80px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, width / 2, height / 2, width - 24);
    texture.needsUpdate = true;
  }
}

function createSign() {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 128;
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

function toGeometry(builder) {
  const geometry = new THREE.BufferGeometry();
  const add = (name, array, size) =>
    geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(array), size));
  add('position', builder.positions, 3);
  add('normal', builder.normals, 3);
  add('uv', builder.uvs, 2);
  add('material', builder.materials, 1);
  add('motion', builder.motions, 1);
  add('swing', builder.swings, 2);
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(builder.indices), 1));
  return geometry;
}
