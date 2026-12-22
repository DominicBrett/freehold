import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

// Half the width of the square of sea that is mapped around the island.
const SHOAL = 7.4;
const SIZE = 1024;

// Finds where rocks and piles break the surface, so that the sea can lap at
// their real outlines. Looking down from the waterline, a point lies inside a
// closed solid when it leaves through more faces than it enters.
//   red: the outline and its near shade, green: a wide, soft surround
export class Shoal {
  constructor(renderer) {
    this.renderer = renderer;
    const target = (size) => new THREE.WebGLRenderTarget(size, size, { depthBuffer: false });
    this.target = target(SIZE);
    this.target.texture.generateMipmaps = true;
    this.target.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.scratch = [target(SIZE), target(SIZE)];
    this.camera = new THREE.OrthographicCamera(-SHOAL, SHOAL, SHOAL, -SHOAL, 0, 8);
    this.camera.up.set(0, 0, -1);
    this.camera.position.set(0, 0.012, 0);
    this.camera.lookAt(0, -1, 0);
    this.count = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'void main() { gl_FragColor = gl_FrontFacing ? vec4(.0628,0.,0.,0.) : vec4(0.,.0628,0.,0.); }',
    });
    this.soften = new FullScreenQuad(new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { source: { value: null }, along: { value: new THREE.Vector2() }, first: { value: 1 } },
      vertexShader: 'varying vec2 st; void main() { st = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D source;
        uniform vec2 along;
        uniform float first;
        varying vec2 st;
        vec2 read(vec2 uv) {
          vec2 c = texture2D(source, uv).rg;
          return first > .5 ? vec2(step(.03, c.g - c.r)) : c;
        }
        void main() {
          vec2 sum = vec2(0.), weight = vec2(0.);
          for (int i = -16; i <= 16; i++) {
            float x = float(i);
            vec2 w = max(exp(-x * x / vec2(5., 72.)), 1e-5);
            sum += w * read(st + along * x);
            weight += w;
          }
          gl_FragColor = vec4(sum / weight, 0., 1.);
        }`,
    }));
  }

  // Texture coordinates of a point on the sea, as GLSL.
  static at(p) {
    return `(vec2(${p}.x, -${p}.y) * ${(0.5 / SHOAL).toFixed(6)} + .5)`;
  }

  get texture() {
    return this.target.texture;
  }

  trace(geometry) {
    const { renderer, scratch: [a, b], soften } = this;
    const before = renderer.getRenderTarget(), shadows = renderer.shadowMap.autoUpdate;
    const colour = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(geometry, this.count));
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(a);
    renderer.clear();
    renderer.render(scene, this.camera);
    const { source, along, first } = soften.material.uniforms;
    for (const [from, to, x, y] of [[a, b, 1, 0], [b, this.target, 0, 1]]) {
      source.value = from.texture;
      first.value = Number(from === a);
      along.value.set(x / SIZE, y / SIZE);
      renderer.setRenderTarget(to);
      soften.render(renderer);
    }
    renderer.setRenderTarget(before);
    renderer.setClearColor(colour, alpha);
    renderer.shadowMap.autoUpdate = shadows;
  }
}
