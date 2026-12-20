import * as THREE from 'three';
import { TAU, column, beam, canvasTexture, model, makeRand } from './geo.js';

// Four cutouts in a single atlas. Intensity represents the light reaching
// individual leaves, while vertex colours describe the whole canopy.
const FIR = 0,
  BROADLEAF = 1,
  GRASS = 2,
  GRAIN = 3;
function leafAtlas() {
  const rand = makeRand(702);
  return canvasTexture(1024, 256, (g) => {
    const grey = (v) => 'rgb(' + [v, v, v].join(',') + ')';
    function line(x, y, u, v, w, col) {
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(u, v);
      g.lineWidth = w;
      g.strokeStyle = grey(col);
      g.stroke();
    }
    g.lineCap = 'round';
    line(128, 253, 128, 16, 6, 126);
    for (let j = 0; j < 20; j++) {
      const side = j % 2 ? -1 : 1;
      const y = 242 - j * 10;
      const length = (45 + rand() * 70) * (1 - j * 0.037);
      const dx = side * length,
        dy = -Math.min(y - 14, length * (0.45 + rand() * 0.68));
      line(128, y, 128 + dx, y + dy, 5, 160);
      for (let k = 0; k < 65; k++) {
        const f = rand(),
          x = 128 + dx * f,
          z = y + dy * f;
        line(x, z, x + side * (rand() * 26 - 6), z - rand() * 24, 2 + rand() * 4, 149 + 64 * rand() + f * 42);
      }
    }
    g.translate(256, 0);
    for (let i = 0; i < 32; i++) {
      const a = rand() * TAU,
        d = Math.sqrt(rand());
      const x = 128 + Math.cos(a) * d * 96,
        y = 120 + Math.sin(a) * d * 90;
      line(128, 244, x, y, 3, 108);
      for (let j = 0; j < 23; j++) {
        const u = x + (rand() - 0.5) * 58,
          v = y + (rand() - 0.5) * 54;
        g.fillStyle = grey(138 + rand() * 71 + 50 * (1 - v / 256));
        g.beginPath();
        g.ellipse(u, v, 5 + rand() * 7, 4 + rand() * 4, TAU * rand(), 0, TAU);
        g.fill();
      }
    }
    for (const crop of [false, true]) {
      g.translate(256, 0);
      for (let j = 0; j < (crop ? 21 : 52); j++) {
        const x = 27 + 202 * rand();
        const bend = (x - 128) * (crop ? 0.12 : 0.44) + 32 * rand() - 16;
        const h = crop ? 35 + rand() * 116 : 12 + rand() * 172;
        g.fillStyle = grey(143 + rand() * 103);
        g.beginPath();
        g.moveTo(x - 8, 256);
        g.quadraticCurveTo(x - 3, h + 30, x + bend, h);
        g.quadraticCurveTo(x + 8, h + 43, x + 9, 256);
        g.fill();
        if (crop) {
          line(x, 255, x + bend, h, 4, 220);
          line(x + bend, h + 20, x + bend * 1.25, h - 17, 9, 239 + rand() * 16);
          line(x + bend * 1.25, h - 17, x + bend * 1.38, h - 30, 1.5, 252);
        }
      }
    }
  });
}

function wind(shader, time) {
  shader.uniforms.windTime = time;
  shader.vertexShader =
    'attribute float bend; uniform float windTime;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      float gust = sin(position.x * 7. - windTime * 2.7 + position.z * 4.);
      float breeze = sin(position.z * 12. + position.x * 16. - windTime * 4.1);
      transformed.xz += bend * vec2(.55 + .53 * gust + .23 * breeze, .26 * breeze);
    `,
    );
}

export function vegetation(rand, time) {
  const verts = [],
    colors = [],
    uvs = [],
    indices = [],
    normals = [],
    bends = [];
  function spray(type, x, y, z, angle, width, length, lift, color, sway) {
    const c = Math.cos(angle),
      s = Math.sin(angle),
      i = verts.length / 3;
    const branch = type <= BROADLEAF;
    for (const [side, f] of [
      [-1, 0],
      [1, 0],
      [1, 1],
      [-1, 1],
    ]) {
      const w = side * width * (f || !branch ? 1 : 0.48);
      verts.push(x + length * f * c - w * s, y + lift * f, z + length * f * s + w * c);
      const k = f ? 1.28 : branch ? 0.47 : type === GRAIN ? 0.71 : 0.46;
      colors.push(color.r * k, color.g * k, color.b * k);
      // Light both sides as part of the curved crown, avoiding black card backs.
      const tilt = branch ? 0.92 : 0.26;
      normals.push(tilt * (c - side * 0.48 * s), 1, tilt * (s + side * 0.48 * c));
      uvs.push((type + 0.5 + side * 0.487) * 0.25, 0.014 + 0.972 * f);
      bends.push(f * sway);
    }
    indices.push(i, i + 2, i + 1, i, i + 3, i + 2);
  }

  function crown(x, y, z, size, tint) {
    for (let i = 0; i < 14; i++) {
      const f = i / 14;
      const r = size * (0.8 + 0.35 * rand());
      spray(
        BROADLEAF,
        x,
        y + (f - 0.28) * r * 0.72,
        z,
        i * 2.4,
        r * 0.85,
        r * (1.12 - 0.77 * f),
        r * (0.71 + 0.21 * f + 0.29 * rand()),
        tint.clone().multiplyScalar(0.77 + f * 0.6),
        r * 0.075,
      );
    }
  }

  return {
    tree(parts, x, y, z, H, width = 1) {
      parts.push(column('#714938', x, y + H * 0.39, z, H * 0.008, H * 0.044, H * 0.91, 7));
      const color = new THREE.Color('#357367')
        .lerp(new THREE.Color('#889743'), rand() ** 2)
        .multiplyScalar(0.63 + 0.45 * rand());
      for (let i = 0; i < 38; i++) {
        const f = i / 38,
          w = width * H * (0.36 - 0.32 * f) * (0.84 + rand() * 0.3);
        const tint = color.clone().multiplyScalar(0.49 + f * 0.97 + rand() * 0.28);
        spray(
          FIR,
          x,
          y + H * (0.22 + f * 0.73),
          z,
          2.4 * i + rand() * 0.56,
          w * 0.78,
          w,
          H * (f * 0.21 - 0.108 + rand() * 0.083),
          tint,
          0.006 * f,
        );
      }
    },
    oak(parts, x, y, z, h, color) {
      parts.push(beam('#67432e', [x, y - 0.025, z], [x, y + 0.66 * h, z], h * 0.071, h * 0.022));
      const tint = new THREE.Color(color);
      for (let j = 0; j < 5; j++) {
        const dx = j === 4 ? 0 : Math.cos(j * 2.4) * 0.21 * h;
        const dz = j === 4 ? 0 : Math.sin(j * 2.4) * 0.21 * h;
        const tip = y + h * (j === 4 ? 0.68 : 0.32 + j * 0.066);
        parts.push(
          beam('#735033', [x, y + h * 0.23, z], [x + dx, tip + 0.16 * h, z + dz], h * 0.033, h * 0.012),
        );
        crown(x + dx, tip, z + dz, h * (0.21 + 0.09 * rand()), tint.clone().multiplyScalar(0.74 + 0.11 * j));
      }
    },
    bush(x, y, z, h, color) {
      crown(x, y - 0.012, z, h, new THREE.Color(color));
    },
    tuft(x, y, z, h, light) {
      const tint = new THREE.Color(light ? '#c9b653' : '#8fa744').multiplyScalar(0.7 + rand() * 0.6);
      const a = rand() * TAU;
      for (let i = 0; i < 3; i++)
        spray(GRASS, x, y - 0.006, z, a + i * 2.1, h * 0.85, h * 0.38, h, tint, h * 0.19);
    },
    grain(x, y, z, h, angle, color) {
      for (const side of [-1, 1]) {
        spray(GRAIN, x, y - 0.009, z, angle + side * 0.94, 0.058, 0.026, h, color, h * 0.23);
      }
    },
    mesh() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setAttribute('bend', new THREE.Float32BufferAttribute(bends, 1));
      g.setIndex(indices);
      const mat = new THREE.MeshLambertMaterial({
        map: leafAtlas(),
        vertexColors: true,
        side: THREE.DoubleSide,
        alphaToCoverage: true,
        alphaTest: 0.19,
      });
      mat.onBeforeCompile = (shader) => {
        wind(shader, time);
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <normal_fragment_begin>',
            `
          #include <normal_fragment_begin>
          normal *= faceDirection;
        `,
          )
          .replace(
            '#include <opaque_fragment>',
            `
          // The thin leaves transmit a little light in dense stands.
          outgoingLight += diffuseColor.rgb * mix(.06, .22, step(.75, vMapUv.x));
          #include <opaque_fragment>
        `,
          );
      };
      const mesh = model(g, mat);
      mesh.customDepthMaterial = new THREE.MeshDepthMaterial();
      mesh.customDepthMaterial.onBeforeCompile = (shader) => wind(shader, time);
      return mesh;
    },
  };
}
