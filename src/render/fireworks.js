import * as THREE from 'three';
import { GEO } from '../game/board.js';
import { TOP, TAU, makeRand, smooth } from './geo.js';
import { air } from './air.js';

// Aerial shells, simulated entirely on the GPU. Every star follows the closed
// form of a drag-and-gravity trajectory, so a trail is the same path sampled a
// little earlier. Each shell is one draw call that contains its rocket, the
// sparks it sheds, the flash, the stars with their trails and the lit smoke.
const RISE = 0.92;
const STAR = 0, ROCKET = 1, SPARK = 2, FLASH = 3, SMOKE = 4;

// stars, trail in seconds, burst speed, drag, gravity, life, width, glitter, ends in crackle
const KINDS = {
  peony: { stars: 170, segments: 7, trail: 0.15, power: 2.5, drag: 2.5, fall: 0.62, life: 1.65, width: 0.0085, glitter: 0.1, crackle: 0 },
  chrysanthemum: { stars: 130, segments: 14, trail: 0.52, power: 2.35, drag: 2.05, fall: 0.6, life: 2.1, width: 0.0066, glitter: 0.45, crackle: 0 },
  willow: { stars: 92, segments: 22, trail: 1.25, power: 1.7, drag: 1.75, fall: 0.84, life: 3.35, width: 0.0056, glitter: 0.95, crackle: 0 },
  palm: { stars: 19, segments: 22, trail: 0.78, power: 2.5, drag: 1.9, fall: 0.92, life: 2.3, width: 0.0165, glitter: 0.7, crackle: 0 },
  crossette: { stars: 150, segments: 8, trail: 0.22, power: 2.35, drag: 2.7, fall: 0.5, life: 2.35, width: 0.0074, glitter: 0.2, crackle: 1 },
  saturn: { stars: 150, segments: 9, trail: 0.22, power: 2.35, drag: 2.3, fall: 0.55, life: 1.85, width: 0.0078, glitter: 0.15, crackle: 0.35 },
};

const templates = new Map();
function template(kind) {
  if (templates.has(kind)) return templates.get(kind);
  const { stars, segments, life } = KINDS[kind];
  const rand = makeRand(stars * 31 + segments);
  const dir = [], trait = [], strip = [], index = [];
  function ribbon(role, d, lifetime, hue, scale, cuts) {
    const start = strip.length / 3, seed = rand();
    for (let j = 0; j <= cuts + 1; j++) for (const side of [-1, 1]) {
      dir.push(...d);
      trait.push(lifetime, seed, hue, scale);
      // The first pair leads the head, which rounds it off.
      strip.push(j === 0 ? -1 : ((j - 1) / cuts), side, role);
      if (j && side === 1) {
        const k = start + j * 2;
        index.push(k - 2, k - 1, k, k - 1, k + 1, k);
      }
    }
  }
  function quad(role, d, lifetime, hue, scale) {
    const start = strip.length / 3, seed = rand();
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      dir.push(...d);
      trait.push(lifetime, seed, hue, scale);
      strip.push(a, b, role);
    }
    index.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  for (let i = 0; i < 11; i++) quad(SMOKE, [rand() - 0.5, rand() - 0.42, rand() - 0.5], 1, 0, 0.7 + rand() * 0.7);
  ribbon(ROCKET, [0, 0, 0], 1, 1, 1, 26);
  for (let i = 0; i < 46; i++) ribbon(SPARK, [rand() - 0.5, rand() * 0.4 - 0.5, rand() - 0.5], 0.22 + rand() * 0.4, rand(), 0.6 + rand() * 0.6, 2);
  for (let i = 0; i < stars; i++) {
    let d, hue = 0;
    if (kind === 'saturn' && i % 5 < 3) {
      const a = (i * TAU) / stars + rand() * 0.03;
      d = [Math.cos(a) * 1.2, 0, Math.sin(a) * 1.2];
      hue = 1;
    } else {
      // An even sphere of stars with the small errors of a hand-packed shell.
      const n = kind === 'saturn' ? stars * 0.4 : stars, k = kind === 'saturn' ? Math.floor(i / 5) * 2 + (i % 5) - 3 : i;
      const y = kind === 'palm' ? 0.15 + 0.75 * rand() : 1 - (2 * k + 1) / n;
      const r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.39996 + rand() * 0.16;
      const inner = kind === 'peony' && i % 4 === 0;
      const speed = (kind === 'saturn' ? 0.58 : inner ? 0.47 : 1) * (0.93 + rand() * 0.13);
      d = [Math.cos(a) * r * speed, y * speed, Math.sin(a) * r * speed];
      hue = inner ? 1 : 0;
    }
    ribbon(STAR, d, life * (0.78 + rand() * 0.24), hue, 0.8 + rand() * 0.45, segments);
  }
  quad(FLASH, [0, 0, 0], 1, 0, 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(dir, 3));
  g.setAttribute('trait', new THREE.Float32BufferAttribute(trait, 4));
  g.setAttribute('strip', new THREE.Float32BufferAttribute(strip, 3));
  g.setIndex(index);
  templates.set(kind, g);
  return g;
}

const vertexShader = /* glsl */ `
  attribute vec4 trait;
  attribute vec3 strip;
  uniform vec3 origin, apex, tintA, tintB, tintEnd;
  uniform vec4 motion;   // power, drag, fall, trail
  uniform vec4 look;     // width, glitter, crackle, life
  uniform mat3 tilt;
  uniform float age, tall, seed;
  varying vec3 light;
  varying vec3 shape;
  varying float haze;
  float hash(float n) { return fract(sin(n * 91.3458 + seed) * 47453.5453); }
  vec3 climb(float t) {
    float u = clamp(t / ${RISE}, 0., 1.);
    vec3 p = mix(origin, apex, u);
    p.y = origin.y + (apex.y - origin.y) * u * (1.62 - .62 * u);
    p.xz += .013 * vec2(sin(t * 21. + seed), cos(t * 17. + seed)) * u * (1. - u) * 4.;
    return p;
  }
  vec3 flight(vec3 d, float a) {
    float e = (1. - exp(-motion.y * a)) / motion.y;
    vec3 p = apex + d * motion.x * e;
    p.y -= motion.z * (a - e) / motion.y * 1.6;
    p.xz += vec2(.036, .021) * a * a * .5;
    return p;
  }
  vec3 shed(vec3 d, float born, float a) {
    return climb(born) + d * a * .42 - vec3(0., .55 * a * a, 0.);
  }
  void main() {
    float role = strip.z, burst = age - ${RISE};
    light = vec3(0.);
    haze = 0.;
    shape = vec3(strip.xy, role);
    gl_Position = vec4(2., 2., 2., 1.);
    if (role > 2.5) {
      if (burst < 0.) return;
      vec3 centre = apex;
      float size, glow;
      if (role < 3.5) {
        size = .95 + burst * 1.9;
        glow = exp(-burst * 13.) * 3.4 + .16 * exp(-burst * 2.4);
        light = mix(vec3(1., .93, .8), tintA, smoothstep(0., .22, burst)) * glow;
      } else {
        float spread = 1. - exp(-burst * 1.5);
        centre += position * (.8 + 1.7 * spread) * vec3(1., .8, 1.) + vec3(.13, .035, .08) * burst;
        size = trait.w * (.4 + .75 * spread);
        float lit = exp(-burst * 2.1);
        light = (tintA * .52 + tintB * .14) * lit * .17;
        haze = .085 * smoothstep(0., .5, burst) * (1. - smoothstep(1.4, 4.2, burst));
        light += vec3(.10, .12, .17) * haze;
      }
      vec4 mv = viewMatrix * vec4(centre, 1.);
      mv.xy += strip.xy * size;
      gl_Position = projectionMatrix * mv;
      return;
    }
    float lead = step(strip.x, -.5), u = max(0., strip.x);
    vec3 p, q;
    float width = look.x * trait.w * 1.35, power = 0.;
    vec3 tint;
    if (role < .5) {
      if (burst < 0.) return;
      float life = trait.x;
      float cool = burst / life;
      if (cool > 1.35) return;
      float head = min(burst, life);
      float t = max(0., head - u * motion.w * (.5 + .5 * smoothstep(0., .8, burst)));
      vec3 d = tilt * position;
      p = flight(d, t);
      q = flight(d, max(0., t - .012));
      tint = trait.z > .5 ? tintB : tintA;
      // Magnesium white at ignition, then the salts, then a dull ember.
      tint = mix(vec3(1., .95, .86), tint, smoothstep(.01, .13, burst));
      tint = mix(tint, tintEnd, smoothstep(.6, .95, cool) * .8);
      tint = mix(tint, vec3(1., .42, .12), look.y * .55 * smoothstep(.1, .9, u));
      power = 2.3 * pow(1. - u, 1.3) * (1. - smoothstep(.62, 1., cool)) * smoothstep(1.35, .95, cool);
      power *= 1. + 2.4 * exp(-burst * 8.);
      float twinkle = hash(trait.y * 57. + floor(age * 31.) + floor(u * 23.) * 3.1);
      power *= mix(1., .22 + 1.75 * twinkle * twinkle, look.y * smoothstep(.0, .3, u + cool * .5));
      // Crackling stars burn out in a run of tiny separate flashes.
      float pop = step(.72, hash(trait.y * 131. + floor(age * 19. + trait.y * 7.)));
      float late = smoothstep(.45, .6, cool) * look.z;
      power = mix(power, pop * 9.5 * (1. - u) * step(cool, 1.08), late);
      tint = mix(tint, vec3(1., .93, .78), late * pop);
      width *= mix(1., 1.5, late * pop);
    } else if (role < 1.5) {
      float t = age - u * .46;
      if (age > ${RISE} + .46 || t < 0.) t = max(0., t);
      t = min(t, ${RISE});
      p = climb(t);
      q = climb(max(0., t - .012));
      float fade = 1. - smoothstep(${RISE} - .08, ${RISE} + .3, age);
      width = .0125 * (1. - .55 * u);
      tint = mix(vec3(1., .86, .58), vec3(1., .38, .1), smoothstep(0., .7, u));
      power = 5.2 * pow(1. - u, 2.2) * fade * (.75 + .5 * hash(floor(age * 40.) + floor(u * 13.)));
    } else {
      float born = trait.y * ${RISE}, a = age - born;
      if (a < 0. || a > trait.x) return;
      float t = max(0., a - u * .05);
      p = shed(position, born, t);
      q = shed(position, born, max(0., t - .012));
      width = .0052 * trait.w;
      tint = mix(vec3(1., .74, .34), vec3(1., .3, .07), a / trait.x);
      power = 4.4 * (1. - a / trait.x) * (1. - u) * (.4 + hash(trait.y * 17. + floor(age * 33.)));
    }
    vec4 clip = projectionMatrix * viewMatrix * vec4(p, 1.);
    vec4 back = projectionMatrix * viewMatrix * vec4(q, 1.);
    float aspect = projectionMatrix[1][1] / projectionMatrix[0][0];
    vec2 dir = (clip.xy / clip.w - back.xy / back.w) * vec2(aspect, 1.);
    float span = length(dir);
    dir = span > 1e-6 ? dir / span : vec2(0., 1.);
    // Never thinner than a pixel. Dim the ribbon instead.
    float pixels = width * projectionMatrix[1][1] / clip.w * tall * .5;
    float wide = max(pixels, 1.15);
    power *= mix(1., pixels / wide, .72);
    vec2 offset = (vec2(-dir.y, dir.x) * strip.y + dir * lead * 1.1) * wide * 2. / tall;
    clip.xy += offset / vec2(aspect, 1.) * clip.w;
    gl_Position = clip;
    shape.x = lead;
    light = tint * power * step(origin.y - .12, p.y);
  }`;

const fragmentShader = /* glsl */ `
  varying vec3 light;
  varying vec3 shape;
  varying float haze;
  void main() {
    float body;
    if (shape.z > 2.5) {
      float r = length(shape.xy);
      if (r > 1.) discard;
      body = shape.z < 3.5 ? pow(1. - r, 2.6) + .34 * pow(1. - r, 9.) : pow(1. - r * r, 3.4);
    } else {
      float r = length(vec2(shape.y, shape.x));
      body = exp(-r * r * 3.6) * (1. - smoothstep(.82, 1.02, r));
    }
    gl_FragColor = vec4(light * body, haze * body);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// The display colour of a shell. Very dark pieces burn silver.
function salts(hex) {
  const c = new THREE.Color(hex), top = Math.max(c.r, c.g, c.b), low = Math.min(c.r, c.g, c.b);
  if (top < 0.09) return new THREE.Color(0.8, 0.88, 1);
  c.multiplyScalar(1 / top);
  // Deepen the hue, since the brightest part always clips towards white.
  if ((top - low) / top > 0.25) c.setRGB(c.r ** 2.1, c.g ** 2.1, c.b ** 2.1);
  // Pure blue drifts to violet once it is tone mapped, so keep some green in it.
  if (c.b > c.r * 2) c.g = Math.max(c.g, 0.3 * c.b);
  return c;
}

const gold = new THREE.Color(1, 0.47, 0.08), silver = new THREE.Color(0.86, 0.92, 1), ember = new THREE.Color(1, 0.3, 0.06);

export const SHOW_LENGTH = 17.5;
export class Fireworks {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.renderOrder = 7;
    scene.add(this.group);
    // Bursts light the island. The lamps stay in the scene all the time,
    // because adding a light would rebuild every material mid-celebration.
    this.lamps = [0, 1].map(() => {
      const lamp = new THREE.PointLight('#ffffff', 0, 9, 1.35);
      scene.add(lamp);
      return lamp;
    });
    this.pool = [];
    this.reset();
  }

  reset() {
    for (const shell of this.pool) shell.mesh.visible = false;
    this.group.visible = false;
    this.launches = [];
    this.shots = [];
    this.live = [];
    this.winner = null;
    this.elapsed = 0;
    this.darken();
  }

  // Dusk falls for the show and lifts once the last embers are out.
  get dusk() {
    return this.shots.length > 0 && this.elapsed < SHOW_LENGTH - 2.6;
  }

  sync(state, hex) {
    if (state.phase !== 'ended' || state.winner == null) {
      if (this.winner != null) this.reset();
      return;
    }
    if (this.winner === state.winner) return;
    this.reset();
    this.winner = state.winner;
    const team = new THREE.Color(hex), main = salts(hex);
    const rand = makeRand(state.board.seed ^ (this.winner + 703));
    const towns = Object.entries(state.buildings).filter(([, b]) => b.owner === state.winner);
    this.launches = towns.map(([id, b]) => {
      const v = GEO.vertices[id];
      return { origin: new THREE.Vector3(v.x, TOP + (b.type === 'city' ? 0.46 : 0.29), v.y), team };
    });
    const n = this.launches.length;
    const fire = (i, at, kind, scale = 1) => {
      const { origin } = this.launches[i % n];
      const height = (1.7 + rand() * 1.15) * (0.86 + 0.16 * scale);
      // Lean in over the island, which keeps every burst inside the view.
      const drift = new THREE.Vector3((rand() - 0.5) * 0.8 - origin.x * 0.26, height, (rand() - 0.5) * 0.6 - origin.z * 0.26 + 0.2);
      const second = rand() < 0.5 ? gold : silver;
      const golden = kind === 'willow' || (kind === 'palm' && rand() < 0.5);
      this.shots.push({
        at, kind, scale: scale * (1.12 + rand() * 0.34), origin, apex: origin.clone().add(drift),
        a: golden ? gold : main, b: golden ? main : second, end: kind === 'willow' ? ember : kind === 'chrysanthemum' || golden ? gold : kind === 'crossette' ? silver : main, seed: rand() * 100, turn: rand() * TAU,
      });
    };
    // An opening salute from every town, rounds of single shells, then a finale.
    const names = ['peony', 'chrysanthemum', 'crossette', 'saturn', 'palm', 'willow'];
    for (let i = 0; i < n; i++) fire(i, 0.1 + (i * 1.25) / n, i % 3 === 1 ? 'chrysanthemum' : 'peony', 1.06);
    let k = Math.floor(rand() * 6);
    for (let t = 2; t < 9.7; t += 0.4 + rand() * 0.3) fire(Math.floor(rand() * n), t, names[k++ % 6]);
    for (let i = 0; i < Math.max(7, n + 3); i++) fire(i, 10.2 + i * 0.17, i % 2 ? 'peony' : 'crossette', 0.95);
    for (let i = 0; i < Math.max(4, n); i++) fire(i, 11.7 + i * 0.13, 'willow', 1.3);
    this.shots.sort((p, q) => p.at - q.at);
  }

  shell() {
    const idle = this.pool.find(s => !s.mesh.visible);
    if (idle) return idle;
    const uniforms = {
      origin: { value: new THREE.Vector3() }, apex: { value: new THREE.Vector3() }, age: { value: 0 }, tall: { value: 900 }, seed: { value: 0 },
      tintA: { value: new THREE.Color() }, tintB: { value: new THREE.Color() }, tintEnd: { value: new THREE.Color() },
      motion: { value: new THREE.Vector4() }, look: { value: new THREE.Vector4() }, tilt: { value: new THREE.Matrix3() },
    };
    // Sparks add light. Smoke also hides a little of what is behind it.
    const material = new THREE.ShaderMaterial({
      uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
    });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    mesh.onBeforeRender = (renderer) => {
      const target = renderer.getRenderTarget();
      uniforms.tall.value = target ? target.height : renderer.domElement.height;
    };
    this.group.add(mesh);
    const shell = { mesh, uniforms };
    this.pool.push(shell);
    return shell;
  }

  darken() {
    for (const lamp of this.lamps) lamp.intensity = 0;
    for (const f of air.flash.value) f.w = 0;
  }

  update(dt) {
    if (!this.shots.length) return;
    const before = this.elapsed;
    this.elapsed += dt;
    for (const shot of this.shots) {
      if (shot.at > this.elapsed) break;
      if (shot.at <= before && before > 0) continue;
      const spec = KINDS[shot.kind];
      if (this.elapsed - shot.at > RISE + spec.life + 2) continue;
      const shell = this.shell(), u = shell.uniforms, { scale } = shot;
      shell.mesh.geometry = template(shot.kind);
      shell.mesh.visible = true;
      u.origin.value.copy(shot.origin);
      u.apex.value.copy(shot.apex);
      u.tintA.value.copy(shot.a);
      u.tintB.value.copy(shot.b);
      u.tintEnd.value.copy(shot.end);
      u.seed.value = shot.seed;
      u.motion.value.set(spec.power * scale, spec.drag, spec.fall * 0.62, spec.trail);
      u.look.value.set(spec.width, spec.glitter, spec.crackle, spec.life);
      u.tilt.value.setFromMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.5 * Math.sin(shot.seed), shot.turn, 0.6 * Math.cos(shot.seed * 1.7))));
      this.live.push({ shell, shot, spec });
    }
    this.live = this.live.filter(({ shell, shot, spec }) => {
      const age = this.elapsed - shot.at;
      shell.uniforms.age.value = age;
      shell.mesh.visible = age < RISE + Math.max(spec.life * 1.2, 3.4);
      return shell.mesh.visible;
    });
    this.group.visible = this.live.length > 0;
    // The three brightest bursts reach the water, two of them the land.
    const glows = this.live.map(({ shot }) => {
      const b = this.elapsed - shot.at - RISE;
      return { shot, power: b < 0 ? 0 : 1.9 * Math.exp(-b * 8) + 0.72 * Math.exp(-b * 1.7) };
    }).sort((p, q) => q.power - p.power);
    air.flash.value.forEach((f, i) => {
      const g = glows[i];
      f.w = g?.power ?? 0;
      if (!g) return;
      f.set(g.shot.apex.x, g.shot.apex.y, g.shot.apex.z, g.power);
      air.flashTint.value[i].copy(g.shot.a).lerp(silver, 0.16);
      if (i > 1) return;
      this.lamps[i].position.copy(g.shot.apex);
      this.lamps[i].color.copy(air.flashTint.value[i]);
      this.lamps[i].intensity = g.power * 9;
    });
    if (this.elapsed > SHOW_LENGTH) {
      const { winner, launches, elapsed } = this;
      this.reset();
      Object.assign(this, { winner, launches, elapsed });
    }
  }
}
