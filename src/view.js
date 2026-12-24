// Everything three.js: turns the scene modules into meshes and draws them.

import * as THREE from 'three';
import { EYE_HEIGHT } from './player.js';
import {
  SUN_DIRECTION, bakeFragment, bakeVertex, skyFragment, skyVertex, worldFragment, worldVertex,
} from './shader.js';
import { MATERIALS, buildGround, buildHills } from './village.js';

const SHADOW_MAP_SIZE = 4096;
const SHADOW_MAP_RADIUS = 64; // m, covers the village and the tram sheds

export class View {
  constructor(canvas, village, movers) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.05, 1000);
    this.camera.rotation.order = 'YXZ';
    this.movers = movers;

    const { motions } = movers;
    this.uniforms = {
      uPalette: { value: MATERIALS.map(([, rgb]) => new THREE.Vector3(...rgb)) },
      uTime: { value: 0 },
      uPivot: { value: motions.map((m) => new THREE.Vector4(...m.pivot, m.kind)) },
      uPhase: { value: motions.map((m) => new THREE.Vector2(m.phase, m.strides)) },
      uShadowMap: { value: null },
      uShadowMatrix: { value: new THREE.Matrix4() },
    };

    const villageGeometry = toGeometry(village);
    const moversGeometry = toGeometry(movers.mesh);
    this.bakeShadows(villageGeometry);
    this.add(villageGeometry);
    this.add(toGeometry(buildHills()));
    this.add(moversGeometry, { MOVING: 1 });
    this.add(moversGeometry, { MOVING: 1, SHADOW: 1, GROUND: 1 });
    this.ground = this.add(toGeometry(buildGround()), { GROUND: 1 });
    this.addSky();
  }

  add(geometry, defines = {}) {
    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: worldVertex(this.movers.motions.length),
      fragmentShader: worldFragment,
      side: THREE.DoubleSide,
      uniforms: this.uniforms,
      defines,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false; // three.js would test the undistorted positions
    this.scene.add(mesh);
    return mesh;
  }

  addSky() {
    // One triangle that covers the screen
    const geometry = new THREE.BufferGeometry();
    const corners = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
    geometry.setAttribute('position', new THREE.BufferAttribute(corners, 3));
    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: skyVertex,
      fragmentShader: skyFragment,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
    });
    const sky = new THREE.Mesh(geometry, material);
    sky.frustumCulled = false;
    sky.renderOrder = 1; // last, so hidden sky pixels are never shaded
    this.scene.add(sky);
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

  draw(player, time) {
    const [x, y, z] = player.position;
    this.camera.position.set(x, y + EYE_HEIGHT, z);
    this.camera.rotation.set(player.pitch, player.yaw, 0);
    this.ground.position.set(x, 0, z);
    this.uniforms.uTime.value = time % 43200; // small numbers keep the second hand precise
    this.movers.motions.forEach((m, i) => (this.uniforms.uPhase.value[i].x = m.phase));
    this.renderer.render(this.scene, this.camera);
  }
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
