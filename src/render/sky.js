import * as THREE from 'three';
import { air } from './air.js';

// The sky, the light it lends the sea and the haze between them all come from
// one function, so the horizon closes without a seam at any hour.
export const skyUniforms = () => ({
  zenith: air.zenith, skyline: air.skyline, sunGlow: air.sunGlow, sunward: { value: SUNWARD },
});

export const SUNWARD = new THREE.Vector3(-9, 8.5, -4.5).normalize();

export const heavens = /* glsl */ `
  uniform vec3 zenith, skyline, sunGlow, sunward;
  // Clear air in a direction. Below the horizon it stays at the horizon.
  vec3 heavens(vec3 d) {
    float up = max(d.y, 0.);
    vec3 c = mix(skyline, zenith, 1. - exp(-up * 3.1));
    float s = max(dot(normalize(vec3(d.x, up, d.z)), sunward), 0.);
    return c + sunGlow * (.16 * pow(s, 3.) + .3 * pow(s, 24.));
  }
`;

// A shell around the camera, drawn behind everything else. `noise` is the
// tiling height field from the sea.
export function sky(noise) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { ...skyUniforms(), noise: { value: noise }, time: air.time, night: air.night, settled: air.snow },
    vertexShader: /* glsl */ `
      varying vec3 dir;
      void main() {
        dir = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      ${heavens}
      uniform sampler2D noise;
      uniform float time, night, settled;
      varying vec3 dir;
      // Fair-weather cloud standing along the horizon. x runs once around the
      // sky and y is the height above the sea.
      float bank(vec2 q) {
        vec2 uv = vec2(q.x * 7. + time * .0011, q.y * 2.6);
        float n = .5 * textureLod(noise, uv, 0.).b
                + .27 * textureLod(noise, uv * 3. + .31, 0.).b
                + .14 * textureLod(noise, uv * 7. + .57, 0.).b
                + .09 * textureLod(noise, uv * 15. + .13, 0.).b;
        // Flat feet, billowing heads, then clear air above.
        float rise = smoothstep(-.01, .045, q.y) * (1. - smoothstep(.03, .3, q.y));
        return n + .25 * rise + .05 * settled;
      }
      float hash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      void main() {
        vec3 d = normalize(dir);
        vec3 c = heavens(d);
        if (d.y > 0.) {
          float turn = atan(d.z, d.x) / 6.2831853 + .5;
          // Thin cirrus drawn out by the wind far overhead.
          vec2 high = d.xz / (d.y + .16);
          float wisp = textureLod(noise, high * vec2(.045,.12) + time * .0006, 0.).b * .6
                     + textureLod(noise, high * vec2(.13,.4) + .4, 0.).b * .4;
          vec3 white = mix(mix(skyline, vec3(1.), .5) * .86, skyline * 1.45, smoothstep(.3, 1., night)) + .3 * sunGlow;
          c = mix(c, white, smoothstep(.44, .8, wisp) * smoothstep(.04, .4, d.y) * mix(.34, .2, night));
          vec2 q = vec2(turn, d.y);
          float here = bank(q);
          float body = smoothstep(.61, .82, here);
          // Compare with the cloud a little nearer the sun for light and shade.
          float side = sign(sin(atan(sunward.z, sunward.x) - atan(d.z, d.x)));
          float lit = smoothstep(-.06, .09, here - bank(q + vec2(side * .0034, .015)));
          vec3 shade = mix(skyline * .86, zenith, .16);
          vec3 puff = mix(shade, white, .3 + .7 * lit);
          // Distance swallows the feet of the furthest clouds.
          c = mix(c, puff, body * smoothstep(.0, .06, d.y) * mix(.82, .36, night));
          if (night > .5) {
            vec3 cell = floor(d * 150.), at = fract(d * 150.) - .5;
            float seed = hash(cell);
            float star = step(.976, seed) * (1. - smoothstep(.05, .3, length(at + .3 * (hash(cell + 7.) - .5))));
            star *= .55 + .45 * sin(time * (.7 + 2. * hash(cell + 3.)) + seed * 900.);
            c += vec3(.72, .84, 1.) * star * (.3 + 1.6 * hash(cell + 11.)) * smoothstep(.5, 1., night)
               * smoothstep(.01, .13, d.y) * (1. - body);
          }
        }
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), material);
  dome.frustumCulled = false;
  dome.renderOrder = 10; // After everything solid, so hidden sky costs nothing.
  return dome;
}
