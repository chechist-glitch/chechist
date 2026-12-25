// Pasada a pantalla completa.
import * as THREE from 'three';

const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));

export const FS_VERT = /* glsl */ `
in vec3 position;
out vec2 vUv;
out vec2 vNdc;
void main(){ vNdc = position.xy; vUv = position.xy*0.5+0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }
`;

export function fsMaterial(frag, uniforms, extra = {}) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: 'precision highp float;\n' + FS_VERT,
    fragmentShader: 'precision highp float;\nprecision highp sampler3D;\n' + frag,
    uniforms,
    depthTest: false,
    depthWrite: false,
    ...extra,
  });
}

export function fsQuad(material, order = -1000) {
  const m = new THREE.Mesh(geo, material);
  m.frustumCulled = false;
  m.renderOrder = order;
  return m;
}

export class Pass {
  constructor(frag, uniforms, extra) {
    this.material = fsMaterial(frag, uniforms, extra);
    this.u = this.material.uniforms;
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.add(fsQuad(this.material));
  }
  render(renderer, target, clear = false) {
    renderer.setRenderTarget(target);
    if (clear) renderer.clear();
    renderer.render(this.scene, cam);
  }
}
