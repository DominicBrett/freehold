import * as THREE from 'three';
import { makeRand, smooth } from './geo.js';
import { air } from './air.js';
import { RIPPLES } from './splash.js';
import { heavens, skyUniforms } from './sky.js';
import { Shoal } from './shoal.js';

// A periodic height field, its two derivatives, and a network of caustics.
// Reuse the same mipmapped texture for several wave scales and directions.
export function waveMap() {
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
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}

// A disc that runs out to the horizon. Rings are close together around the
// island, where the swell has a shape, and spread out where it is only haze.
const REACH = 460;
export function seaGeometry(spokes = 180) {
  const pos = [], index = [], radii = [0.01];
  for (let r = 3.2; r < REACH; r += Math.max(0.42, (r - 24) * 0.12)) radii.push(r);
  radii.push(REACH);
  radii.forEach((r, k) => {
    for (let j = 0; j < spokes; j++) {
      const a = ((j + (k % 2) * 0.5) * 2 * Math.PI) / spokes;
      pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
      if (!k) continue;
      const i = k * spokes + j, next = k * spokes + (j + 1) % spokes;
      const under = i - spokes, beside = next - spokes;
      if (k % 2) index.push(i, under, beside, i, beside, next);
      else index.push(i, under, next, next, under, beside);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => Number(i % 3 === 1)), 3));
  g.setIndex(index);
  return g;
}

export function ocean(coast, time, ripples, waves, shoal) {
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
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
      ...skyUniforms(),
      uWaves: { value: waves },
      uShoal: { value: shoal },
      uCoast: { value: radius },
      uMaelstrom: { value: new THREE.Vector4(0, 0, 0, 0) },
      uTime: time,
      ripple: ripples.uniform,
      settled: air.snow, night: air.night, flash: air.flash, flashTint: air.flashTint,
    },
    vertexShader: /* glsl */ `
      #include <common>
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
        // The swell lies down before the horizon, which has to stay level.
        float calm = 1. - smoothstep(26.,90.,length(p));
        slope *= calm;
        float height = dot(sin(phase),swell) * mix(.12, 1.,smoothstep(9.,14.,length(p))) * calm;
        vec4 worldPosition = modelMatrix * vec4(p.x, height, p.y, 1.);
        sea = worldPosition.xyz;
        vec4 mvPosition = viewMatrix * worldPosition;
        vec3 transformedNormal = normalMatrix * normal;
        gl_Position = projectionMatrix * mvPosition;
        #include <shadowmap_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <bsdfs>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      ${heavens}
      uniform float uTime;
      uniform sampler2D uWaves, uCoast, uShoal;
      uniform vec4 uMaelstrom, flash[3], ripple[${RIPPLES}];
      uniform vec3 flashTint[3];
      uniform float settled, night;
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
        float range = length(cameraPosition - sea);
        // Cat's paws: broad patches where the breeze roughens the water.
        float gusts = .6*texture2D(uWaves, p*.017 + vec2(-.004,.0025)*t).b + .4*texture2D(uWaves, turn*p*.043 - .003*t).b;
        float rough = mix(.88, 1.14, smoothstep(.36,.64,gusts));
        // Swells and the repeats in the wave map would line up in the distance.
        float still = smoothstep(13.,46.,range);
        vec2 tilt = slope * (1.-still)
                  + rough * (.28*(swell.rg-.5)*(1.-.9*still) + (.32*((chop.rg-.5)*turn) + .21*(fine.rg-.5)) * (1.-.6*still));
        // Rings from a splash: a short train of waves behind a moving front.
        float crests = 0., churn = 0.;
        for (int i=0; i<${RIPPLES}; i++) {
          if (ripple[i].w <= 0.) continue;
          vec2 q = (p - ripple[i].xy) / ripple[i].w;
          float r = length(q) + .012*(fine.b-.5), age = ripple[i].z, front = .03 + .3*age;
          if (r > front + .05) continue;
          float train = (1.-smoothstep(front-.03,front+.03,r)) * exp(-4.6*(front-r)) * exp(-1.35*age) * (1.-smoothstep(2.2,3.,age));
          float ring = cos((r-front)*76.) * train;
          tilt += .62 * ring * q / max(r,.02);
          crests += max(0.,ring);
          churn += (1.-smoothstep(.02,.1+.09*age,r)) * exp(-3.4*age);
        }
        vec3 n = normalize(vec3(tilt.x,1.,tilt.y));
        vec3 eye = normalize(cameraPosition - sea);
        float shadow = getShadowMask();
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          // Soften the cutoff as ships sail beyond the shadow camera.
          vec2 border = abs(vDirectionalShadowCoord[0].xy - .5);
          shadow = mix(shadow, 1., smoothstep(.44,.5,max(border.x,border.y)));
        #endif
        float shimmer = mix(swell.b*.43 + chop.b*.35 + fine.b*.22, .32 + .36*gusts, still);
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
        // Water laps around every rock and pile that breaks the surface.
        vec2 banked = texture2D(uShoal, ${Shoal.at('p')}).rg;
        water *= 1. - .5*banked.r*(1.-.4*sunlit);
        float wash = shore + .115*(swell.b-.5) + .13*(fine.b-.5) + .043*(bubbles.b-.5) + .046*sin(t*1.6+angle*11.);
        float wave = cos(wash*21. + 2.28*t + swell.b*4.);
        float foam = (1.-smoothstep(.015,.225,wash)) * (.36+.64*smoothstep(.22,.75,shimmer+fine.a*.31));
        foam += (1.-smoothstep(.13,.82,wash))*smoothstep(.46,1.,wave)
              * smoothstep(.45,.97,chop.b+.21*lace+.19*fine.a+.12*bubbles.a);
        float surge = banked.g + .085*sin(t*1.7 + p.x*3.1 + p.y*2.3) + .2*(fine.b-.5) + .15*(bubbles.b-.5);
        foam += .95*smoothstep(.16,.42,surge) * smoothstep(.03,.12,banked.g);
        foam *= .36 + .68*smoothstep(.22,.81,bubbles.b+.36*bubbles.a);
        // Whitecaps break up into lace close by and thin out in the distance.
        float crest = smoothstep(.79,.95,shimmer + .1*(rough-1.));
        foam += crest * mix(.2, .62*smoothstep(.36,.86,bubbles.b*.72+bubbles.a*.42+.1*fine.a), 1.-smoothstep(5.,13.,range))
              * (1.-smoothstep(24.,60.,range));
        foam += .3*crests + .8*churn*smoothstep(.2,.75,bubbles.b+.3*bubbles.a);
        water = mix(water,vec3(.88,1.04,1.03),min(1.,foam));
        float ice = 0.;
        if (settled > 0.) {
          // A colder, greyer sea. Pancake ice packs against the shore and
          // breaks into loose rafts further out, riding the same swell.
          water *= mix(vec3(1.), vec3(.76,.85,1.02), settled);
          vec2 float0 = p + tilt * .05 + vec2(.05*sin(t*.31), .05*cos(t*.27));
          vec4 plates = texture2D(uWaves, float0*.36);
          vec4 shards = texture2D(uWaves, turn*float0*.93 + .37);
          float pack = 1.42 - 1.08*shore + .75*(swell.b-.5) + .8*(texture2D(uWaves,p*.071).b-.5);
          float body = (1.-smoothstep(.02,.3,plates.a));
          float bits = (1.-smoothstep(.02,.24,shards.a));
          ice = max(body*smoothstep(.62,.95,pack + .3*plates.b), bits*smoothstep(.34,.62,pack + .22*shards.b)*.92);
          ice *= smoothstep(.35,1.,settled) * smoothstep(.02,.12,shore+.04);
          vec3 slab = mix(vec3(.52,.69,.83), vec3(.9,.95,1.), smoothstep(.3,.75, .5*fine.b + .5*shards.b));
          water = mix(water, slab*(.82+.3*shimmer), ice);
        }
        // Pull the existing chop into a vortex, with a dark core, streaks
        // of phosphorescence and two broken wave fronts after the hull snaps.
        if (uMaelstrom.z > 0.) {
          vec2 q = p - uMaelstrom.xy;
          float r = length(q);
          if (r < 2.) {
            float age = uMaelstrom.w, pull = uMaelstrom.z;
            float a = atan(q.y, q.x) + r * 4.7 - age * 2.2;
            float eddy = r + .035 * sin(a*4.) + .115 * (fine.b-.5);
            float spiral = sin(a*3. + 1.5*chop.b + .53*fine.b) * .5 + .5;
            float crest = smoothstep(.52,1.,spiral) * smoothstep(.21,.91,eddy);
            float wake = 0.;
            for(int i=0;i<2;++i) {
              float front = (age - 5.86 - .46*float(i)) * .92;
              wake += smoothstep(.2,.46,front) * (1.-smoothstep(.02,.16,abs(eddy-front)));
            }
            float fizz = smoothstep(.32,.8,bubbles.b+.29*chop.a+.13*fine.a);
            vec3 deep = mix(vec3(.006,.012,.051),vec3(.01,.36,.36),smoothstep(.28,1.52,eddy));
            deep += vec3(.06,.88,.69) * (.09+crest) * (.34+.81*fizz);
            deep += vec3(.8,1.,1.) * fizz * (crest*.73 + wake);
            float froth = smoothstep(.51,.89, bubbles.b + .33 * lace + .24 * bubbles.a);
            deep += vec3(.41,.76,.83) * froth * smoothstep(.31,.65,eddy) * (1.-smoothstep(.81,1.22,eddy));
            water = mix(water,deep,pull * (1.-smoothstep(1.,1.92,eddy)));
          }
        }
        // Night falls on the water itself. The sky it mirrors is dark already.
        water *= mix(vec3(1.), vec3(.062,.092,.2), night);
        float fresnel = pow(1.-saturate(dot(eye,n)),4.);
        // Waves seen edge-on turn their faces towards the higher, deeper sky.
        vec3 bounce = reflect(-eye,n);
        bounce.y = abs(bounce.y) + .05 + .11*smoothstep(4.,40.,range);
        vec3 reflection = heavens(normalize(bounce));
        water = mix(water,reflection,(.019+.76*fresnel)*(1.-.85*ice)*(1.-.75*min(1.,foam)));
        water *= mix(vec3(.26,.48,.53),vec3(1.),shadow);
        vec3 halfVec = normalize(eye + normalize(vec3(-.60,.88,-.58)));
        float glint = max(0.,dot(halfVec,n));
        // Close to, the finest ripples split each glint into sparks.
        float close = 1.-smoothstep(3.,11.,range);
        vec3 facet = normalize(vec3(n.x,n.y,n.z) + close*.3*vec3(bubbles.r-.5,0.,bubbles.g-.5));
        float spark = max(0.,dot(halfVec,facet));
        // Moonlight takes over the glitter path after dark.
        water += mix(vec3(1.,.84,.57), vec3(.42,.55,.9)*.1, night) * shadow * (1.-.9*ice) * (.069*pow(glint,70.) + 1.94*pow(spark,1024.));
        // Bursts overhead smear across the waves and light the water below.
        for (int i=0; i<3; i++) {
          if (flash[i].w < .004) continue;
          vec3 ray = flash[i].xyz - sea;
          float gap = length(ray);
          float shine = max(0., dot(normalize(ray/gap + eye), normalize(vec3(n.x*1.7,n.y,n.z*1.7))));
          water += flashTint[i] * flash[i].w * (.5*pow(shine,34.) + 1.5*pow(shine,240.) + .085*max(0.,n.y)) / (1. + .1*gap*gap);
        }
        // Haze gathers with distance until the sea becomes the sky.
        float haze = 1. - exp(-pow(max(0.,range-15.)*.0125, 1.2));
        haze = max(haze, smoothstep(230.,430.,range));
        water = mix(water, heavens(vec3(-eye.x,0.,-eye.z)), haze);
        gl_FragColor = vec4(water,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(seaGeometry(), material);
  mesh.receiveShadow = true;
  return mesh;
}
