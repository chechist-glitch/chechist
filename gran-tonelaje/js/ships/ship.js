// Nave lista para la escena: tramos con nivel de detalle, rotulos, luces, focos con haz, torretas que apuntan, chorros y quemaduras.
import * as THREE from 'three';
import { Mesh3, V, Y } from './mesh.js';
import { Kit, turret } from './kit.js';
import { shipMaterial, glowMat } from './material.js';
import { bakeAO, bakeLamps } from './bake.js';
import { makeJets } from './jets.js';
import { LZ, TIDE, LUZ_GLSL } from '../gfx/luz.js';

const ADD = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };

export function lampMesh(list) {
  const g = new THREE.InstancedBufferGeometry(), n = list.length, a = new Float32Array(n * 4), c = new Float32Array(n * 4); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  list.forEach((l, i) => { a.set([l.p.x, l.p.y, l.p.z, l.s], i * 4); c.set([...l.rgb, l.b], i * 4); }); g.setAttribute('iP', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('iC', new THREE.InstancedBufferAttribute(c, 4)); g.instanceCount = n;
  const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, ...ADD, uniforms: { ...LZ, uGain: { value: 1 }, uRun: { value: 0 } },
    vertexShader: `precision highp float; in vec3 position; in vec4 iP, iC; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform float uTime, uRun; ${TIDE} out vec2 vP; out vec3 vC; void main(){ vec4 w = modelMatrix*vec4(iP.xyz,1.0); w.xyz = tide(w.xyz,uTime); vec4 mv = viewMatrix*w; float d = -mv.z, s = max(iP.w,d*0.0013), k = (iP.w*iP.w)/(s*s); float b = 1.0; if(iC.w>0.05) b = pow(max(0.0,sin(uTime*(2.4+iC.w)+iC.w*9.0)),10.0)*2.4; else if(iC.w==0.0) b = 0.5+uRun*6.0*pow(fract(iP.z*0.045+uTime*1.7),9.0); vC = iC.rgb*iC.rgb*b*k; vP = position.xy; mv.xy += position.xy*s; mv.z += min(iP.w*0.6,0.08); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: 'precision highp float; in vec2 vP; in vec3 vC; out vec4 o; uniform float uGain; void main(){ float r = length(vP); if(r>1.0) discard; float f = 1.0-r; o = vec4(vC*uGain*(f*f*0.42+exp(-r*r*70.0)*15.0),0.0); }' });
  const q = new THREE.Mesh(g, m); q.frustumCulled = false; q.renderOrder = 62; return q;
}
// haces de los focos: cono con borde blando y motas
export function coneMesh(list) {
  const g = new THREE.InstancedBufferGeometry(), c = new THREE.CylinderGeometry(1, 0.02, 1, 28, 6, true); c.translate(0, 0.5, 0); g.setAttribute('position', c.attributes.position); g.setIndex(c.index); const n = list.length, a = new Float32Array(n * 4), b = new Float32Array(n * 4), e = new Float32Array(n * 4);
  list.forEach((l, i) => { a.set([l.p.x, l.p.y, l.p.z, l.len], i * 4); b.set([l.d.x, l.d.y, l.d.z, Math.tan(l.ang)], i * 4); e.set([...l.rgb, l.k], i * 4); }); g.setAttribute('iP', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('iD', new THREE.InstancedBufferAttribute(b, 4)); g.setAttribute('iC', new THREE.InstancedBufferAttribute(e, 4)); g.instanceCount = n;
  const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, ...ADD, uniforms: { ...LZ, uGain: { value: 1 } },
    vertexShader: `precision highp float; in vec3 position; in vec4 iP, iD, iC; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform float uTime; ${TIDE} out vec3 vN, vV, vW, vC; out float vT; void main(){ vec3 w = iD.xyz, u = normalize(cross(abs(w.y)<0.95?vec3(0,1,0):vec3(1,0,0),w)), v = cross(w,u); float t = position.y; vec3 p = iP.xyz+(u*position.x+v*position.z)*iD.w*iP.w+w*t*iP.w; vec4 W = modelMatrix*vec4(p,1.0); vN = mat3(modelMatrix)*(u*position.x+v*position.z); vT = t; vC = iC.rgb*iC.w; W.xyz = tide(W.xyz,uTime); vW = W.xyz; vV = cameraPosition-W.xyz; gl_Position = projectionMatrix*viewMatrix*W; }`,
    fragmentShader: `precision highp float; precision highp sampler3D; in vec3 vN, vV, vW, vC; in float vT; out vec4 o; uniform sampler3D uVol; uniform float uGain, uTime; void main(){ vec3 V = normalize(vV); float f = abs(dot(normalize(vN),V)); f = pow(f,2.2); float n = textureLod(uVol,vW*0.21+vec3(0.0,0.0,-uTime*0.35),0.0).g; float a = f*pow(1.0-vT,1.7)*(0.5+1.1*n)*smoothstep(0.0,1.2,length(vV))/(0.35+vT*1.6); o = vec4(vC*a*0.13*uGain,0.0); }` });
  const q = new THREE.Mesh(g, m); q.frustumCulled = false; q.renderOrder = 61; return q;
}
// rotulos pintados en el casco
function decalMesh(list) {
  const W = 2048, H = 1024, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), at = new Map(); let x = 8, y = 8, row = 0; g.textBaseline = 'middle'; const P = [], N = [], U = [], C = [], I2 = [];
  for (const d of list) {
    const big = d.h > 0.3, px = big ? 150 : 46, key = d.txt + px + (d.w || 700); let q = at.get(key);
    if (!q) { g.font = `${d.w || 700} ${px}px "Saira Condensed","Arial Narrow",sans-serif`; const w = Math.ceil(g.measureText(d.txt).width) + 16, h = Math.ceil(px * 1.12); if (x + w > W) { x = 8; y += row + 8; row = 0; } if (y + h > H) continue; g.fillStyle = '#fff'; g.fillText(d.txt, x + 8, y + h * 0.54); q = { x, y, w, h }; at.set(key, q); x += w + 8; row = Math.max(row, h); }
    const n = d.n ? d.n.clone() : V().crossVectors(d.u, d.v).normalize(), hh = d.h * 1.12, ww = (hh * q.w) / q.h, k = P.length / 3; for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = d.c.clone().addScaledVector(d.u, (i * ww) / 2).addScaledVector(d.v, (j * hh) / 2).addScaledVector(n, d.off ?? 0.002); P.push(p.x, p.y, p.z); N.push(n.x, n.y, n.z); U.push((q.x + (i > 0 ? q.w : 0)) / W, 1 - (q.y + (j > 0 ? 0 : q.h)) / H); const e = d.ink === 1 ? [0.42, 0.25, 0.03] : d.ink === 2 ? [0.45, 0.04, 0.02] : [0.42, 0.40, 0.37]; C.push(...e); } I2.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); b.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); b.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); b.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); b.setIndex(I2); const t = new THREE.CanvasTexture(c); t.anisotropy = 16; t.colorSpace = THREE.NoColorSpace;
  const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, uniforms: { ...LZ, tD: { value: t } },
    vertexShader: `precision highp float; in vec3 position, normal, color; in vec2 uv; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform float uTime; ${TIDE} out vec3 vW, vN, vC, vP; out vec2 vU; void main(){ vU = uv; vC = color; vP = position; vN = mat3(modelMatrix)*normal; vec4 w = modelMatrix*vec4(position,1.0); w.xyz = tide(w.xyz,uTime); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `precision highp float; precision highp int; in vec3 vW, vN, vC, vP; in vec2 vU; out vec4 o; uniform vec3 cameraPosition; uniform sampler2D tD; ${LUZ_GLSL} void main(){ float a = texture(tD,vU).a; if(a<0.01) discard; vec2 q = vec2(vP.z+vP.x,vP.y); float w = texture(uNoise,q*2.7).b*0.6+texture(uNoise,q*9.0).a*0.4; a *= smoothstep(0.66,0.50,w)*0.92; vec3 N = normalize(vN); o = vec4(iluminar(vW,N,normalize(cameraPosition-vW),vC*0.8,0.55,0.0,0.9,N,1.0),a); }` });
  const q = new THREE.Mesh(b, m); q.renderOrder = 4; return q;
}

const TG = new Map(); // torretas ya hechas, por tipo
function turretGeo(n, L) { const key = n + '|' + L; let t = TG.get(key); if (!t) { const k = new Kit(700 + n * 7, -4, 4, 1); const info = turret(k, n, 1, L, 1); const g = k.H.geometries().list[0]; t = { g, info }; TG.set(key, t); } return t; }

export class GiantShip {
  constructor(renderer, build, o = {}) {
    const t0 = performance.now(), k = (this.kit = build()), hg = k.H.geometries(), info = (this.info = k.info); this.t = { malla: performance.now() - t0 };
    const box = (this.box = new THREE.Box3()); for (const g of hg.list) box.union(g.boundingBox); let t1 = performance.now(); const bake = bakeAO(renderer, hg.list, hg.verts, box, { dirs: o.dirs ?? 96, res: o.res ?? 2048, lod: o.bakeLod ?? 0 }); this.t.oclusion = performance.now() - t1; t1 = performance.now(); const glow = bakeLamps(hg.pos, hg.nr, hg.verts, k.lamps); this.t.luces = performance.now() - t1;
    this.silueta(hg.pos.array, hg.verts); this.group = new THREE.Group(); this.mat = shipMaterial(info.pal, { bake, dirt: info.dirt ?? 1 }); const u = this.mat.uniforms; u.uEngZ.value = info.engZ; this.chunks = hg.list.map((g) => { g.setAttribute('aGlow', glow); const m = new THREE.Mesh(g, this.mat); m.castShadow = true; m.userData.lod = g.userData.lod; m.userData.n = g.userData.lod[0]; m.onBeforeRender = () => g.setDrawRange(0, m.userData.n); m.onBeforeShadow = () => g.setDrawRange(0, Math.min(m.userData.n, g.userData.lod[1])); this.group.add(m); return m; });
    const gm = (this.glowMat = glowMat()); this.glows = k.G.geometries().list.map((g) => { const m = new THREE.Mesh(g, gm); this.group.add(m); m.userData.lod = g.userData.lod; m.userData.n = g.userData.lod[0]; m.onBeforeRender = () => g.setDrawRange(0, m.userData.n); return m; });
    this.decals = decalMesh(k.decals); this.group.add(this.decals); this.lamps = lampMesh(k.lamps.filter((l) => l.s > 0.004)); this.cones = coneMesh(k.cones); this.group.add(this.lamps, this.cones); this.jets = makeJets(k.engines, info.plume, info.jet ?? 9); this.group.add(this.jets);
    this.tmat = shipMaterial(info.pal, { dirt: info.dirt ?? 1 }); this.turrets = k.turrets.map((q) => { const t = turretGeo(q.n, q.L ?? 1.6), g = new THREE.Group(), m = new THREE.Mesh(t.g, this.tmat); g.position.copy(q.p); g.scale.setScalar(q.s); g.rotation.y = q.yaw; m.castShadow = true; g.add(m); this.group.add(g); return { g, m, kick: 0, yaw0: q.yaw, yaw: q.yaw, info: t.info, s: q.s, side: q.side ?? 0, main: !!q.main, n: q.n }; });
    this.moving = k.moving.map((q) => { const m = new THREE.Mesh(q.g, this.tmat); m.position.copy(q.p); m.castShadow = true; m.userData.w = q.w; this.group.add(m); return m; });
    this.engCol = new THREE.Color(info.plume); this.thrust = 1; this.hits = []; this._v = V(); this.tris = hg.list.reduce((a, g) => a + g.userData.lod[0], 0) / 3;
  }
  // silueta del casco en una rejilla (z, y): hasta donde llega a cada banda
  silueta(P, n) { const b = this.box, NZ = 128, NY = 40, r = new Float32Array(NZ * NY).fill(-1), l = new Float32Array(NZ * NY).fill(-1), dz = (b.max.z - b.min.z) / NZ, dy = (b.max.y - b.min.y) / NY; for (let i = 0; i < n; i++) { const x = P[i * 3], a = Math.min(NZ - 1, ((P[i * 3 + 2] - b.min.z) / dz) | 0), c = Math.min(NY - 1, ((P[i * 3 + 1] - b.min.y) / dy) | 0), k = c * NZ + a; if (x > r[k]) r[k] = x; if (-x > l[k]) l[k] = -x; } for (let q = 0; q < 2; q++) for (const g of [r, l]) { const o = g.slice(); for (let c = 1; c < NY - 1; c++) for (let a = 1; a < NZ - 1; a++) { const k = c * NZ + a; if (o[k] < 0) { let s = 0, m = 0; for (const j of [k - 1, k + 1, k - NZ, k + NZ]) if (o[j] >= 0) { s += o[j]; m++; } if (m > 2) g[k] = s / m; } } } this.sil = { r, l, NZ, NY, dz, dy, z: b.min.z, y: b.min.y }; }
  dentro(x, y, z) { const S = this.sil, a = ((z - S.z) / S.dz) | 0, c = ((y - S.y) / S.dy) | 0; if (z < S.z || y < S.y || a >= S.NZ || c >= S.NY) return false; const k = c * S.NZ + a, r = S.r[k], l = S.l[k]; return (r >= 0 || l >= 0) && x <= r + 0.03 && -x <= l + 0.03; }
  // rayo contra el casco, en coordenadas de la nave
  golpea(o, d) { const b = this.box; let t0 = 0, t1 = 1e9; for (const k of ['x', 'y', 'z']) { const q = Math.abs(d[k]) < 1e-6 ? 1e-6 : d[k]; let a = (b.min[k] - o[k]) / q, c = (b.max[k] - o[k]) / q; if (a > c) [a, c] = [c, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, c); } if (t1 <= t0) return null; const N = 48, h = (t1 - t0) / N, at = (t) => this.dentro(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t); for (let i = 0; i <= N; i++) { let t = t0 + h * i; if (at(t)) { if (i) { let a = t - h, c = t; for (let j = 0; j < 5; j++) { const m = (a + c) / 2; at(m) ? (c = m) : (a = m); } t = c; } const p = V(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t); return { t, p, n: Math.abs(d.x) > 0.22 ? V(-Math.sign(d.x) * 0.92, 0.32, -d.z * 0.3).normalize() : V(Math.sign(p.x) * 0.2, 0.35, -Math.sign(d.z)).normalize() }; } } return null; }
  // la malla ya vive en la grafica: se suelta la copia de memoria
  free() { for (const m of [...this.chunks, ...this.glows]) { for (const n in m.geometry.attributes) m.geometry.attributes[n].onUpload(function () { this.array = null; }); m.geometry.index.onUpload(function () { this.array = null; }); } }
  // nivel de detalle por tramo segun la distancia al ojo
  lod(eye, q = 1) { const c = this._v; let n = 0; for (const L of [this.chunks, this.glows]) for (const m of L) { const s = m.geometry.boundingSphere; c.copy(s.center).applyMatrix4(m.matrixWorld); const d = Math.max(0, c.distanceTo(eye) - s.radius * 0.6) / q, k = d < 7.5 ? 0 : d < 26 ? 1 : 2; m.userData.n = m.userData.lod[k]; if (L === this.chunks) n += m.userData.lod[k] / 3; } return n; }
  partir(imp = 1) { // se rompe por dos sitios y cada trozo sigue por su lado
    if (this.roto) return; this.roto = []; const nc = this.chunks.length, cut = [Math.round(nc * 0.32), Math.round(nc * 0.66)], g = [[], [], []], who = (z) => { const k = ((z - this.kit.H.z0) / this.kit.H.dz) | 0; return k < cut[0] ? 0 : k < cut[1] ? 1 : 2; };
    for (const m of this.chunks) g[who((m.geometry.userData.chunk + 0.5) * this.kit.H.dz + this.kit.H.z0)].push(m); for (const m of this.glows) g[who((m.geometry.userData.chunk + 0.5) * this.kit.H.dz + this.kit.H.z0)].push(m); for (const t of this.turrets) g[who(t.g.position.z)].push(t.g); for (const m of this.moving) g[who(m.position.z)].push(m); this.decals.visible = this.lamps.visible = this.cones.visible = this.jets.visible = false;
    const zs = [this.kit.H.z0 + cut[0] * this.kit.H.dz, this.kit.H.z0 + cut[1] * this.kit.H.dz], mid = [(this.kit.H.z0 + zs[0]) / 2, (zs[0] + zs[1]) / 2, (zs[1] + this.kit.H.z0 + this.kit.H.dz * nc) / 2]; g.forEach((L, i) => { const s = new THREE.Group(); s.position.z = mid[i]; this.group.add(s); for (const m of L) { m.position.z -= mid[i]; s.add(m); } const r = () => (Math.random() - 0.5) * imp; this.roto.push({ s, v: new THREE.Vector3(r() * 2.4, r() * 1.8, (i - 1) * 1.6 * imp + r()), w: new THREE.Vector3(r() * 0.30, r() * 0.42, r() * 0.50) }); }); this.cortes = zs; this.mat.uniforms.uVida.value = 0.25;
  }
  entera() { if (!this.roto) return; for (const q of this.roto) { while (q.s.children.length) { const m = q.s.children[0]; m.position.z += q.s.userData.z0 ?? 0; this.group.add(m); } this.group.remove(q.s); } this.roto = null; for (const m of [...this.chunks, ...this.glows]) m.position.set(0, 0, 0); this.turrets.forEach((t, i) => t.g.position.copy(this.kit.turrets[i].p)); this.moving.forEach((m, i) => m.position.copy(this.kit.moving[i].p)); this.decals.visible = this.lamps.visible = this.cones.visible = this.jets.visible = true; this.mat.uniforms.uVida.value = 1; }
  limpia() { for (const h of this.mat.uniforms.uHit.value) h.w = 0; }
  hit(p, r = 0.8) { // p en coordenadas de la nave
    const u = this.mat.uniforms, i = (this.hi = ((this.hi ?? -1) + 1) % 12); u.uHit.value[i].set(p.x, p.y, p.z, 1); u.uHitR.value[i] = r;
  }
  update(dt) {
    const u = this.mat.uniforms; for (const h of u.uHit.value) if (h.w > 0.10) h.w = Math.max(0.10, h.w - dt * 0.16); this.jets.material.uniforms.uThrust.value = this.thrust; u.uEngC.value.copy(this.engCol).multiplyScalar(0.55 * this.thrust); u.uHeat.value = 0.45 + 0.5 * this.thrust; this.tmat.uniforms.uHeat.value = u.uHeat.value;
    if (this.roto) for (const q of this.roto) { q.s.position.addScaledVector(q.v, dt); q.s.rotation.x += q.w.x * dt; q.s.rotation.y += q.w.y * dt; q.s.rotation.z += q.w.z * dt; }
    for (const m of this.moving) m.rotation.z += m.userData.w * dt * (0.4 + this.thrust);
    for (const t of this.turrets) { t.kick = Math.max(0, t.kick - dt * 2.6); t.m.position.z = 0.16 * t.kick * t.kick; }
  }
}
