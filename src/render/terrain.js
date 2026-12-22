import * as THREE from 'three';
import { GEO } from '../game/board.js';
import { TAU, TOP, smooth, paint, column, box, beam, finish, model, makeRand, canvasTexture } from './geo.js';
import { vegetation } from './foliage.js';
import { beachHeight } from './coast.js';
import { air } from './air.js';

const materials = ['pasture', 'forest', 'fields', 'hills', 'mountains', 'desert'];
export const MILL = { x: 0.37, z: -0.198 };
const extent = (x, z) => Math.max(Math.abs(x) * 1.1547, Math.abs(z) + Math.abs(x) * 0.57735);

// Reflect into the first quadrant to test the two nearest building sites.
export function clearSite(x, z, radius) {
  const dx = Math.abs(x),
    dz = Math.abs(z);
  return dx * dx + (dz - 1) ** 2 > radius ** 2 && (dx - Math.sqrt(0.75)) ** 2 + (dz - 0.5) ** 2 > radius ** 2;
}

// Ridged noise for erosion and smoother, longer waves for the dunes.
function hills(x, z) {
  return (
    0.46 * Math.sin(5 * x + 8 * z) +
    0.31 * Math.sin(11 * x - 6 * z) +
    0.16 * Math.cos(23 * x + 19 * z) +
    0.07 * Math.sin(51 * x - 33 * z)
  );
}

export function surface(h, type, angle) {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return (x, z) => {
    const u = x * c - z * s,
      v = x * s + z * c;
    // Grade the full width of the paving, then blend back into each biome.
    const edge = 1 - smooth(0.63, 0.83, extent(x, z));
    const n = hills(x + h.x, z + h.y);
    if (type === 'pasture') return TOP + edge * (0.036 + n * 0.032);
    if (type === 'fields') return TOP + edge * (0.036 + 0.024 * n + 0.005 * Math.cos(82 * u));
    if (type === 'forest') return TOP + edge * (0.076 + n * 0.071);
    if (type === 'desert') {
      const swell = 14 * u + 2.6 * Math.sin(v * 3 + u * 2) + n * 0.56;
      return TOP + edge * (0.093 + 0.075 * Math.sin(swell) - 0.018 * Math.cos(2 * swell + 1) + n * 0.013);
    }
    // Distort the ridge line before carving transverse gullies. Keep a low
    // apron for the kiln and a level entrance to the mine on the near side.
    const a = u + 0.066 * n,
      b = v + 0.055 * hills(v, u);
    const mound = (cx, cz, r) => Math.max(0, 1 - Math.hypot(a - cx, b - cz) / r);
    if (type === 'hills') {
      const m = Math.max(
        mound(-0.39, 0.24, 0.59),
        mound(0.35, 0.3, 0.48) * 0.83,
        mound(0.14, -0.5, 0.36) * 0.62,
      );
      const tier = Math.max(0, m * 5 + n * 0.28);
      const clay = (Math.floor(tier) + smooth(0.25, 0.68, tier % 1)) * 0.058;
      const yard = smooth(0.135, 0.26, Math.hypot(x - 0.28, z - 0.38));
      return TOP + edge * (0.036 + yard * (0.023 * n + clay + 0.009 * hills(u * 3, v * 3)));
    }
    const ridge = Math.max(
      mound(-0.35, 0.24, 0.65),
      mound(0.12, 0.38, 0.58) * 0.82,
      mound(0.47, 0.04, 0.47) * 0.65,
      mound(-0.44, -0.24, 0.42) * 0.57,
    );
    const folds = Math.abs(hills(a * 1.74, b * 1.48)) + 0.46 * Math.abs(hills(a * 3.3, b * 2.2));
    const spurs = (0.92 - 0.29 * folds + 0.11 * n) * ridge;
    const apron = smooth(0.123, 0.244, Math.hypot(x, z - 0.58));
    return TOP + edge * (0.043 + apron * (0.025 * n + spurs + 0.026 * hills(5 * u, 4 * v)));
  };
}

// All six biomes and the beach share one indexed surface and one material.
// The last few centimetres of each tile stay level for roads and buildings.
function groundMesh(surfaces, radius, map, time) {
  const pos = [],
    indices = [],
    uv = [],
    colors = [],
    verge = [];
  function vertex(x, y, z, u, v, mat, shade, snow = 0, edge = 0) {
    verge.push(edge, mat);
    pos.push(x, y, z);
    uv.push(((mat % 3) + 0.5 + u * 0.455) / 3, (1.5 - Math.floor(mat / 3) - v * 0.455) / 2);
    colors.push(shade, shade, shade, snow);
  }
  for (const h of GEO.hexes) {
    const { height, angle, type } = surfaces[h.id];
    const mat = materials.indexOf(type),
      N = mat === 4 ? 83 : mat === 3 ? 56 : 33;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    // Triangular lattice with a single set of normals along each interior seam.
    const start = pos.length / 3;
    vertex(h.x, height(0, 0), h.y, 0, 0, mat, 0.78);
    for (let i = 1; i <= N; i++) {
      const first = pos.length / 3;
      const prev = first - 6 * (i - 1);
      for (let k = 0; k < 6; k++) {
        const a = GEO.vertices[h.vertices[k]],
          b = GEO.vertices[h.vertices[(k + 1) % 6]];
        for (let j = 0; j < i; j++) {
          const x = ((a.x - h.x) * i + (b.x - a.x) * j) / N;
          const z = ((a.y - h.y) * i + (b.y - a.y) * j) / N;
          const y = height(x, z),
            n = hills(h.x + x, h.y + z);
          const snow = mat === 4 ? smooth(0.22, 0.585, y - TOP - 0.07 * n) : 0;
          const shade = (mat === 0 ? 1.12 : mat === 3 ? 0.87 : mat === 2 ? 0.65 : 0.94) + 0.18 * n;
          const u = x * c - z * s;
          const furrow = mat === 2 ? 0.85 + 0.14 * Math.cos(u * 82) : 1;
          vertex(h.x + x, y, h.y + z, u, x * s + z * c, mat, shade * furrow, snow, i / N);
          const p = first + i * k + j,
            q = first + ((i * k + j + 1) % (i * 6));
          const r = i === 1 ? start : prev + (((i - 1) * k + j) % ((i - 1) * 6));
          indices.push(r, q, p);
          if (j < i - 1) indices.push(r, prev + (((i - 1) * k + j + 1) % ((i - 1) * 6)), q);
        }
      }
    }
  }
  // The beach slopes through the water plane, with rocky outcrops in the shallows.
  const N = 512;
  for (let k = 0; k <= 24; k++) {
    for (let j = 0; j < N; j++) {
      const a = (j * TAU) / N,
        r = radius(a) - 1.1 + k * 0.05;
      const x = Math.cos(a) * r,
        z = Math.sin(a) * r;
      const rim = (22 - k) * 0.05;
      const rough = hills(x, z);
      const y = beachHeight(x, z, rim, rough);
      const i = pos.length / 3,
        next = j === N - 1 ? i + 1 - N : i + 1;
      vertex(x, y, z, x / 5.6, z / 5.6, 5, 0.57 + y + 0.09 * rough, 0, -rim - 1);
      if (k) indices.push(i - N, next, i, i - N, next - N, next);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  g.setAttribute('verge', new THREE.Float32BufferAttribute(verge, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({
    map,
    vertexColors: true,
    roughness: 0.95,
    bumpMap: map,
    bumpScale: 0.36,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.clockTime = time;
    shader.uniforms.settled = air.snow;
    const vars = 'varying vec3 ground; varying vec3 profile;\n';
    shader.vertexShader =
      vars +
      'attribute vec2 verge;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        ground = position;
        profile = vec3(verge, normal.y);
      `,
      );
    shader.fragmentShader =
      vars +
      'uniform float clockTime, settled;\nfloat snowMask = 0., damp = 0.;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        vec2 p = ground.xz;
        vec2 hillsUV = abs(fract(p * .79) - .5);
        vec3 grass = texture2D(map,vec2(.026,.53)+hillsUV*vec2(.54,.88)).rgb;
        // Oblique projection keeps the stone grain on vertical cliff faces.
        vec2 rockUV = abs(fract((p+ground.y*vec2(.52,-.94))*1.68)-.5);
        vec3 rock = texture2D(map,vec2(.354,.026)+rockUV*vec2(.57,.88)).rgb;
        float grit = rock.g - .195;
        float noise = grass.g + .49 * grit;
        float edge = profile.x;
        float slope = profile.z;
        float kind = floor(profile.y + .5);
        vec3 base = diffuseColor.rgb * vColor.rgb;
        base *= .84 + .54 * noise;
        if (kind == 4.) {
          base = mix(base, rock * vec3(.67,.75,.85), .63);
          float snow = smoothstep(.21,.64, vColor.a + .69*(slope-.66) + grit*.96);
          base = mix(base,vec3(.82,.89,.97) * (.97 + .61*grit), snow);
        } else if (kind == 3.) {
          float strata = sin(ground.y * 143. + noise*2.3 + sin(p.x*9.));
          base = mix(base,rock*vec3(1.46,.57,.29),.23) * (1.+.11*strata+.33*grit);
          base *= .78+.39*slope;
        } else if (kind == 5.) {
          base *= .95 + .052 * sin(247.*(vMapUv.x * 3. + .008 * sin(p.y*7.)) + noise);
        }
        vec3 moss = grass * vec3(.84,.71,.63) + rock * .16;
        vec3 dust = vec3(.325,.22,.104) * (.84 + 1.24 * grit + .41 * noise);
        if(edge >= 0.) {
          // The same world-space grasses and earth meet across each seam.
          float shoulder = smoothstep(.71,.955, edge + .24 * (noise-.26));
          base = mix(base, moss, shoulder * (kind == 5. ? .54 : .9));
          float track = smoothstep(.892,1.,edge + .091*(noise-.24));
          base = mix(base,dust,track);
          base *= 1. - .28*smoothstep(.98,1.,edge);
        } else {
          float meadow = smoothstep(.22,.46, -edge-1. + .36 * (noise-.23));
          base = mix(base, moss, meadow);
          base = mix(base, rock * vec3(1.,.88,.77), (1.-smoothstep(.32,.72,slope+.44*grit))*.94);
          base *= .59 + .41 * smoothstep(.018,.16, ground.y + .02*noise);
          // Each wave leaves a dark, shining skirt as it drains away.
          float swash = .016 * sin(clockTime*1.6 + atan(p.y,p.x)*11.);
          damp = 1. - smoothstep(.012,.105, ground.y + .05*(noise-.25) + swash);
          base *= 1. - .3*damp;
        }
        if (settled > 0.) {
          // Each biome keeps a signature through the snow: grass and wheat
          // stubble in drifts, bare clay on every riser, open sand between
          // the dunes and dark leaf litter under the firs.
          float bank = texture2D(map,vec2(.026,.53)+abs(fract(p*.31)-.5)*vec2(.54,.88)).g;
          float drift = .55*bank + .42*sin(p.x*3.7+sin(p.y*2.9))*sin(p.y*4.3-p.x*1.7) + 1.05*(slope-.86) + .5*grit;
          // Threshold and greatest depth of cover for each kind of ground.
          vec2 lay = kind == 0. ? vec2(.0,.84) : kind == 1. ? vec2(-.08,.86) : kind == 2. ? vec2(.02,.74)
                   : kind == 3. ? vec2(.1,.8) : kind == 4. ? vec2(-.62,.96) : vec2(.1,.72);
          float lane = 0.;
          if (edge >= 0.) {
            lay = mix(lay, vec2(-.16,.9), smoothstep(.76,.93,edge));
            lane = smoothstep(.93,1.,edge);
          } else {
            lay = vec2(-.2,.93);
            // Waves keep the wet sand clear.
            drift -= 2.4 * (1.-smoothstep(.03,.15,ground.y + .05*(noise-.2)));
          }
          snowMask = smoothstep(0.,.3, drift + 1.35*settled - 1.02 - lay.x) * lay.y * smoothstep(0.,.25,settled);
          snowMask *= 1. - .35 * lane;
          vec3 powder = mix(vec3(.62,.72,.9), vec3(.9,.94,.99), smoothstep(.0,.55,.5*bank + slope*.4 + .3*grit));
          base = mix(base * mix(1.,.82,settled), powder * (.93 + .5*grit), snowMask);
        }
        diffuseColor.rgb = base;
        float clouds=sin(p.x*1.3-clockTime*.16)+cos(p.y*1.8+clockTime*.07)+sin(dot(p,vec2(2.,1.5))-clockTime*.22);
        diffuseColor.rgb *= 1.-.12*smoothstep(.55,2.6,clouds);
      `,
      ).replace(
        '#include <roughnessmap_fragment>',
        `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, .44, damp * (1. - snowMask));
      `,
      ).replace(
        '#include <opaque_fragment>',
        `
        // Loose crystals catch the sun one at a time as the camera moves.
        if (snowMask > .3) {
          vec2 grain = ground.xz * 210.;
          vec2 cell = floor(grain);
          float roll = fract(sin(dot(cell, vec2(12.9898,78.233))) * 43758.5453);
          float facet = fract(roll * 7.13 + dot(normalize(vViewPosition), vec3(3.1,5.7,2.3)));
          float speck = 1. - smoothstep(.1,.42,length(fract(grain)-.5));
          float near = 1. - smoothstep(.35,1.1,fwidth(grain.x)+fwidth(grain.y));
          outgoingLight += vec3(1.,.96,.88) * speck * near * step(.965,roll) * smoothstep(.8,1.,facet)
            * dot(outgoingLight,vec3(.333)) * 7. * snowMask;
        }
        #include <opaque_fragment>
      `,
      );
  };
  return model(g, material);
}

function rocks(parts, rand, x, y, z, r, base) {
  const g = new THREE.IcosahedronGeometry(1, r > 0.09 ? 2 : r > 0.036 ? 1 : 0);
  const p = g.attributes.position;
  const height = 0.57 + rand() * 0.54;
  const angle = rand() * TAU;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i),
      v = p.getZ(i),
      t = p.getY(i);
    const d = 1 + 0.22 * hills(u * 0.35 + x, v * 0.39 + t * 0.73 + z);
    const cap = Math.min(t, 0.68) + u * 0.11;
    p.setXYZ(i, (u * d + 0.18 * t) * r, cap * r * height * (0.6 + 0.4 * d), v * r * d * 0.75);
  }
  g.computeVertexNormals();
  const boulder = paint(g, base, 0.135, rand);
  const tint = boulder.attributes.color;
  for (let i = 0; i < p.count; i++) {
    const wet = smooth(0.01, 0.16, y + p.getY(i));
    const k = (0.44 + 0.56 * wet) * (1 + (p.getY(i) / r) * 0.42);
    tint.setXYZ(i, tint.getX(i) * k, tint.getY(i) * k, tint.getZ(i) * k);
  }
  parts.push(boulder.rotateY(angle).translate(x, y, z));
}

function shoreline(parts, trees, radius, board, rand) {
  // Leave both approaches to each landing clear.
  const paths = board.harbors.flatMap(({ edge }) => {
    const e = GEO.edges[edge],
      h = GEO.hexes[e.hexes[0]];
    const a = Math.atan2(e.y - h.y, e.x - h.x);
    const dock = new THREE.Vector3(h.x + 1.74 * Math.cos(a), 0, h.y + 1.74 * Math.sin(a));
    return [e.a, e.b].map((id) => {
      const v = GEO.vertices[id];
      return new THREE.Line3(dock, new THREE.Vector3(v.x, 0, v.y));
    });
  });
  const coastalEdges = GEO.coastal.map((e) => {
    const v = GEO.vertices[e.a],
      w = GEO.vertices[e.b];
    return new THREE.Line3(new THREE.Vector3(v.x, 0, v.y), new THREE.Vector3(w.x, 0, w.y));
  });
  const pt = new THREE.Vector3(),
    nearest = new THREE.Vector3();
  for (let j = 0; j < 83; j++) {
    const start = rand() * TAU;
    const outcrop = j % 3 === 0;
    const stone = new THREE.Color('#65636a').lerp(new THREE.Color('#ab9171'), rand());
    for (let i = 0; i < 13; i++) {
      const a = start + (rand() - 0.5) * 0.144;
      const rim = rand() * 0.48 - 0.064;
      const r = radius(a) - rim;
      const x = r * Math.cos(a),
        z = r * Math.sin(a),
        y = beachHeight(x, z, rim, hills(x, z));
      const size = 0.018 + rand() ** 2 * (outcrop ? 0.172 : 0.071);
      pt.set(x, 0, z);
      const footprint = y > 0.19 && i % 2 === 0 ? 0.112 : size;
      if (
        paths.some((path) => path.closestPointToPoint(pt, true, nearest).distanceTo(pt) < 0.092 + footprint)
      )
        continue;
      if (
        coastalEdges.some((edge) => {
          const end = Math.min(edge.start.distanceTo(pt), edge.end.distanceTo(pt));
          return (
            end < 0.326 + footprint ||
            edge.closestPointToPoint(pt, true, nearest).distanceTo(pt) < 0.145 + footprint
          );
        })
      )
        continue;
      if (y > 0.19 && i % 2 === 0) {
        if (outcrop) trees.bush(x, y - 0.01, z, 0.072 + rand() * 0.072, i % 4 ? '#9ea54a' : '#657830');
        else trees.tuft(x, y - 0.005, z, 0.05 + rand() * 0.088, true);
      } else {
        rocks(parts, rand, x, Math.max(-0.036, y - size * 0.29), z, size, stone);
      }
    }
  }
}

function ruins(parts, h, height, rand) {
  // A fragment of an old sandstone colonnade, half buried in the dunes.
  const sandstone = '#c58a57',
    trim = '#dbaf77';
  const base = Math.max(height(-0.46, -0.24), height(-0.18, -0.24));
  for (const [x, z, top] of [
    [-0.46, -0.24, 0.287],
    [-0.18, -0.24, 0.287],
    [-0.46, 0.037, 0.142],
    [-0.46, 0.301, 0.084],
  ]) {
    const floor = height(x, z);
    const y = top > 0.2 ? base : floor;
    parts.push(
      box(sandstone, x + h.x, floor - 0.049, z + h.y, 0.159, 0.158, 0.159),
      column(trim, x + h.x, floor + 0.035, z + h.y, 0.062, 0.083, 0.021),
    );
    const count = Math.ceil((top + y - floor) / 0.057);
    const step = (top + y - floor) / count;
    for (let j = 0; j < count; j++) {
      const tint = new THREE.Color(sandstone).multiplyScalar(0.88 + rand() * 0.23);
      parts.push(column(tint, x + h.x, floor + (j + 0.5) * step, z + h.y, 0.052, 0.055, step, 10));
    }
    if (top > 0.2) {
      parts.push(
        column(trim, x + h.x, y + top, z + h.y, 0.083, 0.056, 0.04),
        box(sandstone, x + h.x, y + top + 0.025, z + h.y, 0.162, 0.022, 0.162),
      );
    }
  }
  parts.push(
    box(sandstone, h.x - 0.32, base + 0.359, h.y - 0.24, 0.459, 0.074, 0.131),
    box(trim, h.x - 0.32, base + 0.403, h.y - 0.24, 0.478, 0.021, 0.15),
  );
  for (let i = 0; i < 7; i++) {
    parts.push(box(trim, h.x - 0.501 + i * 0.06, base + 0.359, h.y - 0.173, 0.028, 0.052, 0.008));
  }
  for (let i = 0; i < 28; i++) {
    const x = -0.35 + rand() * 0.42,
      z = rand() * 0.5 - 0.058;
    rocks(parts, rand, h.x + x, height(x, z), h.y + z, 0.016 + rand() * 0.039, sandstone);
  }
}

function eyeTexture() {
  return canvasTexture(256, 160, (g) => {
    for (const side of [-1, 1]) {
      g.save();
      g.translate(128 + side * 47, 80);
      g.rotate(-side * 0.22);
      const glow = g.createRadialGradient(0, 0, 3, 0, 0, 74);
      glow.addColorStop(0, '#ff982d59');
      glow.addColorStop(0.35, '#ff630020');
      glow.addColorStop(0.68, '#ff440005');
      glow.addColorStop(1, '#ff290000');
      g.fillStyle = glow;
      g.fillRect(-74, -74, 148, 148);
      g.beginPath();
      g.ellipse(0, 0, 31, 19, 0, 0, TAU);
      g.fillStyle = '#ffcb52';
      g.fill();
      g.beginPath();
      g.ellipse(0, 0, 5, 18, side * 0.22, 0, TAU);
      g.fillStyle = '#210900';
      g.fill();
      g.restore();
    }
  });
}

// Paint both eyes on one plane just inside the timber frame. The halo also
// works without the high-quality bloom pass and is occluded by the lintel.
export function mineEyes(group, seed, surfaces, map = eyeTexture()) {
  const rand = makeRand(seed ^ 0xeca7);
  const mines = surfaces.filter((s) => s.entrance);
  const mine = mines[Math.floor(rand() * mines.length)];
  const eyes = new THREE.Mesh(
    new THREE.PlaneGeometry(0.136, 0.085),
    new THREE.MeshBasicMaterial({
      map,
      color: new THREE.Color(3.8, 2.1, 0.8),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  eyes.position.copy(mine.entrance);
  eyes.position.y += 0.066;
  eyes.position.z += 0.075;
  group.add(eyes);
  let next = 3 + rand() * 5;
  return (t, dt) => {
    next -= dt;
    if (next < -0.23) next = rand() < 0.15 ? 0.16 : 3 + rand() * 5;
    const open = 1 - smooth(0, 0.065, -next) + smooth(0.115, 0.23, -next);
    eyes.scale.y = open;
    eyes.visible = open > 0.01;
    eyes.material.opacity = open * (0.92 + 0.08 * Math.sin(t * 2.6));
  };
}

function wheat(h, site, rand, trees) {
  const { angle, height } = site;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  for (let row = -10; row <= 10; row++) {
    const amber = new THREE.Color('#e69f2b').lerp(new THREE.Color('#ffce55'), rand());
    for (let j = -21; j <= 21; j++) {
      const u = (row * TAU) / 82 + (rand() - 0.5) * 0.026;
      const v = (j + rand()) * 0.046;
      const x = u * c + v * s,
        z = v * c - u * s;
      if (
        extent(x, z) > 0.795 + 0.04 * rand() ||
        !clearSite(x, z, 0.338) ||
        (x < -0.54 && Math.abs(z) < 0.31) ||
        Math.abs(v + 0.16) < 0.044 ||
        Math.hypot(x - MILL.x, z - MILL.z) < 0.173
      )
        continue;
      const tint = amber.clone().multiplyScalar(0.83 + 0.34 * rand());
      trees.grain(x + h.x, height(x, z), z + h.y, 0.095 + 0.034 * rand(), -angle, tint);
    }
  }
}

export function landscape(group, board, rand, radius, map, parts, time) {
  const trees = vegetation(rand, time);
  const surfaces = board.hexes.map(({ terrain: type }, id) => {
    const angle = type === 'mountains' ? Math.PI + (rand() - 0.5) * 2 : rand() * TAU;
    return { angle, type, height: surface(GEO.hexes[id], type, angle) };
  });
  const ground = groundMesh(surfaces, radius, map, time);
  group.add(ground);
  for (const h of GEO.hexes) {
    const site = surfaces[h.id],
      { type, height } = site;
    const forest = type === 'forest',
      alpine = type === 'mountains';
    if (type === 'fields') wheat(h, site, rand, trees);
    if (type === 'desert') ruins(parts, h, height, rand);
    for (let i = 0; i < (forest ? 147 : 105); i++) {
      const x = rand() * 1.7 - 0.85,
        z = rand() * 1.86 - 0.93;
      const dist = extent(x, z);
      if (dist > 0.828 || !clearSite(x, z, 0.31) || Math.hypot(x - 0.315, z - 0.105) < 0.117) continue;
      if (alpine && z > 0.48 && Math.abs(x) < 0.13) continue; // Mine track
      const X = h.x + x,
        Z = h.y + z,
        y = height(x, z);
      const trail = Math.abs(z - 0.045 * Math.cos(x * 6)) < 0.085;
      if (forest && !trail && Math.hypot(x, z) > 0.18 && i < 112) {
        const size = (0.23 + rand() * 0.34) * (1 - 0.43 * smooth(0.63, 0.89, dist));
        if (i % 5 === 0) trees.oak(X, y, Z, size * 0.87, i % 3 ? '#95a93e' : '#c68a31');
        else trees.tree(X, y, Z, size);
      } else if (alpine && y < 0.43 && i % 2 === 0 && !(z > 0.35 && Math.abs(x) < 0.18)) {
        trees.tree(X, y, Z, 0.117 + rand() * 0.175);
      } else if ((alpine || type === 'hills' || forest) && i < 63 && y < 0.53) {
        const size = 0.013 + rand() ** 2 * 0.055;
        rocks(parts, rand, X, y - size * 0.37, Z, size, alpine ? '#7f8585' : forest ? '#796450' : '#c47c4b');
      } else if (type === 'hills' && dist > 0.58 && i % 3 === 0) {
        trees.bush(X, y, Z, 0.047 + rand() * 0.06, i % 2 ? '#a3a44c' : '#85954e');
      } else if ((type === 'desert' && i % 7 === 0) || (dist > 0.72 && !forest)) {
        trees.tuft(X, y, Z, 0.034 + rand() * 0.053, true);
      }
    }
    // Dotted hedges skirt field lanes, leaving room for the roads and square.
    if (type === 'pasture' || type === 'fields') {
      const sign = h.id % 2 ? 1 : -1;
      const dz = 0.26 * (rand() - 0.5);
      if (type === 'pasture') {
        trees.oak(
          sign * 0.68 + h.x,
          height(sign * 0.68, dz),
          h.y + dz,
          0.38 + rand() * 0.08,
          '#95a338',
        );
      } else {
        // A staggered windbreak, with space below the canopy for a low hedge.
        for (let j = -1; j <= 1; j++) {
          const x = -0.64 + (rand() - 0.5) * 0.048 + (j === 0 ? 0.042 : 0);
          const z = dz * 0.34 + 0.167 * j + (rand() - 0.5) * 0.025;
          trees.poplar(h.x + x, height(x, z), h.y + z, (j === 0 ? 0.45 : 0.32) + 0.1 * rand());
        }
      }
      for (let j = 0; j < 17; j++) {
        const x = (type === 'pasture' ? sign : -1) * (0.67 + 0.07 * rand()),
          z = dz + 0.58 * (rand() - 0.45);
        if (clearSite(x, z, 0.32))
          trees.bush(h.x + x, height(x, z), h.y + z, 0.044 + 0.054 * rand(), j % 2 ? '#78963d' : '#a49338');
      }
    }
    if (type === 'pasture') {
      // Taller grass and wildflowers grow in drifts among the short pasture.
      for (let i = 0; i < 820; i++) {
        const x = rand() * 1.6 - 0.8,
          z = rand() * 1.84 - 0.92;
        if (extent(x, z) > 0.85 || !clearSite(x, z, 0.31)) continue;
        const n = hills(h.x + x, h.y + z);
        const light = n > 0.34;
        const size = 0.018 + 0.024 * (n + 0.85) + rand() * 0.015;
        trees.tuft(h.x + x, height(x, z), h.y + z, size, light);
        if (i % 4 === 0 && n > 0) {
          const tint = light ? '#ffcc4a' : i % 12 ? '#fff7e4' : '#dc522c';
          for (let j = 0; j < 3; j++) {
            const dx = x + (rand() - 0.5) * 0.054,
              dz = z + (rand() - 0.5) * 0.054;
            parts.push(
              column(tint, h.x + dx, height(dx, dz) + size * 0.77, h.y + dz, 0.007, 0.003, 0.006, 5),
            );
          }
        }
      }
      for (const side of [-1, 1]) {
        for (let j = -2; j <= 2; j++)
          parts.push(box('#72452c', h.x + j * 0.127, TOP + 0.056, h.y + side * 0.662, 0.019, 0.13, 0.019));
        for (const dy of [0.068, 0.103])
          parts.push(box('#b1814c', h.x, TOP + dy, h.y + side * 0.662, 0.54, 0.014, 0.014));
      }
    }
    if (alpine) {
      // Bed the pit entrance into a bank of broken granite.
      for (let i = 0; i < 22; i++) {
        const dx = (rand() - 0.5) * 0.36,
          dz = 0.36 + rand() * 0.097;
        const y = Math.max(height(dx, dz), height(0, 0.52) + 0.072);
        rocks(parts, rand, h.x + dx, y, h.y + dz, 0.08 + rand() * 0.039, '#757678');
      }
      for (const side of [-1, 1]) {
        for (let i = 0; i < 6; i++) {
          const dx = side * (0.146 + rand() * 0.015),
            dz = 0.49 + rand() * 0.1;
          rocks(
            parts,
            rand,
            h.x + dx,
            height(dx, dz) + i * 0.012,
            h.y + dz,
            0.052 + rand() * 0.015,
            '#67676b',
          );
        }
      }
      const mouth = [
        box('#160f10', 0, 0.068, 0, 0.147, 0.148, 0.14),
        box('#ae7e4b', 0, 0.141, 0.078, 0.212, 0.026, 0.042),
        box('#573c29', 0, 0.129, 0.042, 0.17, 0.015, 0.069),
      ];
      for (const side of [-1, 1]) {
        mouth.push(
          box('#77492e', side * 0.073, 0.06, 0.078, 0.026, 0.16, 0.036),
          beam('#906039', [side * 0.077, 0.075, 0.095], [side * 0.031, 0.133, 0.095], 0.01),
          box('#3d3431', side * 0.073, 0.047, 0.079, 0.029, 0.014, 0.042),
        );
      }
      // Ties and rails descend to meet the road.
      const rails = [];
      for (let i = 0; i < 5; i++)
        rails.push(box('#99633d', 0, -0.006, 0.019 + i * 0.038, 0.125, 0.016, 0.019));
      for (const k of [-1, 1]) rails.push(box('#454349', 0.041 * k, 0.003, 0.097, 0.009, 0.011, 0.194));
      mouth.push(finish(rails).rotateX(0.22).translate(0, 0.021, 0.071));
      site.entrance = new THREE.Vector3(h.x, height(0, 0.52) - 0.003, h.y + 0.52);
      parts.push(finish(mouth).translate(...site.entrance.toArray()));
    }
  }
  shoreline(parts, trees, radius, board, rand);
  const { grove, leaves, trunks, lights } = trees.meshes(map, board.seed, air.lights);
  group.add(leaves, trunks, lights);
  return { surfaces, grove, lights, ground };
}
