import * as THREE from 'three';
import { air } from './air.js';
import { TAU, makeRand, smooth } from './geo.js';

// The whole forest is a handful of merged meshes. A small float texture holds
// the live state of each tree, so one tree can bend or shed its snow while
// its neighbours stand still and nothing has to be re-uploaded but a texel.
//   lean x, lean z, settled snow, squash
const WIDTH = 64;
export const FIR_TREE = 0, OAK = 1, POPLAR = 2, BUSH = 3;

export const standing = /* glsl */ `
  attribute vec4 stem;
  uniform sampler2D standState;
  uniform float settled;
  vec4 standPose() {
    int id = int(stem.w + .5);
    return stem.w < 0. ? vec4(0., 0., settled, 0.) : texelFetch(standState, ivec2(id % ${WIDTH}, id / ${WIDTH}), 0);
  }
  vec3 lean(vec3 p, vec4 pose) {
    float rise = max(0., p.y - stem.y);
    float whip = rise * (.72 + 1.9 * rise);
    p.xz += (p.xz - stem.xz) * pose.w + pose.xy * whip;
    p.y -= rise * (.55 * pose.w + .32 * dot(pose.xy, pose.xy));
    return p;
  }
`;

// Warm white fairy lights, from candle gold to soft ivory.
export const GLOW = 'vec3(1., .61, .27)';

// Radius of the canopy at a height, both measured from the foot of the tree.
function canopy({ type, h, wide }, y) {
  const f = y / h;
  if (type === FIR_TREE) return wide * h * Math.max(0, 0.365 - 0.35 * (f - 0.112));
  if (type === BUSH) return h * 0.82 * Math.sqrt(Math.max(0, 1 - f * f));
  if (type === POPLAR) return h * 0.135 * Math.sqrt(Math.max(0, 1 - ((f - 0.62) / 0.48) ** 2));
  return h * 0.435 * Math.sqrt(Math.max(0, 1 - ((f - 0.68) / 0.45) ** 2));
}

export class Grove {
  constructor() {
    this.trees = [];
  }

  plant(type, x, y, z, h, wide = 1, color = null) {
    const id = this.trees.length;
    this.trees.push({ id, type, x, y, z, h, wide, color, boughs: [], lx: 0, lz: 0, vx: 0, vz: 0, puff: 0, vp: 0, snow: 0, bare: 0, awake: false });
    return [x, y, z, id];
  }

  // Called once every tree is in the ground.
  finish(seed) {
    const rows = Math.max(1, Math.ceil(this.trees.length / WIDTH));
    this.data = new Float32Array(WIDTH * rows * 4);
    this.texture = new THREE.DataTexture(this.data, WIDTH, rows, THREE.RGBAFormat, THREE.FloatType);
    const rand = makeRand(seed ^ 0x51ee7);
    for (const tree of this.trees) {
      tree.seed = Math.floor(rand() * 997);
      tree.snow = air.snow.value;
      this.write(tree);
    }
    this.level = air.snow.value;
    this.texture.needsUpdate = true;
  }

  write({ id, lx, lz, snow, puff }) {
    this.data.set([lx, lz, snow, puff], id * 4);
  }

  // Skip the slow build-up, for a board that opens in midwinter.
  settle(level) {
    for (const tree of this.trees) {
      Object.assign(tree, { snow: level, bare: 0, falling: false });
      this.write(tree);
    }
    this.level = level;
    this.texture.needsUpdate = true;
  }

  // Nearest tree under a ray, treating each one as a tapered column.
  pick(ray, limit = Infinity) {
    let best = null, nearest = limit;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), on = new THREE.Vector3(), spine = new THREE.Vector3();
    for (const tree of this.trees) {
      a.set(tree.x, tree.y + tree.h * 0.12, tree.z);
      b.set(tree.x, tree.y + tree.h * 0.98, tree.z);
      const d2 = ray.distanceSqToSegment(a, b, on, spine);
      const reach = Math.max(0.03, canopy(tree, spine.y - tree.y) * 0.92);
      if (d2 > reach * reach) continue;
      const depth = on.distanceTo(ray.origin);
      if (depth < nearest) { nearest = depth; best = tree; }
    }
    return best;
  }

  // Knock one tree away from the pointer. The shove runs on through the
  // branches of anything standing close by. Returns the trees that lost snow.
  shake(tree, dx, dz) {
    const shed = [];
    for (const other of this.trees) {
      const gap = Math.hypot(other.x - tree.x, other.z - tree.z);
      // A bush only has the reach to disturb the rest of its hedge.
      const force = other === tree ? 1
        : tree.type !== BUSH ? 0.42 * (1 - smooth(0.05, 0.36, gap))
          : (other.type === BUSH ? 0.4 : 0.07) * (1 - smooth(0.03, 0.17, gap));
      if (force <= 0.02) continue;
      const jitter = other === tree ? 0 : other.seed % 7 - 3;
      const c = Math.cos(jitter * 0.21), s = Math.sin(jitter * 0.21);
      const kick = (force * (other.type === BUSH ? 3.3 : 4.7)) / Math.sqrt(other.h / 0.36);
      other.vx += (dx * c - dz * s) * kick;
      other.vz += (dx * s + dz * c) * kick;
      other.vp -= force * 3.1;
      other.awake = true;
      if (other === tree && other.snow > 0.12) {
        shed.push({ tree: other, amount: other.snow });
        other.bare = 1.6;
        other.falling = true;
      }
    }
    return shed;
  }

  // Something heavy has come down close by. Everything near it shivers.
  jolt(x, z) {
    for (const tree of this.trees) {
      const dx = tree.x - x, dz = tree.z - z, gap = Math.hypot(dx, dz);
      const force = 1 - smooth(0.2, 0.62, gap);
      if (force <= 0.02) continue;
      const kick = (0.95 * force) / Math.sqrt(tree.h / 0.36) / Math.max(gap, 0.05);
      tree.vx += dx * kick;
      tree.vz += dz * kick;
      tree.vp -= force * 0.8;
      tree.awake = true;
    }
  }

  update(dt) {
    const target = air.snow.value;
    const drifting = target !== this.level;
    let dirty = drifting;
    for (const tree of this.trees) {
      if (!tree.awake && !drifting && !tree.bare && tree.snow === target) continue;
      if (tree.awake) {
        // A lightly damped spring. Taller trees swing more slowly.
        const w = 15.5 / Math.sqrt(tree.h / 0.36), steps = Math.ceil(dt / 0.012), h = dt / steps;
        for (let i = 0; i < steps; i++) {
          tree.vx += (-w * w * tree.lx - 0.23 * w * tree.vx) * h;
          tree.vz += (-w * w * tree.lz - 0.23 * w * tree.vz) * h;
          tree.vp += (-520 * tree.puff - 9 * tree.vp) * h;
          tree.lx += tree.vx * h;
          tree.lz += tree.vz * h;
          tree.puff += tree.vp * h;
        }
        if (Math.abs(tree.lx) + Math.abs(tree.lz) + Math.abs(tree.puff) + 0.05 * (Math.abs(tree.vx) + Math.abs(tree.vz) + Math.abs(tree.vp)) < 0.002)
          Object.assign(tree, { lx: 0, lz: 0, vx: 0, vz: 0, puff: 0, vp: 0, awake: false });
      }
      if (tree.falling) {
        tree.snow = Math.max(0, tree.snow - dt * 5.5);
        if (!tree.snow) tree.falling = false;
      } else if (tree.bare > 0) tree.bare = Math.max(0, tree.bare - dt);
      else if (tree.snow < target) tree.snow = Math.min(target, tree.snow + dt / 14);
      else tree.snow = Math.max(target, tree.snow - dt / 3);
      this.write(tree);
      dirty = true;
    }
    this.level = target;
    if (dirty) this.texture.needsUpdate = true;
  }

  // Hang fairy lights on the boughs themselves, so every string follows the
  // real outline of its tree. Lamps keep an even distance from one another
  // and sit towards the tips, where a string would be draped.
  string() {
    const rand = makeRand(4711);
    for (const tree of this.trees) {
      tree.lamps = [];
      if (tree.type === BUSH) continue;
      const fir = tree.type === FIR_TREE;
      const gap = Math.max(0.025, tree.h * (fir ? 0.088 : 0.125));
      const spots = [];
      for (const b of tree.boughs) {
        const count = Math.max(2, Math.round(b.length / 0.02));
        for (let i = 0; i < count; i++) {
          const f = fir ? 0.42 + 0.53 * rand() : 0.6 + 0.36 * rand();
          const w = (rand() * 2 - 1) * b.width * (0.48 + 0.52 * f) * 0.56;
          spots.push([
            b.x + b.length * f * b.c - w * b.s,
            b.y + b.lift * f + 0.0035,
            b.z + b.length * f * b.s + w * b.c,
            rand(),
          ]);
        }
      }
      spots.sort((p, q) => p[3] - q[3]);
      for (const [x, y, z] of spots) {
        if (tree.lamps.every(l => (l.x - x) ** 2 + (l.y - y) ** 2 + (l.z - z) ** 2 > gap * gap)) tree.lamps.push({ x, y, z, beat: rand() });
      }
    }
  }

  // The lamp nearest to a bough, and how much warmth all of the others add.
  nearest(tree, x, y, z) {
    let best = null, least = Infinity;
    for (const lamp of tree.lamps) {
      const d = (lamp.x - x) ** 2 + (lamp.y - y) ** 2 + (lamp.z - z) ** 2;
      if (d < least) { least = d; best = lamp; }
    }
    return best;
  }

  warmth(tree, x, y, z) {
    let sum = 0;
    for (const lamp of tree.lamps) sum += Math.exp(-((lamp.x - x) ** 2 + (lamp.y - y) ** 2 + (lamp.z - z) ** 2) / 0.0021);
    return Math.min(1, sum * 0.21);
  }

  garlands(lit) {
    const pos = [], stem = [], bulb = [];
    for (const { x, y, z, id, lamps } of this.trees) {
      for (const lamp of lamps) {
        pos.push(lamp.x, lamp.y, lamp.z);
        stem.push(x, y, z, id);
        bulb.push(lamp.beat);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('stem', new THREE.Float32BufferAttribute(stem, 4));
    g.setAttribute('bulb', new THREE.Float32BufferAttribute(bulb, 1));
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { standState: { value: this.texture }, settled: air.snow, lit, night: air.night, clock: air.time, tall: { value: 900 } },
      vertexShader: standing + /* glsl */ `
        attribute float bulb;
        uniform float lit, clock, tall, night;
        varying vec3 hue;
        varying float detail;
        void main() {
          vec4 mv = modelViewMatrix * vec4(lean(position, standPose()), 1.);
          // Clear of the needle it hangs on, but still behind the next bough.
          mv.xyz *= 1. - .007 / -mv.z;
          gl_Position = projectionMatrix * mv;
          float size = .034 * .5 * tall * projectionMatrix[1][1] / -mv.z;
          gl_PointSize = clamp(size, 2.4, 72.);
          detail = smoothstep(5., 20., size);
          // Slow, shallow breathing. No two neighbours keep time.
          float pulse = .86 + .14 * sin(clock * (.5 + .7 * bulb) + bulb * 57.);
          hue = mix(vec3(1., .54, .2), vec3(1., .72, .42), fract(bulb * 7.3));
          // From high above, a few scattered sparks read better than every
          // lamp at once. The rest fade in on the way down.
          float far = 1. - smoothstep(3.6, 10.5, size * 1000. / tall);
          float keep = smoothstep(0., .1, fract(bulb * 13.7) - .76 * far);
          hue = mix(hue, vec3(1.08, .5, .13), .7 * far); // told apart from snow
          hue *= lit * pulse * keep * mix(1., .8, far) * mix(.95, 1.25, night);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 hue;
        varying float detail;
        void main() {
          float r = length(gl_PointCoord * 2. - 1.);
          if (r > 1.) discard;
          float edge = 1. - r * r;
          // A pinpoint filament inside a faint halo of cold air.
          float core = exp(-r * r * mix(3.2, 66., detail));
          float halo = exp(-r * r * 7.) * edge;
          vec3 light = mix(hue, vec3(dot(hue, vec3(.45))), .3 * core * detail) * core * mix(1.5, 2.2, detail) + hue * halo * .15;
          gl_FragColor = vec4(light, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const points = new THREE.Points(g, material);
    points.frustumCulled = false;
    points.renderOrder = 2;
    points.onBeforeRender = (renderer) => {
      const target = renderer.getRenderTarget();
      material.uniforms.tall.value = target ? target.height : renderer.domElement.height;
    };
    return points;
  }
}
