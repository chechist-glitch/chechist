// Lo que hay por el camino: la corriente de luz que se sigue, los aros, las rocas y el pecio.
import * as THREE from 'three';
import { Builder, V } from './build.js';
import { hullMaterial, glowMaterial, shared } from './hullmat.js';
import { rng, perlin2 } from '../gfx/noise.js';

// Trazado: centro de la corriente a cada distancia s (igual en JS y en GLSL)
export const roadX = (s) => 6.5 * Math.sin(s * 0.0098) + 3.6 * Math.sin(s * 0.0225 + 1.3);
export const roadY = (s) => 2.3 * Math.sin(s * 0.0127 + 0.7) + 1.1 * Math.sin(s * 0.0301);
const ROAD = 'vec2 road(float s){ return vec2(6.5*sin(s*0.0098)+3.6*sin(s*0.0225+1.3), 2.3*sin(s*0.0127+0.7)+1.1*sin(s*0.0301)); }';

export class Current { // las telas de luz
  constructor() {
    const NS = 150, NA = 14, LAY = 4, P = [], I = []; let k = 0;
    for (let l = 0; l < LAY; l++) for (let i = 0; i <= NS; i++) for (let j = 0; j <= NA; j++) { P.push(i / NS, (j / NA) * 2 - 1, l); }
    for (let l = 0; l < LAY; l++) { k = l * (NS + 1) * (NA + 1); for (let i = 0; i < NS; i++) for (let j = 0; j < NA; j++) { const a = k + i * (NA + 1) + j; I.push(a, a + 1, a + NA + 1, a + 1, a + NA + 2, a + NA + 1); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I);
    this.m = new THREE.Mesh(g, new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: { uS: { value: 0 }, uGain: { value: 1 }, uC1: { value: new THREE.Color(1, 0.72, 0.36) }, uC2: { value: new THREE.Color(1, 0.34, 0.08) }, uOn: { value: 0 }, uTime: shared.uTime, uNoise: shared.uNoise, uFar: { value: 250 } },
      vertexShader: `precision highp float; in vec3 position; uniform mat4 viewMatrix, projectionMatrix; uniform float uS, uTime, uFar; uniform sampler2D uNoise; out vec3 vP; out float vD, vF; ${ROAD}
        void main(){ float t = pow(position.x,1.7); float z = 13.0-t*(uFar+13.0); float s = uS-z; vec2 c = road(s); float l = position.z; float a = position.y;
          float n = textureLod(uNoise, vec2(s*0.006+l*0.23, a*0.2+l*0.31+uTime*0.01), 2.0).r-0.5; float n2 = textureLod(uNoise, vec2(s*0.017, a*0.35+l*0.5), 1.0).r-0.5;
          float th = (l<0.5?-0.10:l<1.5?3.24:l<2.5?1.05:2.09)+n*0.55; float R = (l<1.5?4.7:5.2)+n2*2.2; vec2 rd = vec2(cos(th),sin(th)*0.80), tg = vec2(-sin(th),cos(th)); float w = (l<1.5?1.5:1.7)*(0.75+0.7*abs(n));
          vec3 p = vec3(c+rd*R+tg*a*w - rd*a*a*0.55, z); p.y += 0.7; vP = vec3(s,a,l); vec4 mv = viewMatrix*vec4(p,1.0); vD = -mv.z; vF = t; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `precision highp float; in vec3 vP; in float vD, vF; out vec4 o; uniform vec3 uC1, uC2; uniform float uGain, uOn, uTime; uniform sampler2D uNoise;
        void main(){ float s = vP.x, a = vP.y, l = vP.z; float n1 = texture(uNoise, vec2(s*0.010+uTime*0.05, a*0.85+l*0.37)).g, n2 = texture(uNoise, vec2(s*0.026+uTime*0.12, a*2.3+l*0.19)).g, n3 = texture(uNoise, vec2(s*0.055+uTime*0.2, a*5.5)).r;
          float f = pow(clamp(n1*0.55+n2*0.45+(n3-0.5)*0.25-0.18,0.0,1.0),3.2)*4.2; float e = pow(1.0-a*a,1.6); float near = smoothstep(0.1,3.5,vD); float far = 1.0-smoothstep(0.72,1.0,vF);
          vec3 c = mix(uC2,uC1,clamp(f*0.7,0.0,1.0)); float pul = 1.0+1.5*pow(fract(s*0.012-uTime*0.0+uTime*0.35),14.0);
          o = vec4(c*(0.03+f)*e*near*far*uGain*(0.55+0.75*uOn)*pul, 0.0); }`,
    }));
    this.m.frustumCulled = false; this.m.renderOrder = 55;
  }
}

export function rockMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 });
  const u = { uKind: { value: 0 }, uVol: { value: null } }; m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP, vWP, vON; varying float vId;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal; vId = float(gl_InstanceID);')
      .replace('#include <worldpos_vertex>', 'vec4 worldPosition = modelMatrix*instanceMatrix*vec4(transformed,1.0); vWP = worldPosition.xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vOP, vWP, vON; varying float vId; precision highp sampler3D; uniform sampler3D uVol; uniform float uKind, uTime; uniform samplerCube uEnvC; uniform mat3 uEnvM; uniform float uEnvK; uniform vec4 uFlashP[6]; uniform vec3 uFlashC[6]; float rR; vec3 rG; float rC;`)
      .replace('#include <color_fragment>', `
        vec3 q = vOP*0.42+vId*0.137; vec4 a = texture(uVol,q), b = texture(uVol,q*3.1+0.2), c = texture(uVol,q*9.0); float h = a.g*0.5+b.g*0.3+c.g*0.2;
        vec3 ice = mix(vec3(0.20,0.27,0.34), vec3(0.80,0.86,0.92), smoothstep(0.35,0.66,h)); vec3 bas = mix(vec3(0.020,0.018,0.017), vec3(0.105,0.090,0.080), smoothstep(0.35,0.7,h));
        diffuseColor.rgb = mix(ice,bas,uKind); rR = mix(0.36+0.4*b.g, 0.86, uKind); const float E = 0.012; float h0 = texture(uVol,q*3.1+0.2).g+0.45*texture(uVol,q*9.0).g;
        rG = vec3(texture(uVol,q*3.1+0.2+vec3(E,0,0)).g+0.45*texture(uVol,q*9.0+vec3(E*3.0,0,0)).g, texture(uVol,q*3.1+0.2+vec3(0,E,0)).g+0.45*texture(uVol,q*9.0+vec3(0,E*3.0,0)).g, texture(uVol,q*3.1+0.2+vec3(0,0,E)).g+0.45*texture(uVol,q*9.0+vec3(0,0,E*3.0)).g)-h0; rC = pow(clamp(a.a*0.75+b.a*0.45-0.45,0.0,1.0),4.0);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rR;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal - (viewMatrix*vec4(rG*7.0,0.0)).xyz*0.55); vec3 wN = inverseTransformDirection(normal, viewMatrix);')
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += vec3(1.0,0.27,0.05)*rC*uKind*9.0*(0.7+0.3*sin(uTime*2.0+vId));
        for(int i=0;i<6;i++){ vec3 L = uFlashP[i].xyz-vWP; float d2 = dot(L,L), R = uFlashP[i].w; float at = 1.0/(1.0+d2/(R*R)); at *= at; totalEmissiveRadiance += diffuseColor.rgb*uFlashC[i]*at*(0.1+0.9*max(dot(wN,L)/sqrt(d2+1e-4),0.0)); }`)
      .replace('#include <lights_fragment_maps>', 'if(uEnvK>0.0){ irradiance += min(textureLod(uEnvC, uEnvM*wN, 5.0).rgb,vec3(20.0))*PI*uEnvK; radiance += min(textureLod(uEnvC, uEnvM*inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix), 1.0+roughnessFactor*4.0).rgb,vec3(20.0))*uEnvK; }');
  };
  return m;
}

export class Rocks {
  constructor(vol) {
    this.r = rng(12); this.mat = rockMaterial(); this.mat.userData.u.uVol.value = vol; this.sets = []; const perm = new Uint8Array(512); for (let i = 0; i < 512; i++) perm[i] = (i * 73 + 41) & 255; const n3 = (x, y, z) => perlin2(perm, x + 40, y + z * 0.7 + 40, 64) + 0.5 * perlin2(perm, x * 2.1 + z + 40, y * 2.1 + 40, 64) + 0.25 * perlin2(perm, x * 4.3 + 40, y * 4.3 - z * 3 + 40, 64);
    for (let k = 0; k < 4; k++) {
      const g = new THREE.IcosahedronGeometry(1, 14), p = g.attributes.position, sx = [1.25, 0.8, 1, 1.5][k], sy = [0.8, 1.1, 0.7, 0.75][k];
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); let d = 0.86 + 0.42 * n3(x * 1.5 + k * 7, y * 1.5, z * 1.5); const cut = x * [0.6, -0.3, 0.7, 0.1][k] + y * 0.7 + z * 0.35; if (cut > 0.52) d *= 0.52 / cut * 0.35 + 0.65; p.setXYZ(i, x * d * sx, y * d * sy, z * d); }
      g.computeVertexNormals(); const N = 34, q = new THREE.InstancedMesh(g, this.mat, N); q.frustumCulled = false; q.castShadow = false; q.receiveShadow = false; q.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.sets.push({ q, L: Array.from({ length: N }, () => ({ on: false, p: V(), q: new THREE.Quaternion(), w: V(), s: 1, far: false })) });
    }
    this.group = new THREE.Group(); this.sets.forEach((s) => this.group.add(s.q)); this.m = new THREE.Matrix4(); this.dq = new THREE.Quaternion(); this.sv = V(); this.density = 0; this.all = this.sets.flatMap((s) => s.L);
  }
  place(c, s, z, x, y) { // s = distancia recorrida: algunas rocas estorban y otras son paisaje
    const r = this.r; c.on = true; c.hit = false; c.near = false; c.v = null; c.far = r() < 0.58;
    if (c.far) { const a = r() * 6.283, d = 22 + 95 * r() * r(); c.p.set(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.55 - 4, z); c.s = 1.0 + 7.5 * Math.pow(r(), 3) * (d / 50); }
    else { const w = 5.2 + 7 * r(), a = r() * 6.283; c.p.set(roadX(s - z) + Math.cos(a) * w, roadY(s - z) + Math.sin(a) * w * 0.55, z); c.s = r.range(0.35, 1.25); }
    c.q.set(r.gauss(), r.gauss(), r.gauss(), r.gauss()).normalize(); c.w.set(r.gauss(), r.gauss(), r.gauss()).multiplyScalar(0.22 / Math.sqrt(c.s));
  }
  update(dt, v, s, x, y) {
    const n = Math.round(this.all.length * this.density); let k = 0;
    for (const set of this.sets) { set.L.forEach((c, i) => {
      if (!c.on) { if (k < n) this.place(c, s, -(120 + this.r() * 330), x, y); else { set.q.setMatrixAt(i, this.m.makeScale(0, 0, 0)); k++; return; } }
      k++; c.p.z += v * dt; if (c.v) { c.p.addScaledVector(c.v, dt); } const sp = c.w.length() * dt; if (sp > 1e-6) c.q.premultiply(this.dq.setFromAxisAngle(this.sv.copy(c.w).normalize(), sp));
      if (c.p.z > 40) { c.on = false; }
      const f = Math.min(1, (450 + c.p.z) / 90); const S = c.on ? c.s * Math.max(0, f) : 0; set.q.setMatrixAt(i, this.m.compose(c.p, c.q, this.sv.set(S, S, S)));
    }); set.q.instanceMatrix.needsUpdate = true; }
  }
  // una roca que revienta deja trozos
  shatter(c, dir, n = 5) { const r = this.r, s0 = c.s, p = c.p.clone(); const free = this.all.filter((q) => q !== c && (!q.on || (q.far && q.p.z < -260))).slice(0, n); c.on = false; for (const q of free) { q.on = true; q.far = true; q.hit = true; q.near = true; q.p.copy(p); q.s = s0 * r.range(0.18, 0.46); q.v = V(r.gauss(), r.gauss(), r.gauss()).multiplyScalar(2.2 + s0 * 1.6); if (dir) q.v.addScaledVector(dir, 5); q.w.set(r.gauss(), r.gauss(), r.gauss()).multiplyScalar(2.5); } }
  clear() { for (const c of this.all) c.on = false; }
}

export function buildGate(kind = 0) { // aro de carrera, 1.5 km de diametro
  const B = new Builder(30000), L = new Builder(6000), r = rng(31 + kind), R = 7.6, N = 28; const col = kind ? [1, 0.42, 0.08] : [0.55, 0.82, 1.0];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * 6.28318, b = ((i + 0.93) / N) * 6.28318, m = (a + b) / 2, d = V(Math.cos(m), Math.sin(m), 0), t = V(-Math.sin(m), Math.cos(m), 0), z = V(0, 0, 1), l = R * Math.sin((b - a) / 2);
    B.obox(d.clone().multiplyScalar(R), t, z, d, l, 0.34, 0.16, [r.range(0.35, 0.6), 0, 0, 0]); B.obox(d.clone().multiplyScalar(R + 0.36), t, z, d, l * 0.8, 0.22, 0.20, [0.4, 0, 0, 0.5]);
    for (let k = 0; k < 7; k++) B.obox(d.clone().multiplyScalar(R + r.range(0.1, 0.5)).addScaledVector(t, r.range(-l, l) * 0.9).addScaledVector(z, r.range(-0.4, 0.4)), t, z, d, r.range(0.03, 0.2), r.range(0.03, 0.12), r.range(0.02, 0.12), [r.range(0.3, 0.8), 0, 0, r() < 0.5 ? 0.5 : 0]);
    for (const s of [-1, 1]) { const c = d.clone().multiplyScalar(R - 0.165).addScaledVector(z, s * 0.17), h = l * 0.72; const q = (i1, j1) => c.clone().addScaledVector(t, h * i1).addScaledVector(z, 0.055 * j1); L.quad(q(-1, 1), q(1, 1), q(1, -1), q(-1, -1), [...col, 0.42]); }
    if (i % 2 === 0) { const c = d.clone().multiplyScalar(R + 0.02).addScaledVector(z, 0.345), q = (i1, j1) => c.clone().addScaledVector(t, l * 0.34 * i1).addScaledVector(d, 0.07 * j1); L.quad(q(-1, -1), q(1, -1), q(1, 1), q(-1, 1), [...col, 0.5]); }
  }
  for (const a of [0.785, 2.356, 3.927, 5.498]) { const d = V(Math.cos(a), Math.sin(a), 0), t = V(-Math.sin(a), Math.cos(a), 0), z = V(0, 0, 1); B.obox(d.clone().multiplyScalar(R + 1.2), t, z, d, 0.5, 0.42, 1.0, [0.5, 0, 0, 0]); B.obox(d.clone().multiplyScalar(R + 2.5), t, z, d, 0.12, 0.12, 1.0, [0.6, 0, 0, 1]); for (let k = 0; k < 24; k++) B.obox(d.clone().multiplyScalar(R + r.range(0.4, 2.1)).addScaledVector(t, r.range(-0.5, 0.5)).addScaledVector(z, r.sign() * 0.44), t, z, d, r.range(0.03, 0.16), r.range(0.03, 0.09), r.range(0.03, 0.16), [r.range(0.3, 0.8), 0, 0, 0.5]); }
  return { hull: B.geometry(), glow: L.geometry(), R };
}

export class Gates {
  constructor() {
    this.group = new THREE.Group(); const mat = hullMaterial({ scale: 0.8 }); this.list = [];
    for (const k of [0, 0, 0, 0, 1]) { const d = this['g' + k] || (this['g' + k] = buildGate(k)); const g = new THREE.Group(); const gm = glowMaterial(); gm.side = THREE.DoubleSide; g.add(new THREE.Mesh(d.hull, mat), new THREE.Mesh(d.glow, gm)); g.visible = false; this.group.add(g); this.list.push({ g, k, on: false, gm, done: false, lit: 0 }); }
  }
  spawn(s, z, kind = 0) { const q = this.list.find((a) => !a.on && a.k === kind); if (!q) return null; q.on = true; q.done = false; q.lit = 0; q.z = z; q.x = roadX(s - z); q.y = roadY(s - z) - 0.2; q.g.visible = true; q.g.rotation.z = Math.random() * 6; q.g.scale.setScalar(kind ? 1.35 : 1); return q; }
  update(dt, v) { for (const q of this.list) if (q.on) { q.z += v * dt; q.g.position.set(q.x, q.y, q.z); q.g.rotation.z += dt * 0.12; q.lit = Math.max(0, q.lit - dt * 1.4); q.gm.uniforms.uGain.value = 1.1 + q.lit * 6; if (q.z > 45) { q.on = false; q.g.visible = false; } } }
  clear() { for (const q of this.list) { q.on = false; q.g.visible = false; } }
}
