import * as THREE from 'three';
import { GEO } from '../game/board.js';
import { TAU, TOP, smooth, canvasTexture, paint, column, box, finish, model } from './geo.js';

const materials = ['pasture', 'forest', 'fields', 'hills', 'mountains', 'desert'];
const extent = (x, z) => Math.max(Math.abs(x) * 1.1547, Math.abs(z) + Math.abs(x) * 0.57735);

// Ridged noise for erosion and smoother, longer waves for the dunes.
function hills(x, z) {
  return (
    0.46 * Math.sin(5 * x + 8 * z) +
    0.31 * Math.sin(11 * x - 6 * z) +
    0.16 * Math.cos(23 * x + 19 * z) +
    0.07 * Math.sin(51 * x - 33 * z)
  );
}

function surface(h, type, angle) {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return (x, z) => {
    const u = x * c - z * s,
      v = x * s + z * c;
    const edge = 1 - smooth(0.69, 0.89, extent(x, z));
    const n = hills(x + h.x, z + h.y);
    if (type === 'pasture') return TOP + edge * (0.018 + n * 0.015);
    if (type === 'fields') return TOP + edge * (0.022 + 0.013 * n + 0.006 * Math.cos(82 * u));
    if (type === 'forest') return TOP + edge * (0.06 + n * 0.066);
    if (type === 'desert') return TOP + edge * (0.065 + 0.055 * Math.sin(16 * u + v * 3 + n * 0.9) + n * 0.016);
    const mound = (a, b, r) => Math.max(0, 1 - Math.hypot(u - a, v - b) / r);
    if (type === 'hills') {
      const m = Math.max(mound(-0.39, 0.24, 0.57), mound(0.35, 0.3, 0.48) * 0.8, mound(0.14, -0.5, 0.34) * 0.6);
      return TOP + edge * (0.035 + 0.042 * n + 0.29 * m + 0.026 * Math.sin(41 * m + n));
    }
    const ridges = Math.max(
      mound(-0.38, 0.26, 0.57),
      mound(0.12, 0.42, 0.51) * 0.82,
      mound(0.48, 0.06, 0.42) * 0.65,
      mound(-0.44, -0.25, 0.36) * 0.57,
    );
    const crags = Math.abs(hills(2.6 * u, 1.85 * v)) + 0.48 * Math.abs(hills(5 * x, 6 * z));
    return TOP + edge * (0.046 + n * 0.036 + (0.81 + 0.29 * n - 0.32 * crags) * ridges + 0.035 * crags);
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
    verge.push(edge);
    pos.push(x, y, z);
    uv.push(((mat % 3) + 0.5 + u * 0.455) / 3, (1.5 - Math.floor(mat / 3) - v * 0.455) / 2);
    colors.push(shade, shade, shade, snow);
  }
  for (const h of GEO.hexes) {
    const { height, angle, type } = surfaces[h.id];
    const mat = materials.indexOf(type),
      N = mat === 4 ? 65 : 33;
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
          const snow = mat === 4 ? smooth(0.34, 0.48, y - TOP - 0.073 * n) : 0;
          const shade = (mat === 0 ? 1.36 : mat === 3 ? 0.87 : 1.02) + 0.19 * n;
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
      const f = smooth(0.05, 0.33, (22 - k) * 0.05);
      const y = TOP - 0.014 - 0.32 * (1 - f);
      const i = pos.length / 3,
        next = j === N - 1 ? i + 1 - N : i + 1;
      vertex(x, y, z, x / 5.6, z / 5.6, 5, 0.61 + f * 0.3 + 0.06 * hills(x, z));
      if (k) indices.push(i - N, next, i, i - N, next - N, next);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  g.setAttribute('verge', new THREE.Float32BufferAttribute(verge, 1));
  g.setIndex(indices);
  g.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({
    map,
    vertexColors: true,
    roughness: 0.95,
    bumpMap: map,
    bumpScale: 0.009,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.clockTime = time;
    const vars = 'varying vec3 ground;\n';
    shader.vertexShader =
      vars +
      'attribute float verge;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      ground=vec3(position.xz,verge);
    `,
      );
    shader.fragmentShader =
      vars +
      'uniform float clockTime;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      // Short grasses feather the boundary without obscuring the building grid.
      vec2 p=ground.xy;
      vec2 detailUV=abs(fract(p*.88)-.5)*.92;
      vec3 detail=texture2D(map, vec2(.019,.517)+detailUV*vec2(.65,1.)).rgb;
      float margin=smoothstep(.81,.993,ground.z+.10*(detail.r-.18));
      float line=smoothstep(.981,1.,ground.z);
      vec3 base=diffuseColor.rgb*vColor.rgb;
      base*=.84+.68*detail.g;
      base=mix(base,vec3(.38,.34,.155)*(.71+detail.g),margin*.79);
      diffuseColor.rgb=mix(base,vec3(.9,.94,.99),vColor.a)*(1.-.4*line);
      float clouds=sin(p.x*1.3-clockTime*.16)+cos(p.y*1.8+clockTime*.07)+sin(dot(p,vec2(2.,1.5))-clockTime*.22);
      diffuseColor.rgb*=1.-.23*smoothstep(.55,2.6,clouds);
    `,
      );
  };
  return model(g, material);
}

function foliageTexture(rand) {
  return canvasTexture(256, 256, (g) => {
    // Individual pine sprays with feathered edges. Different layers overlap in 3D.
    g.lineCap = 'round';
    for (let i = 0; i < 20; i++) {
      const x = 128 + (rand() - 0.5) * 184,
        y = 12 + rand() * 130;
      g.beginPath();
      g.moveTo(128, 249);
      g.lineTo(x, y);
      g.lineWidth = 5;
      g.strokeStyle = '#888';
      g.stroke();
      for (let j = 0; j < 66; j++) {
        const f = rand(),
          light = Math.floor(130 + rand() * 75 + 40 * f);
        const px = 128 + (x - 128) * f,
          py = 249 + (y - 249) * f;
        g.strokeStyle = 'rgb(' + light + ',' + light + ',' + light + ')';
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + (rand() - 0.5) * 45, py - 4 - rand() * 17);
        g.lineWidth = 2 + rand() * 4;
        g.stroke();
      }
    }
  });
}

function vegetation(rand) {
  const verts = [],
    colors = [],
    uvs = [],
    indices = [];
  function spray(x, y, z, angle, width, reach, lift, color) {
    const c = Math.cos(angle),
      s = Math.sin(angle),
      i = verts.length / 3;
    for (const [side, f] of [
      [-1, 0],
      [1, 0],
      [1, 1],
      [-1, 1],
    ]) {
      const w = side * width * (f ? 1 : 0.43);
      verts.push(x + reach * f * c - w * s, y + f * lift, z + reach * f * s + w * c);
      const k = f ? 1.36 : 0.44;
      colors.push(color.r * k, color.g * k, color.b * k);
      uvs.push((side + 1) / 2, f);
    }
    indices.push(i, i + 2, i + 1, i, i + 3, i + 2);
  }
  return {
    tree(parts, x, y, z, H) {
      parts.push(column('#69412a', x, y + H * 0.39, z, H * 0.009, H * 0.043, H * 0.86, 7));
      const color = new THREE.Color().setHSL(
        0.24 + 0.14 * rand(),
        0.36 + rand() * 0.28,
        0.2 + 0.14 * rand(),
        THREE.SRGBColorSpace,
      );
      for (let i = 0; i < 43; i++) {
        const f = i / 43,
          w = H * (0.32 - 0.25 * f) * (0.76 + rand() * 0.42);
        const tint = color.clone().multiplyScalar(0.55 + f + rand() * 0.35);
        spray(
          x,
          y + H * (0.27 + f * 0.7),
          z,
          2.4 * i + rand() * 0.5,
          w * 0.66,
          w,
          H * (f * 0.19 - 0.11 + rand() * 0.11),
          tint,
        );
      }
    },
    tuft(x, y, z, h, light) {
      const c = new THREE.Color(light ? '#b9b83e' : '#799132');
      for (let i = 0; i < 5; i++) spray(x, y, z, i * 2.4, h * 0.55, h * 0.61, h * (0.42 + rand() * 0.68), c);
    },
    mesh() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(indices);
      g.computeVertexNormals();
      return model(
        g,
        new THREE.MeshStandardMaterial({
          map: foliageTexture(rand),
          vertexColors: true,
          side: THREE.DoubleSide,
          alphaTest: 0.42,
          roughness: 1,
        }),
      );
    },
  };
}

function rocks(parts, rand, x, y, z, r, base) {
  const g = new THREE.SphereGeometry(r, 12, 8);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / r,
      v = p.getZ(i) / r,
      t = p.getY(i) / r;
    const d = 1 + 0.23 * hills(u * 0.38 + 1, v * 0.4 + t);
    p.setXYZ(i, u * r * d, t * r * 0.78 * d, v * r * d * 0.76);
  }
  g.computeVertexNormals();
  parts.push(
    paint(g, base, 0.12, rand)
      .rotateY(rand() * TAU)
      .translate(x, y, z),
  );
}

function wheat(h, surface, rand, pos, colors) {
  const { angle, height } = surface,
    c = Math.cos(angle),
    s = Math.sin(angle);
  for (let row = -10; row <= 10; row++) {
    for (let i = 0; i < 155; i++) {
      const u = (row * TAU) / 82 + (rand() - 0.5) * 0.048,
        v = rand() * 1.8 - 0.9;
      const x = u * c + v * s,
        z = -u * s + v * c;
      if (extent(x, z) > 0.88 || Math.abs(v + 0.16) < 0.032 || Math.hypot(x - 0.44, z + 0.27) < 0.16) continue;
      const X = x + h.x,
        Z = z + h.y,
        y = height(x, z),
        tip = y + 0.035 + rand() * 0.055;
      const a = rand() * TAU,
        dx = 0.009 * Math.cos(a),
        dz = 0.009 * Math.sin(a);
      pos.push(X - dx, y - 0.005, Z - dz, X + dx, y - 0.005, Z + dz, X + 0.014, tip, Z);
      const light = 0.48 + 0.51 * rand();
      colors.push(0.32, 0.13, 0.014, 0.56, 0.25, 0.024, 1.4, light, 0.19);
    }
  }
}

export function landscape(group, board, rand, radius, map, parts, time) {
  const trees = vegetation(rand),
    straw = [],
    gold = [];
  const surfaces = board.hexes.map(({ terrain: type }, id) => {
    const angle = type === 'mountains' ? Math.PI + (rand() - 0.5) * 2 : rand() * TAU;
    return { angle, type, height: surface(GEO.hexes[id], type, angle) };
  });
  group.add(groundMesh(surfaces, radius, map, time));
  for (const h of GEO.hexes) {
    const site = surfaces[h.id],
      { type, height } = site;
    const forest = type === 'forest',
      alpine = type === 'mountains';
    if (type === 'fields') wheat(h, site, rand, straw, gold);
    for (let i = 0; i < (forest ? 150 : 82); i++) {
      const x = rand() * 1.7 - 0.85,
        z = rand() * 1.86 - 0.93;
      if (extent(x, z) > 0.86) continue;
      const X = h.x + x,
        Z = h.y + z,
        y = height(x, z);
      if (forest && Math.hypot(x, z) > 0.23 && i < 117) trees.tree(parts, X, y, Z, 0.21 + rand() * 0.31);
      else if (alpine && y < 0.43 && i % 4 === 0) trees.tree(parts, X, y, Z, 0.1 + rand() * 0.17);
      else if (type === 'pasture' && Math.hypot(x, z) > 0.68) trees.tuft(X, y, Z, 0.035 + rand() * 0.075, true);
      else if ((alpine || type === 'hills' || forest) && i < 53) {
        const size = 0.024 + rand() * 0.065;
        const granite = new THREE.Color('#77746b').lerp(new THREE.Color('#edf2fc'), smooth(0.55, 0.73, y));
        rocks(parts, rand, X, y - size * 0.36, Z, size, alpine ? granite : forest ? '#706953' : '#bf6947');
      } else if (type === 'hills' || (type === 'desert' && i % 6 === 0))
        trees.tuft(X, y, Z, 0.055 + rand() * 0.055, true);
    }
    if (type === 'pasture') {
      // Clumps of clover and wildflowers in the long grass.
      for (let i = 0; i < 28; i++) {
        const a = rand() * TAU,
          radius = 0.27 + rand() * 0.47;
        const x = Math.cos(a) * radius,
          z = Math.sin(a) * radius;
        const light = i % 3 === 0;
        for (let j = 0; j < 6; j++) {
          const dx = x + (rand() - 0.5) * 0.11,
            dz = z + (rand() - 0.5) * 0.11;
          const X = h.x + dx,
            Z = h.y + dz,
            y = height(dx, dz);
          trees.tuft(X, y, Z, 0.025 + rand() * 0.025, light);
          if (j % 2 === 0)
            parts.push(column(light ? '#ffdc58' : '#fffdea', X, y + 0.032, Z, 0.011, 0.005, 0.009, 6));
        }
      }
      for (const side of [-1, 1]) {
        for (let j = -2; j <= 2; j++)
          parts.push(box('#72452c', h.x + j * 0.127, TOP + 0.047, h.y + side * 0.718, 0.019, 0.11, 0.019));
        for (const dy of [0.038, 0.079])
          parts.push(box('#b1814c', h.x, TOP + dy, h.y + side * 0.718, 0.54, 0.014, 0.014));
      }
    }
    if (alpine) {
      const mouth = [
        box('#241e1e', 0, 0.055, 0, 0.147, 0.13, 0.14),
        box('#ae7e4b', 0, 0.13, 0.078, 0.194, 0.026, 0.035),
      ];
      for (const side of [-1, 1]) mouth.push(box('#77492e', side * 0.07, 0.06, 0.078, 0.02, 0.13, 0.035));
      for (let i = 0; i < 5; i++) mouth.push(box('#99633d', 0, 0.006, 0.1 + i * 0.045, 0.13, 0.009, 0.018));
      for (const k of [-1, 1]) mouth.push(box('#454349', 0.041 * k, 0.014, 0.18, 0.009, 0.01, 0.24));
      parts.push(finish(mouth).translate(h.x, height(0, 0.52) - 0.012, h.y + 0.52));
    }
  }
  for (let j = 0; j < 48; j++) {
    const a = rand() * TAU;
    for (let i = 0; i < 7; i++) {
      const ang = a + rand() * 0.073,
        r = radius(ang) - rand() * 0.22;
      const x = r * Math.cos(ang),
        z = r * Math.sin(ang);
      rocks(parts, rand, x, 0.026, z, 0.04 + rand() * 0.135, '#837d70');
      if (i % 3 === 0) trees.tuft(x * 0.938, TOP - 0.02, z * 0.938, 0.09, true);
    }
  }
  group.add(trees.mesh());
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(straw, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(gold, 3));
  group.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  return surfaces;
}
