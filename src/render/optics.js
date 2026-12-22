import * as THREE from 'three';
import { air } from './air.js';
import { heavens, skyUniforms } from './sky.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

function screenPass(uniforms, fragmentShader) {
  return new FullScreenQuad(
    new THREE.ShaderMaterial({
      uniforms,
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
      varying vec2 st;
      void main() {
        st = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }`,
      fragmentShader: 'varying vec2 st;\n' + fragmentShader,
    }),
  );
}

// Bound the multisampled HDR buffers on 4K displays. The final composite
// and the separate board labels still render at canvas resolution.
export function worldScale(width, height) {
  return Math.min(1, Math.sqrt(4096000 / (width * height)));
}

// Keep the world in linear HDR until the final composite. Use its resolved
// depth for contact shadows so animated models need no extra geometry pass.
export function createOptics(renderer, camera, time) {
  const gl = renderer.getContext();
  if (!renderer.extensions.has('EXT_color_buffer_float')) return null;
  const samples = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES);
  if (!samples?.includes(4)) return null;
  const world = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples: 4,
    depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
  });
  const glow = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false,
    generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const pixels = new THREE.Vector2();
  const minimum = new THREE.Vector2(1, 1);
  const texel = { value: new THREE.Vector2() };
  const color = { value: world.texture };
  const downsample = screenPass(
    { color, texel },
    /* glsl */ `
    uniform sampler2D color;
    uniform vec2 texel;
    void main() {
      vec3 light = vec3(0.);
      for (int i=0; i<4; i++) {
        vec2 offset = vec2(i % 2, i / 2) * 2. - 1.;
        vec3 c = texture2D(color, st + texel * offset).rgb;
        light += min(c, vec3(4.)) * smoothstep(.54, 1.55, dot(c, vec3(.3,.6,.1)));
      }
      gl_FragColor = vec4(light * .25, 1.);
    }`,
  );
  const focus = { value: 0 };
  const composite = screenPass(
    {
      color,
      texel,
      focus,
      time,
      worldMatrix: { value: camera.matrixWorld },
      inverseProjection: { value: camera.projectionMatrixInverse },
      depth: { value: world.depthTexture },
      glow: { value: glow.texture },
      clip: { value: new THREE.Vector2(camera.near, camera.far) },
      focal: { value: camera.projectionMatrix.elements[5] },
      night: air.night,
      settled: air.snow,
      ...skyUniforms(),
    },
    /* glsl */ `
    ${heavens}
    uniform sampler2D color, depth, glow;
    uniform vec2 texel, clip;
    uniform float focus, focal, time, night, settled;
    uniform mat4 worldMatrix, inverseProjection;
    vec3 press(vec3 c) { return c / (1. + max(c.r,max(c.g,c.b))); }
    float distanceAt(vec2 uv) {
      return clip.x * clip.y / mix(clip.y, clip.x, texture2D(depth,uv).r);
    }
    // Measure the angle subtended by opposite samples. Slopes cancel in
    // pairs, and distant occluders fade out before they can make halos.
    float horizon(vec2 uv, float z, float radius) {
      float dz = z - distanceAt(uv);
      return dz * inversesqrt(radius * radius + dz * dz) * (1. - smoothstep(.085,.26,abs(dz)));
    }
    float contact(float z) {
      float pixel = 2. * texel.y * z / focal;
      float ao = 0.;
      // Enough steps, turned a little from pixel to pixel, that a thin post
      // casts one soft shade and not a row of faint copies.
      float turn = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
      vec2 dir = vec2(cos(turn*.18), sin(turn*.18));
      for(int i=0; i<14; i++) {
        float r = pixel + .118 * pow((float(i)+.3)/14.,1.65);
        vec2 stepUV = round(dir * (r / pixel)) * texel;
        float h = horizon(st+stepUV,z,r) + horizon(st-stepUV,z,r);
        ao += max(0.,h-.09);
        dir = mat2(-.73737,.67549,-.67549,-.73737) * dir;
      }
      return min(.59, ao * .05);
    }
    void main() {
      float z = distanceAt(st);
      vec3 c = texture2D(color,st).rgb;
      // A narrow depth of field only beyond the focus plane at close zoom.
      float blur = (1. - smoothstep(2.,5.5,focus)) * smoothstep(.7,4.6,z-focus);
      if (blur > .02) {
        vec2 stepUV = texel / texel.y * .0021 * blur;
        vec2 dir = vec2(1.,0.);
        for(int i=0; i<6; i++) {
          c += texture2D(color,st+stepUV*dir).rgb;
          dir = mat2(.5,.866,-.866,.5) * dir;
        }
        c /= 7.;
      } else {
        // Recover the fine detail that resolving the samples softens. Work on
        // compressed values and stay within the neighbours, so that bright
        // edges gain no outline.
        vec3 n = press(texture2D(color,st+vec2(0.,texel.y)).rgb), s = press(texture2D(color,st-vec2(0.,texel.y)).rgb);
        vec3 e = press(texture2D(color,st+vec2(texel.x,0.)).rgb), w = press(texture2D(color,st-vec2(texel.x,0.)).rgb);
        vec3 m = press(c), low = min(m,min(min(n,s),min(e,w))), high = max(m,max(max(n,s),max(e,w)));
        // Ease off where contrast is already strong.
        vec3 room = 1. - smoothstep(.05,.42,high-low);
        m = clamp(m + (m - .25*(n+s+e+w)) * (.2 + .5*room), low - .012, high + .012);
        c = max(m,0.) / max(1. - max(m.r,max(m.g,m.b)), .02);
      }
      vec3 blurred = vec3(0.);
      vec2 radius = vec2(texel.x/texel.y,1.) * .007;
      for(int i=-1; i<=1; i++) {
        for(int j=-1; j<=1; j++) {
          // Weighted towards the middle, so an ember glows round and not square.
          float weight = i == 0 ? (j == 0 ? 2.4 : 1.15) : j == 0 ? 1.15 : .5;
          blurred += weight * textureLod(glow, st + radius * vec2(i,j), 1.).rgb;
        }
      }
      // A fainter, much wider bloom gives bright things a natural falloff.
      vec3 veil = vec3(0.);
      vec2 arm = vec2(1.,0.);
      for(int i=0; i<10; i++) {
        // Thin out towards the rim, or the glow ends in a visible edge.
        float reach = 1.2 + .95*float(i);
        veil += 1.75 * exp(-reach*reach/32.) * textureLod(glow, st + radius * arm * reach, 2.3 + .1*float(i)).rgb;
        arm = mat2(-.73737,.67549,-.67549,-.73737) * arm;
      }
      blurred = .7 * blurred + .2 * veil;
      float ao = contact(z);
      c *= 1. - ao * vec3(1.,.94,.84);
      // Project one moving bank of clouds onto land, vessels and vegetation.
      vec3 ray = (inverseProjection * vec4(2.*st-1.,1.,1.)).xyz;
      vec3 world = (worldMatrix * vec4(ray * (-z/ray.z),1.)).xyz;
      vec2 p = world.xz - vec2(1.,.5) * world.y - time * vec2(.081,.039);
      float cover = sin(dot(p,vec2(1.18,.57))) + cos(p.y*1.78)
                  + .71*sin(dot(p,vec2(2.1,-1.8))+.3*sin(p.y*5.2));
      float cloud = smoothstep(.33,2.31,cover) * (1.-smoothstep(9.,18.,length(world.xz)));
      c *= 1. - vec3(.31,.23,.13)*cloud*(1.-.8*night);
      // Lamps bleed further into the dark than they do at noon.
      c += blurred * mix(vec3(.018,.015,.011), vec3(.036,.034,.032), night);
      // Aerial perspective follows the orbit target so the overview stays clear.
      // The sky needs none, and the open sea brings its own. Allow for depth
      // being sampled off the pixel's centre, which lifts the furthest water.
      vec3 view = normalize(mat3(worldMatrix) * ray);
      float air = smoothstep(.12, 11. + .78 * focus, z - focus) * step(z, clip.y * .98)
                * (1. - smoothstep(7., 16., length(world.xz)) * (1. - smoothstep(.02,.12,world.y - .0012*z)));
      c = mix(c, heavens(vec3(view.x, .03, view.z)) * .92, air * .36);
      gl_FragColor = vec4(c,1.);
      #include <tonemapping_fragment>
      // Cool open shade, warm highlights, gentle toe.
      vec3 rgb = gl_FragColor.rgb;
      float luma = dot(rgb,vec3(.2126,.7152,.0722));
      rgb = mix(vec3(luma),rgb,.94);
      rgb += vec3(.002,.008,.015) * (1.-smoothstep(0.,.25,luma));
      gl_FragColor.rgb = rgb;
      #include <colorspace_fragment>
      // Break up the banding that smooth skies show on 8-bit displays.
      float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
      gl_FragColor.rgb += (grain - .5) / 255.;
    }`,
  );
  return {
    render(scene, distance) {
      renderer.getDrawingBufferSize(pixels);
      pixels.multiplyScalar(worldScale(pixels.x, pixels.y)).floor().max(minimum);
      world.setSize(pixels.x, pixels.y);
      glow.setSize(Math.ceil(pixels.x / 4), Math.ceil(pixels.y / 4));
      texel.value.set(1 / pixels.x, 1 / pixels.y);
      focus.value = distance;
      renderer.setRenderTarget(world);
      renderer.render(scene, camera);
      renderer.setRenderTarget(glow);
      downsample.render(renderer);
      renderer.setRenderTarget(null);
      composite.render(renderer);
    },
    dispose() {
      world.dispose();
      glow.dispose();
      downsample.material.dispose();
      composite.material.dispose();
      composite.dispose();
    },
  };
}
