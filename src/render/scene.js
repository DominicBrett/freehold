// 3D board renderer for FREEHOLD.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GEO } from '../game/board.js';
import { RESOURCES, TERRAIN, PLAYER_COLORS } from '../game/constants.js';
import * as D from './geo.js';
import { TOP as TILE_TOP, canvasTexture } from './geo.js';
import { landscape, MILL, mineEyes } from './terrain.js';
import { snowfall, Flurry } from './winter.js';
import { Angler, anglerSpot } from './fisher.js';
import { tumbleweed } from './tumbleweed.js';
import { createOptics } from './optics.js';
import { ocean, waveMap } from './ocean.js';
import { sky } from './sky.js';
import { Shoal } from './shoal.js';
import { robber } from './robber.js';
import { town, pier, mill, furnace, CITY_FLAG } from './pieces.js';
import { highway, junction, armsAt, roadPreview } from './roads.js';
import { CROWN, flag, flagCloth, flagMaterial } from './flag.js';
import { air, WIND } from './air.js';
import { BUSH } from './grove.js';
import { Wildlife } from './life.js';
import { Fireworks } from './fireworks.js';
import { Traders } from './trade.js';
import { seaTraffic } from './sea.js';
import { terminal, harborOwner } from './harbor.js';
import { COAST, coastRadius, seaPoint } from './coast.js';
import { Ripples, splash } from './splash.js';
import { markerCard, markerMaterial } from './markers.js';

export { coastRadius };

export function colorHex(colorId) {
  return (PLAYER_COLORS.find((c) => c.id === colorId) || PLAYER_COLORS[0]).hex;
}

// Stone falls fast and settles once. LANDING is the moment of first contact.
const LANDING = 210, SETTLED = 370;
function fall(ms) {
  if (ms < LANDING) return 1 - (ms / LANDING) ** 2;
  const t = Math.min(1, (ms - LANDING) / (SETTLED - LANDING));
  return 0.028 * 4 * t * (1 - t);
}

function disk(g, r, color) {
  g.beginPath();
  g.arc(128, 128, r, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
}

function brass(g) {
  const gradient = g.createLinearGradient(28, 13, 216, 235);
  for (const [offset, color] of [
    [0, '#926236'],
    [0.24, '#fff0b4'],
    [0.56, '#c98c49'],
    [0.8, '#ffe5a1'],
    [1, '#805029'],
  ]) {
    gradient.addColorStop(offset, color);
  }
  return gradient;
}

// Keep the number readable inside the red seal. The hood identifies the
// blocked hex even when the pawn itself is hidden behind a mountain.
function robberSeal(numbered) {
  return canvasTexture(512, 512, g => {
    g.translate(256, 256);
    if (numbered) for (const [width, color] of [[40, '#200e13'], [28, '#ffcf76'], [19, '#ff3826']]) {
      g.beginPath();
      g.arc(0, 0, 137, 0, Math.PI * 2);
      g.lineWidth = width;
      g.strokeStyle = color;
      g.stroke();
    }
    if (numbered) g.translate(104, -114);
    else g.scale(1.6, 1.6);
    const hood = new Path2D('M-86 65 L-66 -7 Q-54 -83 0 -89 Q54 -83 66 -7 L86 65 Q0 104 -86 65Z');
    g.lineJoin = 'round';
    g.lineWidth = 23;
    g.strokeStyle = '#24131b';
    g.stroke(hood);
    g.lineWidth = 12;
    g.strokeStyle = '#ffcd76';
    g.stroke(hood);
    g.fillStyle = '#cc261d';
    g.fill(hood);
    g.fillStyle = '#120f19';
    g.fill(new Path2D('M-62 47 Q-49 -42 0 -53 Q49 -42 62 47 Q0 81 -62 47Z'));
    g.fillStyle = '#ffedaf';
    for (const side of [-1, 1]) {
      g.beginPath();
      g.ellipse(23 * side, 3, 16, 10, -side * 0.34, 0, Math.PI * 2);
      g.fill();
    }
  });
}

function crownTexture() {
  return canvasTexture(256, 256, g => {
    const path = new Path2D('M22 72 L81 116 L128 37 L175 116 L234 72 L205 206 L51 206Z');
    g.lineJoin = 'round';
    g.lineWidth = 34;
    g.strokeStyle = '#1e1517';
    g.stroke(path);
    g.fillStyle = brass(g);
    g.fill(path);
    g.strokeStyle = '#fff3bc';
    g.lineWidth = 8;
    g.stroke(path);
    g.fillStyle = '#683417';
    g.fillRect(53, 170, 150, 11);
  });
}

// A gabled house with a chimney, cut from the same brass as the crown.
function houseTexture() {
  return canvasTexture(256, 256, g => {
    const path = new Path2D('M128 38 L166 72 L166 48 L192 48 L192 95 L226 126 L203 126 L203 207 L53 207 L53 126 L30 126Z');
    g.lineJoin = 'round';
    g.lineWidth = 32;
    g.strokeStyle = '#1e1517';
    g.stroke(path);
    g.fillStyle = brass(g);
    g.fill(path);
    g.strokeStyle = '#fff3bc';
    g.lineWidth = 7;
    g.stroke(path);
    g.fillStyle = '#683417';
    g.fill(new Path2D('M111 206 L111 160 Q111 143 128 143 Q145 143 145 160 L145 206Z'));
    g.fillRect(72, 142, 22, 23);
    g.fillRect(162, 142, 22, 23);
  });
}

// Light and air for each time of year, plus the dusk that falls for the
// victory fireworks. Colours blend in linear space.
const mood = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? new THREE.Color(v) : v]));
const MOODS = {
  day: mood({ sun: '#ffe6c0', sunlight: 5.08, sky: '#bad9ff', earth: '#d4a37d', ambient: 0.74, fill: '#adcfff', filling: 0.35, fog: '#a3cbe6', zenith: '#2f6fbe', glow: '#ffc88a', night: 0 }),
  winter: mood({ sun: '#ffcf9c', sunlight: 3.05, sky: '#a4c3ff', earth: '#8f9fc6', ambient: 0.74, fill: '#8db2ff', filling: 0.44, fog: '#a9bcd6', zenith: '#5d80b4', glow: '#e0a67c', night: 0.3 }),
  dusk: mood({ sun: '#8ea8ff', sunlight: 0.82, sky: '#4767b4', earth: '#2c3158', ambient: 0.5, fill: '#5c79d6', filling: 0.26, fog: '#1d2b42', zenith: '#070c19', glow: '#1c2636', night: 1 }),
};

// Tokens carry a margin for the soft shadow that seats them on the land.
const TOKEN_MARGIN = 20;
const TOKEN_SIZE = 0.46 * (1 + TOKEN_MARGIN / 128);
function numberTexture(n) {
  return canvasTexture(256 + 2 * TOKEN_MARGIN, 256 + 2 * TOKEN_MARGIN, (g) => {
    g.translate(TOKEN_MARGIN, TOKEN_MARGIN);
    const shade = g.createRadialGradient(128, 136, 104, 128, 136, 139);
    shade.addColorStop(0, '#02101699');
    shade.addColorStop(0.55, '#0210163d');
    shade.addColorStop(1, '#02101600');
    disk(g, 148, shade);
    const hot = n === 6 || n === 8;
    const face = g.createRadialGradient(106, 67, 0, 128, 128, 118);
    face.addColorStop(0, hot ? '#bc4531' : '#244654');
    face.addColorStop(1, hot ? '#701a17' : '#071720');
    disk(g, 126, '#061216');
    disk(g, 118, brass(g));
    disk(g, 108, face);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 135px Georgia';
    g.fillStyle = '#0009';
    g.fillText(String(n), 128, 117);
    g.fillStyle = '#fffbe8';
    g.fillText(String(n), 128, 111);
    g.fillStyle = '#ffe3a0';
    const pips = 6 - Math.abs(7 - n);
    for (let i = 0; i < pips; i++) {
      g.beginPath();
      g.arc(128 + 27 * (i - (pips - 1) / 2), 192, 9, 0, Math.PI * 2);
      g.fill();
    }
  });
}

const goods = new Image();
goods.src = 'art/goods.png';
function iconTexture(type, harbor = false) {
  const tex = canvasTexture(256, 256, (g) => {
    if (harbor) {
      // A shield silhouette distinguishes a trading rate from a dice roll.
      g.beginPath();
      g.moveTo(30, 28);
      g.quadraticCurveTo(128, -6, 226, 28);
      g.lineTo(226, 195);
      g.quadraticCurveTo(222, 223, 128, 247);
      g.quadraticCurveTo(34, 223, 30, 195);
      g.closePath();
      g.lineJoin = 'round';
      g.strokeStyle = '#05181d';
      g.lineWidth = 23;
      g.shadowColor = '#021016b0';
      g.shadowBlur = 13;
      g.shadowOffsetY = 4;
      g.stroke();
      g.shadowColor = 'transparent';
      g.fillStyle = '#0b2027';
      g.fill();
      g.strokeStyle = brass(g);
      g.lineWidth = 10;
      g.stroke();
    } else {
      disk(g, 125, brass(g));
      disk(g, 116, '#0a222a');
    }
    const stamp = () => {
      const id = type === 'any' ? 6 : RESOURCES.indexOf(type);
      const w = goods.width / 4,
        h = goods.height / 4;
      g.save();
      g.beginPath();
      g.arc(128, harbor ? 91 : 128, harbor ? 68 : 112, 0, Math.PI * 2);
      g.clip();
      g.drawImage(
        goods,
        w * (id % 4),
        h * Math.floor(id / 4),
        w,
        h,
        harbor ? 60 : 16,
        harbor ? 23 : 16,
        harbor ? 136 : 224,
        harbor ? 136 : 224,
      );
      g.restore();
      if (harbor) {
        g.fillStyle = '#fff3cb';
        g.font = 'bold 77px Segoe UI';
        g.textAlign = 'center';
        g.fillText(type === 'any' ? '3:1' : '2:1', 128, 215);
      }
    };
    if (goods.complete && goods.naturalWidth) stamp();
    else
      goods.addEventListener(
        'load',
        () => {
          stamp();
          tex.needsUpdate = true;
        },
        { once: true },
      );
  });
  return tex;
}

function label(texture, scale, x, y, z) {
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, depthWrite: false, depthTest: false, toneMapped: false }),
  );
  sprite.userData.size = scale;
  sprite.scale.set(scale, scale, 1);
  sprite.position.set(x, y, z);
  sprite.renderOrder = 3;
  return sprite;
}

export class BoardView {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.99;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.signs = new THREE.Scene();
    this.scene.fog = new THREE.Fog('#bcd8e6', 26, 70);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    this.scene.environmentIntensity = 0.08;

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 520);
    this.camera.position.set(0, 11.5, 9.2);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, TILE_TOP, 0.3);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 1.85;
    this.controls.maxDistance = 24;
    this.controls.maxPolarAngle = 1.36;
    this.controls.minPolarAngle = 0.15;
    this.controls.screenSpacePanning = false;
    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    };
    this.controls.addEventListener('change', () => this.clampPan());
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { capture: true, passive: false });

    this.setupLights();
    this.season = { on: false, falling: 0, mood: 0, dusk: 0 };
    this.time = air.time;
    this.ripples = new Ripples();
    const waves = waveMap();
    this.shoal = new Shoal(this.renderer);
    this.ocean = ocean(COAST, this.time, this.ripples, waves, this.shoal.texture);
    this.scene.add(this.ocean, sky(waves));
    this.groundMap = new THREE.TextureLoader().load('art/ground.png');
    this.groundMap.colorSpace = THREE.SRGBColorSpace;
    this.groundMap.anisotropy = 8;
    this.traffic = seaTraffic(this.scene, this.groundMap, this.camera,
      this.ocean.material.uniforms.uMaelstrom.value, cue => this.onKraken?.(cue));
    this.traders = new Traders(this.scene);
    D.weather(this.traders.mat, this.groundMap, 1, 0.24);
    this.snowfall = snowfall(this.scene);
    this.flurry = new Flurry(this.scene);
    this.traders.onLand = (x, y, z) => this.landingPuff(x, y, z);

    this.boardGroup = new THREE.Group();
    this.scene.add(this.boardGroup);
    this.piecesGroup = new THREE.Group();
    this.scene.add(this.piecesGroup);
    this.markerGroup = new THREE.Group();
    this.scene.add(this.markerGroup);
    this.fxGroup = new THREE.Group();
    this.scene.add(this.fxGroup);

    this.pieceMeshes = { buildings: new Map(), roads: new Map(), joints: new Map() };
    this.flagMaterials = [flagMaterial(), flagMaterial(true)];
    this.animations = [];
    this.animated = [];
    this.mode = null;
    this.hover = null;
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.t0 = performance.now();
    this.lastFrame = this.t0;
    this.materialCache = new Map();
    this.pieceGeometry = new Map();
    this.fireworks = new Fireworks(this.scene);
    this.smokeTex = canvasTexture(64, 64, (g) => {
      const fill = g.createRadialGradient(32, 32, 1, 32, 32, 32);
      fill.addColorStop(0, '#ffffffea');
      fill.addColorStop(1, '#ffffff00');
      g.fillStyle = fill;
      g.fillRect(0, 0, 64, 64);
    });
    this.robber = robber(this.groundMap, this.smokeTex);
    this.scene.add(this.robber);
    this.seals = [robberSeal(false), robberSeal(true)];
    this.symbols = { city: label(crownTexture(), 0.34, 0, 0, 0), settlement: label(houseTexture(), 0.3, 0, 0, 0) };
    this.symbolMaterials = Object.values(this.symbols).map(s => s.material);

    this.resize();
    window.addEventListener('resize', () => this.resize());
    canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    canvas.addEventListener('pointerdown', (e) => {
      this.downAt = [e.clientX, e.clientY];
    });
    canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));

    this.running = false;
    this.renderer.setAnimationLoop(() => this.frame());
  }

  clampPan() {
    const t = this.controls.target;
    const r = Math.hypot(t.x, t.z);
    if (r > 8) {
      t.x *= 8 / r;
      t.z *= 8 / r;
    }
    t.y = Math.max(-0.5, Math.min(1.5, t.y));
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    // Bound supersampling on high-DPI displays.
    const scale = Math.min(devicePixelRatio, 2, Math.max(1, Math.sqrt(3200000 / (w * h))));
    this.renderer.setPixelRatio(this.renderer.shadowMap.enabled ? scale : 1);
    this.renderer.setSize(w, h, false);
    const atOverview =
      this.overviewDistance && Math.abs(this.controls.getDistance() - this.overviewDistance) < 0.01;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (atOverview) this.focusOverview(false);
  }

  setupLights() {
    const hemi = new THREE.HemisphereLight('#bad9ff', '#d4a37d', 0.74);
    this.scene.add(hemi);
    this.hemi = hemi;
    const sun = new THREE.DirectionalLight('#ffe6c0', 5.08);
    sun.position.set(-9, 8.5, -4.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -6;
    sc.right = 6;
    sc.top = 6;
    sc.bottom = -6;
    sc.near = 1;
    sc.far = 40;
    sc.updateProjectionMatrix();
    sun.shadow.bias = -0.00007;
    sun.shadow.normalBias = 0.003;
    sun.shadow.radius = 1.85;
    this.scene.add(sun);
    this.sun = sun;
    const fill = new THREE.DirectionalLight('#adcfff', 0.35);
    fill.position.set(6, 4, 5);
    this.scene.add(fill);
    this.fill = fill;
  }

  setQuality(high) {
    this.renderer.shadowMap.enabled = high;
    if (high) this.optics ??= createOptics(this.renderer, this.camera, this.time);
    else {
      this.optics?.dispose();
      this.optics = null;
    }
    this.scene.traverse((o) => {
      if (o.material) o.material.needsUpdate = true;
    });
    this.resize();
  }

  setBoard(board) {
    if (this.boardKey === board.seed + ':' + JSON.stringify(board.harbors.map((h) => h.type))) return;
    this.boardKey = board.seed + ':' + JSON.stringify(board.harbors.map((h) => h.type));
    this.board = board;
    this.clearPieces();
    this.animations = [];
    D.disposeGroup(this.fxGroup, new Set([this.smokeTex, ...(this.iconCache?.values() || [])]));
    D.disposeGroup(this.boardGroup, new Set([this.groundMap, this.smokeTex]));
    D.disposeGroup(this.signs, new Set([...this.seals, ...this.symbolMaterials, ...this.symbolMaterials.map(m => m.map)]));
    this.grove?.texture.dispose();
    this.flurry.clear();
    this.animated = [];
    const rand = D.makeRand(board.seed);
    const statics = [];
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
    D.weather(mat, this.groundMap);
    const { surfaces, grove, lights } = landscape(
      this.boardGroup, board, rand, coastRadius, this.groundMap, statics, this.time,
    );
    this.surfaces = surfaces;
    this.grove = grove;
    this.garlands = lights;
    this.animated.push(mineEyes(this.boardGroup, board.seed, surfaces));
    this.wildlife = new Wildlife(this.boardGroup, board, surfaces, (...args) => this.dust(...args));
    D.weather(this.wildlife.mat, this.groundMap, 1, 0.16);
    this.wildlife.onLand = (x, y, z) => this.landingPuff(x, y, z);
    this.wildlife.dress(this.season.on);
    this.tokenMeshes = [];
    this.labels = [];
    this.blocked = label(this.seals[0], 0.92, 0, 0, 0);
    this.blocked.renderOrder = 4;
    this.signs.add(this.blocked);
    this.labels.push(this.blocked);
    for (const h of GEO.hexes) {
      const { terrain, number } = board.hexes[h.id];
      if (number) {
        const tok = label(numberTexture(number), TOKEN_SIZE, h.x, TILE_TOP + 0.13, h.y);
        this.signs.add(tok);
        this.labels.push(tok);
        this.tokenMeshes[h.id] = tok;
      }
      if (terrain === 'fields') {
        const y = surfaces[h.id].height(MILL.x, MILL.z);
        this.animated.push(mill(this.boardGroup, statics, h.x + MILL.x, y, h.y + MILL.z, rand, mat));
      }
      if (terrain === 'hills') {
        const x = h.x + 0.28,
          z = h.y + 0.38,
          y = surfaces[h.id].height(0.28, 0.38) - 0.02;
        furnace(statics, x, y, z);
        this.addSmoke(x, y + 0.36, z);
      }
    }
    this.ports = [];
    for (const port of board.harbors) {
      const e = GEO.edges[port.edge],
        h = GEO.hexes[e.hexes[0]];
      const ang = Math.atan2(e.y - h.y, e.x - h.x);
      const dock = { x: h.x + Math.cos(ang) * 1.74, z: h.y + Math.sin(ang) * 1.74, ang };
      this.ports.push(terminal(this.boardGroup, mat, port.edge, dock));
      pier(statics, dock, [GEO.vertices[e.a], GEO.vertices[e.b]], rand);
      const sign = label(iconTexture(port.type, true), 0.57, dock.x, 0.59, dock.z);
      this.signs.add(sign);
      this.labels.push(sign);
    }
    this.angler = new Angler(this.boardGroup, this.wildlife.mat, this.ports, anglerSpot(board.harbors, board.seed), board.seed);
    this.angler.dress(this.season.on);
    this.ports.sort((a, b) => a.angle - b.angle);
    this.tumbleweed = tumbleweed(this.boardGroup, board, surfaces, this.wildlife.mat,
      (x, y, z) => this.flurry.puff(x, y, z, [0.78, 0.62, 0.42], 5, 0.034));
    this.solids = D.model(statics, mat);
    this.boardGroup.add(this.solids);
    this.shoal.trace(this.solids.geometry);
    this.robber.visible = true;
    // a fresh board always starts with the Robber on the Dunes
    this.robberHex = null;
    this.moveRobber(
      board.hexes.findIndex((t) => t.terrain === 'desert'),
      false,
    );
  }

  addSmoke(x, y, z) {
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.smokeTex, color: '#ede1cd', depthWrite: false }),
      );
      this.boardGroup.add(s);
      this.animated.push((t) => {
        const f = (t * 0.26 + i / 6) % 1;
        s.position.set(x + f * 0.19 + Math.sin(t + i) * f * 0.05, y + f * 0.52, z + 0.04 * Math.cos(i + t));
        s.scale.setScalar(0.056 + f * 0.18);
        s.material.opacity = (1 - f) * 0.48;
      });
    }
  }

  pieceMesh(kind, colorId, ghost = false) {
    const key = kind + ':' + colorId;
    if (!this.pieceGeometry.has(key)) {
      const team = colorHex(colorId);
      this.pieceGeometry.set(key, kind === 'road' ? highway(team)
        : kind === 'preview' ? roadPreview(team) : town(team, kind === 'city'));
    }
    if (!this.materialCache.has(ghost)) {
      this.materialCache.set(
        ghost,
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.74,
          side: THREE.DoubleSide,
          transparent: ghost,
          opacity: ghost ? 0.8 : 1,
          depthWrite: !ghost,
          emissive: ghost ? '#3b2f1b' : '#000000',
        }),
      );
      D.weather(this.materialCache.get(ghost), this.groundMap, 1, 0.72);
    }
    const m = D.model(this.pieceGeometry.get(key), this.materialCache.get(ghost));
    m.castShadow = !ghost;
    if (ghost) {
      // Lay down its depth first, so the preview reads as one solid model and
      // not as a tangle of see-through walls.
      if (!this.veil) {
        this.veil = this.materialCache.get(true).clone();
        this.veil.onBeforeCompile = this.materialCache.get(true).onBeforeCompile;
        this.veil.customProgramCacheKey = this.materialCache.get(true).customProgramCacheKey;
        Object.assign(this.veil, { colorWrite: false, depthWrite: true });
      }
      const veil = new THREE.Mesh(m.geometry, this.veil);
      veil.renderOrder = 5.5;
      m.renderOrder = 6;
      m.add(veil);
    }
    if (kind === 'city') {
      const cloth = 'flag:' + colorId;
      if (!this.pieceGeometry.has(cloth))
        this.pieceGeometry.set(cloth, flagCloth(colorHex(colorId), CITY_FLAG.width, CITY_FLAG.height, CROWN));
      const colours = flag(this.pieceGeometry.get(cloth), this.flagMaterials[Number(ghost)]);
      colours.castShadow = !ghost;
      colours.position.set(CITY_FLAG.x, CITY_FLAG.y, CITY_FLAG.z);
      m.userData.flag = colours;
      m.add(colours);
    }
    return m;
  }

  // Pave each corner where roads meet. A new road lands before its corners
  // change, so the old paving stays in place until the stones touch down.
  layJunctions(roads, buildings, colorOf, animate) {
    const { joints } = this.pieceMeshes;
    const due = performance.now() + LANDING;
    for (const { id, edges } of GEO.vertices) {
      const arms = buildings[id] ? [] : armsAt(id, roads, p => colorHex(colorOf(p)));
      const key = arms.map(a => a.angle.toFixed(2) + a.team).join('|');
      const current = joints.get(id);
      if ((current?.key ?? '') === key) continue;
      const lay = () => {
        const latest = joints.get(id);
        if (latest?.key !== key) return;
        latest.mesh?.removeFromParent();
        latest.mesh = null;
        if (!arms.length) return joints.delete(id);
        if (!this.pieceGeometry.has(key)) this.pieceGeometry.set(key, junction(arms));
        const mesh = latest.mesh = D.model(this.pieceGeometry.get(key), this.materialCache.get(false));
        mesh.position.set(GEO.vertices[id].x, TILE_TOP, GEO.vertices[id].y);
        this.piecesGroup.add(mesh);
      };
      joints.set(id, { key, mesh: current?.mesh });
      if (animate && (arms.length || edges.some(e => roads[e] != null))) {
        this.animations.push(now => {
          if (now < due) return false;
          lay();
          return true;
        });
      } else lay();
    }
  }

  placeVertexMesh(m, vid) {
    const v = GEO.vertices[vid];
    m.position.set(v.x, TILE_TOP, v.y);
    const next = GEO.vertices[v.neighbors[0]];
    m.rotation.y = -Math.atan2(next.y - v.y, next.x - v.x);
    // Turn the cloth back so that every flag on the island streams downwind.
    if (m.userData.flag) m.userData.flag.rotation.y = -Math.atan2(WIND.z, WIND.x) - m.rotation.y;
  }

  placeEdgeMesh(m, eid) {
    const e = GEO.edges[eid];
    const a = GEO.vertices[e.a],
      b = GEO.vertices[e.b];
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
      if (cur) this.removeBuilding(cur);
      const m = this.pieceMesh(b.type, colorOf(b.owner));
      m.userData.key = key;
      m.userData.symbol = this.symbols[b.type].clone();
      m.userData.symbol.visible = false;
      this.signs.add(m.userData.symbol);
      this.placeVertexMesh(m, vid);
      this.piecesGroup.add(m);
      this.pieceMeshes.buildings.set(vid, m);
      if (this.animateNew) this.dropIn(m);
    }
    for (const [vid, m] of this.pieceMeshes.buildings) {
      if (!seen.has(vid)) {
        this.removeBuilding(m);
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
    this.layJunctions(state.roads, state.buildings, colorOf, this.animateNew);
    for (const port of this.ports) {
      const owner = harborOwner(port.edge, state.buildings);
      port.setOwner(owner == null ? null : colorHex(colorOf(owner)));
    }
    this.angler.place(state.buildings, !this.animateNew);
    this.fireworks.sync(state, state.winner == null ? null : colorHex(colorOf(state.winner)));
    this.traders.sync(state);
    this.wildlife.sync(state);
    this.moveRobber(state.raider, this.animateNew);
    this.animateNew = true;
  }

  removeBuilding(m) {
    this.piecesGroup.remove(m);
    m.userData.symbol?.removeFromParent();
  }

  clearPieces() {
    this.fireworks.reset();
    this.traders.reset();
    this.wildlife?.reset();
    for (const port of this.ports || []) port.setOwner(null);
    this.angler?.place({}, true);
    this.traffic.reset();
    for (const m of this.pieceMeshes.buildings.values()) this.removeBuilding(m);
    for (const m of this.pieceMeshes.roads.values()) this.piecesGroup.remove(m);
    this.pieceMeshes.buildings.clear();
    this.pieceMeshes.roads.clear();
    for (const { mesh } of this.pieceMeshes.joints.values()) mesh?.removeFromParent();
    this.pieceMeshes.joints.clear();
    this.animateNew = false;
    this.robberHex = null;
  }

  dropIn(m) {
    const y0 = m.position.y;
    m.position.y = y0 + 1.6;
    const start = performance.now();
    let landed = false;
    this.animations.push((now) => {
      const ms = now - start;
      m.position.y = y0 + 1.6 * fall(ms);
      if (ms >= LANDING && !landed) {
        landed = true;
        this.dust(m.position.x, y0, m.position.z);
        this.grove.jolt(m.position.x, m.position.z);
      }
      return ms >= SETTLED;
    });
  }

  dust(x, y, z) {
    const tex = this.smokeTex;
    const count = 13;
    for (let i = 0; i < count; i++) {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: tex, color: air.snow.value > 0.3 ? '#e9f0fa' : '#e3d5ba', transparent: true, depthWrite: false }),
      );
      s.position.set(x, y + 0.03, z);
      this.fxGroup.add(s);
      const a = ((i + 0.7 * Math.random()) / count) * Math.PI * 2;
      const reach = 0.2 + 0.16 * Math.random(), size = 0.75 + 0.6 * Math.random();
      const start = performance.now(), life = 620 + 380 * Math.random();
      this.animations.push((now) => {
        const t = Math.min(1, (now - start) / life);
        // Rolls outward quickly, then hangs and thins.
        const out = 0.09 + reach * (1 - (1 - t) ** 3);
        s.position.set(x + Math.cos(a) * out, y + 0.025 + t * 0.07 * size, z + Math.sin(a) * out);
        const sc = (0.07 + 0.17 * (1 - (1 - t) ** 2)) * size;
        s.scale.set(sc, sc, 1);
        s.material.opacity = (1 - t) ** 1.6 * 0.62;
        if (t >= 1) {
          this.fxGroup.remove(s);
          s.material.dispose();
          return true;
        }
        return false;
      });
    }
  }

  robberPos(hex) {
    const h = GEO.hexes[hex];
    return new THREE.Vector3(h.x + 0.315, this.surfaces[hex].height(0.315, 0.105), h.y + 0.105);
  }

  moveRobber(hex, animate) {
    if (hex == null) return;
    if (this.robberHex === hex) return;
    const prevHex = this.robberHex;
    this.robberHex = hex;
    const h = GEO.hexes[hex];
    this.blocked.material.map = this.seals[Number(!!this.tokenMeshes[hex])];
    this.blocked.position.set(h.x, TILE_TOP + 0.13, h.y);
    this.markRobber();
    const to = this.robberPos(hex);
    const winter = this.robber.userData.winter;
    const cold = this.season.on || TERRAIN[this.board.hexes[hex].terrain].resource === 'ore';
    winter.visible = false;
    if (!animate || prevHex == null) {
      winter.visible = cold;
      this.robber.position.copy(to);
      return;
    }
    const from = this.robber.position.clone();
    const start = performance.now();
    this.animations.push((now) => {
      if (this.robberHex !== hex) return true;
      const t = Math.min(1, (now - start) / 900);
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      this.robber.position.lerpVectors(from, to, e);
      this.robber.position.y += Math.sin(t * Math.PI) * 1.4;
      this.robber.rotation.y = t * Math.PI * 2;
      if (t >= 1) {
        winter.visible = cold;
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
    if (this.ghost) this.markerGroup.remove(this.ghost);
    this.ghost = null;
    for (const material of this.markerMats ?? []) material.dispose();
    this.markerMats = null;
    D.disposeGroup(this.markerGroup);
    this.mode = mode;
    this.hover = null;
    this.canvas.style.cursor = '';
    if (!mode) return;
    const col = mode.color ? colorHex(mode.color) : '#ffffff';
    const [idle] = (this.markerMats = [false, true].map(lit => markerMaterial(mode.kind, col, lit)));
    const card = markerCard(mode.kind);
    for (const id of mode.ids) {
      const marker = new THREE.Mesh(card, idle);
      marker.raycast = () => {}; // Cards overlap. Only the hit shapes count.
      if (mode.kind === 'vertex') {
        const v = GEO.vertices[id];
        marker.position.set(v.x, TILE_TOP + 0.1, v.y);
        const hit = new THREE.Mesh(
          new THREE.SphereGeometry(0.2, 8, 6),
          new THREE.MeshBasicMaterial({ visible: false }),
        );
        marker.add(hit);
        hit.userData.pickId = id;
      } else if (mode.kind === 'edge') {
        this.placeEdgeMesh(marker, id);
        marker.position.y = TILE_TOP + 0.07;
        const hit = new THREE.Mesh(
          new THREE.BoxGeometry(0.6, 0.25, 0.25),
          new THREE.MeshBasicMaterial({ visible: false }),
        );
        marker.add(hit);
        hit.userData.pickId = id;
      } else if (mode.kind === 'hex') {
        const h = GEO.hexes[id];
        marker.position.set(h.x, TILE_TOP + 0.09, h.y);
        const hit = new THREE.Mesh(
          new THREE.CircleGeometry(0.97, 6).rotateZ(Math.PI / 6).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }),
        );
        marker.add(hit);
        hit.userData.pickId = id;
      }
      marker.userData.pickId = id;
      marker.renderOrder = 5;
      this.markerGroup.add(marker);
    }
    if (mode.ghost) {
      this.ghost = this.pieceMesh(mode.ghost === 'road' ? 'preview' : mode.ghost, mode.color, true);
      this.ghost.visible = false;
      this.markerGroup.add(this.ghost);
    } else this.ghost = null;
  }

  pickAt(e) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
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
    if (!this.mode || this.scenic) return;
    const id = this.pickAt(e);
    if (id === this.hover) return;
    this.hover = id;
    this.canvas.style.cursor = id != null ? 'var(--aim)' : '';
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
    if (!this.downAt || !this.board || e.button !== 0) return;
    if (Math.hypot(e.clientX - this.downAt[0], e.clientY - this.downAt[1]) > 6) return; // was a drag
    // A build site always wins over whatever is growing or grazing on it.
    if (this.mode && !this.scenic) {
      const id = this.pickAt(e);
      if (id != null) return this.mode.onPick?.(id);
    }
    this.poke(e);
  }

  // Prod whatever is under the pointer: shake a tree or bush, startle an animal
  // or a bird, greet someone, or splash the sea. Only this player sees it.
  poke(e) {
    if (!this.running) return null; // The title screen lies over an idle board.
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const { ray } = this.raycaster;
    // Shove things away from the viewer and slightly to one side.
    const push = new THREE.Vector2(ray.direction.x, ray.direction.z).normalize()
      .rotateAround(new THREE.Vector2(), (Math.random() - 0.5) * 1.3);
    const { birds } = this.traffic, eye = this.camera.position;
    const floor = (x, z) => this.heightAt(x, z);
    const ground = this.groundDepth(ray), limit = ground + 0.12;
    let creature = null, react;
    for (const [hit, reaction] of [
      [this.wildlife.pick(ray), hit => this.wildlife.startle(hit, -push.x, -push.y)],
      [this.traders.pick(ray), hit => this.traders.startle(hit, eye)],
      [this.angler.pick(ray), () => this.angler.greet(eye)],
      [birds.pick(ray), hit => {
        if (!birds.startle(hit)) return false;
        this.flurry.feathers(hit.bird.bird.position, hit.kind, floor);
        return true;
      }],
    ]) if (hit && hit.depth <= Math.min(limit, creature?.depth ?? Infinity)) { creature = hit; react = reaction; }
    const tree = this.grove.pick(ray, Math.min(limit, (creature?.depth ?? Infinity) - 0.03));
    if (tree) {
      const shed = this.grove.shake(tree, push.x, push.y);
      if (shed.length) for (const { tree: bare, amount } of shed) this.flurry.snow(bare, amount, floor, push.x, push.y);
      else this.flurry.leaves(tree, floor, push.x, push.y);
      this.onPoke?.(shed.length ? 'snow' : tree.type === BUSH ? 'bush' : 'tree');
      return tree;
    }
    if (creature) {
      if (react(creature)) this.onPoke?.(creature.kind);
      return creature;
    }
    const sea = seaPoint(ray);
    if (!sea || ground < sea.depth - 0.1 || this.screened(sea.depth)) return null;
    // Throw a little higher far from the camera, where drops are hard to see.
    const size = THREE.MathUtils.clamp(sea.depth / 10, 0.7, 2.6);
    this.ripples.add(sea.x, sea.z, size);
    splash(this.flurry, sea.x, sea.z, size);
    this.onPoke?.('water');
    return sea;
  }

  // Whether a ship, a pier or a building stands in front of the water.
  screened(depth) {
    this.raycaster.far = depth;
    const hits = this.raycaster.intersectObjects(
      [...this.traffic.hulls(), this.solids, this.piecesGroup], true);
    this.raycaster.far = Infinity;
    return hits.length > 0;
  }

  heightAt(x, z) {
    let best = GEO.hexes[0], gap = Infinity;
    for (const h of GEO.hexes) {
      const d = (h.x - x) ** 2 + (h.y - z) ** 2;
      if (d < gap) { gap = d; best = h; }
    }
    return gap < 1 ? this.surfaces[best.id].height(x - best.x, z - best.y) : 0;
  }

  // How far a ray travels before it enters a hillside.
  groundDepth(ray) {
    const at = new THREE.Vector3();
    const start = Math.max(0, (ray.origin.y - 1.15) / Math.max(0.001, -ray.direction.y));
    for (let d = start; d < start + 9; d += 0.035) {
      ray.at(d, at);
      if (at.y < this.heightAt(at.x, at.z)) return d;
      if (at.y < 0) return d;
    }
    return Infinity;
  }

  landingPuff(x, y, z) {
    this.flurry.puff(x, y, z, air.snow.value > 0.3 ? [0.92, 0.95, 1.03] : [0.66, 0.62, 0.44]);
  }

  // ------------------------------------------------------------------------
  // Options
  // ------------------------------------------------------------------------

  // Large symbols over the Robber and every building, off by default.
  setMarks(on) {
    this.marks = on;
    this.markRobber();
  }

  markRobber() {
    this.tokenMeshes?.forEach((t, i) => t?.material.color.set(i === this.robberHex ? (this.marks ? '#ccafa4' : '#8d8073') : '#ffffff'));
  }

  // Christmas on the island. Snow starts to fall, then settles on everything
  // over the next quarter of a minute. Turning it off brings on the thaw.
  setChristmas(on, instant = false) {
    this.season.on = on;
    if (instant) {
      Object.assign(this.season, { falling: Number(on), mood: Number(on) });
      air.snow.value = air.lights.value = Number(on);
      this.grove?.settle(Number(on));
    }
    this.wildlife?.dress(on);
    this.angler?.dress(on);
    this.traders.dress(on);
    if (this.robberHex != null && this.board) {
      this.robber.userData.winter.visible = on || TERRAIN[this.board.hexes[this.robberHex].terrain].resource === 'ore';
    }
  }

  climate(t, dt) {
    const s = this.season, target = Number(s.on);
    const ease = (v, to, up, down) => (v < to ? Math.min(to, v + dt / up) : Math.max(to, v - dt / down));
    s.falling = ease(s.falling, target, 2.4, 1.6);
    s.mood = ease(s.mood, target, 4.5, 3);
    s.dusk = ease(s.dusk, Number(this.fireworks.dusk), 2.1, 3.4);
    // Flakes have to reach the ground before they can lie.
    if (s.on) { if (s.falling > 0.55) air.snow.value = Math.min(1, air.snow.value + dt / 16); }
    else air.snow.value = Math.max(0, air.snow.value - dt / 5);
    air.lights.value = ease(air.lights.value, target, 1.8, 0.7);
    this.garlands.visible = air.lights.value > 0;
    const w = D.smooth(0, 1, s.mood), n = D.smooth(0, 1, s.dusk);
    const { day, winter, dusk } = MOODS;
    const key = (k) => THREE.MathUtils.lerp(THREE.MathUtils.lerp(day[k], winter[k], w), dusk[k], n);
    const tint = (c, k) => c.copy(day[k]).lerp(winter[k], w).lerp(dusk[k], n);
    tint(this.sun.color, 'sun');
    tint(this.hemi.color, 'sky');
    tint(this.hemi.groundColor, 'earth');
    tint(this.fill.color, 'fill');
    tint(this.scene.fog.color, 'fog');
    this.sun.intensity = key('sunlight');
    this.hemi.intensity = key('ambient');
    this.fill.intensity = key('filling');
    air.skyline.value.copy(this.scene.fog.color);
    tint(air.zenith.value, 'zenith');
    tint(air.sunGlow.value, 'glow');
    air.night.value = key('night');
    this.flurry.light.value = 1 - 0.72 * n;
    this.grove.update(dt);
    this.snowfall(t, dt, s.falling, this.camera, this.controls.target);
    this.flurry.update(t, dt);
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
      // The whole field lights up along its border, then fades.
      const ring = new THREE.Mesh(markerCard('hex'), markerMaterial('hex', h.id === this.robberHex ? '#e0301c' : '#ffb74a', true));
      ring.renderOrder = 4;
      ring.position.set(h.x, TILE_TOP + 0.09, h.y);
      this.fxGroup.add(ring);
      this.animations.push((now) => {
        const t = Math.min(1, (now - start) / 1700);
        ring.scale.setScalar(0.9 + 0.1 * (1 - (1 - Math.min(1, t * 4)) ** 3));
        ring.material.uniforms.strength.value = D.smooth(0, 0.09, t) * (1 - D.smooth(0.4, 1, t));
        tok.position.y = TILE_TOP + 0.13 + Math.sin(Math.min(1, t * 2) * Math.PI) * 0.18;
        if (t >= 1) {
          this.fxGroup.remove(ring);
          ring.geometry.dispose();
          ring.material.dispose();
          tok.position.y = TILE_TOP + 0.13;
          return true;
        }
        return false;
      });
    });
  }

  floatIcon(resource, x, z, delay = 0) {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.iconTex(resource),
        transparent: true,
        depthWrite: false,
        depthTest: false,
      }),
    );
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

  iconTex(resource) {
    this.iconCache ||= new Map();
    if (!this.iconCache.has(resource)) this.iconCache.set(resource, iconTexture(resource));
    return this.iconCache.get(resource);
  }

  showProduction(state, roll) {
    // Allocate only cards the bank actually paid, even on a partial city payout.
    const payout = state.events.find(e => e.type === 'produce' && e.roll === roll);
    if (!payout) return;
    const remaining = payout.gains.map(hand => ({ ...hand }));
    let k = 0;
    GEO.hexes.forEach((h) => {
      const tile = state.board.hexes[h.id];
      if (roll != null && tile.number !== roll) return;
      if (h.id === state.raider) return;
      const r = TERRAIN[tile.terrain].resource;
      if (!r) return;
      for (const vid of h.vertices) {
        const building = state.buildings[vid];
        if (!building) continue;
        const hand = remaining[building.owner];
        const count = Math.min(hand[r], building.type === 'city' ? 2 : 1);
        hand[r] -= count;
        const v = GEO.vertices[vid];
        for (let i = 0; i < count; i++) {
          this.floatIcon(r, (v.x + h.x) / 2, (v.y + h.y) / 2, k * 90 + i * 350);
        }
        if (count) k++;
      }
    });
  }

  showSetupGain(state, vertex) {
    const v = GEO.vertices[vertex];
    v.hexes.forEach((hid, i) => {
      const r = TERRAIN[state.board.hexes[hid].terrain].resource;
      if (r) this.floatIcon(r, (v.x + GEO.hexes[hid].x) / 2, (v.y + GEO.hexes[hid].y) / 2, i * 120);
    });
  }

  // Sink towards the horizon so that the fireworks fill the sky.
  focusSky() {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    const far = Math.max(1, (1.55 * height) / Math.max(1, width));
    const side = this.camera.position.clone().sub(this.controls.target).setY(0).normalize();
    if (!side.lengthSq()) side.set(0, 0, 1);
    this.glide(side.multiplyScalar(10.4 * far).setY(3.5 * far), new THREE.Vector3(0, 1.28, 0), 2600, (t) => t * t * (3 - 2 * t));
  }

  focusOverview(animated = true) {
    // Leave room for the roster and the journal on narrower displays.
    const width = this.canvas.clientWidth;
    const side =
      THREE.MathUtils.clamp(width * 0.18, 235, 300) + THREE.MathUtils.clamp(width * 0.0125, 12, 26);
    const height = this.canvas.clientHeight;
    const fit = Math.max(0.945, Math.min(1, 720 / height), (1.02 * height) / Math.max(1, width - 2 * side));
    const toPos = new THREE.Vector3(0, TILE_TOP + 11.5 * fit, 0.93 + 8.98 * fit);
    const toTarget = new THREE.Vector3(0, TILE_TOP, 0.93);
    this.overviewDistance = toPos.distanceTo(toTarget);
    if (!animated) {
      this.camera.position.copy(toPos);
      this.controls.target.copy(toTarget);
      this.controls.update();
      return;
    }
    this.glide(toPos, toTarget, 1200, (t) => 1 - Math.pow(1 - t, 3));
  }

  // The latest camera move always replaces the one before it.
  glide(toPos, toTarget, duration, ease) {
    const fromPos = this.camera.position.clone();
    const fromT = this.controls.target.clone();
    const start = performance.now(), id = (this.gliding = (this.gliding ?? 0) + 1);
    this.zoomGoal = null;
    this.animations.push((now) => {
      if (id !== this.gliding) return true;
      const t = Math.min(1, (now - start) / duration);
      const e = ease(t);
      this.camera.position.lerpVectors(fromPos, toPos, e);
      this.controls.target.lerpVectors(fromT, toTarget, e);
      return t >= 1;
    });
  }

  // Keyboard panning: x is right (+) / left (-), y is forward (+) / back (-), relative to the view.
  setPanInput(x, y) {
    this.panInput = { x, y };
  }

  applyKeyboardPan(dt) {
    const p = this.panInput;
    if (!p || (!p.x && !p.y) || !this.controls.enabled) return;
    const forward = this.controls.target.clone().sub(this.camera.position);
    forward.y = 0;
    if (forward.lengthSq() < 1e-6) return;
    forward.normalize();
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    // Scale with zoom so the island moves at the same speed on screen at any distance.
    const step = this.controls.getDistance() * 0.5 * dt;
    const move = forward.multiplyScalar(p.y).add(right.multiplyScalar(p.x));
    if (move.lengthSq() > 1) move.normalize();
    const before = this.controls.target.clone();
    this.controls.target.addScaledVector(move, step);
    this.clampPan();
    this.camera.position.add(this.controls.target.clone().sub(before));
  }

  zoom(direction) {
    this.dolly(Math.pow(0.78, direction));
  }

  // The orbit controls jump a whole step for each notch of the wheel. Take the
  // wheel over and let the camera travel to where the steps add up.
  onWheel(e) {
    if (!this.controls.enabled) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const pixels = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    this.dolly(Math.pow(0.95, -THREE.MathUtils.clamp(pixels, -300, 300) / 100));
  }

  dolly(factor) {
    this.gliding = (this.gliding ?? 0) + 1; // Take over from any camera move.
    const { minDistance, maxDistance } = this.controls;
    this.zoomGoal = THREE.MathUtils.clamp((this.zoomGoal ?? this.controls.getDistance()) * factor, minDistance, maxDistance);
  }

  easeZoom(dt) {
    if (this.zoomGoal == null) return;
    const { target } = this.controls;
    const offset = this.camera.position.clone().sub(target), from = offset.length();
    let to = this.zoomGoal + (from - this.zoomGoal) * Math.exp(-10 * dt);
    if (Math.abs(to - this.zoomGoal) < 0.001 * this.zoomGoal) {
      to = this.zoomGoal;
      this.zoomGoal = null;
    }
    this.camera.position.copy(target).addScaledVector(offset, to / from);
  }

  // Ride over the hills instead of cutting through them.
  clearGround() {
    const { position } = this.camera;
    const floor = this.heightAt(position.x, position.z) + 0.17;
    if (position.y >= floor) return;
    position.y = floor;
    this.camera.lookAt(this.controls.target);
  }

  setScenic(on) {
    this.scenic = on;
    if (this.ghost) this.ghost.visible = false;
    this.hover = null;
    this.markerGroup.visible = !on;
    for (const sign of this.labels || []) sign.visible = !on;
    this.canvas.style.cursor = '';
  }

  setAutoRotate(on) {
    this.setScenic(false);
    this.controls.autoRotate = on;
    this.controls.autoRotateSpeed = 0.35;
    this.controls.enabled = !on;
  }

  frame() {
    if (!this.running || !this.board) return;
    const now = performance.now();
    // Electron keeps network timers active while minimized. Avoid paying
    // for a full-rate board render while another window has focus.
    if (!document.hasFocus() && now - this.lastFrame < 100) return;
    const elapsed = (now - this.lastFrame) / 1000;
    const dt = Math.min(0.05, elapsed);
    this.lastFrame = now;
    const t = (now - this.t0) / 1000;
    this.time.value = t;
    this.robber.userData.beacon.intensity = 0.118 + 0.021 * Math.sin(t * 10) + 0.014 * Math.sin(t * 21);
    this.traffic(t, dt, this.ports, this.board.seed);
    this.wildlife?.update(t, dt);
    this.traders.update(dt);
    this.fireworks.update(elapsed); // Stay in sync with the results timer on slower GPUs.
    this.robber.userData.breathe(dt);
    this.climate(t, dt);
    this.ripples.update(dt);
    this.angler.update(t, dt);
    this.tumbleweed.update(t, dt, this.robberHex);
    for (const update of this.animated) update(t, dt);
    // animations may start new animations (e.g. dust after a drop), so collect those separately
    const running = this.animations;
    this.animations = [];
    const keep = running.filter((fn) => !fn(now));
    this.animations = keep.concat(this.animations);
    if (this.robber.visible && this.robberHex != null && !this.animations.length) {
      this.robber.position.y = this.surfaces[this.robberHex].height(0.315, 0.105) + Math.sin(t * 2) * 0.012;
    }
    if (this.markerMats && !this.scenic) {
      const [idle, lit] = this.markerMats;
      idle.uniforms.strength.value = 0.9 + Math.sin(t * 2.2) * 0.08;
      for (const m of this.markerGroup.children) {
        if (m === this.ghost) continue;
        const chosen = m.userData.pickId === this.hover;
        m.material = chosen ? lit : idle;
        m.visible = !(chosen && this.ghost); // The preview takes its place.
        // Ease towards the pointer. Hexes only brighten, since they touch.
        const goal = chosen && this.mode.kind !== 'hex' ? 1.22 : 1;
        m.scale.setScalar(goal + (m.scale.x - goal) * Math.exp(-14 * dt));
      }
    }
    this.applyKeyboardPan(dt);
    this.easeZoom(dt);
    this.controls.update();
    this.clearGround();
    const distance = this.controls.getDistance();
    if (!this.scenic) {
      this.camera.updateMatrixWorld();
      const view = this.camera.matrixWorldInverse.elements;
      const focal = 0.5 * this.canvas.clientHeight * this.camera.projectionMatrix.elements[5];
      // Fade the heraldry out as the detailed towers come into view.
      const showMarks = this.marks ? D.smooth(6, 11, distance) : 0;
      for (const material of this.symbolMaterials) material.opacity = showMarks;
      for (const m of this.pieceMeshes.buildings.values()) {
        const mark = m.userData.symbol, city = m.userData.key.startsWith('city');
        mark.visible = showMarks > 0;
        if (!mark.visible) continue;
        mark.position.copy(m.position);
        mark.position.y += city ? 0.45 : 0.33;
        const { x, y, z } = mark.position;
        const depth = -(view[2] * x + view[6] * y + view[10] * z + view[14]);
        mark.scale.setScalar(THREE.MathUtils.clamp((city ? 24 : 21) * depth / focal, city ? 0.28 : 0.24, city ? 0.47 : 0.41));
      }
      const token = this.tokenMeshes[this.robberHex];
      this.blocked.visible = !!this.marks && this.robberHex != null;
      this.blocked.material.opacity = D.smooth(3.8, 7.5, distance);
      if (token) this.blocked.position.copy(token.position);
      for (const sign of this.labels) {
        const { x, y, z } = sign.position;
        const depth = -(view[2] * x + view[6] * y + view[10] * z + view[14]);
        // Retain readable far-side symbols while keeping the foreground clear.
        const scale = THREE.MathUtils.clamp(depth / 9, 0.33, 1);
        const floor = Math.min(1.34, (61 * depth) / focal);
        sign.scale.setScalar(sign.userData.size * Math.max(scale, floor));
      }
    }
    if (this.optics) this.optics.render(this.scene, distance);
    else this.renderer.render(this.scene, this.camera);
    if (!this.scenic) {
      this.renderer.autoClear = false;
      this.renderer.render(this.signs, this.camera);
      this.renderer.autoClear = true;
    }
  }
}
