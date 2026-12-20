// Small models are built in local coordinates and batched by material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
export { makeRng as makeRand } from '../game/board.js';

export const TAU = 2 * Math.PI;
export const TOP = 0.26;
export const smooth = (a, b, v) => THREE.MathUtils.smoothstep(v, a, b);

// Reuse the granite's luminance for fine surface variation on small models.
// Project in local space so the detail travels with each articulated part.
export function weather(material, atlas, strength = 1) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grainAtlas = { value: atlas };
    shader.uniforms.grainStrength = { value: strength };
    const vars = 'varying vec2 detailPos;\n';
    shader.vertexShader =
      vars +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      detailPos=position.xz+position.y*vec2(.65,-.73);
    `,
      );
    shader.fragmentShader =
      vars +
      'uniform sampler2D grainAtlas; uniform float grainStrength;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      vec2 detail=abs(fract(detailPos*2.7)-.5);
      float mottling=texture2D(grainAtlas,vec2(.35,.025)+detail*vec2(.593,.88)).g;
      diffuseColor.rgb*=mix(1.,clamp(.66+1.38*mottling,.58,1.52),grainStrength);
    `,
      );
  };
  material.needsUpdate = true;
}

export function paint(geometry, color, grain = 0, random = Math.random) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  if (!g.attributes.normal) g.computeVertexNormals();
  const p = g.attributes.position;
  const tint = new THREE.Color(color);
  const data = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const light = grain ? 1 + (random() * 2 - 1) * grain : 1;
    data.set([tint.r * light, tint.g * light, tint.b * light], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(data, 3));
  return g;
}

export function finish(parts) {
  const g = mergeGeometries(parts);
  g.computeBoundingSphere();
  return g;
}

export function model(parts, material) {
  const m = new THREE.Mesh(Array.isArray(parts) ? finish(parts) : parts, material);
  m.castShadow = m.receiveShadow = true;
  return m;
}

export const box = (c, x, y, z, w, h, d) => paint(new THREE.BoxGeometry(w, h, d), c).translate(x, y, z);
export const round = (c, x, y, z, w, h, d, n = 10) =>
  paint(new THREE.SphereGeometry(1, n, Math.ceil(n * 0.66)), c)
    .scale(w, h, d)
    .translate(x, y, z);
export const column = (c, x, y, z, top, bottom, h, n = 12) =>
  paint(new THREE.CylinderGeometry(top, bottom, h, n), c).translate(x, y, z);

// A curved cloth panel with a stitched lower edge. Use a second phase as a
// morph target on the ships so the fly end ripples while the hoist stays put.
export function pennant(color, width, height, phase = 0) {
  const cloth = new THREE.PlaneGeometry(1, 1, 18, 8);
  const p = cloth.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5,
      v = p.getY(i);
    const wave = Math.sin(8 * u + phase);
    p.setXYZ(
      i,
      u * width,
      height * (v * (1 - 0.36 * u) + u * (0.12 + wave * 0.06)),
      u * height * (0.26 * wave + 0.09 * v),
    );
  }
  cloth.computeVertexNormals();
  const result = paint(cloth, color);
  const colors = result.attributes.color;
  for (let i = 0; i < colors.count; i++) {
    if (Math.floor(i / (18 * 6)) === 6) colors.setXYZ(i, 1, 0.78, 0.36);
  }
  return result;
}

export function beam(color, start, end, r, tip = r, n = 6) {
  const a = new THREE.Vector3(...start),
    b = new THREE.Vector3(...end);
  const g = column(color, 0, 0, 0, tip, r, a.distanceTo(b), n);
  const dir = b.clone().sub(a).normalize();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
  return g.translate(...a.lerp(b, 0.5).toArray());
}

// Release shared parts once when an entire map or convoy is retired.
export function disposeGroup(group, keep = new Set()) {
  const items = new Set();
  group.traverse((o) => {
    if (o.isInstancedMesh) items.add(o);
    if (o.geometry && !o.isSprite) items.add(o.geometry);
    if (o.customDepthMaterial) items.add(o.customDepthMaterial);
    if (o.material) {
      items.add(o.material);
      if (o.material.map) items.add(o.material.map);
    }
  });
  for (const item of items) if (!keep.has(item)) item.dispose();
  group.clear();
}

export function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
