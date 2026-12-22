import * as THREE from 'three';
import { air, gust, WIND } from './air.js';
import { TAU, makeRand, smooth } from './geo.js';
import { BUSH } from './grove.js';

const flakes = 6400;

// Falling snow. One static cloud of points tiles through a box that follows
// the camera, so the whole effect is a single draw call with no uploads. The
// box grows with the zoom, which keeps the fall equally dense at any distance.
export function snowfall(scene) {
  const rand = makeRand(2512);
  const seed = new Float32Array(flakes * 3), kind = new Float32Array(flakes * 3);
  for (let i = 0; i < flakes; i++) {
    seed.set([rand(), rand(), rand()], i * 3);
    // Size, fall speed, phase. A few big soft flakes drift close to the lens.
    const big = rand() ** 5;
    kind.set([0.6 + 1.5 * big + 0.4 * rand(), 0.72 + 0.62 * rand() - 0.2 * big, rand() * TAU], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(seed, 3));
  g.setAttribute('kind', new THREE.BufferAttribute(kind, 3));
  const uniforms = {
    amount: { value: 0 }, clock: air.time, travel: { value: new THREE.Vector3() }, night: air.night,
    middle: { value: new THREE.Vector3() }, box: { value: 14 }, tall: { value: 900 },
  };
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms,
    vertexShader: /* glsl */ `
      attribute vec3 kind;
      uniform vec3 travel, middle;
      uniform float amount, clock, box, tall;
      varying float alpha, blur, spin;
      void main() {
        // Every flake falls at its own rate and swings from side to side.
        vec3 p = position * box + travel * vec3(1., kind.y, 1.) * (.55 + .045 * box);
        float t = clock * (.9 + .5 * position.x) + kind.z;
        p.xz += vec2(sin(t), cos(t * .83 + position.y * 4.)) * .012 * box * (.5 + position.z);
        p = mod(p - middle, box) - .5 * box;
        float rim = max(abs(p.x), max(abs(p.y), abs(p.z))) / (.5 * box);
        vec4 mv = viewMatrix * vec4(p + middle, 1.);
        gl_Position = projectionMatrix * mv;
        float z = -mv.z;
        float focal = .5 * tall * projectionMatrix[1][1];
        float size = kind.x * (.0088 + .00115 * box) * focal / z;
        gl_PointSize = clamp(size, 1.6, 46.);
        // Flakes near the lens go soft and faint, like bokeh.
        blur = smoothstep(9., 34., size);
        alpha = min(1., size / 1.6) * (1. - smoothstep(.82, 1., rim)) * smoothstep(.12, .5, z) * mix(.92, .3, blur);
        alpha *= step(fract(position.x * 71.3 + position.z * 13.7), amount);
        alpha *= smoothstep(-.02, .12, p.y + middle.y);
        spin = t;
      }`,
    fragmentShader: /* glsl */ `
      uniform float night;
      varying float alpha, blur, spin;
      void main() {
        vec2 q = gl_PointCoord * 2. - 1.;
        float r = length(q);
        if (r > 1. || alpha < .01) discard;
        // Six soft arms appear on flakes that are large enough to show them.
        float a = atan(q.y, q.x) + spin * .4;
        float arms = .8 + .2 * cos(a * 6.);
        float body = 1. - smoothstep(mix(.25, .72, blur), 1., r / mix(arms, 1., max(blur, .35)));
        gl_FragColor = vec4(mix(vec3(1.02, 1.05, 1.12), vec3(.6, .7, .95), night), body * alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(g, material);
  points.frustumCulled = false;
  points.renderOrder = 6;
  points.visible = false;
  points.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget();
    uniforms.tall.value = target ? target.height : renderer.domElement.height;
  };
  scene.add(points);
  return (t, dt, amount, camera, target) => {
    points.visible = amount > 0.002;
    if (!points.visible) return;
    const wind = gust(t);
    uniforms.amount.value = amount;
    uniforms.travel.value.add(new THREE.Vector3(WIND.x * wind * 0.34, -0.5, WIND.z * wind * 0.34).multiplyScalar(dt));
    const distance = camera.position.distanceTo(target);
    uniforms.box.value = THREE.MathUtils.clamp(distance * 1.16, 3.4, 19);
    uniforms.middle.value.lerpVectors(target, camera.position, 0.46);
  };
}

// ---------------------------------------------------------------------------
// Bursts: snow knocked from a tree, loose leaves, landing puffs.
// ---------------------------------------------------------------------------
const capacity = 2600;
export class Flurry {
  constructor(scene) {
    this.live = [];
    const attribute = (n) => new THREE.BufferAttribute(new Float32Array(capacity * n), n).setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.BufferGeometry();
    this.position = attribute(3);
    this.tint = attribute(4);
    this.form = attribute(3);
    g.setAttribute('position', this.position);
    g.setAttribute('tint', this.tint);
    g.setAttribute('form', this.form);
    const uniforms = { tall: { value: 900 }, light: { value: 1 } };
    this.light = uniforms.light;
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 tint;
        attribute vec3 form;
        uniform float tall;
        varying vec4 paint;
        varying vec2 look;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(form.x * .5 * tall * projectionMatrix[1][1] / -mv.z, 1.2, 240.);
          paint = tint;
          look = form.yz;
        }`,
      fragmentShader: /* glsl */ `
        uniform float light;
        varying vec4 paint;
        varying vec2 look;
        void main() {
          vec2 q = gl_PointCoord * 2. - 1.;
          float c = cos(look.y), s = sin(look.y);
          q = mat2(c, -s, s, c) * q;
          float shape;
          vec3 hue = paint.rgb;
          if (look.x < .5) {            // powder: soft and formless
            shape = pow(max(0., 1. - length(q)), 1.7);
          } else if (look.x < 1.5) {    // clump: a lit, lumpy ball of snow
            float r = length(q) * (1. + .16 * sin(atan(q.y, q.x) * 5. + look.y * 3.));
            shape = 1. - smoothstep(.72, .95, r);
            hue *= .72 + .38 * smoothstep(.8, -.6, gl_PointCoord.y * 2. - 1. + .5 * q.x);
          } else if (look.x > 2.5) {    // drop: a clear bead, bright on top
            float r = length(q);
            shape = 1. - smoothstep(.55, 1., r);
            hue *= .78 + .5 * smoothstep(.75, 0., length(q - vec2(-.2, -.3)));
          } else {                      // leaf: a tumbling pointed oval
            q.y *= 1.5 + 1.9 * abs(sin(look.y * 1.7));
            shape = 1. - smoothstep(.75, .92, length(vec2(q.x, q.y * (1.15 + .5 * q.x))));
            hue *= .82 + .3 * step(0., q.y);
          }
          if (shape * paint.a < .012) discard;
          gl_FragColor = vec4(hue * light, shape * paint.a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.points.visible = false;
    this.points.onBeforeRender = (renderer) => {
      const target = renderer.getRenderTarget();
      uniforms.tall.value = target ? target.height : renderer.domElement.height;
    };
    scene.add(this.points);
  }

  add(p) {
    if (this.live.length < capacity) this.live.push({ age: 0, spin: Math.random() * TAU, turn: (Math.random() - 0.5) * 9, grow: 0, drag: 1.2, gravity: 0, floor: -1, alpha: 1, ...p });
  }

  // The load slides off the boughs in lumps, dragging a curtain of powder.
  snow({ x, y, z, h, type }, amount, ground, dx, dz) {
    const wide = h * (type === 0 ? 0.3 : type === BUSH ? 0.6 : 0.4);
    const n = Math.round((type === BUSH ? 45 : 90 + 330 * h) * amount);
    for (let i = 0; i < n; i++) {
      const f = Math.random() ** 0.8, a = Math.random() * TAU;
      const r = wide * (type === 0 ? 1.04 - 0.84 * f : 0.95 * Math.sqrt(Math.random())) * (0.6 + 0.4 * Math.random());
      const clump = Math.random() < 0.55;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      this.add({
        x: px, y: y + h * (0.2 + 0.78 * f), z: pz, wait: Math.random() * 0.2 + (1 - f) * 0.09,
        vx: Math.cos(a) * (0.1 + 0.24 * Math.random()) + dx * 0.26, vy: 0.06 + Math.random() * 0.36,
        vz: Math.sin(a) * (0.1 + 0.24 * Math.random()) + dz * 0.26,
        gravity: clump ? 1.75 : 0.42, drag: clump ? 0.7 : 3.1, floor: ground(px, pz),
        size: clump ? 0.011 + 0.021 * Math.random() ** 2 : 0.05 + 0.07 * Math.random(),
        grow: clump ? 0 : 0.11, life: clump ? 1.5 : 1 + Math.random() * 0.9, shape: clump ? 1 : 0,
        alpha: clump ? 1 : 0.3, r: 0.94, g: 0.97, b: 1.05,
      });
    }
    // The heap lands and blows outwards around the trunk.
    const heap = type === BUSH ? 9 : 26;
    for (let i = 0; i < heap; i++) {
      const a = (i / heap) * TAU + Math.random() * 0.2;
      this.add({
        x: x + Math.cos(a) * wide * 0.6, y: y + 0.03, z: z + Math.sin(a) * wide * 0.6, wait: 0.34 + Math.random() * 0.16,
        vx: Math.cos(a) * 0.34, vy: 0.09 + 0.09 * Math.random(), vz: Math.sin(a) * 0.34, drag: 2.6, gravity: 0.05,
        size: 0.09 + 0.07 * Math.random(), grow: 0.17, life: 1.1 + 0.5 * Math.random(), shape: 0, alpha: 0.26, r: 0.94, g: 0.97, b: 1.05,
      });
    }
  }

  leaves({ x, y, z, h, type, seed, color }, ground, dx, dz) {
    const colour = new THREE.Color(color ? color : type === 0 ? '#4f8552' : ['#9cb043', '#cf9134', '#b7a83b'][seed % 3]);
    const n = type === BUSH ? 9 : type === 0 ? 11 : 20;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, r = h * 0.27 * Math.random(), k = 0.75 + Math.random() * 0.6;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      this.add({
        x: px, y: y + h * (0.4 + 0.5 * Math.random()), z: pz, wait: Math.random() * 0.14,
        vx: Math.cos(a) * 0.32 + dx * 0.3, vy: 0.12 + 0.36 * Math.random(), vz: Math.sin(a) * 0.32 + dz * 0.3,
        gravity: 0.62, drag: 2.5, sway: 0.16, floor: ground(px, pz) + 0.004, rest: 1.2,
        size: 0.019 + 0.013 * Math.random(), life: 3.1, shape: 2, r: colour.r * k, g: colour.g * k, b: colour.b * k,
      });
    }
  }

  // A few feathers rock down after a startled bird.
  feathers({ x, y, z }, kind, ground) {
    for (let i = 0; i < 3; i++) {
      const [r, g, b] = kind === 'gull' ? [0.95, 0.95, 0.92] : i ? [0.6, 0.5, 0.38] : [0.86, 0.8, 0.68];
      this.add({
        x, y, z, wait: i * 0.05, vx: (Math.random() - 0.5) * 0.4, vy: 0.1 * Math.random(), vz: (Math.random() - 0.5) * 0.4,
        gravity: 0.34, drag: 2.9, sway: 0.24, turn: (Math.random() - 0.5) * 4, floor: ground(x, z) + 0.01, rest: 0.8,
        size: 0.022 + 0.012 * Math.random(), life: 4.5, shape: 2, r, g, b,
      });
    }
  }

  puff(x, y, z, colour = [0.72, 0.62, 0.46], n = 9, size = 0.05) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + Math.random() * 0.4, v = 0.12 + 0.13 * Math.random();
      this.add({
        x, y: y + 0.012, z, vx: Math.cos(a) * v, vy: 0.05 + 0.05 * Math.random(), vz: Math.sin(a) * v, drag: 3,
        size: size * (0.7 + 0.6 * Math.random()), grow: size * 1.7, life: 0.55 + 0.35 * Math.random(), shape: 0, alpha: 0.36,
        r: colour[0], g: colour[1], b: colour[2],
      });
    }
  }

  clear() {
    this.live.length = 0;
    this.points.visible = false;
  }

  update(t, dt) {
    if (!this.live.length) {
      this.points.visible = false;
      return;
    }
    const breeze = gust(t) * 0.1;
    let n = 0;
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i];
      if (p.wait > 0) { p.wait -= dt; this.live[n++] = p; continue; }
      p.age += dt;
      if (p.age >= p.life) continue;
      const slow = Math.exp(-p.drag * dt);
      if (p.y > p.floor) {
        p.vx = p.vx * slow + WIND.x * breeze * (1 - slow);
        p.vz = p.vz * slow + WIND.z * breeze * (1 - slow);
        p.vy = p.vy * slow - p.gravity * dt;
        const s = p.sway ? p.sway * Math.sin(p.age * 6 + p.spin) : 0;
        p.x += (p.vx + s) * dt;
        p.y += p.vy * dt;
        p.z += (p.vz - s * 0.6) * dt;
        p.spin += p.turn * dt;
        if (p.y <= p.floor) {
          p.y = p.floor;
          p.life = Math.min(p.life, p.age + (p.rest ?? 0.34));
        }
      }
      p.size += p.grow * dt;
      this.live[n++] = p;
    }
    this.live.length = n;
    let shown = 0;
    for (const p of this.live) {
      if (p.wait > 0) continue;
      const fade = p.alpha * Math.min(1, p.age * 14) * (1 - smooth(p.shape ? 0.78 : 0.3, 1, p.age / p.life));
      this.position.setXYZ(shown, p.x, p.y, p.z);
      this.tint.setXYZW(shown, p.r, p.g, p.b, fade);
      this.form.setXYZ(shown++, p.size, p.shape, p.spin);
    }
    this.points.visible = shown > 0;
    this.points.geometry.setDrawRange(0, shown);
    this.position.needsUpdate = this.tint.needsUpdate = this.form.needsUpdate = true;
  }
}
