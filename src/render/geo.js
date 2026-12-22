// Small models are built in local coordinates and batched by material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { air } from './air.js';
export { makeRng as makeRand } from '../game/board.js';

export const TAU = 2 * Math.PI;
export const TOP = 0.26;
export const smooth = (a, b, v) => THREE.MathUtils.smoothstep(v, a, b);

// Windows share one exact tint. The surface shader lights them after sunset.
export const LAMP = '#ffd17b';
const lamp = new THREE.Color(LAMP);
// Round towers of dressed stone use this tint, which marks them for coursing.
export const ASHLAR = '#e2cda4';
const ashlar = new THREE.Color(ASHLAR);

// Reuse the granite's luminance for fine surface variation on small models.
// Project in local space so the detail travels with each articulated part.
// Snow settles on faces that look up. `cover` limits it on pieces and animals,
// where strong or very dark paint always shows through to identify the owner.
export function weather(material, atlas, strength = 1, cover = 0.94) {
  const previous = material.onBeforeCompile;
  // Programs are cached by the text of this hook, which is the same for every
  // weathered material. Include whatever it wraps.
  material.customProgramCacheKey = () => 'weather' + previous.toString();
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    Object.assign(shader.uniforms, {
      grainAtlas: { value: atlas },
      grainStrength: { value: strength },
      snowCover: { value: cover },
      lampTint: { value: lamp },
      wallTint: { value: ashlar },
      settled: air.snow,
      night: air.night,
    });
    const vars = 'varying vec2 detailPos; varying vec3 drift; varying vec4 shell;\n';
    shader.vertexShader =
      vars +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      detailPos=position.xz+position.y*vec2(.65,-.73);
    `,
      ).replace(
        '#include <project_vertex>',
        `
      #include <project_vertex>
      vec3 placed=(modelMatrix*vec4(transformed,1.)).xyz;
      drift=vec3(placed.xz, normalize(mat3(modelMatrix)*normal).y);
      shell=vec4(normal.xz, position.y, placed.y);
    `,
      );
    shader.fragmentShader =
      vars +
      'uniform sampler2D grainAtlas; uniform vec3 lampTint, wallTint; uniform float grainStrength, snowCover, settled, night;\nfloat damp = 0.;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      vec2 detail=abs(fract(detailPos*2.7)-.5);
      float mottling=texture2D(grainAtlas,vec2(.35,.025)+detail*vec2(.593,.88)).g;
      float worn=clamp(.66+1.38*mottling,.58,1.52);
      // Sea water darkens and polishes whatever stands in it.
      damp=1.-smoothstep(.012,.085,shell.w+.03*(mottling-.25));
      diffuseColor.rgb*=1.-.34*damp;
      #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
      vec3 wall=abs(vColor.rgb-wallTint);
      if (wall.r+wall.g+wall.b<.012) {
        // Coursed ashlar. The normal of a round tower gives the angle around
        // it, so the blocks follow the curve and break joint in every row.
        const float HIGH=.0262, ROUND=13.;
        float row=shell.z/HIGH, course=floor(row);
        float turn=(atan(shell.y,shell.x)/6.2831853+.5)*ROUND+.5*mod(course,2.);
        float block=mod(floor(turn),ROUND);
        vec2 joint=vec2(fract(turn),fract(row));
        joint=min(joint,1.-joint)*vec2(1.3*HIGH,HIGH);
        float pixel=fwidth(shell.z)+1e-5, seen=1.-smoothstep(.2,.62,pixel/HIGH);
        float mortar=1.-smoothstep(.0007,.0007+max(.0011,pixel),min(joint.x,joint.y));
        float tone=fract(sin(dot(vec2(block,course),vec2(12.9898,78.233)))*43758.5453);
        worn=mix(worn,mix(1.,worn,.5)*(.8+.34*tone),seen);
        diffuseColor.rgb*=mix(vec3(1.),vec3(.56,.52,.48),mortar*seen);
      }
      #endif
      diffuseColor.rgb*=mix(1.,worn,grainStrength);
      #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
      if (settled > 0.) {
        float bright=max(vColor.r,max(vColor.g,vColor.b)), dull=min(vColor.r,min(vColor.g,vColor.b));
        float heraldry=snowCover > .9 ? 0. : max(smoothstep(.55,.86,(bright-dull)/max(bright,.001)),1.-smoothstep(.02,.07,bright));
        vec2 patchUV=abs(fract(drift.xy*.83)-.5);
        float clump=texture2D(grainAtlas,vec2(.026,.53)+patchUV*vec2(.54,.88)).g+.7*mottling;
        float bank=smoothstep(0.,.21,drift.z*.72+clump*.62-mix(1.34,.63,settled));
        bank*=snowCover*(1.-.86*heraldry);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.8,.87,.96)*(.9+.42*mottling),bank);
      }
      #endif
    `,
      ).replace(
        '#include <roughnessmap_fragment>',
        `
      #include <roughnessmap_fragment>
      roughnessFactor=mix(roughnessFactor,.52,damp);
    `,
      ).replace(
        '#include <emissivemap_fragment>',
        `
      #include <emissivemap_fragment>
      #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
      vec3 pane=abs(vColor.rgb-lampTint);
      totalEmissiveRadiance+=vec3(3.4,1.52,.38)*night*(1.-step(.012,pane.r+pane.g+pane.b));
      #endif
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
