// Pasadas de pantalla: oclusion ambiental, niebla volumetrica con sombra, mezcla de velocidades, antialias temporal, motion blur y desenfoque de campo.
import * as THREE from 'three';
import { Pass } from './pass.js';
import { LZ } from './luz.js';
import { ROAD } from '../world/road.js';

const n = () => ({ value: null }), v2 = () => ({ value: new THREE.Vector2() });

// GTAO sencillo: dos rebanadas giradas con ruido azul, medio tamaño
const AO = /* glsl */ `in vec2 vUv, vNdc; out vec4 o; uniform sampler2D tP, tN, uBlue; uniform vec2 uTan, uPx; uniform mat3 uV; uniform float uR, uFrame, uK, uMax;
vec3 pos(vec2 u){ float z = textureLod(tP,u,0.0).z; return vec3((u*2.0-1.0)*uTan*z,-z); }
void main(){ vec4 p0 = textureLod(tP,vUv,0.0); if(p0.w<0.5){ o = vec4(1.0); return; } vec3 P = vec3(vNdc*uTan*p0.z,-p0.z), N = normalize(uV*textureLod(tN,vUv,0.0).xyz), V = normalize(-P); vec4 b = texelFetch(uBlue,ivec2(gl_FragCoord.xy)&63,0); float j0 = fract(b.r+uFrame*0.618), j1 = fract(b.g+uFrame*0.755); float rp = clamp(uR/(p0.z*uTan.y)*0.5,uPx.y*2.0,uMax); float occ = 0.0;
  const int S = 3, K = 5; for(int s=0;s<S;s++){ float a = (float(s)+j0)/float(S)*3.14159265; vec2 d = vec2(cos(a),sin(a))*vec2(uPx.x/uPx.y,1.0); for(int g=-1;g<=1;g+=2){ float h = 0.0; for(int k=0;k<K;k++){ float t = (float(k)+j1)/float(K); t = t*t*0.96+0.04; vec2 u = vUv+d*float(g)*t*rp; vec3 D = pos(u)-P; float l2 = dot(D,D); float c = dot(D,N)/sqrt(l2+1e-6); float f = clamp(1.0-l2/(uR*uR),0.0,1.0); h = max(h,(c-0.06)*f); } occ += h; } }
  float r = clamp(1.0-uK*occ/float(S*2),0.0,1.0); o = vec4(r,p0.z,0.0,1.0); }`;
const AOBLUR = /* glsl */ `in vec2 vUv; out vec4 o; uniform sampler2D tS; uniform vec2 uD; void main(){ vec4 c = textureLod(tS,vUv,0.0); float s = c.x, w = 1.0; for(int i=-3;i<=3;i++){ if(i==0) continue; vec4 q = textureLod(tS,vUv+uD*float(i),0.0); float k = exp(-float(i*i)*0.14)*exp(-abs(q.y-c.y)/(0.02*c.y+0.004)); s += q.x*k; w += k; } o = vec4(s/w,c.y,0.0,1.0); }`;

// Niebla del exterior: polvo o gas que se ilumina con el sol, con las sombras de las naves, y con cada explosion
const VOL = /* glsl */ `in vec2 vUv, vNdc; out vec4 o; uniform sampler2D tP, tShadow, uBlue; uniform sampler3D uVol; uniform mat4 uShM; uniform mat3 uCam; uniform vec2 uTan; uniform vec3 uEye, uSunDir, uSunCol, uGas, uOff; uniform float uDen, uFrame, uG, uFar, uClump, uShOn; uniform vec4 uLP[8]; uniform vec3 uLC[8]; uniform vec3 uFill; uniform vec4 uBeam; uniform vec3 uBeamD; uniform vec4 uRio; uniform vec3 uRioC; ${ROAD}
const vec4 UPK = vec4(255.0/256.0,255.0/65536.0,255.0/16777216.0,1.0/16777216.0);
void main(){ if(uDen<=0.0&&uRio.x<=0.0){ o = vec4(0.0,0.0,0.0,1.0); return; } vec4 p0 = textureLod(tP,vUv,0.0); vec3 rv = vec3(vNdc*uTan,-1.0), d = uCam*rv; float L = length(rv); d /= L; float mx = min(p0.w>0.5?p0.z*L:1e5,uFar); float j = fract(texelFetch(uBlue,ivec2(gl_FragCoord.xy)&63,0).b+uFrame*0.618); const int N = 30; float T = 1.0; vec3 S = vec3(0.0); float c = dot(d,uSunDir), g = uG, ph = (1.0-g*g)/pow(1.0+g*g-2.0*g*c,1.5)*0.0796+0.012; float t0 = 0.25;
  for(int i=0;i<N;i++){ float a = (float(i)+j)/float(N), b0 = float(i)/float(N), b1 = float(i+1)/float(N); float t = t0+(mx-t0)*a*a, dt = (mx-t0)*(b1*b1-b0*b0); vec3 P = uEye+d*t; vec3 q = P+uOff; float n1 = textureLod(uVol,q*0.013,0.0).g, n2 = textureLod(uVol,q*0.049+0.3,0.0).g; float den = uDen*mix(1.0,pow(clamp(n1*1.25+n2*0.75-0.55,0.0,1.0),1.6)*3.6,uClump); float sh = 1.0; if(uShOn>0.5){ vec3 s = (uShM*vec4(P,1.0)).xyz; if(all(greaterThan(s.xy,vec2(0.004)))&&all(lessThan(s.xy,vec2(0.996)))) sh = step(s.z-0.0006,dot(textureLod(tShadow,s.xy,0.0),UPK)); }
    vec3 I = uSunCol*ph*sh+uFill; for(int k=0;k<8;k++){ vec3 l = uLP[k].xyz-P; float r = uLP[k].w; I += uLC[k]*0.030*r/(r*0.25+dot(l,l)); }
    if(uBeam.w>0.0){ vec3 l = P-uBeam.xyz; float h = dot(l,uBeamD); if(h>0.0){ float rr = length(l-uBeamD*h)/(0.35+h*0.105); I += vec3(1.0,0.95,0.86)*uBeam.w*exp(-rr*rr*2.2)/(1.0+h*0.030)*0.16; } }
    if(uRio.x>0.0){ float s = uRio.y-P.z; vec2 r2 = P.xy-road(s); float an = atan(r2.y,r2.x)*0.95493, rr = length(r2*vec2(1.0,1.18)); float v1 = textureLod(uVol,vec3(s*0.0042,an*0.50,rr*0.055),0.0).g, v2 = textureLod(uVol,vec3(s*0.0115+0.3,an*1.5,rr*0.14),0.0).r; float x = (rr-uRio.z)/(1.5+1.6*v1); float g = exp(-x*x)*pow(clamp(v1*1.5+v2*0.5-0.72,0.0,1.0),2.2); S += T*uRioC*g*uRio.x*dt*smoothstep(0.3,4.0,t)*(1.0-smoothstep(uFar*0.6,uFar,t)); }
    float e = exp(-den*dt); S += T*(1.0-e)*I*uGas; T *= e; }
  o = vec4(S,T); }`;
const VBLUR = /* glsl */ `in vec2 vUv; out vec4 o; uniform sampler2D tS, tP; uniform vec2 uD; void main(){ float z0 = textureLod(tP,vUv,0.0).z+textureLod(tP,vUv,0.0).w*0.0; vec4 s = textureLod(tS,vUv,0.0); float w = 1.0; for(int i=-3;i<=3;i++){ if(i==0) continue; vec2 u = vUv+uD*float(i); float z = textureLod(tP,u,0.0).z; float k = exp(-float(i*i)*0.13)*exp(-abs(z-z0)/(0.10*z0+0.3)); s += textureLod(tS,u,0.0)*k; w += k; } o = s/w; }`;

export const WARP = /* glsl */ `uniform vec4 uLens; uniform vec4 uLens2; uniform vec2 uAsp; 
// lente gravitatoria sobre lo que se ve por la ventana: tira hacia el agujero y retuerce
vec2 lente(vec2 u){ if(uLens.z<=0.0005) return u; vec2 q = (u-uLens.xy)*uAsp; float r = length(q)+1e-4; float k = uLens.z; float pull = k*0.085/(r+0.22); float tw = k*0.34*exp(-r*1.6); float c = cos(tw), s = sin(tw); q = mat2(c,-s,s,c)*q; q *= 1.0+pull/(r+0.12)*0.55; q += normalize(q)*k*0.010*sin(r*24.0-uLens.w*3.0)*exp(-r*1.3); return uLens.xy+q/uAsp; }
`;
// velocidad final por pixel: cabina, naves o cielo. z en metros, w = 1 cabina, 0.5 exterior, 0 cielo
const VEL = /* glsl */ `in vec2 vUv, vNdc; out vec4 o; uniform sampler2D tC, tP; uniform mat3 uSkyR; uniform vec2 uTan; ${WARP}
void main(){ vec4 c = textureLod(tC,vUv,0.0); if(c.w>0.5){ o = vec4(c.xy,c.z,1.0); return; } vec2 u = lente(vUv); vec4 s = textureLod(tP,u,0.0); if(s.w>0.5){ o = vec4(s.xy,min(s.z*100.0,60000.0),0.5); return; } vec3 d = uSkyR*vec3((u*2.0-1.0)*uTan,-1.0); vec2 p = d.xy/max(-d.z,1e-3)/uTan; o = vec4(clamp(((u*2.0-1.0)-p)*0.5,-1.0,1.0),60000.0,0.0); }`;

// Antialias temporal con reescalado: acumula fotogramas movidos una fraccion de pixel
const TAA = /* glsl */ `in vec2 vUv; out vec4 o; uniform sampler2D tCur, tVel, tHis, tFx; uniform vec2 uIn, uOut, uJit; uniform float uA, uReset;
vec3 T(vec3 c){ return c/(1.0+max(c.r,max(c.g,c.b))); } vec3 iT(vec3 c){ return c/max(1.0-max(c.r,max(c.g,c.b)),1e-3); }
vec3 Y(vec3 c){ return vec3(dot(c,vec3(0.25,0.5,0.25)),dot(c,vec3(0.5,0.0,-0.5)),dot(c,vec3(-0.25,0.5,-0.25))); } vec3 iY(vec3 c){ return vec3(c.x+c.y-c.z,c.x+c.z,c.x-c.y-c.z); }
vec3 his(vec2 u){ vec2 p = u*uOut-0.5, f = fract(p); p = floor(p)+0.5; vec2 w0 = f*(-0.5+f*(1.0-0.5*f)), w1 = 1.0+f*f*(-2.5+1.5*f), w2 = f*(0.5+f*(2.0-1.5*f)), w3 = f*f*(-0.5+0.5*f), w12 = w1+w2; vec2 a = (p-1.0)/uOut, b = (p+w2/w12)/uOut, c = (p+2.0)/uOut; vec3 s = textureLod(tHis,vec2(b.x,a.y),0.0).rgb*w12.x*w0.y + textureLod(tHis,vec2(a.x,b.y),0.0).rgb*w0.x*w12.y + textureLod(tHis,b,0.0).rgb*w12.x*w12.y + textureLod(tHis,vec2(c.x,b.y),0.0).rgb*w3.x*w12.y + textureLod(tHis,vec2(b.x,c.y),0.0).rgb*w12.x*w3.y; float w = w12.x*w0.y+w0.x*w12.y+w12.x*w12.y+w3.x*w12.y+w12.x*w3.y; return max(s/w,0.0); }
void main(){ vec2 ip = vUv*uIn; ivec2 c0 = ivec2(floor(ip)), mxp = ivec2(uIn)-1; vec3 m1 = vec3(0.0), m2 = vec3(0.0), acc = vec3(0.0), mn = vec3(1e9), mx = vec3(-1e9); float wa = 0.0, best = 0.0, zmin = 1e9; vec2 vel = vec2(0.0); float al = 0.0;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ ivec2 q = clamp(c0+ivec2(x,y),ivec2(0),mxp); vec4 s = texelFetch(tCur,q,0); vec3 c = Y(T(min(s.rgb,vec3(2000.0)))); vec2 d = vec2(q)+0.5-uJit-ip; float w = exp(-2.29*dot(d,d)); acc += c*w; wa += w; al += s.a*w; best = max(best,w); m1 += c; m2 += c*c; mn = min(mn,c); mx = max(mx,c); vec4 v = texelFetch(tVel,q,0); if(v.z<zmin){ zmin = v.z; vel = v.xy; } }
  vec3 cur = acc/wa; al /= wa; m1 /= 9.0; m2 /= 9.0; vec3 sg = sqrt(max(m2-m1*m1,0.0)); vec2 u = vUv-vel; float in0 = step(0.0,u.x)*step(u.x,1.0)*step(0.0,u.y)*step(u.y,1.0); vec3 h = Y(T(his(u))); vec3 lo = max(mn,m1-1.25*sg), hi = min(mx,m1+1.25*sg); vec3 ce = 0.5*(lo+hi), ex = 0.5*(hi-lo)+1e-4, dv = h-ce, an = abs(dv/ex); float ma = max(an.x,max(an.y,an.z)); if(ma>1.0) h = ce+dv/ma;
  vec4 fx = textureLod(tFx,vUv,0.0); float re = clamp(max(fx.r,max(fx.g,fx.b))*3.0,0.0,1.0)*(1.0-al); float sp = length(vel*uOut); float a = uA*mix(0.55,1.0,clamp(best,0.0,1.0)); a = mix(a,0.22,clamp(sp*0.02,0.0,1.0)); a = max(a,re*0.92); a = mix(1.0,a,in0*(1.0-uReset)); vec3 r = mix(h,cur,a); o = vec4(iT(clamp(iY(r),0.0,0.9995)),al); }`;

// Motion blur por objeto: velocidad dominante de cada baldosa y muestreo con respeto de la profundidad
const TILE = /* glsl */ `in vec2 vUv; out vec4 o; uniform sampler2D tV; uniform vec2 uPx; uniform float uFirst; void main(){ vec2 b = vec2(0.0); float m = -1.0; for(int y=0;y<4;y++) for(int x=0;x<4;x++){ vec2 v = textureLod(tV,vUv+(vec2(x,y)-1.5)*uPx,0.0).xy; float l = dot(v,v); if(l>m){ m = l; b = v; } } o = vec4(b,0.0,1.0); }`;
const NEIGH = /* glsl */ `in vec2 vUv; out vec4 o; uniform sampler2D tV; uniform vec2 uPx; void main(){ vec2 b = vec2(0.0); float m = -1.0; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 v = textureLod(tV,vUv+vec2(x,y)*uPx,0.0).xy; float l = dot(v,v); if(l>m){ m = l; b = v; } } o = vec4(b,0.0,1.0); }`;
const MB = /* glsl */ `in vec2 vUv; out vec4 o; uniform sampler2D tS, tV, tT, uBlue; uniform vec2 uRes; uniform float uK, uFrame, uMaxPx;
void main(){ vec4 c0 = textureLod(tS,vUv,0.0); vec4 b = texelFetch(uBlue,ivec2(gl_FragCoord.xy)&63,0); vec2 vm = textureLod(tT,vUv+(b.rg-0.5)*14.0/uRes,0.0).xy*uK; float L = length(vm*uRes); if(L<0.75){ o = c0; return; } if(L>uMaxPx) vm *= uMaxPx/L; vec4 v0 = textureLod(tV,vUv,0.0); float l0 = length(v0.xy*uK*uRes); float j = fract(b.b+uFrame*0.618)-0.5; vec3 s = c0.rgb; float w = 1.0; const int N = 14;
  for(int i=0;i<N;i++){ float t = (float(i)+0.5+j)/float(N)-0.5; vec2 u = vUv+vm*t; vec4 v = textureLod(tV,u,0.0); float dist = abs(t)*min(L,uMaxPx); float l = length(v.xy*uK*uRes); float fg = clamp((v0.z-v.z)/(0.08*min(v0.z,v.z)+0.02)+0.5,0.0,1.0), bg = 1.0-fg; float k = fg*clamp(l*0.5-dist+1.0,0.0,1.0)+bg*clamp(l0*0.5-dist+1.0,0.0,1.0); vec3 c = textureLod(tS,u,0.0).rgb; k *= 1.0/(1.0+max(c.r,max(c.g,c.b))*0.02); s += c*k; w += k; }
  o = vec4(s/w,c0.a); }`;
// Desenfoque de campo: enfoca lejos, lo de la cabina se ablanda un poco
const DOF = /* glsl */ `in vec2 vUv; out vec4 o; uniform sampler2D tS, tV, uBlue; uniform vec2 uRes; uniform float uAp, uFoc, uFrame, uMax; float coc(float z){ return min(uMax,uAp*abs(1.0/max(z,0.05)-1.0/uFoc)); }
void main(){ vec4 c0 = textureLod(tS,vUv,0.0); float z0 = textureLod(tV,vUv,0.0).z, r0 = coc(z0); float a0 = texelFetch(uBlue,ivec2(gl_FragCoord.xy)&63,0).r*6.2831853; vec3 s = c0.rgb; float w = 1.0; const int N = 30; for(int i=0;i<N;i++){ float q = sqrt((float(i)+0.5)/float(N))*uMax, a = a0+float(i)*2.39996; vec2 u = vUv+vec2(cos(a),sin(a))*q/uRes; float z = textureLod(tV,u,0.0).z, r = coc(z); if(z>z0+0.02) r = min(r,r0*1.5); float k = smoothstep(q-0.8,q+0.8,r); vec3 c = textureLod(tS,u,0.0).rgb; s += c*k; w += k; } o = vec4(s/w,c0.a); }`;

export class Deferred {
  constructor(blue, vol) {
    this.ao = new Pass(AO, { tP: n(), tN: n(), uBlue: { value: blue }, uTan: v2(), uPx: v2(), uV: { value: new THREE.Matrix3() }, uR: { value: 0.55 }, uFrame: LZ.uFrame, uK: { value: 1.5 }, uMax: { value: 0.12 } }); this.aob = new Pass(AOBLUR, { tS: n(), uD: v2() });
    this.vol = new Pass(VOL, { ...LZ, tP: n(), uBlue: { value: blue }, uVol: { value: vol }, uCam: { value: new THREE.Matrix3() }, uTan: v2(), uEye: { value: new THREE.Vector3() }, uGas: { value: new THREE.Color(1, 1, 1) }, uOff: { value: new THREE.Vector3() }, uDen: { value: 0 }, uG: { value: 0.55 }, uFar: { value: 80 }, uClump: { value: 1 }, uFill: { value: new THREE.Color(0, 0, 0) }, uRio: { value: new THREE.Vector4(0, 0, 5.8, 0) }, uRioC: { value: new THREE.Color(1, 0.5, 0.15) }, uBeam: { value: new THREE.Vector4() }, uBeamD: { value: new THREE.Vector3(0, 0, -1) } }); this.volb = new Pass(VBLUR, { tS: n(), tP: n(), uD: v2() });
    this.lens = { uLens: { value: new THREE.Vector4(0.5, 0.5, 0, 0) }, uLens2: { value: new THREE.Vector4() }, uAsp: v2() }; this.vel = new Pass(VEL, { tC: n(), tP: n(), uSkyR: { value: new THREE.Matrix3() }, uTan: v2(), ...this.lens });
    this.taa = new Pass(TAA, { tCur: n(), tVel: n(), tHis: n(), tFx: n(), uIn: v2(), uOut: v2(), uJit: v2(), uA: { value: 0.075 }, uReset: { value: 1 } }); this.tile = new Pass(TILE, { tV: n(), uPx: v2(), uFirst: { value: 1 } }); this.neigh = new Pass(NEIGH, { tV: n(), uPx: v2() }); this.mb = new Pass(MB, { tS: n(), tV: n(), tT: n(), uBlue: { value: blue }, uRes: v2(), uK: { value: 0.5 }, uFrame: LZ.uFrame, uMaxPx: { value: 42 } }); this.dof = new Pass(DOF, { tS: n(), tV: n(), uBlue: { value: blue }, uRes: v2(), uAp: { value: 2 }, uFoc: { value: 1e4 }, uFrame: LZ.uFrame, uMax: { value: 7 } });
  }
}
