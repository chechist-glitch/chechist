// Pasada previa: velocidad de cada pixel, distancia y normal. De aqui comen el antialias temporal, el motion blur, la oclusion y la niebla.
import * as THREE from 'three';
import { LZ, TIDE } from './luz.js';

export const PV = { uVP: { value: new THREE.Matrix4() }, uPVP: { value: new THREE.Matrix4() }, uInstV: { value: new THREE.Vector3() } };
const make = (inst, tide, P) => new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, side: THREE.FrontSide, defines: { ...(inst ? { INST: 1 } : {}), ...(tide ? { TID: 1 } : {}) }, uniforms: { ...LZ, ...P, uPM: { value: new THREE.Matrix4() } },
  vertexShader: `precision highp float; in vec3 position; in vec3 normal;
    #ifdef INST
    in mat4 instanceMatrix;
    #endif
    uniform mat4 modelMatrix, viewMatrix, projectionMatrix, uPM, uVP, uPVP; uniform vec3 uInstV; uniform float uTime; ${TIDE}
    out vec4 vA, vB; out vec3 vN; out float vZ; invariant gl_Position;
    void main(){ mat4 M = modelMatrix, Q = uPM;
      #ifdef INST
      M = modelMatrix*instanceMatrix; Q = M;
      #endif
      vec4 w = M*vec4(position,1.0), p = Q*vec4(position,1.0);
      #ifdef INST
      p.xyz -= uInstV;
      #endif
      #ifdef TID
      w.xyz = tide(w.xyz,uTime); p.xyz = tide(p.xyz,uTime);
      #endif
      vN = mat3(M)*normal; vA = uVP*w; vB = uPVP*p; vec4 mv = viewMatrix*w; vZ = -mv.z; gl_Position = projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `precision highp float; in vec4 vA, vB; in vec3 vN; in float vZ; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; void main(){ vec2 v = (vA.xy/vA.w-vB.xy/max(vB.w,1e-4))*0.5; o0 = vec4(clamp(v,-1.0,1.0),vZ,1.0); o1 = vec4(normalize(gl_FrontFacing?vN:-vN),1.0); }`,
});
export class Prepass {
  constructor(tide) { this.P = { uVP: { value: new THREE.Matrix4() }, uPVP: { value: new THREE.Matrix4() }, uInstV: { value: new THREE.Vector3() } }; this.a = make(false, tide, this.P); this.b = make(true, tide, this.P); this.b2 = this.b.clone(); this.b2.uniforms = this.b.uniforms; this.list = []; this.vp = new THREE.Matrix4(); this.first = true; }
  add(m) { m.layers.enable(1); m.userData.pm = new THREE.Matrix4(); m.userData.inst = !!m.isInstancedMesh; this.list.push(m); return m; }
  addTree(g) { g.traverse((m) => { if (m.isMesh && m.castShadow && !m.material.transparent && !this.list.includes(m)) this.add(m); }); }
  remove(g) { const s = new Set(); g.traverse((m) => s.add(m)); this.list = this.list.filter((m) => !s.has(m)); }
  render(r, scene, cam, rt, unj) {
    this.P.uPVP.value.copy(this.first ? unj : this.vp); this.P.uVP.value.copy(unj); this.vp.copy(unj); const L = this.list;
    for (const m of L) { m.userData.mat = m.material; m.userData.obr = m.onBeforeRender; if (this.first || m.userData.fresh !== false) { m.userData.pm.copy(m.matrixWorld); m.userData.fresh = false; } m.material = m.userData.inst ? this.b : this.a; if (!m.userData.inst) m.onBeforeRender = (a, b, c, d, mat) => { m.userData.obr && m.userData.obr(a, b, c, d, mat); mat.uniforms.uPM.value.copy(m.userData.pm); mat.uniformsNeedUpdate = true; }; }
    const mask = cam.layers.mask; cam.layers.set(1); const su = r.shadowMap.needsUpdate; r.shadowMap.needsUpdate = false; r.setRenderTarget(rt); r.setClearColor(0, 0); r.clear(true, true, false); r.render(scene, cam); cam.layers.mask = mask; r.shadowMap.needsUpdate = su;
    for (const m of L) { m.material = m.userData.mat; m.onBeforeRender = m.userData.obr; m.userData.pm.copy(m.matrixWorld); } this.first = false;
  }
}
