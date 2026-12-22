import * as THREE from 'three';
import { TAU, column, beam, canvasTexture, finish, model, makeRand, weather } from './geo.js';
import { air, WIND } from './air.js';
import { Grove, standing, GLOW, FIR_TREE, OAK, POPLAR, BUSH } from './grove.js';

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

// Shared by the leaves, their shadows and the bark.
function wind(shader, time, grove, leafy = true) {
  shader.uniforms.standState = { value: grove.texture };
  shader.uniforms.settled = air.snow;
  shader.uniforms.windTime = time;
  shader.vertexShader =
    standing + 'varying float powder; varying vec3 bough; uniform float windTime;\n' +
    (leafy ? 'attribute float bend, warmth; attribute vec4 lamp; varying float cosy, billow; varying vec4 hung;\n' : '') +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      vec4 standing = standPose();
      powder = standing.z;
      bough = position;
      transformed = lean(transformed, standing);
      ${leafy ? `
      hung = lamp;
      cosy = warmth;
      float gust = sin(position.x * 7. - windTime * 2.7 + position.z * 4.);
      float breeze = sin(position.z * 12. + position.x * 16. - windTime * 4.1);
      transformed.xz += bend * vec2(.55 + .53 * gust + .23 * breeze, .26 * breeze);
      // Gusts cross the island as long fronts that press the crops down.
      const vec2 lee = vec2(${WIND.x}, ${WIND.z});
      float along = dot(position.xz, lee), across = dot(position.xz, vec2(-lee.y, lee.x));
      billow = .5 + .5 * sin(along * 4.6 - windTime * 2.1 + 1.3 * sin(across * 2.7 + windTime * .23) + .6 * sin(along * 1.7));
      billow *= billow * (.65 + .35 * sin(across * 1.3 - windTime * .31));
      transformed.xz += bend * lee * billow * .75;` : ''}
    `,
    );
}

export function vegetation(rand, time) {
  const verts = [],
    colors = [],
    uvs = [],
    indices = [],
    normals = [],
    bends = [],
    stems = [],
    owners = [],
    bark = [];
  const grove = new Grove();
  // Ground cover belongs to no tree. It takes the island's snow directly.
  const loose = [0, 0, 0, -1];
  let stem = loose;
  function wood(g) {
    const count = g.attributes.position.count;
    const data = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) data.set(stem, i * 4);
    g.setAttribute('stem', new THREE.BufferAttribute(data, 4));
    bark.push(g);
  }
  function spray(type, x, y, z, angle, width, length, lift, color, sway) {
    const c = Math.cos(angle),
      s = Math.sin(angle),
      i = verts.length / 3;
    const branch = type <= BROADLEAF;
    const tree = branch && stem !== loose ? grove.trees[stem[3]] : null;
    tree?.boughs.push({ x, y, z, c, s, width, length, lift });
    owners.push(tree);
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
      stems.push(...stem);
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
    tree(x, y, z, H, width = 1) {
      stem = grove.plant(FIR_TREE, x, y, z, H, width);
      wood(column('#714938', x, y + H * 0.39, z, H * 0.008, H * 0.044, H * 0.91, 7));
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
      stem = loose;
    },
    poplar(x, y, z, h) {
      stem = grove.plant(POPLAR, x, y, z, h);
      const lean = (rand() - 0.5) * h * 0.12;
      const brown = '#795136';
      wood(beam(brown, [x, y - 0.018, z], [x + lean, y + h * 0.91, z], h * 0.041, 0.003, 9));
      const tint = new THREE.Color('#507331').lerp(new THREE.Color('#a89f31'), rand() * 0.72);
      const phase = rand() * TAU;
      for (let i = 0; i < 13; i++) {
        const f = i / 13, a = phase + i * 2.4;
        const r = h * (0.108 + rand() * 0.024) * (1 - 0.58 * f ** 2);
        const start = [x + lean * f, y + h * (0.19 + f * 0.59), z];
        const tip = [start[0] + Math.cos(a) * r * 0.69, start[1] + h * 0.14, z + Math.sin(a) * r * 0.69];
        wood(beam(brown, start, tip, h * 0.014 * (1 - f * 0.6), 0.0018));
        const leaves = tint.clone().lerp(new THREE.Color('#cfce52'), f ** 2 * 0.58);
        crown(...tip, r, leaves.multiplyScalar(0.65 + f * 0.52 + rand() * 0.18));
      }
      stem = loose;
    },
    oak(x, y, z, h, color) {
      stem = grove.plant(OAK, x, y, z, h);
      wood(beam('#67432e', [x, y - 0.025, z], [x, y + 0.66 * h, z], h * 0.071, h * 0.022));
      const tint = new THREE.Color(color);
      for (let j = 0; j < 5; j++) {
        const dx = j === 4 ? 0 : Math.cos(j * 2.4) * 0.21 * h;
        const dz = j === 4 ? 0 : Math.sin(j * 2.4) * 0.21 * h;
        const tip = y + h * (j === 4 ? 0.68 : 0.32 + j * 0.066);
        wood(beam('#735033', [x, y + h * 0.23, z], [x + dx, tip + 0.16 * h, z + dz], h * 0.033, h * 0.012));
        crown(x + dx, tip, z + dz, h * (0.21 + 0.09 * rand()), tint.clone().multiplyScalar(0.74 + 0.11 * j));
      }
      stem = loose;
    },
    bush(x, y, z, h, color) {
      stem = grove.plant(BUSH, x, y - 0.012, z, h * 1.35, 1, color);
      crown(x, y - 0.012, z, h, new THREE.Color(color));
      stem = loose;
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
    // Returns the leaves, the bark and the strings of lights.
    meshes(atlas, seed, lit) {
      grove.finish(seed);
      grove.string();
      // Each bough knows the lamp that hangs nearest, for the pool of light
      // around it, and feels a little warmth from all the rest.
      const lamp = new Float32Array(owners.length * 16), warmth = new Float32Array(owners.length * 4);
      owners.forEach((tree, i) => {
        if (!tree) return;
        const v = i * 12, middle = (k) => (verts[v + k] + verts[v + 3 + k] + 2 * verts[v + 6 + k] + 2 * verts[v + 9 + k]) / 6;
        const near = grove.nearest(tree, middle(0), middle(1), middle(2));
        if (!near) return;
        for (let k = 0; k < 4; k++) {
          lamp.set([near.x, near.y, near.z, 1 + near.beat], (i * 4 + k) * 4);
          warmth[i * 4 + k] = grove.warmth(tree, verts[v + k * 3], verts[v + k * 3 + 1], verts[v + k * 3 + 2]);
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setAttribute('bend', new THREE.Float32BufferAttribute(bends, 1));
      g.setAttribute('stem', new THREE.Float32BufferAttribute(stems, 4));
      g.setAttribute('lamp', new THREE.BufferAttribute(lamp, 4));
      g.setAttribute('warmth', new THREE.BufferAttribute(warmth, 1));
      g.setIndex(indices);
      const mat = new THREE.MeshLambertMaterial({
        map: leafAtlas(),
        vertexColors: true,
        side: THREE.DoubleSide,
        alphaToCoverage: true,
        alphaTest: 0.19,
      });
      mat.onBeforeCompile = (shader) => {
        wind(shader, time, grove);
        shader.uniforms.lit = lit;
        shader.uniforms.night = air.night;
        shader.fragmentShader = `
          varying float powder, cosy, billow; varying vec3 bough; varying vec4 hung;
          uniform float lit, night, windTime;
          float sprinkle(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        ` + shader.fragmentShader
          .replace(
            '#include <normal_fragment_begin>',
            `
          #include <normal_fragment_begin>
          normal *= faceDirection;
        `,
          )
          .replace(
            '#include <color_fragment>',
            `
          #include <color_fragment>
          float species = floor(vMapUv.x * 4.);
          float leafLight = texture2D(map, vMapUv).g;
          if (species < 2.) {
            // A card seen on edge is only a streak. Thin it out and let the
            // sprays that face the viewer carry the canopy.
            vec3 flat_ = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
            diffuseColor.a *= smoothstep(.0, .4, abs(dot(flat_, normalize(vViewPosition))));
          } else {
            // Bent ears turn their pale sides up as each gust goes by.
            diffuseColor.rgb *= 1. + (species > 2.5 ? vec3(.3,.29,.24) : vec3(.15,.16,.08)) * (billow - .3) * vMapUv.y;
          }
          if (powder > 0.) {
            // Snow loads the outer half of each bough first and thickens
            // inwards. Crops and turf keep their own colour underneath.
            float load = species < 1. ? .94 : species < 2. ? .9 : species < 3. ? .52 : .33;
            float clump = sprinkle(floor(bough * 31.)) * .3 + .24 * sin(bough.x * 37. + bough.y * 21.) * sin(bough.z * 33. - bough.y * 17.);
            float depth = vMapUv.y * .92 + leafLight * .42 + clump - mix(1.72, species < 1. ? 1.02 : species < 2. ? .98 : .74, powder);
            float cover = smoothstep(0., .2, depth) * load;
            vec3 rime = mix(vec3(.5, .6, .78), vec3(.93, .97, 1.04), smoothstep(.3, .95, leafLight * .55 + vMapUv.y * .5));
            diffuseColor.rgb = mix(diffuseColor.rgb, rime, cover);
          }
        `,
          )
          .replace(
            '#include <opaque_fragment>',
            `
          // The thin leaves transmit a little light in dense stands.
          outgoingLight += diffuseColor.rgb * mix(.06, .22, step(.75, vMapUv.x));
          #if NUM_DIR_LIGHTS > 0
            // Looking towards the sun, leaves light up from behind.
            float through = pow(saturate(.5 - .5 * dot(normalize(vViewPosition), directionalLights[0].direction)), 3.);
            outgoingLight += reflectedLight.directDiffuse * vec3(.9,.95,.3) * through * (1. - .7 * powder);
          #endif
          if (lit > 0. && hung.w > .5) {
            // A small pool of candlelight on the needles beside each lamp.
            vec3 arm = bough - hung.xyz;
            float reach = dot(arm, arm);
            float pool = .85 * exp(-reach / .00012) + .3 * exp(-reach / .0009);
            pool *= .86 + .14 * sin(windTime * (.5 + .7 * (hung.w - 1.)) + (hung.w - 1.) * 57.);
            outgoingLight += ${GLOW} * (pool + .24 * cosy) * lit * (min(diffuseColor.rgb, .55) * 1.25 + .012) * mix(.5, 1.05, night);
          }
          #include <opaque_fragment>
        `,
          );
      };
      const mesh = model(g, mat);
      mesh.customDepthMaterial = new THREE.MeshDepthMaterial();
      mesh.customDepthMaterial.onBeforeCompile = (shader) => wind(shader, time, grove);
      const trunkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
      trunkMat.onBeforeCompile = (shader) => wind(shader, time, grove, false);
      weather(trunkMat, atlas);
      const trunks = model(bark, trunkMat);
      trunks.customDepthMaterial = new THREE.MeshDepthMaterial();
      trunks.customDepthMaterial.onBeforeCompile = (shader) => wind(shader, time, grove, false);
      return { grove, leaves: mesh, trunks, lights: grove.garlands(lit) };
    },
  };
}
