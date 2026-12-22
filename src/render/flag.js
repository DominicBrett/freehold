import * as THREE from 'three';
import { air } from './air.js';
import { model } from './geo.js';

// Woven flags. The CPU supplies a flat grid pinned to its hoist and the
// vertex shader makes it a sheet of cloth: two travelling waves grow towards
// the fly, the whole panel sags between gusts, and lighting uses the true
// surface normal. The charge is drawn analytically, so it stays sharp at any
// distance and needs no texture.
export const CROWN = 0, ANCHOR = 1, STREAMER = 2;

// `cloth` is the position on the panel (0 to 1 from the hoist and the foot)
// followed by its real width and height. Several flags can share one mesh.
export function flagCloth(color, width, height, charge, x = 0, y = 0, z = 0, columns = 26, rows = 12) {
  const g = new THREE.PlaneGeometry(1, 1, columns, rows);
  const { position: p, uv } = g.attributes;
  const cloth = new Float32Array(p.count * 4), hoist = new Float32Array(p.count * 4), tint = new Float32Array(p.count * 3);
  const c = new THREE.Color(color);
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    cloth.set([u, v, width, height], i * 4);
    hoist.set([x, y, z, charge], i * 4);
    tint.set([c.r, c.g, c.b], i * 3);
    p.setXYZ(i, x + u * width, y + (v - 0.5) * height, z);
  }
  g.setAttribute('cloth', new THREE.BufferAttribute(cloth, 4));
  g.setAttribute('hoist', new THREE.BufferAttribute(hoist, 4));
  g.setAttribute('color', new THREE.BufferAttribute(tint, 3));
  g.deleteAttribute('uv');
  return g;
}

const drape = /* glsl */ `
  attribute vec4 cloth, hoist;
  uniform float flagTime;
  varying vec3 panel;
  vec3 billow(vec2 q, float phase) {
    float w = cloth.z, h = cloth.w, stretch = w / h;
    float t = flagTime * 1.18 + phase;
    float breeze = .74 + .2 * sin(t * .53) + .12 * sin(t * 1.31 + 1.7);
    float free = q.x * (1.32 - .32 * q.x);
    // Folds run diagonally from the upper hoist, as they do on a real flag.
    float a = q.x * (3.3 + .9 * stretch) - t * 5.4 + (1. - q.y) * 1.15;
    float b = q.x * (6.8 + 1.7 * stretch) - t * 8.9 - q.y * 1.9 + 2.1;
    float side = (.215 * sin(a) + .066 * sin(b) + .05 * sin(t * 1.9) * q.x) * free * breeze;
    float slack = 1. - breeze;
    float reach = q.x * (1. - .07 * free - .15 * slack * q.x);
    float drop = q.x * q.x * (.06 + .34*slack) + .045 * free * cos(a * 1.0 + .6);
    return vec3(reach * w, (q.y - .5) * h - drop * h, side * h * 1.25);
  }`;

const phase = 'dot(hoist.xyz + modelMatrix[3].xyz, vec3(3.1, 1.7, 5.3))';
function shape(shader) {
  shader.uniforms.flagTime = air.time;
  shader.vertexShader = drape + '\n' + shader.vertexShader
    .replace('#include <beginnormal_vertex>', `
      vec3 flat0 = billow(cloth.xy, ${phase});
      vec3 objectNormal = normalize(cross(
        billow(cloth.xy + vec2(.012, 0.), ${phase}) - flat0,
        billow(cloth.xy + vec2(0., .02), ${phase}) - flat0));`)
    .replace('#include <begin_vertex>', `
      vec3 transformed = hoist.xyz + billow(cloth.xy, ${phase});
      panel = vec3(cloth.xy, hoist.w);`);
}

// Trim the fly into a swallowtail. Both passes discard the same notch.
const cut = /* glsl */ `
  float notch = panel.z > 1.5 ? .34 : .17;
  float fly = 1. - notch * (1. - abs(2. * panel.y - 1.));
  if (panel.x > fly) discard;`;

const charges = /* glsl */ `
  varying vec3 panel;
  uniform float flagSnow;
  float edge(float d) { float w = max(fwidth(d), .0015); return 1. - smoothstep(-w, w, d); }
  float bar(vec2 p, vec2 a, vec2 b, float r) {
    vec2 q = p - a, s = b - a;
    return length(q - s * clamp(dot(q, s) / dot(s, s), 0., 1.)) - r;
  }
  float crown(vec2 p) {
    p.y += .03;
    float w = .43 + .13 * p.y;
    float peak = abs(fract(abs(p.x) / w * 1.25 + .5) - .5) * 2.;
    float top = .3 - .37 * peak + .07 * (1. - abs(p.x) / w);
    float body = max(max(abs(p.x) - w, p.y - top), -p.y - .29);
    float gap = max(abs(p.y + .165) - .017, abs(p.x) - w);
    float d = max(body, -gap);
    for (int i = -1; i <= 1; i++) {
      float x = float(i);
      d = min(d, length(p - vec2(x * w * .8, .335 + .045 * (1. - abs(x)))) - .052);
    }
    return d;
  }
  float anchor(vec2 p) {
    p.x = abs(p.x);
    float d = abs(length(p - vec2(0., .33)) - .075) - .028;
    d = min(d, bar(p, vec2(0., .24), vec2(0., -.36), .037));
    d = min(d, bar(p, vec2(0., .14), vec2(.19, .14), .032));
    float arm = abs(length(p - vec2(0., -.05)) - .31) - .037;
    d = min(d, max(arm, p.y + .05 + p.x * .22));
    return min(d, bar(p, vec2(.31, -.05), vec2(.21, -.1), .034));
  }`;

const weave = /* glsl */ `
  #include <color_fragment>
  ${cut}
  vec2 q = panel.xy;
  vec3 dye = diffuseColor.rgb;
  float dark = 1. - smoothstep(.02, .09, max(dye.r, max(dye.g, dye.b)));
  vec3 thread = mix(vec3(.93, .58, .16), vec3(.86, .87, .84), dark);
  bool streamer = panel.z > 1.5;
  float aspect = streamer ? 3. : 1.62;
  // Distance to the cut edge, in units of the hoist.
  float rim = min(min(q.y, 1. - q.y), (fly - q.x) * aspect * .88);
  float hem = edge(rim - (streamer ? .11 : .062));
  dye *= 1. - .17 * edge(abs(rim - .115) - .012) * (streamer ? 0. : 1.);
  float gilt = hem;
  if (streamer) gilt = max(gilt, edge(abs(q.y - .5) - .085) * edge(.05 - q.x));
  else {
    vec2 p = (q - vec2(.43, .5)) * vec2(aspect, 1.) * 1.16;
    float mark = panel.z < .5 ? crown(p) : anchor(p);
    dye *= 1. - .42 * edge(mark - .035);
    gilt = max(gilt, edge(mark));
  }
  vec3 fabric = mix(dye, thread, gilt);
  // Canvas sleeve at the hoist, seams between the cloths and a fine weave.
  fabric = mix(fabric, vec3(.72, .63, .48), edge(q.x - .035));
  vec2 yarn = q * vec2(aspect, 1.) * 74.;
  float close = 1. - smoothstep(.25, .9, max(fwidth(yarn.x), fwidth(yarn.y)));
  fabric *= 1. + close * (.09 * sin(yarn.x * 6.283) * sin(yarn.y * 6.283) - .05 * gilt * sin((yarn.x + yarn.y) * 3.14));
  fabric *= .94 + .06 * smoothstep(0., .05, abs(q.x - .52));
  fabric = mix(fabric, vec3(.86, .91, .97), flagSnow * .5 * smoothstep(.9, 1., q.y));
  diffuseColor.rgb = fabric;`;

export function flagMaterial(ghost = false) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, roughness: 0.71,
    transparent: ghost, opacity: ghost ? 0.7 : 1, depthWrite: !ghost,
  });
  material.onBeforeCompile = (shader) => {
    shape(shader);
    shader.uniforms.flagSnow = air.snow;
    shader.fragmentShader = charges + '\n' + shader.fragmentShader
      .replace('#include <color_fragment>', weave)
      .replace('#include <opaque_fragment>', `
        // Sunlight soaks through the cloth, warming the side in shade.
        outgoingLight += diffuseColor.rgb * diffuseColor.rgb * .3 + diffuseColor.rgb * .1;
        #include <opaque_fragment>`);
  };
  return material;
}

let shadow;
function shadowMaterial() {
  if (shadow) return shadow;
  shadow = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  shadow.onBeforeCompile = (shader) => {
    shape(shader);
    shader.fragmentShader = 'varying vec3 panel;\n' + shader.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + cut);
  };
  // Every flag shares this for the life of the page. Scenes that are being
  // cleared must leave it alone.
  shadow.dispose = () => {};
  return shadow;
}

export function flag(cloth, material) {
  const mesh = model(cloth, material);
  mesh.customDepthMaterial = shadowMaterial();
  // The cloth leaves its flat bounds as it swings.
  mesh.frustumCulled = false;
  return mesh;
}
