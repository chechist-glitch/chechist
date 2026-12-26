// Meteoritos: silueta tallada, crateres, grietas y sombra propia. Dos niveles de detalle y miles de piedrecitas alrededor.
import * as THREE from 'three';
import { V } from '../ships/mesh.js';
import { LZ, TIDE, LUZ_GLSL } from '../gfx/luz.js';
import { rng } from '../gfx/noise.js';
import { roadX, roadY } from './road.js';

// ruido de gradiente 3D sencillo
function noise3(seed) { const r = rng(seed), p = new Uint8Array(512), g = []; for (let i = 0; i < 256; i++) p[i] = i; for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 256; i++) { p[i + 256] = p[i]; const v = V(r.gauss(), r.gauss(), r.gauss()).normalize(); g.push([v.x, v.y, v.z]); } const f = (t) => t * t * t * (t * (t * 6 - 15) + 10), l = (a, b, t) => a + (b - a) * t;
  return (x, y, z) => { const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), a = x - X, b = y - Y, c = z - Z, u = f(a), v = f(b), w = f(c), d = (i, j, k) => { const q = g[p[(p[(p[(X + i) & 255] + Y + j) & 255] + Z + k) & 255]]; return q[0] * (a - i) + q[1] * (b - j) + q[2] * (c - k); }; return l(l(l(d(0, 0, 0), d(1, 0, 0), u), l(d(0, 1, 0), d(1, 1, 0), u), v), l(l(d(0, 0, 1), d(1, 0, 1), u), l(d(0, 1, 1), d(1, 1, 1), u), v), w); }; }

function shape(k) { // funcion radio(direccion) y oclusion aproximada
  const r = rng(300 + k * 17), n = noise3(40 + k), cuts = Array.from({ length: 9 }, () => { const v = V(r.gauss(), r.gauss(), r.gauss()).normalize(); return [v.x, v.y, v.z, r.range(0.62, 0.95)]; }), cr = Array.from({ length: 16 }, () => { const v = V(r.gauss(), r.gauss(), r.gauss()).normalize(), a = 0.09 + 0.30 * Math.pow(r(), 2.2); return [v.x, v.y, v.z, a, a * r.range(0.22, 0.42)]; }), sx = r.range(0.75, 1.45), sy = r.range(0.62, 1.0), sz = r.range(0.75, 1.25);
  return (x, y, z) => { let R = 1.02 + 0.30 * n(x * 1.1 + 5, y * 1.1, z * 1.1) + 0.17 * n(x * 2.3, y * 2.3 + 7, z * 2.3); for (const c of cuts) { const d = x * c[0] + y * c[1] + z * c[2]; if (d > 0.05) { const m = c[3] / d; if (R > m) R = m + (R - m) * 0.14; } } // caras talladas
    let ao = 0; for (const c of cr) { const d = Math.acos(Math.max(-1, Math.min(1, x * c[0] + y * c[1] + z * c[2]))) / c[3]; if (d < 1.5) { const bowl = d < 1 ? -(1 - d * d) : 0, lip = Math.exp(-((d - 1.02) * (d - 1.02)) * 26) * 0.34; R += c[4] * (bowl + lip) * 0.62; if (d < 1) ao += (1 - d) * 0.55; } }
    const f = 1 - Math.abs(n(x * 4.6, y * 4.6, z * 4.6 + 3)) * 2; R += 0.055 * n(x * 5.5, y * 5.5, z * 5.5) + 0.020 * f * f + 0.018 * n(x * 13, y * 13, z * 13); return [x * R * sx, y * R * sy, z * R * sz, Math.max(0.25, 1 - ao)]; };
}
function mesh(k, det) { // esfera a partir de cubo: triangulos parejos
  const fn = shape(k), N = det, P = [], I = [], id = new Map(); const F = [[0, 1, 2, 1], [0, 1, 2, -1], [1, 2, 0, 1], [1, 2, 0, -1], [2, 0, 1, 1], [2, 0, 1, -1]]; const vert = (x, y, z) => { const key = Math.round(x * 4096) * 67108864 + Math.round(y * 4096) * 8192 + Math.round(z * 4096); let v = id.get(key); if (v === undefined) { v = P.length / 4; const l = Math.hypot(x, y, z), q = fn(x / l, y / l, z / l); P.push(...q); id.set(key, v); } return v; };
  for (const [a, b, c, s] of F) { const g = []; for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) { const p = [0, 0, 0], u = Math.tan(((i / N) * 2 - 1) * 0.7853982), v = Math.tan(((j / N) * 2 - 1) * 0.7853982); p[a] = u; p[b] = v; p[c] = s; g.push(vert(...p)); } for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const q = i * (N + 1) + j, A = g[q], B = g[q + N + 1], C = g[q + N + 2], D = g[q + 1]; s > 0 ? I.push(A, B, C, A, C, D) : I.push(A, C, B, A, D, C); } }
  const n = P.length / 4, pos = new Float32Array(n * 3), ao = new Float32Array(n); for (let i = 0; i < n; i++) { pos.set([P[i * 4], P[i * 4 + 1], P[i * 4 + 2]], i * 3); ao[i] = P[i * 4 + 3]; } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(I); g.computeVertexNormals(); g.setAttribute('aAO', new THREE.BufferAttribute(ao, 1)); return g;
}
export function rockMat() {
  return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { ...LZ, uKind: { value: 0 } },
    vertexShader: `precision highp float; in vec3 position, normal; in float aAO; in mat4 instanceMatrix; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform float uTime; ${TIDE} out vec3 vP, vW, vN, vO; out float vA; flat out float vS, vI; invariant gl_Position; void main(){ mat4 M = modelMatrix*instanceMatrix; vP = position; vO = normal; vA = aAO; vS = length(M[0].xyz); vI = fract(sin(float(gl_InstanceID)*12.9898)*43758.5); vN = normalize(mat3(M)*normal); vec4 w = M*vec4(position,1.0); w.xyz = tide(w.xyz,uTime); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `precision highp float; precision highp int; precision highp sampler3D; in vec3 vP, vW, vN, vO; in float vA; flat in float vS, vI; out vec4 o; uniform vec3 cameraPosition; uniform sampler3D uVol; uniform float uKind; ${LUZ_GLSL}
      vec4 tri(vec3 p, vec3 n, float s){ vec3 w = pow(abs(n),vec3(5.0)); w /= w.x+w.y+w.z; return texture(uNoise,p.zy*s+0.13)*w.x+texture(uNoise,p.xz*s+0.57)*w.y+texture(uNoise,p.xy*s+0.31)*w.z; }
      const mat3 G1 = mat3(0.36,0.48,-0.80,-0.80,0.60,0.0,0.48,0.64,0.60); float alt(vec3 p, vec3 n, float k){ vec4 a = tri(p,n,0.31), b = tri(G1*p,G1*n,0.93), c = tri(G1*G1*p,G1*G1*n,2.7); return a.r*0.50+b.r*0.26+b.g*0.12+c.b*0.12*k+c.a*0.07*k; }
      void main(){ vec3 n0 = normalize(vO), p = vP*max(vS*0.55,0.55)+vI*7.0; float dist = length(cameraPosition-vW), k = 1.0-smoothstep(14.0,60.0,dist/max(vS,0.3)); vec3 u = normalize(cross(abs(n0.y)<0.9?vec3(0,1,0):vec3(1,0,0),n0)), v = cross(n0,u); float e = 0.026; float h = alt(p,n0,k), hu = alt(p+u*e,n0,k), hv = alt(p+v*e,n0,k); vec3 n = normalize(n0-(u*(hu-h)+v*(hv-h))/e*mix(0.10,0.16,k)); vec4 a = tri(p,n0,0.31), b = tri(G1*p,G1*n0,0.93), c = tri(G1*G1*p,G1*G1*n0,2.7); float cr = smoothstep(0.62,0.86,b.g*0.7+a.g*0.45); vec3 up = normalize(vN);
        vec3 roca = mix(vec3(0.055,0.050,0.046),vec3(0.215,0.195,0.172),smoothstep(0.30,0.72,h+0.08*(vI-0.5))); roca = mix(roca,vec3(0.20,0.115,0.065),smoothstep(0.52,0.78,a.b+0.2*vI)*0.45); roca *= mix(1.0,0.38,cr); float dust = smoothstep(0.52,0.80,c.b*0.5+a.r*0.6); roca = mix(roca,vec3(0.30,0.28,0.255),dust*0.32);
        vec3 hielo = mix(vec3(0.26,0.33,0.40),vec3(0.78,0.84,0.90),smoothstep(0.36,0.64,h)); hielo = mix(hielo,vec3(0.10,0.105,0.11),smoothstep(0.58,0.76,a.b+0.16*b.b)*0.80); hielo = mix(hielo,vec3(0.10,0.24,0.38),cr*0.6);
        float kd = uKind<0.5 ? step(0.42,vI) : 0.0; vec3 alb = mix(roca,hielo,kd); if(uKind>0.5) alb = mix(vec3(0.016,0.013,0.012),vec3(0.085,0.070,0.062),smoothstep(0.32,0.72,h)); float ro = mix(0.88,0.34+0.4*b.g,kd); float cav = mix(0.45,1.0,smoothstep(0.30,0.60,h))*mix(1.0,0.45,cr); mat3 R = mat3(normalize(dFdx(vW)),vec3(0),vec3(0)); vec3 N = normalize(vN+(n-n0)*1.0); vec3 V = normalize(cameraPosition-vW); vec3 col = iluminar(vW,N,V,alb,clamp(ro,0.2,1.0),0.0,vA,up,cav);
        if(kd>0.5){ float tr = pow(max(dot(-V,uSunDir),0.0),5.0)*(1.0-abs(dot(up,V)))*0.5; col += hielo*uSunCol*vec3(0.25,0.55,0.85)*tr*0.20; float gl = pow(texture(uNoise,vP.xy*7.0+vP.z*3.0).a,16.0); col += uSunCol*gl*pow(max(dot(reflect(-V,N),uSunDir),0.0),6.0)*1.4; }
        if(uKind>0.5){ float g = pow(clamp(b.g*0.62+a.g*0.55-0.52,0.0,1.0),2.2)*7.0*(0.7+0.3*sin(uTime*1.7+vI*30.0+vP.x*4.0)); col += mix(vec3(1.0,0.15,0.015),vec3(1.0,0.52,0.14),clamp(g*0.5,0.0,1.0))*g*2.1; }
        o = vec4(col,1.0); }` });
}

export class Rocks {
  constructor(quick) {
    this.r = rng(12); this.mat = rockMat(); this.group = new THREE.Group(); this.sets = []; this.K = 6; const N = 30; this.N = N;
    for (let k = 0; k < this.K; k++) { const lo = mesh(k, quick ? 8 : 13), hi = mesh(k, quick ? 22 : 48), a = new THREE.InstancedMesh(hi, this.mat, N), b = new THREE.InstancedMesh(lo, this.mat, N); for (const q of [a, b]) { q.frustumCulled = false; q.castShadow = true; q.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(q); } this.sets.push({ a, b, L: Array.from({ length: N }, () => ({ on: false, p: V(), q: new THREE.Quaternion(), w: V(), s: 1, far: false })) }); }
    this.m = new THREE.Matrix4(); this.dq = new THREE.Quaternion(); this.sv = V(); this.z = new THREE.Matrix4().makeScale(0, 0, 0); this.density = 0; this.cruz = 0; this.lleno = false; this.all = this.sets.flatMap((s) => s.L); this.wide = 1;
  }
  place(c, s, z, x, y) {
    const r = this.r; c.on = true; c.hit = false; c.near = false; c.v = null; c.hp = 1; c.peligro = false; c.far = r() < 0.52;
    if (c.far) { const a = r() * 6.283, d = 24 + 120 * Math.pow(r(), 1.6); c.p.set(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.5 - 4, z); c.s = 1.2 + 13 * Math.pow(r(), 3.2) * (d / 50); if (c.s > d * 0.55) c.s = d * 0.55; } else { const cr = (c.peligro = r() < this.cruz), w = cr ? 3.4 * Math.sqrt(r()) : (8.8 + 10 * r()) * this.wide, a = r() * 6.283; c.p.set(roadX(s - z) + Math.cos(a) * w, roadY(s - z) + Math.sin(a) * w * 0.7, z); c.s = cr ? r.range(1.1, 2.2) : r.range(0.35, 1.6); }
    c.q.set(r.gauss(), r.gauss(), r.gauss(), r.gauss()).normalize(); c.w.set(r.gauss(), r.gauss(), r.gauss()).multiplyScalar(0.20 / Math.sqrt(c.s));
  }
  update(dt, v, s, x, y, eye) {
    const n = Math.round(this.all.length * this.density); let k = 0; for (const set of this.sets) { set.L.forEach((c, i) => { let on = c.on; if (!on && k < n && v > 0) { this.place(c, s, this.lleno ? -(475 + this.r() * 85) : -(90 + this.r() * 470), x, y); on = true; } k++; if (!on) { set.a.setMatrixAt(i, this.z); set.b.setMatrixAt(i, this.z); return; } c.p.z += v * dt; if (c.v) c.p.addScaledVector(c.v, dt); const sp = c.w.length() * dt; if (sp > 1e-6) c.q.premultiply(this.dq.setFromAxisAngle(this.sv.copy(c.w).normalize(), sp)); if (c.p.z > 30 + c.s * 2) c.on = false; const f = Math.min(1, Math.max(0, (560 + c.p.z) / 120)), S = c.on ? c.s * f : 0; this.m.compose(c.p, c.q, this.sv.set(S, S, S)); const near = eye && c.p.distanceTo(eye) < 16 + c.s * 13; set.a.setMatrixAt(i, near ? this.m : this.z); set.b.setMatrixAt(i, near ? this.z : this.m); }); set.a.instanceMatrix.needsUpdate = set.b.instanceMatrix.needsUpdate = true; }
    if (v > 0) this.lleno = true;
  }
  shatter(c, dir, n = 6) { const r = this.r, s0 = c.s, p = c.p.clone(), free = this.all.filter((q) => q !== c && (!q.on || (q.far && q.p.z < -300))).slice(0, n); c.on = false; for (const q of free) { q.on = true; q.far = true; q.hit = true; q.near = true; q.peligro = false; q.hp = 1; q.p.copy(p); q.s = s0 * r.range(0.16, 0.5); q.v = V(r.gauss(), r.gauss(), r.gauss()).multiplyScalar(2.6 + s0 * 1.8); if (dir) q.v.addScaledVector(dir, 6); q.q.set(r.gauss(), r.gauss(), r.gauss(), r.gauss()).normalize(); q.w.set(r.gauss(), r.gauss(), r.gauss()).multiplyScalar(2.4); } }
  clear() { for (const c of this.all) c.on = false; this.lleno = false; }
}
