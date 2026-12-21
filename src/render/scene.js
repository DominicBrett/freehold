// 3D board renderer for FREEHOLD.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GEO } from '../game/board.js';
import { RESOURCES, TERRAIN, PLAYER_COLORS } from '../game/constants.js';
import * as D from './geo.js';
import { TOP as TILE_TOP, canvasTexture } from './geo.js';
import { landscape, MILL, mineEyes } from './terrain.js';
import { createOptics } from './optics.js';
import { ocean } from './ocean.js';
import { robber } from './robber.js';
import { highway, town, pier, mill, furnace } from './pieces.js';
import { Wildlife } from './life.js';
import { Fireworks } from './fireworks.js';
import { Traders } from './trade.js';
import { seaTraffic } from './sea.js';
import { terminal, harborOwner } from './harbor.js';

// Island outline: distance from the centre to the coast for a given angle.
const COAST_N = 256;
const COAST_MARGIN = 0.43;
function inHex(px, py, h) {
  const dx = Math.abs(px - h.x),
    dy = Math.abs(py - h.y);
  const k = Math.sqrt(3) / 2;
  return dx <= k && dx * 0.5 + dy * k <= k;
}
const COAST = (() => {
  const raw = [];
  for (let i = 0; i < COAST_N; i++) {
    const th = (i / COAST_N) * Math.PI * 2 - Math.PI;
    const c = Math.cos(th),
      sn = Math.sin(th);
    let last = 0;
    for (let t = 0; t < 7; t += 0.01) if (GEO.hexes.some((h) => inHex(c * t, sn * t, h))) last = t;
    raw.push(last);
  }
  // smooth so the beach is rounded rather than jagged
  const out = [];
  for (let i = 0; i < COAST_N; i++) {
    let sum = 0,
      w = 0;
    for (let k = -10; k <= 10; k++) {
      const wt = 1 - Math.abs(k) / 11;
      sum += raw[(i + k + COAST_N) % COAST_N] * wt;
      w += wt;
    }
    out.push(
      Math.max(raw[i], sum / w) + COAST_MARGIN + 0.056 * Math.cos(i * 0.44) + 0.038 * Math.sin(i * 0.85),
    );
  }
  return out;
})();
export function coastRadius(theta) {
  const f = ((theta + Math.PI) / (Math.PI * 2)) * COAST_N;
  const i = Math.floor(f);
  const a = COAST[((i % COAST_N) + COAST_N) % COAST_N],
    b = COAST[(((i + 1) % COAST_N) + COAST_N) % COAST_N];
  return a + (b - a) * (f - i);
}

export function colorHex(colorId) {
  return (PLAYER_COLORS.find((c) => c.id === colorId) || PLAYER_COLORS[0]).hex;
}

function easeOutBounce(t) {
  const n1 = 7.5625,
    d1 = 2.75;
  if (t < 1 / d1) return n1 * t * t;
  if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
  if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
  return n1 * (t -= 2.625 / d1) * t + 0.984375;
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

function numberTexture(n) {
  return canvasTexture(256, 256, (g) => {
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
      g.stroke();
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
    const room = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    this.scene.environmentIntensity = 0.08;

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
    this.camera.position.set(0, 11.5, 9.2);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, TILE_TOP, 0.3);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 1.85;
    this.controls.maxDistance = 24;
    this.controls.maxPolarAngle = 1.17;
    this.controls.minPolarAngle = 0.15;
    this.controls.screenSpacePanning = false;
    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    };
    this.controls.addEventListener('change', () => this.clampPan());

    this.setupLights();
    this.time = { value: 0 };
    this.ocean = ocean(COAST, this.time);
    this.scene.add(this.ocean);
    this.groundMap = new THREE.TextureLoader().load('art/ground.png');
    this.groundMap.colorSpace = THREE.SRGBColorSpace;
    this.groundMap.anisotropy = 8;
    this.traffic = seaTraffic(this.scene, this.groundMap, this.camera);
    this.traders = new Traders(this.scene);
    D.weather(this.traders.mat, this.groundMap);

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
    D.disposeGroup(this.signs);
    this.animated = [];
    const rand = D.makeRand(board.seed);
    const statics = [];
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
    D.weather(mat, this.groundMap);
    const { surfaces } = landscape(
      this.boardGroup, board, rand, coastRadius, this.groundMap, statics, this.time,
    );
    this.surfaces = surfaces;
    this.animated.push(mineEyes(this.boardGroup, board.seed, surfaces));
    this.wildlife = new Wildlife(this.boardGroup, board, surfaces, (...args) => this.dust(...args));
    D.weather(this.wildlife.mat, this.groundMap);
    this.tokenMeshes = [];
    this.labels = [];
    for (const h of GEO.hexes) {
      const { terrain, number } = board.hexes[h.id];
      if (number) {
        const tok = label(numberTexture(number), 0.46, h.x, TILE_TOP + 0.13, h.y);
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
    this.ports.sort((a, b) => a.angle - b.angle);
    this.boardGroup.add(D.model(statics, mat));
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
      this.pieceGeometry.set(key, kind === 'road' ? highway(team) : town(team, kind === 'city'));
    }
    if (!this.materialCache.has(ghost)) {
      this.materialCache.set(
        ghost,
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.74,
          side: THREE.DoubleSide,
          transparent: ghost,
          opacity: ghost ? 0.68 : 1,
          depthWrite: !ghost,
          emissive: ghost ? '#66512c' : '#000000',
        }),
      );
      D.weather(this.materialCache.get(ghost), this.groundMap);
    }
    const m = D.model(this.pieceGeometry.get(key), this.materialCache.get(ghost));
    m.castShadow = !ghost;
    return m;
  }

  placeVertexMesh(m, vid) {
    const v = GEO.vertices[vid];
    m.position.set(v.x, TILE_TOP, v.y);
    const next = GEO.vertices[v.neighbors[0]];
    m.rotation.y = -Math.atan2(next.y - v.y, next.x - v.x);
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
    for (const port of this.ports) {
      const owner = harborOwner(port.edge, state.buildings);
      port.setOwner(owner == null ? null : colorHex(colorOf(owner)));
    }
    this.fireworks.sync(state, state.winner == null ? null : colorHex(colorOf(state.winner)));
    this.traders.sync(state);
    this.wildlife.sync(state);
    this.moveRobber(state.raider, this.animateNew);
    this.animateNew = true;
  }

  clearPieces() {
    this.fireworks.reset();
    this.traders.reset();
    this.wildlife?.reset();
    for (const port of this.ports || []) port.setOwner(null);
    this.traffic.reset();
    for (const m of this.pieceMeshes.buildings.values()) this.piecesGroup.remove(m);
    for (const m of this.pieceMeshes.roads.values()) this.piecesGroup.remove(m);
    this.pieceMeshes.buildings.clear();
    this.pieceMeshes.roads.clear();
    this.animateNew = false;
    this.robberHex = null;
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
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: tex, color: '#e8dcc4', transparent: true, depthWrite: false }),
      );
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

  robberPos(hex) {
    const h = GEO.hexes[hex];
    return new THREE.Vector3(h.x + 0.315, this.surfaces[hex].height(0.315, 0.105), h.y + 0.105);
  }

  moveRobber(hex, animate) {
    if (hex == null) return;
    if (this.robberHex === hex) return;
    const prevHex = this.robberHex;
    this.robberHex = hex;
    const to = this.robberPos(hex);
    const winter = this.robber.userData.winter;
    const cold = TERRAIN[this.board.hexes[hex].terrain].resource === 'ore';
    winter.visible = false;
    this.tokenMeshes?.forEach((t, i) => {
      if (!t) return;
      t.material.color.set(i === hex ? '#7d7466' : '#ffffff');
    });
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
    this.markerMat = null;
    D.disposeGroup(this.markerGroup);
    this.mode = mode;
    this.hover = null;
    this.canvas.style.cursor = '';
    if (!mode) return;
    const col = new THREE.Color(mode.color ? colorHex(mode.color) : '#ffffff');
    const markerMat = new THREE.MeshBasicMaterial({
      color: col.clone().lerp(new THREE.Color('#fff7d7'), 0.58),
      toneMapped: false,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      depthTest: false,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: '#092531',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      depthTest: false,
    });
    this.markerMat = markerMat;
    for (const id of mode.ids) {
      let marker;
      if (mode.kind === 'vertex') {
        marker = new THREE.Mesh(new THREE.RingGeometry(0.067, 0.1, 28), markerMat);
        marker.rotation.x = -Math.PI / 2;
        const core = new THREE.Mesh(new THREE.CircleGeometry(0.068, 28), coreMat);
        core.renderOrder = 6;
        marker.add(core);
        const v = GEO.vertices[id];
        marker.position.set(v.x, TILE_TOP + 0.1, v.y);
        const hit = new THREE.Mesh(
          new THREE.SphereGeometry(0.2, 8, 6),
          new THREE.MeshBasicMaterial({ visible: false }),
        );
        marker.add(hit);
        hit.userData.pickId = id;
      } else if (mode.kind === 'edge') {
        marker = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.1), markerMat);
        this.placeEdgeMesh(marker, id);
        marker.position.y = TILE_TOP + 0.07;
        const hit = new THREE.Mesh(
          new THREE.BoxGeometry(0.6, 0.25, 0.25),
          new THREE.MeshBasicMaterial({ visible: false }),
        );
        marker.add(hit);
        hit.userData.pickId = id;
      } else if (mode.kind === 'hex') {
        marker = new THREE.Mesh(new THREE.RingGeometry(0.79, 0.83, 6, 1), markerMat);
        marker.rotation.x = -Math.PI / 2;
        marker.rotation.z = Math.PI / 6;
        const h = GEO.hexes[id];
        marker.position.set(h.x, TILE_TOP + 0.09, h.y);
        const hit = new THREE.Mesh(
          new THREE.CircleGeometry(0.97, 6),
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
      this.ghost = this.pieceMesh(mode.ghost, mode.color, true);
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
    if (this.scenic || !this.mode || !this.downAt) return;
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
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.3, 0.36, 40),
        new THREE.MeshBasicMaterial({
          color: h.id === this.robberHex ? '#ff6a4a' : '#fff3b0',
          transparent: true,
          depthWrite: false,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(h.x, TILE_TOP + 0.09, h.y);
      this.fxGroup.add(ring);
      this.animations.push((now) => {
        const t = Math.min(1, (now - start) / 1400);
        const s = 1 + t * 1.6;
        ring.scale.set(s, s, s);
        ring.material.opacity = 1 - t;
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
        this.floatIcon(r, (v.x + h.x) / 2, (v.y + h.y) / 2, k++ * 90);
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
    const target = this.controls.target;
    const offset = this.camera.position.clone().sub(target);
    offset.setLength(
      THREE.MathUtils.clamp(
        offset.length() * Math.pow(0.78, direction),
        this.controls.minDistance,
        this.controls.maxDistance,
      ),
    );
    this.camera.position.copy(target).add(offset);
    this.controls.update();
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
    for (const update of this.animated) update(t, dt);
    // animations may start new animations (e.g. dust after a drop), so collect those separately
    const running = this.animations;
    this.animations = [];
    const keep = running.filter((fn) => !fn(now));
    this.animations = keep.concat(this.animations);
    if (this.robber.visible && this.robberHex != null && !this.animations.length) {
      this.robber.position.y = this.surfaces[this.robberHex].height(0.315, 0.105) + Math.sin(t * 2) * 0.012;
    }
    if (this.markerMat && !this.scenic) {
      this.markerMat.opacity = 0.89 + Math.sin(t * 3) * 0.1;
      for (const m of this.markerGroup.children) {
        if (m === this.ghost) continue;
        const s = m.userData.pickId === this.hover ? 1.35 : 1 + Math.sin(t * 5) * 0.06;
        m.scale.set(s, s, s);
      }
    }
    this.applyKeyboardPan(dt);
    this.controls.update();
    const distance = this.controls.getDistance();
    if (!this.scenic) {
      this.camera.updateMatrixWorld();
      const view = this.camera.matrixWorldInverse.elements;
      const focal = 0.5 * this.canvas.clientHeight * this.camera.projectionMatrix.elements[5];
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
