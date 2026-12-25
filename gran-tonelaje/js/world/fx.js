// Leña: bolas de fuego volumetricas, cañonazos, chispas, piezas que salen volando hacia atras y golpes de escudo.
import * as THREE from 'three';
import { Builder, V } from './build.js';
import { hullMaterial, shared } from './hullmat.js';
import { rng } from '../gfx/noise.js';

const ADD = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
const PRE = { ...ADD, blendDst: THREE.OneMinusSrcAlphaFactor };
const _v = V(), _w = V(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _s = V();

// ---------- bola de fuego: se hincha, hierve en lobulos, se enfria y deja hollin
const FIRE_V = /* glsl */ `precision highp float; in vec3 position; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 uPos; uniform float uR; out vec3 vRo, vRd;
void main(){ vec3 c = (viewMatrix*vec4(uPos,1.0)).xyz; float d = length(c); vec3 n = c/max(d,1e-3); vec3 u = normalize(cross(abs(n.y)<0.95?vec3(0,1,0):vec3(1,0,0),n)), v = cross(n,u);
  float k = uR*1.45; float near = max(d-uR*1.3, 0.08); vec3 ctr = n*near; float sc = k*near/max(d,1e-3)*1.25+k*0.02; if(d<uR*1.6){ ctr = vec3(0.0,0.0,-0.09); sc = 0.35; u = vec3(1,0,0); v = vec3(0,1,0); }
  vec3 p = ctr+(u*position.x+v*position.y)*sc; mat3 iv = transpose(mat3(viewMatrix)); vRd = iv*p; vRo = iv*(-c)/uR; gl_Position = projectionMatrix*vec4(p,1.0); }`;
const FIRE_F = /* glsl */ `precision highp float; precision highp sampler3D; in vec3 vRo, vRd; out vec4 o; uniform sampler3D uVol; uniform sampler2D uBlue; uniform float uAge, uSeed, uHot, uLife; uniform vec3 uSun, uSunC;
vec3 bb(float T){ vec3 l = vec3(610.0,545.0,455.0); vec3 e = 1.0/(exp(1.4388e7/(l*T))-1.0)/pow(l/560.0,vec3(5.0)); e *= vec3(1.126,1.0,0.914); return e/dot(e,vec3(0.2126,0.7152,0.0722)); }
float field(vec3 p, out float n2){ float a = uAge; p.z /= 1.0+0.55*a; float r = length(p); vec3 q = p*(0.30-0.08*a)+vec3(uSeed,uSeed*1.7,uSeed*0.3); q += normalize(p+1e-4)*(-0.16*sqrt(a));
  float n = textureLod(uVol,q,0.0).r; n2 = textureLod(uVol,q*2.7+0.3,0.0).r; float n3 = textureLod(uVol,q*7.1,0.0).b;
  float R = 0.17+0.60*(1.0-exp(-a*8.0)); return R - r - 0.62*a*a + (n-0.60)*(0.42+1.35*a) + (n2-0.55)*(0.40+0.55*a) + (n3-0.5)*(0.10+0.16*a); }
void main(){ vec3 d = normalize(vRd), ro = vRo; float b = dot(ro,d), c = dot(ro,ro)-1.69, h = b*b-c; if(h<0.0) discard; h = sqrt(h); float t0 = max(-b-h,0.0), t1 = -b+h; if(t1<0.0) discard;
  const int N = 46; float dt = (t1-t0)/float(N); float t = t0+dt*texelFetch(uBlue, ivec2(gl_FragCoord.xy)&63,0).g; vec3 col = vec3(0.0); float T = 1.0; float a = uAge;
  float cool = exp(-a*3.1), fade = (1.0-smoothstep(0.35,1.0,a))*(1.0-smoothstep(0.55,1.0,a)*0.6);
  for(int i=0;i<N;i++){ vec3 p = ro+d*t; float n2; float f = field(p,n2); if(f>0.0){
      float den = smoothstep(0.0,0.16,f)*(1.0-0.35*a); float core = clamp(f*1.5,0.0,1.0);
      float heat = cool*(0.34+1.00*core)+ (n2-0.55)*1.55*(0.30+0.9*cool) - 0.20*a; heat = clamp(heat,0.0,1.25);
      float K = 1050.0+3900.0*heat; vec3 em = bb(K)*pow(heat,2.7)*(13.0+46.0*exp(-a*26.0))*uHot;
      float n9; float sh = clamp(1.0-field(p+uSun*0.16,n9)*2.6,0.05,1.0); vec3 soot = vec3(0.030,0.026,0.023)*(uSunC*sh+0.12);
      float s = den*9.5*dt*fade; float al = 1.0-exp(-s); col += T*(em+soot)*al; T *= 1.0-al; if(T<0.02) break; }
    t += dt; }
  o = vec4(col*1.0, 1.0-T); }`;

// ---------- trazos (chispas, balas, estelas): todo en la grafica
const DASH_V = /* glsl */ `precision highp float; in vec3 position; in vec4 iA, iB, iC; uniform mat4 viewMatrix, projectionMatrix; uniform vec2 uRes; uniform float uNow, uDrift; out vec2 vP; out float vL; out vec3 vC; out float vS;
// iA = origen + nacimiento, iB = velocidad + vida, iC = color + (ancho*10+tipo)
void main(){ gl_Position = vec4(2.0,2.0,2.0,1.0); vP = vec2(0.0); vL = 0.0; vC = vec3(0.0); vS = 1.0; float a = uNow-iA.w; if(a<0.0 || a>iB.w) return; float k = a/iB.w; float w = floor(iC.w)/1000.0; float ty = fract(iC.w);
  vec3 dr = ty<0.25 ? vec3(0.0,0.0,uDrift) : vec3(0.0); float dg = ty<0.25 ? 1.6 : 0.0; float q = dg>0.0 ? (1.0-exp(-dg*a))/dg : a; vec3 p = iA.xyz+iB.xyz*q+dr*0.5*a*a; vec3 vel = iB.xyz*exp(-dg*a)+dr*a;
  float ln = ty<0.25 ? 0.028 : ty<0.55 ? 0.055 : 0.16; vec3 A = (viewMatrix*vec4(p,1.0)).xyz, B = (viewMatrix*vec4(p-vel*min(ln,a),1.0)).xyz; const float N = 0.06; if(A.z>-N&&B.z>-N) return; if(A.z>-N) A = mix(A,B,(A.z+N)/(A.z-B.z)); else if(B.z>-N) B = mix(B,A,(B.z+N)/(B.z-A.z));
  vec2 f = vec2(projectionMatrix[0][0],projectionMatrix[1][1])*uRes*0.5; vec2 sa = A.xy/-A.z*f, sb = B.xy/-B.z*f; vec2 e = sb-sa; float L = length(e); vec2 t = L>0.01?e/L:vec2(1.0,0.0), n = vec2(-t.y,t.x);
  float pw = w*f.y/-(0.5*(A.z+B.z)); float s = max(pw,0.85), h = s*2.4; vec2 P = mix(sa,sb,position.y)+n*position.x*h+t*(position.y*2.0-1.0)*h; vP = vec2(position.x*h, position.y>0.5?L+h:-h); vL = L; vS = s;
  float fd = ty<0.25 ? pow(1.0-k,1.4) : 1.0-smoothstep(0.92,1.0,k); vC = iC.rgb*fd*min(1.0,pw/0.85+0.12); vec4 cp = projectionMatrix*vec4(mix(A,B,position.y),1.0); gl_Position = vec4(P/(uRes*0.5),cp.z/cp.w,1.0); }`;
const DASH_F = /* glsl */ `precision highp float; in vec2 vP; in float vL; in vec3 vC; in float vS; out vec4 o; void main(){ float dy = max(0.0,max(-vP.y,vP.y-vL)); float d = (vP.x*vP.x+dy*dy)/(vS*vS); float f = exp(-d*1.1); if(f<0.004) discard; float hd = 1.0-0.75*clamp(vP.y/max(vL,1.0),0.0,1.0); o = vec4(vC*hd*(f*0.7+4.5*exp(-d*6.0)),0.0); }`;

class Dashes {
  constructor(n) {
    this.n = n; this.i = 0; const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    this.a = ['iA', 'iB', 'iC'].map((k) => { const b = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, b); return b; }); for (let i = 0; i < n; i++) this.a[0].array[i * 4 + 3] = -1e4;
    g.instanceCount = n; this.m = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: DASH_V, fragmentShader: DASH_F, side: THREE.DoubleSide, ...ADD, uniforms: { uRes: { value: new THREE.Vector2(1, 1) }, uNow: { value: 0 }, uDrift: { value: 60 } } })); this.m.frustumCulled = false; this.m.renderOrder = 70; this.lo = 1e9; this.hi = -1;
  }
  put(p, v, now, life, c, w, type) {
    const i = this.i; this.i = (i + 1) % this.n; this.a[0].array.set([p.x, p.y, p.z, now], i * 4); this.a[1].array.set([v.x, v.y, v.z, life], i * 4); this.a[2].array.set([c[0], c[1], c[2], Math.max(1, Math.round(w * 1000)) + type], i * 4); this.lo = Math.min(this.lo, i); this.hi = Math.max(this.hi, i); return i;
  }
  kill(i) { this.a[0].array[i * 4 + 3] = -1e4; this.lo = Math.min(this.lo, i); this.hi = Math.max(this.hi, i); }
  flush(now, w, h) { this.m.material.uniforms.uNow.value = now; this.m.material.uniforms.uRes.value.set(w, h); if (this.hi >= 0) { for (const b of this.a) { b.clearUpdateRanges(); b.addUpdateRange(this.lo * 4, (this.hi - this.lo + 1) * 4); b.needsUpdate = true; } this.lo = 1e9; this.hi = -1; } }
}

// ---------- trozos de casco
function scrapGeometry(seed) {
  const r = rng(seed), B = new Builder(3000), info = () => [r.range(0.25, 0.8), 0, 0, r() < 0.45 ? 0.5 : 0];
  if (seed % 3 === 0) { // plancha doblada con costillas
    const n = 4; for (let i = 0; i < n; i++) { const z = (i - n / 2) * 0.42, b = Math.sin(i * 0.9) * 0.10; B.box(r.range(-0.06, 0.06), b, z, r.range(0.7, 1.1), 0.05, 0.41, [r.range(0.4, 0.8), 0, 0, 0]); B.box(r.range(-0.3, 0.3), b - 0.06, z, 0.06, 0.09, 0.44, [0.4, 0, 0, 0.5]); }
    for (let i = 0; i < 9; i++) B.box(r.range(-0.4, 0.4), 0.05, r.range(-0.7, 0.6), r.range(0.05, 0.3), 0.07, r.range(0.05, 0.3), info());
  } else if (seed % 3 === 1) { // viga
    for (const x of [-0.12, 0.12]) for (const y of [-0.12, 0.12]) B.box(x, y, 0, 0.05, 0.05, r.range(1.6, 2.2), [0.6, 0, 0, 0]); for (let i = 0; i < 9; i++) { const z = -0.9 + i * 0.22; B.box(0, i % 2 ? 0.12 : -0.12, z, 0.28, 0.03, 0.04, [0.5, 0, 0, 0.5]); B.box(i % 2 ? 0.12 : -0.12, 0, z, 0.03, 0.28, 0.04, [0.5, 0, 0, 0.5]); }
    B.cyl(V(0.02, 0, -1.3), V(0, 0.03, 0.9), 0.04, 0.05, 8, [0.8, 0, 0, 1]);
  } else { for (let i = 0; i < 12; i++) B.box(r.range(-0.35, 0.35), r.range(-0.3, 0.3), r.range(-0.35, 0.35), r.range(0.1, 0.7), r.range(0.08, 0.4), r.range(0.1, 0.7), info()); B.cyl(V(-0.6, 0.1, 0.1), V(0.6, -0.1, -0.1), 0.07, 0.07, 10, [0.7, 0, 0, 1], true, true); }
  return B.geometry();
}

// ---------- escudo: solo se ve donde le pegan
export function makeShield(rx, ry, rz) {
  const m = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide, ...ADD,
    uniforms: { uHit: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, 0, 0, 9)) }, uCol: { value: new THREE.Color(0.25, 0.7, 1.0) }, uK: { value: Array(5).fill(1) }, uNoise: shared.uNoise, uTime: shared.uTime, uR: { value: new THREE.Vector3(rx, ry, rz) }, uUp: { value: 0 } },
    vertexShader: 'precision highp float; in vec3 position; uniform mat4 modelViewMatrix, projectionMatrix; uniform vec3 uR; out vec3 vP, vN, vV; void main(){ vP = position*uR; vN = normalize(mat3(modelViewMatrix)*(position/uR)); vec4 mv = modelViewMatrix*vec4(vP,1.0); vV = mv.xyz; gl_Position = projectionMatrix*mv; }',
    fragmentShader: `precision highp float; in vec3 vP, vN, vV; out vec4 o; uniform vec4 uHit[5]; uniform float uK[5], uTime, uUp; uniform vec3 uCol; uniform sampler2D uNoise;
      float hex(vec2 p){ p *= vec2(1.0,1.1547); vec2 a = mod(p,vec2(1.0,2.0))-vec2(0.5,1.0), b = mod(p-vec2(0.5,1.0),vec2(1.0,2.0))-vec2(0.5,1.0); vec2 g = dot(a,a)<dot(b,b)?a:b; g = abs(g/vec2(1.0,1.1547)); return 0.5-max(g.x, dot(g,vec2(0.5,0.8660))); }
      void main(){ float fr = pow(1.0-abs(dot(normalize(vN),normalize(-vV))),2.0); vec2 q = vec2(vP.z, atan(vP.y,vP.x)*3.0); float hx = hex(q*3.2); float ed = smoothstep(0.075,0.0,hx); float n = texture(uNoise, q*0.09+uTime*0.05).g; vec3 c = vec3(0.0);
        for(int i=0;i<5;i++){ float a = uHit[i].w; if(a>1.3) continue; float d = length(vP-uHit[i].xyz); float R = a*5.0; float w = exp(-pow((d-R)*(2.4-0.8*a),2.0)); float in0 = exp(-d*d*2.2)*exp(-a*8.0); float cell = smoothstep(R+0.3,R-1.2,d)*exp(-a*4.6)*exp(-d*1.05);
          float f = uK[i]*(1.0-smoothstep(0.7,1.3,a)); c += f*(uCol*(w*(0.10+1.2*ed+0.5*n*n)*exp(-a*3.4-d*0.30)*2.6 + cell*(ed*2.4+0.05+n*n*0.4)*3.2) + mix(uCol,vec3(1.0),0.75)*in0*16.0); }
        c += uCol*uUp*(ed*0.42+fr*0.45+0.02)*(0.3+n); o = vec4(c,0.0); }`,
  });
  const q = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 40), m); q.frustumCulled = false; q.renderOrder = 80; q.userData.i = 0;
  q.hit = (p, k = 1) => { const i = (q.userData.i = (q.userData.i + 1) % 5); m.uniforms.uHit.value[i].set(p.x, p.y, p.z, 0); m.uniforms.uK.value[i] = k; };
  q.tick = (dt) => { let on = m.uniforms.uUp.value > 0.002; for (const h of m.uniforms.uHit.value) { h.w += dt; if (h.w < 1.3) on = true; } q.visible = on; };
  return q;
}

export class FX {
  constructor(engine) {
    this.e = engine; this.scene = engine.space; this.now = 0; this.drift = 60; this.r = rng(99);
    this.d = new Dashes(4200); this.scene.add(this.d.m);
    // fuego
    const quad = new THREE.PlaneGeometry(2, 2); this.fires = [];
    for (let i = 0; i < 14; i++) {
      const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FIRE_V, fragmentShader: FIRE_F, side: THREE.DoubleSide, ...PRE, uniforms: { uPos: { value: V() }, uR: { value: 1 }, uAge: { value: 0 }, uSeed: { value: 0 }, uHot: { value: 1 }, uLife: { value: 1 }, uVol: { value: engine.tex.vol }, uBlue: { value: engine.tex.blue }, uSun: { value: V(0, 1, 0) }, uSunC: { value: new THREE.Color(1, 1, 1) } } });
      const q = new THREE.Mesh(quad, m); q.frustumCulled = false; q.visible = false; q.renderOrder = 66; this.scene.add(q); this.fires.push({ q, on: false, u: m.uniforms, v: V(), a: 0, life: 1 });
    }
    // chatarra
    const hm = (this.scrapMat = hullMaterial({ scale: 0.22 })); this.scrap = [0, 1, 2, 3, 4, 5].map((s) => { const q = new THREE.InstancedMesh(scrapGeometry(s), hm, 56); q.instanceMatrix.setUsage(THREE.DynamicDrawUsage); q.frustumCulled = false; q.castShadow = false; q.receiveShadow = false; q.count = 56; const L = Array.from({ length: 56 }, () => ({ on: false, p: V(), v: V(), q: new THREE.Quaternion(), w: V(), s: 1, a: 0, life: 1, hot: 0 })); for (let i = 0; i < 56; i++) q.setMatrixAt(i, _m.makeScale(0, 0, 0)); this.scene.add(q); return { q, L, i: 0 }; });
    this.lights = []; this.shells = []; this.cabFlash = new THREE.Color(0, 0, 0); this.shake = 0;
  }
  light(p, c, R, life, v) { this.lights.push({ p: p.clone(), c, R, life, a: 0, v: v ? v.clone() : V() }); if (this.lights.length > 24) this.lights.shift(); }
  sparks(p, n, sp, o = {}) {
    const r = this.r, d = o.dir, sd = o.spread ?? 1;
    for (let i = 0; i < n; i++) { _v.set(r.gauss(), r.gauss(), r.gauss()).normalize().multiplyScalar(sd); if (d) _v.add(d); _v.normalize().multiplyScalar(sp * (0.15 + 1.2 * r() * r())); if (o.v) _v.add(o.v); const h = r(); this.d.put(p, _v, this.now + r() * 0.05, (o.life ?? 0.9) * (0.35 + r()), o.c ?? [3.6 + 7 * h, 1.3 + 3.4 * h, 0.22 + 1.3 * h], (o.w ?? 0.02) * 0.36 * (0.35 + r()), 0.1); }
  }
  chunks(p, n, sp, s, o = {}) {
    const r = this.r; for (let i = 0; i < n; i++) { const g = this.scrap[r.int(0, 5)], c = g.L[(g.i = (g.i + 1) % 56)]; c.on = true; c.a = 0; c.life = r.range(1.6, 3.6); c.p.copy(p); c.v.set(r.gauss(), r.gauss(), r.gauss() * 0.7).normalize().multiplyScalar(sp * r.range(0.3, 1.2)); if (o.dir) c.v.addScaledVector(o.dir, sp * 0.7); c.w.set(r.gauss(), r.gauss(), r.gauss()).multiplyScalar(3.2); c.q.set(r.gauss(), r.gauss(), r.gauss(), r.gauss()).normalize(); c.s = s * (0.25 + 1.3 * r() * r()); c.hot = r() < 0.6 ? 1 : 0; c.k = r.range(0.7, 1.4); }
  }
  explode(p, R, o = {}) {
    let f = this.fires.find((q) => !q.on) || this.fires.reduce((a, b) => (a.a / a.life > b.a / b.life ? a : b)); f.on = true; f.a = 0; f.life = o.life ?? 1.1 + R * 0.55; f.R = R; f.u.uPos.value.copy(p); f.u.uSeed.value = this.r() * 7; f.u.uHot.value = o.hot ?? 1; f.v.set(0, 0, 0); if (o.v) f.v.copy(o.v); f.dr = o.drift ?? 0.10; f.q.visible = true;
    this.light(p, [13 * R, 6.2 * R, 2.2 * R], 2.2 + R * 1.3, 0.55 + R * 0.12, o.v); this.sparks(p, (o.sparks ?? 60) * Math.min(2, 0.5 + R) | 0, 6 + R * 5.5, { life: 0.8 + R * 0.4, w: 0.012 + 0.010 * R, dir: o.dir, v: o.v }); this.chunks(p, (o.chunks ?? 7) * Math.min(2, 0.5 + R * 0.7) | 0, 3.2 + R * 2.4, 0.09 + 0.09 * R, o);
  }
  // cañonazo de a hasta b
  shoot(a, b, o = {}) {
    const sp = o.speed ?? 46, d = _w.subVectors(b, a), L = d.length(); const v = d.clone().multiplyScalar(sp / L); if (o.v) v.add(o.v); const life = L / sp, c = o.c ?? [10, 4.2, 1.2]; const i = this.d.put(a, v, this.now, life, c, o.w ?? 0.028, 0.4);
    this.shells.push({ i, t: this.now + life, b: b.clone(), hit: o.hit, target: o.target }); this.muzzle(a, d.normalize(), o.k ?? 1, c);
  }
  muzzle(p, d, k, c) { const f = this.fires.find((q) => !q.on); if (f && k > 0.5) { f.on = true; f.a = 0; f.life = 0.34; f.R = 0.34 * k; f.u.uPos.value.copy(p).addScaledVector(d, 0.2 * k); f.u.uSeed.value = this.r() * 7; f.u.uHot.value = 1.5; f.v.copy(d).multiplyScalar(2.2); f.dr = 0; f.q.visible = true; } this.light(p, [c[0] * 1.2 * k, c[1] * 1.2 * k, c[2] * 1.2 * k], 1.3, 0.16); this.sparks(p, 7 * k | 0, 12, { dir: d.clone().multiplyScalar(3), life: 0.3, w: 0.012, c: [c[0] * 1.5, c[1] * 1.5, c[2] * 1.5] }); }
  update(dt, eye) {
    this.now += dt; const now = this.now;
    for (let i = this.shells.length - 1; i >= 0; i--) { const s = this.shells[i]; if (now >= s.t) { this.shells.splice(i, 1); s.hit && s.hit(s.b, s); } }
    for (const f of this.fires) if (f.on) { f.a += dt; const k = f.a / f.life; if (k >= 1) { f.on = false; f.q.visible = false; continue; } f.v.z += this.drift * f.dr * dt; f.u.uPos.value.addScaledVector(f.v, dt); f.u.uAge.value = k; f.u.uR.value = f.R; if (this.sunDir) { f.u.uSun.value.copy(this.sunDir); f.u.uSunC.value.copy(this.sunCol); } }
    for (const g of this.scrap) { let any = false; g.L.forEach((c, i) => { if (!c.on) return; any = true; c.a += dt; if (c.a > c.life || c.p.z > 40) { c.on = false; g.q.setMatrixAt(i, _m.makeScale(0, 0, 0)); return; } c.v.z += this.drift * 0.42 * c.k * dt * Math.min(1, c.a * 2.2); c.p.addScaledVector(c.v, dt); const an = c.w.length() * dt; if (an > 1e-5) c.q.premultiply(_q.setFromAxisAngle(_v.copy(c.w).normalize(), an)); const s = c.s * Math.min(1, (c.life - c.a) * 3); g.q.setMatrixAt(i, _m.compose(c.p, c.q, _s.set(s, s, s)));
        if (c.hot && this.r() < dt * 34) { _v.copy(c.v).multiplyScalar(0.25); const h = 1 - c.a / c.life; this.d.put(c.p, _v, now, 0.55, [7 * h, 2.4 * h, 0.5 * h], c.s * 0.22, 0.1); } }); g.q.instanceMatrix.needsUpdate = any || g.was; g.was = any; }
    // luces: las seis mas fuertes iluminan cascos y rocas; la suma entra en la cabina
    this.cabFlash.setRGB(0, 0, 0); for (const l of this.lights) { l.a += dt; const k = Math.max(0, 1 - l.a / l.life); l.I = k * k * (l.a < 0.03 ? 1.6 : 1); l.p.addScaledVector(l.v, dt); if (eye) { const d2 = l.p.distanceToSquared(eye), at = l.I / (1 + d2 / 22); this.cabFlash.r += l.c[0] * at * 0.05; this.cabFlash.g += l.c[1] * at * 0.05; this.cabFlash.b += l.c[2] * at * 0.05; } }
    this.lights = this.lights.filter((l) => l.a < l.life); const top = this.lights.slice().sort((a, b) => b.I * b.c[0] * b.R - a.I * a.c[0] * a.R);
    for (let i = 0; i < 6; i++) { const l = top[i], P = shared.uFlashP.value[i], C = shared.uFlashC.value[i]; if (l) { P.set(l.p.x, l.p.y, l.p.z, l.R); C.set(l.c[0] * l.I, l.c[1] * l.I, l.c[2] * l.I); } else C.set(0, 0, 0); }
    this.d.m.material.uniforms.uDrift.value = this.drift * 0.55; this.d.flush(now, this.e.W, this.e.H);
  }
}
