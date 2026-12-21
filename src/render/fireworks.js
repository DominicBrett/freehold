import * as THREE from 'three';
import { GEO } from '../game/board.js';
import { TOP, TAU, makeRand, smooth } from './geo.js';

const flight = 0.86;
const period = 3.75;
const sparks = 58;
const trails = 10;
const capacity = 9 * (sparks * trails + 32);

// A single batch of camera-facing sparks, with a bright rim so even the
// black player's dark cores read against both the sea and snow.
export class Fireworks {
  constructor(scene) {
    this.positions = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3);
    this.colors = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3);
    this.sizes = new THREE.BufferAttribute(new Float32Array(capacity), 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', this.positions);
    geo.setAttribute('tint', this.colors);
    geo.setAttribute('diameter', this.sizes);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { height: { value: 720 } },
      vertexShader: `
        uniform float height;
        attribute float diameter;
        attribute vec3 tint;
        varying vec3 hue;
        varying float fade;
        void main() {
          hue = tint;
          fade = smoothstep(.0, .052, diameter);
          vec4 p = modelViewMatrix * vec4(position, 1.);
          gl_Position = projectionMatrix * p;
          gl_PointSize = clamp(diameter * height * projectionMatrix[1][1] / (-2. * p.z), 1., 140.);
        }`,
      fragmentShader: `
        varying vec3 hue;
        varying float fade;
        void main() {
          float r = length(gl_PointCoord - .5) * 2.;
          float dark = 1. - smoothstep(.015, .11, max(hue.r, max(hue.g, hue.b)));
          vec3 glow = hue * (1.6 + .64 * (1. - r)) + .025;
          glow += .32 * (1. - smoothstep(0., .26, r));
          vec3 silver = mix(hue, vec3(1.6), smoothstep(.34, .58, r));
          gl_FragColor = vec4(mix(glow, silver, dark), fade * (1. - smoothstep(.46, 1., r)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    this.points.onBeforeRender = renderer => { mat.uniforms.height.value = renderer.domElement.height; };
    scene.add(this.points);
    this.reset();
  }

  reset() {
    this.points.visible = false;
    this.launches = [];
    this.winner = null;
    this.elapsed = 0;
  }

  sync(state, hex) {
    if (state.phase !== 'ended' || state.winner == null) {
      if (this.winner != null) this.reset();
      return;
    }
    if (this.winner === state.winner) return;
    this.reset();
    this.winner = state.winner;
    const team = new THREE.Color(hex);
    const rand = makeRand(state.board.seed ^ (this.winner + 703));
    const gold = new THREE.Color('#ffcd6b').multiplyScalar(2);
    const white = new THREE.Color(3, 2.8, 2.2);
    const towns = Object.entries(state.buildings).filter(([, b]) => b.owner === state.winner);
    this.launches = towns.map(([id, b], i) => {
      const v = GEO.vertices[id];
      const origin = new THREE.Vector3(v.x, TOP + (b.type === 'city' ? 0.46 : 0.29), v.y);
      const height = 1.04 + rand() * 0.72;
      const rays = Array.from({ length: sparks }, (_, k) => {
        const a = k * TAU * 0.618 + rand() * 0.17;
        const y = (2 * k + 1) / sparks - 1, r = Math.sqrt(1 - y * y);
        const velocity = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(1.36 + rand() * 0.98);
        return { velocity, life: 0.89 + rand() * 0.67, color: k % 8 ? team : k % 16 ? gold : white };
      });
      return { origin, height, drift: (rand() - 0.5) * 0.62, delay: 0.24 + i * 2.1 / towns.length, rays, team, gold, white };
    });
  }

  spark(x, y, z, tint, size) {
    this.positions.setXYZ(this.count, x, y, z);
    this.colors.setXYZ(this.count, tint.r, tint.g, tint.b);
    this.sizes.setX(this.count++, size);
  }

  update(dt) {
    if (!this.launches.length) return;
    this.elapsed += dt;
    this.count = 0;
    for (const shell of this.launches) {
      const { origin: p, height, drift, rays, delay, team, gold, white } = shell;
      const t = this.elapsed - delay;
      if (t < 0 || t >= period * 4) continue;
      const wave = Math.floor(t / period);
      const age = t % period, burst = age - flight;
      const dx = drift * Math.cos(wave * 2), dz = drift * Math.sin(wave * 2);
      for (let i = 0; i < 28; i++) {
        const u = (age - i * 0.017) / flight;
        if (u < 0 || u > 1) continue;
        this.spark(p.x + dx * u, p.y + height * u * (1.56 - 0.56 * u), p.z + dz * u,
          i === 0 ? white : i % 5 ? team : gold, (i === 0 ? 0.17 : 0.087) * (1 - i / 28));
      }
      if (burst < 0 || burst > 1.85) continue;
      if (burst < 0.19) this.spark(p.x + dx, p.y + height, p.z + dz, white, 0.49 * (1 - burst / 0.19));
      for (const { velocity: v, color, life } of rays) {
        for (let k = 0; k < trails; k++) {
          const a = burst - k * 0.019;
          if (a < 0 || a > life) continue;
          const travel = (1 - Math.exp(-1.7 * a)) / 1.7;
          const y = p.y + height + v.y * travel - 0.64 * a * a;
          if (y < p.y) continue;
          const fade = (1 - smooth(life * 0.52, life, a)) * (1 - k / trails);
          this.spark(p.x + dx + v.x * travel + 0.075 * a, y, p.z + dz + v.z * travel,
            color, fade * (k === 0 ? 0.109 : 0.081));
        }
      }
    }
    this.points.visible = this.count > 0;
    this.points.geometry.setDrawRange(0, this.count);
    this.positions.needsUpdate = this.colors.needsUpdate = this.sizes.needsUpdate = true;
    if (this.elapsed > period * 4 + 2.5) this.launches = [];
  }
}
