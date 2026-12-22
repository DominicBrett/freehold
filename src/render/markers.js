import * as THREE from 'three';
import { air } from './air.js';

// Places to build and choose, drawn as fine gilt outlines over a soft wash of
// the player's colour. Every shape is a distance field on one flat card, so
// lines stay equally thin and clean at any zoom.
const SHAPES = {
  vertex: { card: [0.36, 0.36], field: 'length(p) - .09', line: 0.0115, wash: 0.86, bleed: 0.022 },
  edge: { card: [0.72, 0.3], field: 'box(p, vec2(.247, .05), .034)', line: 0.0092, wash: 0.74, bleed: 0.022 },
  hex: { card: [1.92, 1.92], field: 'hexagon(p.yx, .705)', line: 0.0115, wash: 0, bleed: 0.042 },
};

export const markerCard = (kind) => new THREE.PlaneGeometry(...SHAPES[kind].card).rotateX(-Math.PI / 2);

export function markerMaterial(kind, colour, lit = false) {
  const { card: [across, deep], field, line, wash, bleed } = SHAPES[kind];
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      tint: { value: new THREE.Color(colour) },
      lit: { value: Number(lit) },
      strength: { value: 1 },
      time: air.time,
    },
    vertexShader: /* glsl */ `
      varying vec2 p;
      void main() {
        p = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint;
      uniform float lit, strength, time;
      varying vec2 p;
      float box(vec2 q, vec2 size, float corner) {
        q = abs(q) - size + corner;
        return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - corner;
      }
      float hexagon(vec2 q, float r) {
        const vec3 k = vec3(-.8660254, .5, .5773503);
        q = abs(q);
        q -= 2. * min(dot(k.xy, q), 0.) * k.xy;
        q -= vec2(clamp(q.x, -k.z * r, k.z * r), r);
        return length(q) * sign(q.y);
      }
      void main() {
        float d = ${field};
        float pixel = max(fwidth(d), 1e-5);
        // Never thinner than two pixels, however far away.
        float width = max(${line.toFixed(4)} * (1. + .35 * lit), pixel * 1.15);
        float line = 1. - smoothstep(width - pixel * .5, width + pixel, abs(d));
        float inside = 1. - smoothstep(-pixel, pixel, d);
        float glow = exp(-abs(d) / ${bleed.toFixed(3)}) * .6 * lit;
        // Shade the ground just outside the line, so gold reads on wheat and snow.
        float shade = exp(-max(d, 0.) / ${(bleed * 0.8).toFixed(4)}) * .62 * (1. - inside)
                    + inside * max(${wash.toFixed(2)}, .5 * exp(d / ${bleed.toFixed(3)}));
        // A glint travels slowly around the gilding.
        float glint = pow(.5 + .5 * cos(atan(p.y, p.x) - time * 1.15), 10.);
        vec3 gilt = mix(vec3(1.05, .6, .17), vec3(1.5, 1.16, .62), clamp(.7 * glint + .4 * lit, 0., 1.));
        // Enamel: the player's colour, held apart from the gold by a dark rim.
        // Side by side the two would blend to grey from a distance.
        float enamel = smoothstep(width + .004, width + .02, -d);
        vec3 dim = tint * enamel * (.5 + .3 * lit) + vec3(.004, .009, .013);
        float edge = 1. - smoothstep(.8, 1., length(p / vec2(${(across / 2).toFixed(3)}, ${(deep / 2).toFixed(3)})));
        ${kind === 'edge' ? 'edge = 1. - smoothstep(.055, .098, d);' : ''}
        float alpha = max(line, max(shade, glow * .5) * edge);
        vec3 c = mix(dim * alpha + tint * glow * edge * .8, gilt, line);
        gl_FragColor = vec4(c, alpha) * strength;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
