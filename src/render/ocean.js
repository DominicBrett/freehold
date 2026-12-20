import * as THREE from 'three';
import { makeRand, smooth } from './geo.js';

// A periodic height field, its two derivatives, and a network of caustics.
// Reuse the same mipmapped texture for several wave scales and directions.
function waveMap() {
  const rand = makeRand(721);
  const size = 256;
  const heights = new Float32Array(size * size);
  const data = new Uint8ClampedArray(size * size * 4);
  for (let n = 4; n <= 128; n *= 2) {
    const noise = Float32Array.from({ length: n * n }, () => rand() - 0.5);
    const sample = (x, y) => noise[(y % n) * n + (x % n)];
    for (let i = 0; i < heights.length; i++) {
      const u = ((i % size) * n) / size,
        v = (Math.floor(i / size) * n) / size;
      const x = Math.floor(u),
        y = Math.floor(v);
      const s = smooth(0, 1, u - x),
        t = smooth(0, 1, v - y);
      const a = sample(x, y) * (1 - s) + sample(x + 1, y) * s;
      const b = sample(x, y + 1) * (1 - s) + sample(x + 1, y + 1) * s;
      heights[i] += (a * (1 - t) + b * t) * (4 / n) ** 0.78;
    }
  }
  const field = (x, y) => heights[((y + size) % size) * size + ((x + size) % size)];
  const cells = 16;
  const points = Array.from({ length: cells * cells }, () => [rand(), rand()]);
  for (let i = 0; i < heights.length; i++) {
    const x = i % size,
      y = Math.floor(i / size);
    const u = (x * cells) / size,
      v = (y * cells) / size;
    let a = Infinity,
      b = Infinity;
    for (let j = Math.floor(v) - 1; j <= Math.floor(v) + 1; j++) {
      for (let k = Math.floor(u) - 1; k <= Math.floor(u) + 1; k++) {
        const point = points[((j + cells) % cells) * cells + ((k + cells) % cells)];
        const d = (u - k - point[0]) ** 2 + (v - j - point[1]) ** 2;
        b = Math.min(b, Math.max(a, d));
        a = Math.min(a, d);
      }
    }
    data[i * 4] = 128 + 1370 * (field(x - 1, y) - field(x + 1, y));
    data[i * 4 + 1] = 128 + 1370 * (field(x, y - 1) - field(x, y + 1));
    data[i * 4 + 2] = 128 + 201 * heights[i];
    data[i * 4 + 3] = 255 * (1 - smooth(0.01, 0.18, Math.sqrt(b) - Math.sqrt(a)));
  }
  const map = new THREE.DataTexture(new Uint8Array(data.buffer), size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}

export function ocean(coast, time) {
  const plane = new THREE.PlaneGeometry(160, 160, 200, 200).rotateX(-Math.PI / 2);
  const radius = new THREE.DataTexture(
    Uint8Array.from(coast, (r) => Math.round((r * 255) / 8)),
    coast.length,
    1,
    THREE.RedFormat,
  );
  radius.wrapS = THREE.RepeatWrapping;
  radius.magFilter = radius.minFilter = THREE.LinearFilter;
  radius.needsUpdate = true;
  const material = new THREE.ShaderMaterial({
    lights: true,
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog]),
      uWaves: { value: waveMap() },
      uCoast: { value: radius },
      uTime: time,
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      #include <shadowmap_pars_vertex>
      uniform float uTime;
      varying vec3 sea;
      varying vec2 slope;
      void main() {
        float t = uTime;
        vec2 p = position.xz;
        vec3 phase = vec3(dot(p,vec2(.88,.35)), dot(p,vec2(-.63,1.29)), dot(p,vec2(1.53,-1.62)))
                   + vec3(1.1,1.55,2.1) * t;
        vec3 swell = vec3(.066,.045,.023);
        vec3 grad = -cos(phase)*swell;
        slope = vec2(dot(grad, vec3(.88,-.63,1.53)),dot(grad,vec3(.35,1.29,-1.62)));
        float height = dot(sin(phase),swell) * mix(.12, 1.,smoothstep(9.,14.,length(p)));
        vec4 worldPosition = modelMatrix * vec4(p.x, height, p.y, 1.);
        sea = worldPosition.xyz;
        vec4 mvPosition = viewMatrix * worldPosition;
        vec3 transformedNormal = normalMatrix * normal;
        gl_Position = projectionMatrix * mvPosition;
        #include <shadowmap_vertex>
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <bsdfs>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      #include <fog_pars_fragment>
      uniform float uTime;
      uniform sampler2D uWaves, uCoast;
      varying vec3 sea;
      varying vec2 slope;
      void main() {
        vec2 p = sea.xz;
        float t = uTime;
        float angle = atan(p.y,p.x);
        float lookup = angle / PI2 + .5 + .5 / float(textureSize(uCoast,0).x);
        float shore = length(p) - 8. * texture2D(uCoast,vec2(lookup,.5)).r + .12;
        mat2 turn = mat2(.8,.6,-.6,.8);
        vec4 swell = texture2D(uWaves, p * .154 + vec2(.009,-.013)*t);
        vec4 chop = texture2D(uWaves, turn*p*vec2(.27,.44) - vec2(.018,.023)*t + swell.b*.051);
        vec4 fine = texture2D(uWaves, p*vec2(.52,.94) + vec2(.032,-.048)*t + chop.b*.036);
        vec2 tilt = slope + .28*(swell.rg-.5) + .32*((chop.rg-.5)*turn) + .21*(fine.rg-.5);
        vec3 n = normalize(vec3(tilt.x,1.,tilt.y));
        vec3 eye = normalize(cameraPosition - sea);
        float shadow = getShadowMask();
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          // Soften the cutoff as ships sail beyond the shadow camera.
          vec2 border = abs(vDirectionalShadowCoord[0].xy - .5);
          shadow = mix(shadow, 1., smoothstep(.44,.5,max(border.x,border.y)));
        #endif
        float shimmer = swell.b*.43 + chop.b*.35 + fine.b*.22;
        float shelf = texture2D(uWaves, p*.34 + tilt*.032).b;
        float depth = shore + .74*(shelf-.5) + .22*(shimmer-.5);
        vec3 water = mix(vec3(.16,.58,.44),vec3(.012,.34,.31),smoothstep(-.12,.69,depth));
        water = mix(water,vec3(.006,.096,.158),smoothstep(.25,2.8,depth));
        water = mix(water,vec3(.004,.034,.092),smoothstep(2.,5.8,depth));
        water *= .71 + .42*shimmer + .13*shelf;
        float sunlit = 1.-smoothstep(.1,1.83,depth);
        float lace = texture2D(uWaves,p*.64 + tilt*.041 + .085*swell.b).a;
        water += vec3(.12,.24,.16)*sunlit*lace*(.35+chop.a);
        // A shallow front sweeps up the beach, trailing broken ribbons of foam.
        vec4 bubbles = texture2D(uWaves,p*2.4 + .07*t + .16*chop.b);
        float wash = shore + .115*(swell.b-.5) + .13*(fine.b-.5) + .043*(bubbles.b-.5) + .046*sin(t*1.6+angle*11.);
        float wave = cos(wash*21. + 2.28*t + swell.b*4.);
        float foam = (1.-smoothstep(.015,.225,wash)) * (.36+.64*smoothstep(.22,.75,shimmer+fine.a*.31));
        foam += (1.-smoothstep(.13,.82,wash))*smoothstep(.46,1.,wave)
              * smoothstep(.45,.97,chop.b+.21*lace+.19*fine.a+.12*bubbles.a);
        foam *= .36 + .68*smoothstep(.22,.81,bubbles.b+.36*bubbles.a);
        foam += smoothstep(.84,.97,shimmer)*.42;
        water = mix(water,vec3(.88,1.04,1.03),min(1.,foam));
        float fresnel = pow(1.-saturate(dot(eye,n)),4.);
        vec3 reflection = mix(vec3(.24,.48,.77),vec3(.93,.89,.75),saturate(.85-reflect(-eye,n).y));
        water = mix(water,reflection,.019+.83*fresnel);
        water *= mix(vec3(.26,.48,.53),vec3(1.),shadow);
        vec3 halfVec = normalize(eye + normalize(vec3(-.60,.88,-.58)));
        float glint = max(0.,dot(halfVec,n));
        water += vec3(1.,.84,.57) * shadow * (.069*pow(glint,70.) + 1.94*pow(glint,1024.));
        gl_FragColor = vec4(water,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(plane, material);
  mesh.receiveShadow = true;
  return mesh;
}
