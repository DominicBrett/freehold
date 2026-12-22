import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// Two real dice. Every throw is a small rigid-body simulation that runs to rest
// before it is shown. The result is known by then, so the dice are turned in
// the hand to make the face that lands upwards the one the game rolled.
const HALF = 0.5, ROUND = 0.13, CORE = HALF - ROUND;
const STEP = 1 / 240, GRAVITY = -34;
export const SETTLE = 0.92;
export const SLOTS = [-0.79, 0.79];

const up = new THREE.Vector3(0, 1, 0);
// A right-handed die: opposite faces always add up to seven.
const FACES = { 1: [0, 1, 0], 6: [0, -1, 0], 2: [0, 0, 1], 5: [0, 0, -1], 3: [1, 0, 0], 4: [-1, 0, 0] };
export const faceUp = (q) => {
  const v = up.clone().applyQuaternion(q.clone().invert());
  return Number(Object.keys(FACES).find(n => new THREE.Vector3(...FACES[n]).dot(v) > 0.9) ?? 0);
};

const corners = [];
for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) corners.push(new THREE.Vector3(x, y, z).multiplyScalar(CORE));

// Rounded corners roll over the table, and friction turns a slide into a tumble.
function toss(random) {
  const p = new THREE.Vector3(0, 1.7 + random() * 0.7, 0);
  const v = new THREE.Vector3((random() - 0.5) * 2.4, -1.5, -6.4 - random() * 2.2);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(random() * 6, random() * 6, random() * 6));
  const w = new THREE.Vector3(-9 - random() * 9, (random() - 0.5) * 12, (random() - 0.5) * 14);
  const r = new THREE.Vector3(), at = new THREE.Vector3(), slip = new THREE.Vector3(), turn = new THREE.Vector3(), dq = new THREE.Quaternion();
  const path = [];
  let calm = 0;
  for (let i = 0; i < 520; i++) {
    v.y += GRAVITY * STEP;
    for (const c of corners) {
      r.copy(c).applyQuaternion(q);
      const deep = ROUND - (p.y + r.y);
      if (deep <= 0) continue;
      r.y -= ROUND;
      p.y += deep * 0.32;
      // Unit mass; a cube has the same inertia about every axis.
      at.crossVectors(w, r).add(v);
      let push = 0;
      if (at.y < 0) {
        const lever = r.x * r.x + r.z * r.z;
        push = (-(at.y < -1.3 ? 1.36 : 1) * at.y) / (1 + 6 * lever);
        v.y += push;
        w.add(turn.set(-r.z * push, 0, r.x * push).multiplyScalar(6));
      }
      at.crossVectors(w, r).add(v);
      slip.set(-at.x, 0, -at.z);
      const speed = slip.length();
      if (speed > 1e-5) {
        slip.divideScalar(speed);
        const grip = Math.min(0.46 * push, speed / (1 + 6 * r.lengthSq()));
        v.addScaledVector(slip, grip);
        w.addScaledVector(turn.crossVectors(r, slip), 6 * grip);
      }
    }
    v.multiplyScalar(1 - 0.5 * STEP);
    w.multiplyScalar(1 - 1.2 * STEP);
    p.addScaledVector(v, STEP);
    const speed = w.length();
    if (speed > 1e-6) q.premultiply(dq.setFromAxisAngle(turn.copy(w).divideScalar(speed), speed * STEP)).normalize();
    path.push({ p: p.clone(), q: q.clone() });
    calm = speed < 0.55 && v.lengthSq() < 0.09 ? calm + 1 : 0;
    if (calm > 9) break;
  }
  const last = path[path.length - 1];
  const side = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(a => new THREE.Vector3(...a).applyQuaternion(last.q));
  const flat = Math.max(...side.map(a => Math.abs(a.y)));
  // Throws are shown at nearly the speed they were simulated at.
  return calm > 9 && flat > 0.995 && path.length > 165 && path.length < 330 ? path : null;
}

// Move and turn a finished throw so that it comes to rest square in its slot.
function place(path, x, value, random) {
  const end = path[path.length - 1];
  const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(end.q);
  if (Math.abs(axis.y) > 0.7) axis.set(0, 0, 1).applyQuaternion(end.q);
  const quarter = Math.PI / 2, yaw = Math.atan2(-axis.z, axis.x);
  const spare = yaw - Math.round(yaw / quarter) * quarter;
  const spin = new THREE.Quaternion().setFromAxisAngle(up, (random() - 0.5) * 0.44 - spare);
  const landed = up.clone().applyQuaternion(end.q.clone().invert());
  // Snap to the face's own axis before matching it with the rolled number.
  landed.set(...['x', 'y', 'z'].map(k => Math.round(landed[k]))).normalize();
  const face = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...FACES[value]), landed);
  const flat = end.q.clone().premultiply(new THREE.Quaternion().setFromUnitVectors(landed.clone().applyQuaternion(end.q), up));
  const n = path.length;
  return path.map(({ p, q }, i) => {
    // Ease out the last degree of tilt as the die settles.
    const level = Math.max(0, (i / (n - 1) - 0.75) * 4);
    return {
      p: p.clone().sub(end.p).applyQuaternion(spin).add(new THREE.Vector3(x, end.p.y + (HALF - end.p.y) * level, 0)),
      q: q.clone().slerp(flat, level ** 2).premultiply(spin).multiply(face),
    };
  });
}

export function throwDice(values, random = Math.random) {
  let best = null, room = -1;
  for (let i = 0; i < 60 && room < 1.42; i++) {
    const tosses = [toss(random), toss(random)];
    if (!tosses[0] || !tosses[1]) continue;
    const paths = tosses.map((path, k) => place(path, SLOTS[k], values[k], random));
    const n = Math.max(paths[0].length, paths[1].length);
    // Two solid cubes must never pass through each other on the way.
    let gap = Infinity;
    for (let j = 0; j < n; j += 3) {
      const [a, b] = paths.map(path => path[Math.min(path.length - 1, Math.floor((j / n) * path.length))].p);
      gap = Math.min(gap, a.distanceTo(b));
    }
    if (gap > room) { room = gap; best = paths; }
  }
  return best ?? SLOTS.map((x, k) => {
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...FACES[values[k]]), up);
    return [{ p: new THREE.Vector3(x, HALF, 0), q }];
  });
}

// Pips are drilled hollows. The shader works out the drilling from the
// position on the cube, which keeps them perfectly round at any size.
function dieMaterial(body, ink, gloss) {
  const material = new THREE.MeshPhysicalMaterial({ color: body, roughness: gloss, clearcoat: 1, clearcoatRoughness: 0.09, envMapIntensity: 0.9 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.ink = { value: new THREE.Color(ink) };
    shader.vertexShader = 'varying vec3 dieAt;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n dieAt = position;');
    shader.fragmentShader = `
      varying vec3 dieAt;
      uniform vec3 ink;
      uniform mat3 normalMatrix;
      vec3 drill;       // offset from the nearest pip, in the plane of its face
      float drilled;
      void pip(vec3 at) { float d = length(at); if (d < drilled) { drilled = d; drill = at; } }
      void face(vec2 p, float n, vec3 u, vec3 v) {
        const float gap = .232;
        if (mod(n, 2.) > .5) pip(p.x * u + p.y * v);
        for (float s = -1.; s < 2.; s += 2.) {
          vec2 a = p - s * gap, b = p - s * gap * vec2(1., -1.), c = p - s * gap * vec2(1., 0.);
          if (n > 1.5) pip(a.x * u + a.y * v);
          if (n > 3.5) pip(b.x * u + b.y * v);
          if (n > 5.5) pip(c.x * u + c.y * v);
        }
      }
    ` + shader.fragmentShader
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        drilled = 9.; drill = vec3(0.);
        vec3 w = abs(dieAt), X = vec3(1., 0., 0.), Y = vec3(0., 1., 0.), Z = vec3(0., 0., 1.);
        if (w.x > w.y && w.x > w.z) face(dieAt.zy, dieAt.x > 0. ? 3. : 4., Z, Y);
        else if (w.y > w.z) face(dieAt.xz, dieAt.y > 0. ? 1. : 6., X, Z);
        else face(dieAt.xy, dieAt.z > 0. ? 2. : 5., X, Y);
        const float bore = .093;
        float soft = fwidth(drilled) + .002;
        float hollow = 1. - smoothstep(bore - soft, bore + soft, drilled);
        diffuseColor.rgb = mix(diffuseColor.rgb, ink, hollow);
        // Edges catch a little more light where the varnish has worn.
        diffuseColor.rgb *= 1. + .1 * smoothstep(.36, .47, min(max(w.x, w.y), max(min(w.x, w.y), w.z)));`)
      .replace('#include <normal_fragment_begin>', `
        #include <normal_fragment_begin>
        float bowl = smoothstep(bore + soft, bore - soft, drilled) * min(1., drilled / bore);
        float lip = smoothstep(bore + .022, bore + .004, drilled) * (1. - hollow);
        normal = normalize(normal + normalize(normalMatrix * drill + 1e-6) * (lip * .5 - bowl * .95));
        nonPerturbedNormal = normal;`)
      .replace('#include <aomap_fragment>', `
        #include <aomap_fragment>
        float shade = 1. - .38 * hollow * (1. - .5 * drilled / bore);
        reflectedLight.indirectDiffuse *= shade; reflectedLight.directDiffuse *= shade;`);
  };
  return material;
}

const WIDTH = 460, HEIGHT = 330, PIXELS = 58;

export class DiceTray {
  constructor() {
    const renderer = this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(3, Math.max(2, devicePixelRatio * 1.6)));
    renderer.setSize(WIDTH, HEIGHT);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    this.canvas = renderer.domElement;
    this.canvas.setAttribute('aria-hidden', 'true');
    const scene = this.scene = new THREE.Scene();
    const studio = new THREE.PMREMGenerator(renderer);
    scene.environment = studio.fromScene(new RoomEnvironment(), 0.03).texture;
    scene.environmentIntensity = 0.62;
    studio.dispose();
    const key = new THREE.DirectionalLight('#ffedcf', 2.7);
    key.position.set(-3.4, 7, 3.2);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 16 });
    key.shadow.radius = 5;
    key.shadow.normalBias = 0.02;
    const rim = new THREE.DirectionalLight('#8fc8ff', 0.9);
    rim.position.set(4, 3, -4);
    const table = new THREE.Mesh(new THREE.PlaneGeometry(14, 14).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: '#00121b', opacity: 0.5 }));
    table.receiveShadow = true;
    const cube = new RoundedBoxGeometry(1, 1, 1, 7, ROUND);
    this.dice = [dieMaterial('#ead9b4', '#0d2029', 0.34), dieMaterial('#a3140f', '#ffe9c4', 0.26)].map(material => {
      const die = new THREE.Mesh(cube, material);
      die.castShadow = die.receiveShadow = true;
      return die;
    });
    scene.add(key, rim, table, ...this.dice);
    const lens = 24, tilt = 1.02;
    this.camera = new THREE.PerspectiveCamera(lens, WIDTH / HEIGHT, 1, 40);
    const distance = HEIGHT / PIXELS / 2 / Math.tan((lens * Math.PI) / 360);
    this.camera.position.set(0, HALF + Math.sin(tilt) * distance, Math.cos(tilt) * distance);
    this.camera.lookAt(0, HALF, 0);
    this.pose(throwDice([1, 1]), 1);
  }

  mount(el) {
    el.replaceChildren(this.canvas);
  }

  pose(paths, f) {
    this.dice.forEach((die, i) => {
      const path = paths[i], at = f * (path.length - 1), k = Math.min(path.length - 1, Math.floor(at));
      const a = path[k], b = path[Math.min(path.length - 1, k + 1)];
      die.position.lerpVectors(a.p, b.p, at - k);
      die.quaternion.slerpQuaternions(a.q, b.q, at - k);
    });
    this.renderer.render(this.scene, this.camera);
  }

  show(values, animate) {
    cancelAnimationFrame(this.request);
    const paths = throwDice(values);
    this.canvas.style.opacity = '';
    if (!animate) return this.pose(paths, 1);
    const start = performance.now();
    const step = () => {
      const f = Math.min(1, (performance.now() - start) / 1000 / SETTLE);
      this.canvas.style.opacity = Math.min(1, f * 9);
      this.pose(paths, f);
      if (f < 1) this.request = requestAnimationFrame(step);
    };
    step();
  }
}
