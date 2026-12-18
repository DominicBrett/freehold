// 3D board renderer for FREEHOLD.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GEO } from '../game/board.js';
import { RESOURCE_INFO, TERRAIN, PLAYER_COLORS } from '../game/constants.js';
import * as D from './geo.js';

const TILE_R = 0.955; // slight gap shows the sand grout between tiles
const TILE_TOP = 0.26;
const BASE_TOP = 0.16;

const TERRAIN_GROUND = {
  forest: ['#3c6a2c', '#4d7d36'],
  pasture: ['#86bf4e', '#9fd05e'],
  fields: ['#d6ad3e', '#e8c459'],
  hills: ['#b0603a', '#c4784a'],
  mountains: ['#7b8088', '#949aa2'],
  desert: ['#e2cc8e', '#ecd9a2'],
};

// Island outline: distance from the centre to the coast for a given angle.
const COAST_N = 256;
const COAST_MARGIN = 0.42;
function inHex(px, py, h) {
  const dx = Math.abs(px - h.x), dy = Math.abs(py - h.y);
  const k = Math.sqrt(3) / 2;
  return dx <= k && dx * 0.5 + dy * k <= k;
}
const COAST = (() => {
  const raw = [];
  for (let i = 0; i < COAST_N; i++) {
    const th = (i / COAST_N) * Math.PI * 2 - Math.PI;
    const c = Math.cos(th), sn = Math.sin(th);
    let last = 0;
    for (let t = 0; t < 7; t += 0.01) if (GEO.hexes.some((h) => inHex(c * t, sn * t, h))) last = t;
    raw.push(last);
  }
  // smooth so the beach is rounded rather than jagged
  const out = [];
  for (let i = 0; i < COAST_N; i++) {
    let sum = 0, w = 0;
    for (let k = -10; k <= 10; k++) {
      const wt = 1 - Math.abs(k) / 11;
      sum += raw[(i + k + COAST_N) % COAST_N] * wt;
      w += wt;
    }
    out.push(Math.max(raw[i], sum / w) + COAST_MARGIN);
  }
  return out;
})();
export function coastRadius(theta) {
  const f = ((theta + Math.PI) / (Math.PI * 2)) * COAST_N;
  const i = Math.floor(f);
  const a = COAST[((i % COAST_N) + COAST_N) % COAST_N], b = COAST[(((i + 1) % COAST_N) + COAST_N) % COAST_N];
  return a + (b - a) * (f - i);
}

export function colorHex(colorId) {
  return (PLAYER_COLORS.find((c) => c.id === colorId) || PLAYER_COLORS[0]).hex;
}

function easeOutBack(t) {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}
function easeOutBounce(t) {
  const n1 = 7.5625, d1 = 2.75;
  if (t < 1 / d1) return n1 * t * t;
  if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
  if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
  return n1 * (t -= 2.625 / d1) * t + 0.984375;
}

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function numberTexture(n) {
  return canvasTexture(256, 256, (g, w) => {
    const grd = g.createRadialGradient(w / 2, w / 2, 10, w / 2, w / 2, w / 2);
    grd.addColorStop(0, '#fbf3dc');
    grd.addColorStop(0.85, '#efe0b8');
    grd.addColorStop(1, '#c9ad78');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(w / 2, w / 2, w / 2 - 2, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(120,85,40,0.6)';
    g.lineWidth = 6;
    g.beginPath();
    g.arc(w / 2, w / 2, w / 2 - 12, 0, Math.PI * 2);
    g.stroke();
    const hot = n === 6 || n === 8;
    g.fillStyle = hot ? '#c0281e' : '#2e2418';
    g.font = `bold ${n >= 10 ? 112 : 128}px Georgia, 'Times New Roman', serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(n), w / 2, w / 2 - 14);
    const pips = 6 - Math.abs(7 - n);
    const gap = 22;
    for (let i = 0; i < pips; i++) {
      g.beginPath();
      g.arc(w / 2 + (i - (pips - 1) / 2) * gap, w / 2 + 70, 8, 0, Math.PI * 2);
      g.fill();
    }
  });
}

function harborTexture(type) {
  return canvasTexture(256, 256, (g, w) => {
    g.fillStyle = 'rgba(0,0,0,0)';
    g.fillRect(0, 0, w, w);
    g.fillStyle = '#f7ecd2';
    g.strokeStyle = '#6b4a2a';
    g.lineWidth = 10;
    g.beginPath();
    g.arc(w / 2, w / 2, w / 2 - 10, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (type === 'any') {
      g.fillStyle = '#2b3a55';
      g.font = 'bold 92px Georgia, serif';
      g.fillText('3:1', w / 2, w / 2 + 4);
    } else {
      g.font = '96px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
      g.fillText(RESOURCE_INFO[type].icon, w / 2, w / 2 - 22);
      g.fillStyle = '#2b3a55';
      g.font = 'bold 60px Georgia, serif';
      g.fillText('2:1', w / 2, w / 2 + 70);
    }
  });
}

function iconTexture(emoji) {
  return canvasTexture(128, 128, (g, w) => {
    g.font = '96px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(emoji, w / 2, w / 2 + 6);
  });
}

// ---------------------------------------------------------------------------

export class BoardView {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = canvasTexture(4, 512, (g, w, h) => {
      const grd = g.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, '#4f8fd0');
      grd.addColorStop(0.55, '#9fcbe8');
      grd.addColorStop(1, '#f3e2c0');
      g.fillStyle = grd;
      g.fillRect(0, 0, w, h);
    });
    this.scene.fog = new THREE.Fog('#bcd8e6', 26, 70);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.35;

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
    this.camera.position.set(0, 11.5, 9.2);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 0, 0.3);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 5.5;
    this.controls.maxDistance = 24;
    this.controls.maxPolarAngle = 1.22;
    this.controls.minPolarAngle = 0.15;
    this.controls.screenSpacePanning = true;
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    this.controls.addEventListener('change', () => this.clampPan());

    this.setupLights();
    this.setupOcean();
    this.setupAmbientLife();

    this.boardGroup = new THREE.Group();
    this.scene.add(this.boardGroup);
    this.piecesGroup = new THREE.Group();
    this.scene.add(this.piecesGroup);
    this.markerGroup = new THREE.Group();
    this.scene.add(this.markerGroup);
    this.fxGroup = new THREE.Group();
    this.scene.add(this.fxGroup);

    this.pieceMeshes = { buildings: new Map(), roads: new Map() };
    this.animations = [];
    this.animated = []; // {update(t, dt)}
    this.mode = null;
    this.hover = null;
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.t0 = performance.now();
    this.lastFrame = this.t0;
    this.materialCache = new Map();
    this.buildPieceGeometries();
    this.buildRaider();

    this.resize();
    window.addEventListener('resize', () => this.resize());
    canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    canvas.addEventListener('pointerdown', (e) => { this.downAt = [e.clientX, e.clientY]; });
    canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));

    this.running = true;
    this.renderer.setAnimationLoop(() => this.frame());
  }

  clampPan() {
    const t = this.controls.target;
    const r = Math.hypot(t.x, t.z);
    if (r > 4) {
      t.x *= 4 / r;
      t.z *= 4 / r;
    }
    t.y = Math.max(-0.5, Math.min(1.5, t.y));
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setupLights() {
    const hemi = new THREE.HemisphereLight('#dfefff', '#6b5a3a', 0.9);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight('#fff1d6', 2.6);
    sun.position.set(-7, 13, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -9; sc.right = 9; sc.top = 9; sc.bottom = -9; sc.near = 1; sc.far = 40;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 3;
    this.scene.add(sun);
    this.sun = sun;
    const fill = new THREE.DirectionalLight('#9ec4ff', 0.35);
    fill.position.set(6, 5, -8);
    this.scene.add(fill);
  }

  setupOcean() {
    const geo = new THREE.PlaneGeometry(160, 160, 220, 220);
    geo.rotateX(-Math.PI / 2);
    this.oceanUniforms = {
      uTime: { value: 0 },
      uSun: { value: new THREE.Vector3(-7, 13, 6).normalize() },
      uFogColor: { value: new THREE.Color('#bcd8e6') },
      uCam: { value: this.camera.position },
      uCoast: { value: null },
    };
    const data = new Uint8Array(COAST_N * 4);
    for (let i = 0; i < COAST_N; i++) {
      const v = Math.round((COAST[i] / 8) * 255);
      data[i * 4] = v; data[i * 4 + 1] = v; data[i * 4 + 2] = v; data[i * 4 + 3] = 255;
    }
    const coastTex = new THREE.DataTexture(data, COAST_N, 1, THREE.RGBAFormat);
    coastTex.wrapS = THREE.RepeatWrapping;
    coastTex.magFilter = THREE.LinearFilter;
    coastTex.minFilter = THREE.LinearFilter;
    coastTex.needsUpdate = true;
    this.oceanUniforms.uCoast.value = coastTex;
    const mat = new THREE.ShaderMaterial({
      uniforms: this.oceanUniforms,
      transparent: false,
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWorld;
        varying vec3 vNormal;
        float wave(vec2 p, vec2 d, float f, float s, float a) { return sin(dot(p, d) * f + uTime * s) * a; }
        void main() {
          vec3 p = position;
          float dist = length(p.xz);
          float calm = smoothstep(4.0, 9.0, dist);
          float h = 0.0;
          h += wave(p.xz, normalize(vec2(1.0, 0.3)), 0.9, 1.1, 0.07);
          h += wave(p.xz, normalize(vec2(-0.4, 1.0)), 1.4, 1.5, 0.045);
          h += wave(p.xz, normalize(vec2(0.7, -0.8)), 2.3, 2.1, 0.022);
          h *= mix(0.35, 1.0, calm);
          p.y = h - 0.02;
          float e = 0.05;
          vec2 q = p.xz;
          float hx = wave(q + vec2(e,0.), normalize(vec2(1.0, 0.3)), 0.9, 1.1, 0.07) + wave(q + vec2(e,0.), normalize(vec2(-0.4, 1.0)), 1.4, 1.5, 0.045);
          float hz = wave(q + vec2(0.,e), normalize(vec2(1.0, 0.3)), 0.9, 1.1, 0.07) + wave(q + vec2(0.,e), normalize(vec2(-0.4, 1.0)), 1.4, 1.5, 0.045);
          float h0 = wave(q, normalize(vec2(1.0, 0.3)), 0.9, 1.1, 0.07) + wave(q, normalize(vec2(-0.4, 1.0)), 1.4, 1.5, 0.045);
          vNormal = normalize(vec3(-(hx - h0) / e, 1.0, -(hz - h0) / e));
          vec4 world = modelMatrix * vec4(p, 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uSun;
        uniform vec3 uFogColor;
        uniform vec3 uCam;
        uniform sampler2D uCoast;
        varying vec3 vWorld;
        varying vec3 vNormal;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
        }
        void main() {
          float ang = atan(vWorld.z, vWorld.x);
          float coast = texture2D(uCoast, vec2((ang + 3.14159265) / 6.2831853, 0.5)).r * 8.0;
          float dist = length(vWorld.xz) - coast + 5.0; // re-based so the coastline sits at 5.0
          vec3 shallow = vec3(0.24, 0.78, 0.78);
          vec3 mid = vec3(0.07, 0.49, 0.66);
          vec3 deep = vec3(0.03, 0.22, 0.42);
          vec3 col = mix(shallow, mid, smoothstep(5.3, 7.0, dist));
          col = mix(col, deep, smoothstep(7.0, 16.0, dist));
          vec3 n = normalize(vNormal + vec3(vnoise(vWorld.xz * 3.0 + uTime * 0.3) - 0.5, 0.0, vnoise(vWorld.zx * 3.0 - uTime * 0.25) - 0.5) * 0.25);
          vec3 v = normalize(uCam - vWorld);
          float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
          col = mix(col, vec3(0.75, 0.88, 0.97), fres * 0.55);
          vec3 hlf = normalize(uSun + v);
          float spec = pow(max(dot(n, hlf), 0.0), 120.0);
          col += vec3(1.0, 0.95, 0.85) * spec * 0.9;
          // shoreline foam rings
          float shore = 5.1 + sin(uTime * 0.8) * 0.05;
          float foamBand = 1.0 - smoothstep(0.0, 0.32, abs(dist - shore - vnoise(vWorld.xz * 2.0) * 0.25));
          float foam2 = 1.0 - smoothstep(0.0, 0.12, abs(dist - shore - 0.55 - sin(uTime * 1.3 + dist) * 0.05));
          float fn = vnoise(vWorld.xz * 9.0 + uTime * 0.5);
          col = mix(col, vec3(0.96, 0.98, 1.0), clamp(foamBand * smoothstep(0.35, 0.7, fn) + foam2 * 0.35 * fn, 0.0, 0.85));
          float fogF = smoothstep(26.0, 70.0, length(uCam - vWorld));
          col = mix(col, uFogColor, fogF);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.ocean = new THREE.Mesh(geo, mat);
    this.ocean.position.y = 0;
    this.scene.add(this.ocean);
  }

  setupAmbientLife() {
    // drifting clouds that cast soft moving shadows
    const rand = D.makeRand(99);
    this.clouds = [];
    const cloudMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true, transparent: true, opacity: 0.92 });
    // shadow-only clouds drift over the island (never block the view); visible ones stay on the horizon
    const shadowMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    for (let i = 0; i < 10; i++) {
      const shadowOnly = i < 5;
      const parts = [];
      const n = 4 + Math.floor(rand() * 4);
      for (let k = 0; k < n; k++) {
        const s = 0.5 + rand() * 0.6;
        parts.push(D.at(D.jitterVerts(new THREE.IcosahedronGeometry(0.6, 1), 0.15, rand), (k - n / 2) * 0.55, rand() * 0.25, (rand() - 0.5) * 0.6, 0, s, s * 0.7));
      }
      const geo = D.finish(parts.map((p) => D.paint(p, '#ffffff', 0.03, rand)));
      const m = new THREE.Mesh(geo, shadowOnly ? shadowMat : cloudMat);
      m.castShadow = shadowOnly;
      if (shadowOnly) {
        m.position.set((rand() - 0.5) * 30, 7 + rand() * 2, (rand() - 0.5) * 12);
      } else {
        const a = rand() * Math.PI * 2;
        m.userData.orbit = { a, r: 20 + rand() * 8, y: 3 + rand() * 3 };
        m.scale.setScalar(2 + rand());
      }
      m.userData.speed = 0.25 + rand() * 0.3;
      this.scene.add(m);
      this.clouds.push(m);
    }
    // sailboats circling the island
    this.boats = [];
    const boatMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8 });
    for (let i = 0; i < 3; i++) {
      const hull = new THREE.CylinderGeometry(0.16, 0.08, 0.5, 6, 1);
      hull.rotateZ(Math.PI / 2);
      hull.scale(1, 0.5, 0.7);
      const sailColor = ['#f4efe2', '#e9d8b4', '#d9e4ef'][i];
      const sail = new THREE.BufferGeometry();
      sail.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.12, 0, 0, 0.62, 0, 0.26, 0.12, 0, 0, 0.12, 0, 0.26, 0.12, 0, 0, 0.62, 0], 3));
      const geo = D.finish([
        D.paint(hull, '#7a4b2a', 0.05, rand),
        D.paint(new THREE.CylinderGeometry(0.012, 0.012, 0.6, 4).translate(0, 0.35, 0), '#5a3a20'),
        D.paint(sail.translate(0.02, 0, 0), sailColor, 0.02),
      ]);
      const b = new THREE.Mesh(geo, boatMat);
      b.castShadow = true;
      b.userData = { r: 7.5 + i * 1.6, a: rand() * Math.PI * 2, speed: (0.04 + rand() * 0.03) * (i % 2 ? -1 : 1) };
      this.scene.add(b);
      this.boats.push(b);
    }
  }

  // ------------------------------------------------------------------------
  // Board construction
  // ------------------------------------------------------------------------

  setBoard(board) {
    if (this.boardKey === board.seed + ':' + JSON.stringify(board.harbors.map((h) => h.type))) return;
    this.boardKey = board.seed + ':' + JSON.stringify(board.harbors.map((h) => h.type));
    this.board = board;
    for (const child of [...this.boardGroup.children]) {
      this.boardGroup.remove(child);
      child.traverse?.((o) => { o.geometry?.dispose(); });
    }
    this.animated = this.animated.filter((a) => !a.board);
    const rand = D.makeRand(board.seed || 1);
    const statics = [];
    const vcMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0 });

    // island base: sand with rocky skirt
    statics.push(...this.islandBase(rand));

    this.tokenMeshes = [];
    this.hexHighlights = [];
    for (const h of GEO.hexes) {
      const tile = board.hexes[h.id];
      statics.push(...this.tileGeometry(h, tile.terrain, rand));
      statics.push(...this.decorations(h, tile.terrain, rand));
      if (tile.number) {
        const tok = new THREE.Mesh(
          new THREE.CylinderGeometry(0.27, 0.29, 0.05, 40),
          new THREE.MeshStandardMaterial({ color: '#c9ad78', roughness: 0.7 }),
        );
        const face = new THREE.Mesh(
          new THREE.CircleGeometry(0.27, 40).rotateX(-Math.PI / 2),
          new THREE.MeshStandardMaterial({ map: numberTexture(tile.number), roughness: 0.55 }),
        );
        face.position.y = 0.0255;
        face.receiveShadow = true;
        tok.add(face);
        tok.userData.face = face;
        tok.position.set(h.x, TILE_TOP + 0.05, h.y);
        tok.castShadow = true;
        tok.receiveShadow = true;
        tok.userData.hex = h.id;
        this.boardGroup.add(tok);
        this.tokenMeshes[h.id] = tok;
      }
    }
    statics.push(...this.harbors(board, rand));

    const mesh = new THREE.Mesh(D.finish(statics), vcMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.boardGroup.add(mesh);

    this.addHarborSigns(board);
    this.addWindmills(board, rand);
    this.addSmoke(board, rand);
    this.raider.visible = true;
    // a fresh board always starts with the Raider on the Dunes
    this.raiderHex = null;
    this.moveRaider(board.hexes.findIndex((t) => t.terrain === 'desert'), false);
  }

  islandBase(rand) {
    const out = [];
    const N = 128;
    const rings = [
      [0, BASE_TOP, '#e9d39a'],
      [0.3, BASE_TOP - 0.07, '#e3c98c'],
      [0.6, -0.12, '#d2b67a'],
      [1.3, -0.6, '#b89a62'],
    ];
    const pts = rings.map(([off, y]) => {
      const ring = [];
      for (let i = 0; i < N; i++) {
        const th = (i / N) * Math.PI * 2 - Math.PI;
        const r = coastRadius(th) + off + (off > 0 ? D.noise2(Math.cos(th) * 3, Math.sin(th) * 3) * 0.06 : 0);
        ring.push([Math.cos(th) * r, y, Math.sin(th) * r]);
      }
      return ring;
    });
    const pos = [];
    for (let i = 0; i < N; i++) {
      const p = pts[0][i], q = pts[0][(i + 1) % N];
      pos.push(0, BASE_TOP, 0, ...q, ...p);
    }
    const capGeo = new THREE.BufferGeometry();
    capGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.push(D.paint(capGeo, '#e9d39a', 0.03, rand));
    for (let k = 0; k < pts.length - 1; k++) {
      const p2 = [];
      for (let i = 0; i < N; i++) {
        const p = pts[k][i], q = pts[k][(i + 1) % N], c = pts[k + 1][i], d = pts[k + 1][(i + 1) % N];
        p2.push(...p, ...q, ...c, ...q, ...d, ...c);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p2, 3));
      out.push(D.paint(g, rings[k + 1][2], 0.05, rand));
    }
    // pebbles and dune grass along the beach
    for (let i = 0; i < 46; i++) {
      const th = rand() * Math.PI * 2 - Math.PI;
      const r = coastRadius(th) - 0.05 - rand() * 0.25;
      out.push(...D.rock(rand, Math.cos(th) * r, BASE_TOP - 0.02, Math.sin(th) * r, 0.5 + rand() * 0.8, '#a39a8c'));
    }
    for (let i = 0; i < 16; i++) {
      const th = rand() * Math.PI * 2 - Math.PI;
      const r = coastRadius(th) - 0.1 - rand() * 0.2;
      out.push(...D.bush(rand, Math.cos(th) * r, BASE_TOP - 0.02, Math.sin(th) * r, 0.9, 0.22));
    }
    return out;
  }

  tileGeometry(h, terrain, rand) {
    const [c1, c2] = TERRAIN_GROUND[terrain].map((c) => new THREE.Color(c));
    const N = 5; // subdivisions per sector
    const corners = [];
    for (let i = 0; i < 6; i++) {
      const a = ((60 * i - 30) * Math.PI) / 180;
      corners.push([Math.cos(a) * TILE_R, Math.sin(a) * TILE_R]);
    }
    const heightAt = (x, z) => {
      const r = Math.hypot(x, z) / TILE_R;
      const edge = Math.max(0, 1 - Math.pow(r, 4));
      let amp = 0.018;
      if (terrain === 'hills') amp = 0.04;
      if (terrain === 'mountains') amp = 0.05;
      if (terrain === 'desert') amp = 0.03;
      return TILE_TOP + D.noise2((h.x + x) * 2.2, (h.y + z) * 2.2) * amp * edge;
    };
    const positions = [];
    for (let s = 0; s < 6; s++) {
      const A = [0, 0];
      const B = corners[s];
      const C = corners[(s + 1) % 6];
      const P = (i, j) => {
        // barycentric lattice point: i along AB, j along AC
        const x = A[0] + (B[0] - A[0]) * (i / N) + (C[0] - B[0]) * (j / N);
        const z = A[1] + (B[1] - A[1]) * (i / N) + (C[1] - B[1]) * (j / N);
        return [x, heightAt(x, z), z];
      };
      for (let i = 0; i < N; i++) {
        for (let j = 0; j <= i; j++) {
          const p1 = P(i, j), p2 = P(i + 1, j), p3 = P(i + 1, j + 1);
          positions.push(...p1, ...p3, ...p2);
          if (j < i) {
            const p4 = P(i, j + 1);
            positions.push(...p1, ...p4, ...p3);
          }
        }
      }
    }
    const top = new THREE.BufferGeometry();
    top.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const stripeDir = rand() * Math.PI;
    const colorFn = (x, y, z) => {
      const n = D.noise2((h.x + x) * 3.3, (h.y + z) * 3.3) * 0.5 + 0.5;
      const c = c1.clone().lerp(c2, n);
      if (terrain === 'fields') {
        const s = Math.sin((x * Math.cos(stripeDir) + z * Math.sin(stripeDir)) * 22);
        c.offsetHSL(0, 0, s > 0 ? 0.04 : -0.04);
      }
      if (terrain === 'mountains' && y > TILE_TOP + 0.02) c.offsetHSL(0, 0, 0.06);
      return c;
    };
    const topPainted = D.paint(top, colorFn, 0.05, rand).translate(h.x, 0, h.y);
    // side walls (soil)
    const side = new THREE.CylinderGeometry(TILE_R, TILE_R * 1.01, TILE_TOP - BASE_TOP + 0.04, 6, 1, true);
    side.rotateY(Math.PI / 6 + Math.PI / 2);
    // CylinderGeometry corners start at +z; rotate to match pointy-top corners at -30°
    const sidePainted = D.paint(side.translate(h.x, (TILE_TOP + BASE_TOP) / 2 - 0.02, h.y), terrain === 'desert' ? '#c9ad72' : '#6e5136', 0.05, rand);
    return [topPainted, sidePainted];
  }

  decorations(h, terrain, rand) {
    const out = [];
    const spots = [];
    const pick = (minR, maxR, minGap) => {
      for (let t = 0; t < 40; t++) {
        const a = rand() * Math.PI * 2;
        const r = minR + Math.sqrt(rand()) * (maxR - minR);
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        // stay away from corners (building spots) and edges (roads)
        let ok = true;
        for (let i = 0; i < 6; i++) {
          const ca = ((60 * i - 30) * Math.PI) / 180;
          if (Math.hypot(x - Math.cos(ca) * 0.95, z - Math.sin(ca) * 0.95) < 0.3) ok = false;
        }
        if (!ok) continue;
        if (spots.some((s) => Math.hypot(s[0] - x, s[1] - z) < minGap)) continue;
        spots.push([x, z]);
        return [h.x + x, h.y + z];
      }
      return null;
    };
    const y = (x, z) => TILE_TOP + D.noise2(x * 2.2, z * 2.2) * 0.012;
    const place = (fn, minR, maxR, gap, ...args) => {
      const p = pick(minR, maxR, gap);
      if (p) out.push(...fn(rand, p[0], y(p[0], p[1]), p[1], ...args));
      return p;
    };
    switch (terrain) {
      case 'forest':
        for (let i = 0; i < 16; i++) place(D.conifer, 0.36, 0.76, 0.12, 0.85 + rand() * 0.5);
        for (let i = 0; i < 4; i++) place(D.roundTree, 0.36, 0.75, 0.13, 0.9 + rand() * 0.3);
        for (let i = 0; i < 4; i++) place(D.rock, 0.36, 0.75, 0.08, 0.6);
        break;
      case 'pasture':
        for (let i = 0; i < 4; i++) place(D.sheep, 0.38, 0.7, 0.14);
        for (let i = 0; i < 5; i++) place(D.bush, 0.38, 0.76, 0.1);
        for (let i = 0; i < 14; i++) place(D.flower, 0.34, 0.78, 0.04);
        place(D.fence, 0.45, 0.62, 0.2, 0.3, rand() * Math.PI);
        place(D.roundTree, 0.45, 0.72, 0.15, 0.9);
        break;
      case 'fields': {
        const ang = rand() * Math.PI;
        for (let gx = -0.8; gx <= 0.8; gx += 0.075) {
          for (let gz = -0.8; gz <= 0.8; gz += 0.11) {
            const x = gx * Math.cos(ang) - gz * Math.sin(ang);
            const z = gx * Math.sin(ang) + gz * Math.cos(ang);
            const r = Math.hypot(x, z);
            if (r < 0.36 || r > 0.74) continue;
            let near = false;
            for (let i = 0; i < 6; i++) {
              const ca = ((60 * i - 30) * Math.PI) / 180;
              if (Math.hypot(x - Math.cos(ca) * 0.95, z - Math.sin(ca) * 0.95) < 0.3) near = true;
            }
            if (near || rand() < 0.08) continue;
            out.push(...D.wheat(rand, h.x + x + (rand() - 0.5) * 0.02, TILE_TOP, h.y + z + (rand() - 0.5) * 0.02));
          }
        }
        break;
      }
      case 'hills':
        for (let i = 0; i < 4; i++) place(D.claymound, 0.4, 0.68, 0.22, 0.7 + rand() * 0.4);
        place(D.bricks, 0.4, 0.7, 0.15);
        place(D.bricks, 0.4, 0.7, 0.15);
        for (let i = 0; i < 3; i++) place(D.bush, 0.4, 0.76, 0.1, 1, 0.18);
        break;
      case 'mountains':
        place(D.peak, 0.42, 0.55, 0.36, 1.05 + rand() * 0.2);
        place(D.peak, 0.42, 0.6, 0.36, 0.8 + rand() * 0.2);
        place(D.peak, 0.45, 0.66, 0.3, 0.6 + rand() * 0.2);
        for (let i = 0; i < 6; i++) place(D.rock, 0.36, 0.76, 0.08, 0.7 + rand() * 0.6, '#7f838c');
        break;
      case 'desert':
        for (let i = 0; i < 4; i++) place(D.dune, 0.35, 0.65, 0.25, 0.7 + rand() * 0.5);
        for (let i = 0; i < 3; i++) place(D.cactus, 0.38, 0.74, 0.15);
        for (let i = 0; i < 5; i++) place(D.rock, 0.36, 0.76, 0.08, 0.7, '#b8a27a');
        break;
    }
    // remember free spots for animated props
    h._spots = spots;
    return out;
  }

  harbors(board, rand) {
    const out = [];
    this.harborInfo = [];
    for (const hb of board.harbors) {
      const e = GEO.edges[hb.edge];
      const hex = GEO.hexes[e.hexes[0]];
      const dx = e.x - hex.x, dz = e.y - hex.y;
      const len = Math.hypot(dx, dz);
      const nx = dx / len, nz = dz / len;
      const dock = { x: hex.x + nx * 1.75, z: hex.y + nz * 1.75 };
      const ang = Math.atan2(nz, nx);
      // platform
      const plat = new THREE.BoxGeometry(0.42, 0.05, 0.42);
      out.push(D.paint(plat, '#8a6238', 0.08, rand).rotateY(-ang).translate(dock.x, 0.18, dock.z));
      for (const [px, pz] of [[0.18, 0.18], [0.18, -0.18], [-0.18, 0.18], [-0.18, -0.18]]) {
        const rx = px * Math.cos(-ang) - pz * Math.sin(-ang);
        const rz = px * Math.sin(-ang) + pz * Math.cos(-ang);
        out.push(D.paint(new THREE.CylinderGeometry(0.025, 0.025, 0.45, 6), '#5d3e22').translate(dock.x + rx, -0.05, dock.z + rz));
      }
      // boardwalks to both vertices
      for (const vid of [e.a, e.b]) {
        const v = GEO.vertices[vid];
        const sx = dock.x, sz = dock.z;
        const ex = v.x + (dock.x - v.x) * 0.18, ez = v.y + (dock.z - v.y) * 0.18;
        const L = Math.hypot(ex - sx, ez - sz);
        const walk = new THREE.BoxGeometry(L, 0.025, 0.09);
        const a = Math.atan2(ez - sz, ex - sx);
        out.push(D.paint(walk, '#9b7146', 0.06, rand).rotateY(-a).translate((sx + ex) / 2, 0.18, (sz + ez) / 2));
        for (const f of [0.3, 0.65]) {
          out.push(D.paint(new THREE.CylinderGeometry(0.015, 0.015, 0.34, 5), '#5d3e22').translate(sx + (ex - sx) * f, 0.02, sz + (ez - sz) * f));
        }
      }
      this.harborInfo.push({ ...dock, type: hb.type, ang });
    }
    return out;
  }

  addHarborSigns(board) {
    for (const hi of this.harborInfo) {
      const tex = harborTexture(hi.type);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
      sprite.scale.set(0.42, 0.42, 1);
      sprite.position.set(hi.x, 0.64, hi.z);
      this.boardGroup.add(sprite);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.3, 5), new THREE.MeshStandardMaterial({ color: '#5d3e22' }));
      post.position.set(hi.x, 0.36, hi.z);
      post.castShadow = true;
      this.boardGroup.add(post);
    }
  }

  addWindmills(board, rand) {
    const bladeMat = new THREE.MeshStandardMaterial({ color: '#f1e6cf', roughness: 0.9, flatShading: true });
    const baseMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85 });
    GEO.hexes.forEach((h) => {
      if (board.hexes[h.id].terrain !== 'fields') return;
      // find a spot not overlapping wheat: use angle between center and a corner gap
      const a = rand() * Math.PI * 2;
      const r = 0.56;
      const x = h.x + Math.cos(((60 * Math.floor(rand() * 6)) * Math.PI) / 180) * r;
      const z = h.y + Math.sin(((60 * Math.floor(rand() * 6)) * Math.PI) / 180) * r;
      const base = new THREE.Mesh(D.finish(D.windmillBase(rand, 0, 0, 0)), baseMat);
      base.position.set(x, TILE_TOP, z);
      base.castShadow = true;
      this.boardGroup.add(base);
      const blades = new THREE.Group();
      for (let i = 0; i < 4; i++) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.2, 0.006), bladeMat);
        b.position.y = 0.1;
        const arm = new THREE.Group();
        arm.add(b);
        arm.rotation.z = (i * Math.PI) / 2;
        blades.add(arm);
      }
      const faceAng = Math.atan2(z - h.y, x - h.x);
      blades.position.set(x + Math.cos(faceAng) * 0.075, TILE_TOP + 0.22, z + Math.sin(faceAng) * 0.075);
      blades.rotation.y = -faceAng + Math.PI / 2;
      blades.traverse((o) => (o.castShadow = true));
      this.boardGroup.add(blades);
      const speed = 0.8 + rand() * 0.6;
      this.animated.push({ board: true, update: (t) => { blades.children.forEach((arm, i) => (arm.rotation.z = t * speed + (i * Math.PI) / 2)); } });
      void a;
    });
  }

  addSmoke(board, rand) {
    const smokeTex = canvasTexture(64, 64, (g, w) => {
      const grd = g.createRadialGradient(w / 2, w / 2, 2, w / 2, w / 2, w / 2);
      grd.addColorStop(0, 'rgba(255,255,255,0.9)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, w, w);
    });
    this.smokeTex = smokeTex;
    const baseMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85 });
    GEO.hexes.forEach((h) => {
      if (board.hexes[h.id].terrain !== 'hills') return;
      const k = Math.floor(rand() * 6);
      const ang = ((60 * k) * Math.PI) / 180;
      const x = h.x + Math.cos(ang) * 0.55, z = h.y + Math.sin(ang) * 0.55;
      const kiln = new THREE.Mesh(D.finish(D.kiln(rand, 0, 0, 0)), baseMat);
      kiln.position.set(x, TILE_TOP, z);
      kiln.castShadow = true;
      this.boardGroup.add(kiln);
      const puffs = [];
      for (let i = 0; i < 6; i++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, color: '#d8d2cc', transparent: true, depthWrite: false }));
        this.boardGroup.add(s);
        puffs.push({ s, off: i / 6 });
      }
      this.animated.push({
        board: true,
        update: (t) => {
          for (const p of puffs) {
            const f = (t * 0.25 + p.off) % 1;
            p.s.position.set(x + 0.03 + Math.sin(f * 4 + p.off * 9) * 0.04 + f * 0.1, TILE_TOP + 0.22 + f * 0.6, z);
            const sc = 0.06 + f * 0.18;
            p.s.scale.set(sc, sc, 1);
            p.s.material.opacity = (1 - f) * 0.55;
          }
        },
      });
    });
  }

  // ------------------------------------------------------------------------
  // Pieces
  // ------------------------------------------------------------------------

  buildPieceGeometries() {
    const shade = (geo, k) => D.paint(geo, new THREE.Color(k, k, k), 0.0);
    const roof = (w, d, hgt) => {
      const shape = new THREE.Shape();
      shape.moveTo(-w / 2, 0);
      shape.lineTo(w / 2, 0);
      shape.lineTo(0, hgt);
      shape.closePath();
      const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
      g.translate(0, 0, -d / 2);
      return g;
    };
    this.geoSettlement = D.finish([
      shade(new THREE.BoxGeometry(0.17, 0.12, 0.15).translate(0, 0.06, 0), 1),
      shade(roof(0.21, 0.17, 0.1).translate(0, 0.12, 0), 0.62),
      shade(new THREE.BoxGeometry(0.03, 0.06, 0.03).translate(0.05, 0.19, 0.03), 0.4),
      shade(new THREE.BoxGeometry(0.035, 0.06, 0.005).translate(0, 0.03, 0.077), 0.3),
    ]);
    this.geoCity = D.finish([
      shade(new THREE.BoxGeometry(0.26, 0.13, 0.17).translate(0.02, 0.065, 0), 1),
      shade(roof(0.3, 0.19, 0.09).translate(0.02, 0.13, 0), 0.62),
      shade(new THREE.BoxGeometry(0.11, 0.26, 0.11).translate(-0.1, 0.13, 0), 0.92),
      shade(new THREE.ConeGeometry(0.09, 0.13, 4).rotateY(Math.PI / 4).translate(-0.1, 0.325, 0), 0.6),
      shade(new THREE.BoxGeometry(0.03, 0.05, 0.005).translate(-0.1, 0.17, 0.056), 0.25),
      shade(new THREE.BoxGeometry(0.04, 0.065, 0.005).translate(0.06, 0.033, 0.087), 0.3),
    ]);
    this.geoRoad = D.finish([shade(new THREE.BoxGeometry(0.62, 0.075, 0.11).translate(0, 0.037, 0), 1)]);
  }

  playerMaterial(colorId, ghost = false) {
    const key = colorId + (ghost ? ':g' : '');
    let m = this.materialCache.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color: colorHex(colorId),
        vertexColors: true,
        flatShading: true,
        roughness: 0.55,
        metalness: 0.05,
        transparent: ghost,
        opacity: ghost ? 0.55 : 1,
        emissive: ghost ? new THREE.Color(colorHex(colorId)) : new THREE.Color(0),
        emissiveIntensity: ghost ? 0.25 : 0,
        depthWrite: !ghost,
      });
      this.materialCache.set(key, m);
    }
    return m;
  }

  pieceMesh(kind, colorId, ghost = false) {
    const geo = kind === 'city' ? this.geoCity : kind === 'road' ? this.geoRoad : this.geoSettlement;
    const m = new THREE.Mesh(geo, this.playerMaterial(colorId, ghost));
    if (kind !== 'road') m.scale.setScalar(1.35);
    m.castShadow = !ghost;
    m.receiveShadow = !ghost;
    return m;
  }

  placeVertexMesh(m, vid) {
    const v = GEO.vertices[vid];
    m.position.set(v.x, TILE_TOP, v.y);
    m.rotation.y = -Math.atan2(v.y, v.x) + Math.PI / 2 + ((vid * 37) % 7) * 0.12;
  }

  placeEdgeMesh(m, eid) {
    const e = GEO.edges[eid];
    const a = GEO.vertices[e.a], b = GEO.vertices[e.b];
    m.position.set(e.x, TILE_TOP, e.y);
    m.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);
  }

  // Sync rendered pieces with a game state.
  syncState(state) {
    if (!state) return;
    this.setBoard(state.board);
    const colorOf = (p) => state.players[p].color;
    // buildings
    const seen = new Set();
    for (const [vidS, b] of Object.entries(state.buildings)) {
      const vid = Number(vidS);
      seen.add(vid);
      const cur = this.pieceMeshes.buildings.get(vid);
      const key = b.type + ':' + b.owner;
      if (cur && cur.userData.key === key) continue;
      if (cur) this.piecesGroup.remove(cur);
      const m = this.pieceMesh(b.type, colorOf(b.owner));
      m.userData.key = key;
      this.placeVertexMesh(m, vid);
      this.piecesGroup.add(m);
      this.pieceMeshes.buildings.set(vid, m);
      if (this.animateNew) this.dropIn(m);
    }
    for (const [vid, m] of this.pieceMeshes.buildings) {
      if (!seen.has(vid)) {
        this.piecesGroup.remove(m);
        this.pieceMeshes.buildings.delete(vid);
      }
    }
    const seenR = new Set();
    for (const [eidS, owner] of Object.entries(state.roads)) {
      const eid = Number(eidS);
      seenR.add(eid);
      if (this.pieceMeshes.roads.has(eid)) continue;
      const m = this.pieceMesh('road', colorOf(owner));
      this.placeEdgeMesh(m, eid);
      this.piecesGroup.add(m);
      this.pieceMeshes.roads.set(eid, m);
      if (this.animateNew) this.dropIn(m);
    }
    for (const [eid, m] of this.pieceMeshes.roads) {
      if (!seenR.has(eid)) {
        this.piecesGroup.remove(m);
        this.pieceMeshes.roads.delete(eid);
      }
    }
    this.moveRaider(state.raider, this.animateNew);
    this.animateNew = true;
  }

  clearPieces() {
    for (const m of this.pieceMeshes.buildings.values()) this.piecesGroup.remove(m);
    for (const m of this.pieceMeshes.roads.values()) this.piecesGroup.remove(m);
    this.pieceMeshes.buildings.clear();
    this.pieceMeshes.roads.clear();
    this.animateNew = false;
    this.raiderHex = null;
  }

  dropIn(m) {
    const y0 = m.position.y;
    m.position.y = y0 + 1.6;
    const start = performance.now();
    this.animations.push((now) => {
      const t = Math.min(1, (now - start) / 550);
      m.position.y = y0 + 1.6 * (1 - easeOutBounce(t));
      if (t >= 1) {
        this.dust(m.position.x, y0, m.position.z);
        return true;
      }
      return false;
    });
  }

  dust(x, y, z) {
    const tex = this.smokeTex;
    for (let i = 0; i < 7; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: '#e8dcc4', transparent: true, depthWrite: false }));
      s.position.set(x, y + 0.03, z);
      this.fxGroup.add(s);
      const a = (i / 7) * Math.PI * 2;
      const start = performance.now();
      this.animations.push((now) => {
        const t = Math.min(1, (now - start) / 600);
        s.position.set(x + Math.cos(a) * t * 0.25, y + 0.03 + t * 0.08, z + Math.sin(a) * t * 0.25);
        const sc = 0.08 + t * 0.12;
        s.scale.set(sc, sc, 1);
        s.material.opacity = (1 - t) * 0.8;
        if (t >= 1) {
          this.fxGroup.remove(s);
          s.material.dispose();
          return true;
        }
        return false;
      });
    }
  }

  buildRaider() {
    const rand = D.makeRand(7);
    const g = new THREE.Group();
    const robe = new THREE.Mesh(
      D.finish([
        D.paint(new THREE.ConeGeometry(0.13, 0.36, 8).translate(0, 0.18, 0), '#26232b', 0.06, rand),
        D.paint(new THREE.SphereGeometry(0.085, 8, 6).translate(0, 0.38, 0), '#1c1a20', 0.06, rand),
        D.paint(new THREE.ConeGeometry(0.075, 0.12, 8).translate(0, 0.47, -0.02), '#26232b', 0.06, rand),
        D.paint(new THREE.TorusGeometry(0.1, 0.018, 4, 10).rotateX(Math.PI / 2).translate(0, 0.21, 0), '#6b3d24'),
      ]),
      new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8 }),
    );
    robe.castShadow = true;
    g.add(robe);
    const eyeMat = new THREE.MeshStandardMaterial({ color: '#ff5533', emissive: '#ff3311', emissiveIntensity: 2.5 });
    for (const dx of [-0.03, 0.03]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 4), eyeMat);
      eye.position.set(dx, 0.39, 0.075);
      g.add(eye);
    }
    const glow = new THREE.PointLight('#ff6a3a', 0.6, 1.2);
    glow.position.set(0, 0.4, 0.15);
    g.add(glow);
    g.visible = false;
    this.raider = g;
    this.scene.add(g);
    this.raiderHex = null;
  }

  raiderPos(hex) {
    const h = GEO.hexes[hex];
    return new THREE.Vector3(h.x + 0.3, TILE_TOP, h.y + 0.12);
  }

  moveRaider(hex, animate) {
    if (hex == null) return;
    if (this.raiderHex === hex) return;
    const prevHex = this.raiderHex;
    this.raiderHex = hex;
    const to = this.raiderPos(hex);
    this.tokenMeshes?.forEach((t, i) => {
      if (!t) return;
      t.userData.face.material.color.set(i === hex ? '#7d7466' : '#ffffff');
    });
    if (!animate || prevHex == null) {
      this.raider.position.copy(to);
      return;
    }
    const from = this.raider.position.clone();
    const start = performance.now();
    this.animations.push((now) => {
      const t = Math.min(1, (now - start) / 900);
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      this.raider.position.lerpVectors(from, to, e);
      this.raider.position.y = TILE_TOP + Math.sin(t * Math.PI) * 1.4;
      this.raider.rotation.y = t * Math.PI * 2;
      if (t >= 1) {
        this.dust(to.x, TILE_TOP, to.z);
        return true;
      }
      return false;
    });
  }

  // ------------------------------------------------------------------------
  // Interaction modes: highlight valid spots, ghost preview, pick
  // ------------------------------------------------------------------------

  setMode(mode) {
    // mode: {kind:'vertex'|'edge'|'hex', ids:[...], ghost:'settlement'|'city'|'road'|null, color, onPick}
    for (const c of [...this.markerGroup.children]) this.markerGroup.remove(c);
    this.mode = mode;
    this.hover = null;
    this.canvas.style.cursor = '';
    if (!mode) return;
    const col = new THREE.Color(mode.color ? colorHex(mode.color) : '#ffffff');
    const markerMat = new THREE.MeshBasicMaterial({ color: col.clone().lerp(new THREE.Color('#ffffff'), 0.35), transparent: true, opacity: 0.9, depthWrite: false, depthTest: false });
    const coreMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, depthWrite: false, depthTest: false });
    this.markerMat = markerMat;
    for (const id of mode.ids) {
      let marker;
      if (mode.kind === 'vertex') {
        marker = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.03, 8, 28), markerMat);
        marker.rotation.x = Math.PI / 2;
        const core = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 10), coreMat);
        core.renderOrder = 6;
        marker.add(core);
        const v = GEO.vertices[id];
        marker.position.set(v.x, TILE_TOP + 0.1, v.y);
        const hit = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
        marker.add(hit);
        hit.userData.pickId = id;
      } else if (mode.kind === 'edge') {
        marker = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.1), markerMat);
        this.placeEdgeMesh(marker, id);
        marker.position.y = TILE_TOP + 0.07;
        const hit = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.25, 0.25), new THREE.MeshBasicMaterial({ visible: false }));
        marker.add(hit);
        hit.userData.pickId = id;
      } else if (mode.kind === 'hex') {
        marker = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.86, 6, 1), markerMat);
        marker.rotation.x = -Math.PI / 2;
        marker.rotation.z = Math.PI / 6;
        const h = GEO.hexes[id];
        marker.position.set(h.x, TILE_TOP + 0.09, h.y);
        const hit = new THREE.Mesh(new THREE.CircleGeometry(0.85, 6), new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }));
        marker.add(hit);
        hit.userData.pickId = id;
      }
      marker.userData.pickId = id;
      marker.renderOrder = 5;
      this.markerGroup.add(marker);
    }
    if (mode.ghost) {
      this.ghost = this.pieceMesh(mode.ghost, mode.color, true);
      this.ghost.visible = false;
      this.markerGroup.add(this.ghost);
    } else this.ghost = null;
  }

  pickAt(e) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.markerGroup.children, true);
    for (const h of hits) {
      let o = h.object;
      while (o && o.userData.pickId == null) o = o.parent;
      if (o && o !== this.ghost) return o.userData.pickId;
    }
    return null;
  }

  onPointerMove(e) {
    if (!this.mode) return;
    const id = this.pickAt(e);
    if (id === this.hover) return;
    this.hover = id;
    this.canvas.style.cursor = id != null ? 'pointer' : '';
    if (this.ghost) {
      if (id == null) this.ghost.visible = false;
      else {
        this.ghost.visible = true;
        if (this.mode.kind === 'vertex') this.placeVertexMesh(this.ghost, id);
        else if (this.mode.kind === 'edge') this.placeEdgeMesh(this.ghost, id);
      }
    }
    if (id != null && this.onHover) this.onHover();
  }

  onPointerUp(e) {
    if (!this.mode || !this.downAt) return;
    if (Math.hypot(e.clientX - this.downAt[0], e.clientY - this.downAt[1]) > 6) return; // was a drag
    if (e.button !== 0) return;
    const id = this.pickAt(e);
    if (id != null) {
      const cb = this.mode.onPick;
      cb && cb(id);
    }
  }

  // ------------------------------------------------------------------------
  // Effects for game events
  // ------------------------------------------------------------------------

  highlightRoll(n) {
    if (!this.board) return;
    GEO.hexes.forEach((h) => {
      if (this.board.hexes[h.id].number !== n) return;
      const tok = this.tokenMeshes[h.id];
      if (!tok) return;
      const start = performance.now();
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.36, 40), new THREE.MeshBasicMaterial({ color: h.id === this.raiderHex ? '#ff6a4a' : '#fff3b0', transparent: true, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(h.x, TILE_TOP + 0.09, h.y);
      this.fxGroup.add(ring);
      this.animations.push((now) => {
        const t = Math.min(1, (now - start) / 1400);
        const s = 1 + t * 1.6;
        ring.scale.set(s, s, s);
        ring.material.opacity = 1 - t;
        tok.position.y = TILE_TOP + 0.05 + Math.sin(Math.min(1, t * 2) * Math.PI) * 0.18;
        if (t >= 1) {
          this.fxGroup.remove(ring);
          ring.geometry.dispose();
          tok.position.y = TILE_TOP + 0.05;
          return true;
        }
        return false;
      });
    });
  }

  floatIcon(emoji, x, z, delay = 0) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.iconTex(emoji), transparent: true, depthWrite: false, depthTest: false }));
    s.scale.set(0.001, 0.001, 1);
    s.renderOrder = 10;
    this.fxGroup.add(s);
    const start = performance.now() + delay;
    this.animations.push((now) => {
      if (now < start) return false;
      const t = Math.min(1, (now - start) / 1500);
      s.position.set(x, TILE_TOP + 0.3 + t * 0.9, z);
      const sc = 0.35 * Math.min(1, t * 5);
      s.scale.set(sc, sc, 1);
      s.material.opacity = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      if (t >= 1) {
        this.fxGroup.remove(s);
        s.material.dispose();
        return true;
      }
      return false;
    });
  }

  iconTex(emoji) {
    this.iconCache ||= new Map();
    if (!this.iconCache.has(emoji)) this.iconCache.set(emoji, iconTexture(emoji));
    return this.iconCache.get(emoji);
  }

  showProduction(state, roll) {
    // float resource icons above each producing building
    let k = 0;
    GEO.hexes.forEach((h) => {
      const tile = state.board.hexes[h.id];
      if (roll != null && tile.number !== roll) return;
      if (h.id === state.raider) return;
      const r = TERRAIN[tile.terrain].resource;
      if (!r) return;
      for (const vid of h.vertices) {
        if (!state.buildings[vid]) continue;
        const v = GEO.vertices[vid];
        this.floatIcon(RESOURCE_INFO[r].icon, (v.x + h.x) / 2, (v.y + h.y) / 2, (k++) * 90);
      }
    });
  }

  showSetupGain(state, vertex) {
    const v = GEO.vertices[vertex];
    v.hexes.forEach((hid, i) => {
      const r = TERRAIN[state.board.hexes[hid].terrain].resource;
      if (r) this.floatIcon(RESOURCE_INFO[r].icon, (v.x + GEO.hexes[hid].x) / 2, (v.y + GEO.hexes[hid].y) / 2, i * 120);
    });
  }

  focusOverview(animated = true) {
    const toPos = new THREE.Vector3(0, 11.5, 9.2);
    const toTarget = new THREE.Vector3(0, 0, 0.3);
    if (!animated) {
      this.camera.position.copy(toPos);
      this.controls.target.copy(toTarget);
      return;
    }
    const fromPos = this.camera.position.clone();
    const fromT = this.controls.target.clone();
    const start = performance.now();
    this.animations.push((now) => {
      const t = Math.min(1, (now - start) / 1200);
      const e = 1 - Math.pow(1 - t, 3);
      this.camera.position.lerpVectors(fromPos, toPos, e);
      this.controls.target.lerpVectors(fromT, toTarget, e);
      return t >= 1;
    });
  }

  setAutoRotate(on) {
    this.controls.autoRotate = on;
    this.controls.autoRotateSpeed = 0.35;
    this.controls.enabled = !on;
  }

  frame() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const t = (now - this.t0) / 1000;
    this.oceanUniforms.uTime.value = t;
    for (const c of this.clouds) {
      const o = c.userData.orbit;
      if (o) {
        o.a += c.userData.speed * dt * 0.02;
        c.position.set(Math.cos(o.a) * o.r, o.y, Math.sin(o.a) * o.r);
      } else {
        c.position.x += c.userData.speed * dt;
        if (c.position.x > 30) c.position.x = -30;
      }
    }
    for (const b of this.boats) {
      const u = b.userData;
      u.a += u.speed * dt;
      b.position.set(Math.cos(u.a) * u.r, 0.03 + Math.sin(t * 1.6 + u.r) * 0.03, Math.sin(u.a) * u.r);
      b.rotation.y = -u.a + (u.speed > 0 ? Math.PI : 0);
      b.rotation.z = Math.sin(t * 1.3 + u.r) * 0.06;
    }
    for (const a of this.animated) a.update(t, dt);
    // animations may start new animations (e.g. dust after a drop), so collect those separately
    const running = this.animations;
    this.animations = [];
    const keep = running.filter((fn) => !fn(now));
    this.animations = keep.concat(this.animations);
    if (this.raider.visible && this.raiderHex != null && !this.animations.length) {
      this.raider.position.y = TILE_TOP + Math.sin(t * 2) * 0.015;
    }
    if (this.markerMat) {
      this.markerMat.opacity = 0.55 + Math.sin(t * 5) * 0.3;
      for (const m of this.markerGroup.children) {
        if (m === this.ghost) continue;
        const s = m.userData.pickId === this.hover ? 1.35 : 1 + Math.sin(t * 5) * 0.06;
        m.scale.set(s, s, s);
      }
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
