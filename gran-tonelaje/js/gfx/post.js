// Revelado: resplandor en cadena, destello anamorfico, haces de luz, curva de cine, grano y suavizado final.
import * as THREE from 'three';
import { Pass } from './pass.js';

const RT = (w, h, o = {}) =>
  new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
    ...o,
  });

const DOWN = /* glsl */ `
in vec2 vUv; out vec4 o;
uniform sampler2D tSrc; uniform vec2 uTx; uniform float uFirst;
uniform sampler2D tSpace, tSky; uniform float uClamp;
vec3 S(vec2 u){
  vec4 a = texture(tSrc,u);
  if(uFirst>0.5){ vec4 b = texture(tSpace,u); vec3 e = max(b.rgb-uClamp,0.0) + max(texture(tSky,u).rgb-uClamp,0.0)*(1.0-smoothstep(0.5,1.0,b.a)); return a.rgb + e*(1.0-a.a); }
  return a.rgb;
}
float K(vec3 c){ return 1.0/(1.0+max(c.r,max(c.g,c.b))*0.10); }
void main(){
  vec2 t = uTx;
  vec3 a=S(vUv+t*vec2(-2,2)), b=S(vUv+t*vec2(0,2)), c=S(vUv+t*vec2(2,2));
  vec3 d=S(vUv+t*vec2(-2,0)), e=S(vUv), f=S(vUv+t*vec2(2,0));
  vec3 g=S(vUv+t*vec2(-2,-2)), h=S(vUv+t*vec2(0,-2)), i=S(vUv+t*vec2(2,-2));
  vec3 j=S(vUv+t*vec2(-1,1)), k=S(vUv+t*vec2(1,1)), l=S(vUv+t*vec2(-1,-1)), m=S(vUv+t*vec2(1,-1));
  if(uFirst>0.5){
    vec3 q0=(j+k+l+m)*0.25, q1=(a+b+d+e)*0.25, q2=(b+c+e+f)*0.25, q3=(d+e+g+h)*0.25, q4=(e+f+h+i)*0.25;
    float w0=K(q0)*0.5, w1=K(q1)*0.125, w2=K(q2)*0.125, w3=K(q3)*0.125, w4=K(q4)*0.125;
    o = vec4((q0*w0+q1*w1+q2*w2+q3*w3+q4*w4)/(w0+w1+w2+w3+w4),1.0);
  } else {
    o = vec4(e*0.125 + (a+c+g+i)*0.03125 + (b+d+f+h)*0.0625 + (j+k+l+m)*0.125, 1.0);
  }
}`;

const UP = /* glsl */ `
in vec2 vUv; out vec4 o;
uniform sampler2D tSrc, tBase; uniform vec2 uTx; uniform float uMix;
void main(){
  vec3 s = texture(tSrc,vUv).rgb*4.0;
  s += (texture(tSrc,vUv+uTx*vec2(1,0)).rgb+texture(tSrc,vUv-uTx*vec2(1,0)).rgb+texture(tSrc,vUv+uTx*vec2(0,1)).rgb+texture(tSrc,vUv-uTx*vec2(0,1)).rgb)*2.0;
  s += texture(tSrc,vUv+uTx).rgb+texture(tSrc,vUv-uTx).rgb+texture(tSrc,vUv+uTx*vec2(1,-1)).rgb+texture(tSrc,vUv+uTx*vec2(-1,1)).rgb;
  o = vec4(mix(texture(tBase,vUv).rgb, s/16.0, uMix),1.0);
}`;

const STREAK = /* glsl */ `
in vec2 vUv; out vec4 o;
uniform sampler2D tSrc; uniform float uDx, uThr;
void main(){
  vec3 s = vec3(0.0); float w = 0.0;
  for(int i=-3;i<=3;i++){ float k = exp(-float(i*i)*0.18); vec3 c = textureLod(tSrc, vUv+vec2(float(i)*uDx,0.0), 0.0).rgb; s += max(c-uThr,0.0)*k; w += k; }
  o = vec4(s/w,1.0);
}`;

const SHAFT = /* glsl */ `
in vec2 vUv; out vec4 o;
uniform sampler2D tMain, tSpace, tBlue; uniform vec2 uLight; uniform float uLen, uCap; uniform vec2 uAsp;
void main(){
  float j = texelFetch(tBlue, ivec2(gl_FragCoord.xy)&63,0).r;
  vec2 d = (uLight-vUv)*uLen/20.0;
  vec3 s = vec3(0.0); float w = 1.0;
  vec2 u = vUv + d*j;
  for(int i=0;i<20;i++){
    vec2 q = clamp(u,vec2(0.002),vec2(0.998));
    float a = 1.0-textureLod(tMain,q,0.0).a;
    s += min(textureLod(tSpace,q,0.0).rgb,vec3(uCap))*a*w;
    w *= 0.955; u += d;
  }
  o = vec4(s/20.0,1.0);
}`;

const FINAL = /* glsl */ `
in vec2 vUv; out vec4 o;
uniform sampler2D tMain, tSpace, tSky, tBloom, tStreak, tShaft;
uniform float uExpo, uBloom, uStreak, uShaft, uClamp, uVig, uCA, uFlash, uSat, uRed;
uniform vec3 uFlashCol; uniform vec2 uAsp;
vec3 aces(vec3 c){
  c = mat3(0.59719,0.07600,0.02840, 0.35458,0.90834,0.13383, 0.04823,0.01566,0.83777)*c;
  c = (c*(c+0.0245786)-0.000090537)/(c*(0.983729*c+0.4329510)+0.238081);
  c = mat3(1.60475,-0.10208,-0.00327, -0.53108,1.10813,-0.07276, -0.07367,-0.00605,1.07602)*c;
  return clamp(c,0.0,1.0);
}
vec3 fetch(vec2 u){ vec4 a = texture(tMain,u); return a.rgb; }
void main(){
  vec2 q = vUv-0.5; float r2 = dot(q*uAsp,q*uAsp);
  vec2 ca = q*r2*uCA;
  vec3 c = vec3(fetch(vUv+ca).r, fetch(vUv).g, fetch(vUv-ca).b);
  vec3 b = texture(tBloom,vUv).rgb;
  c = mix(c,b,uBloom) + b*uBloom*0.35;
  c += texture(tStreak,vUv).rgb*vec3(0.55,0.78,1.15)*uStreak;
  c += texture(tShaft,vUv).rgb*uShaft;
  c *= uExpo*(1.0-uVig*smoothstep(0.10,1.05,r2));
  c += uFlashCol*uFlash;
  c = mix(c, vec3(dot(c,vec3(0.6,0.3,0.1)))*vec3(1.0,0.10,0.06), uRed);
  // sombras apenas frias, luces apenas calidas
  float l = dot(c,vec3(0.2126,0.7152,0.0722));
  c = mix(vec3(l),c,uSat);
  c = aces(c*0.86);
  c = pow(c, vec3(1.02,1.0,0.985));
  c = mix(12.92*c, 1.055*pow(max(c,1e-5),vec3(1.0/2.4))-0.055, step(0.0031308,c));
  o = vec4(c, dot(c,vec3(0.299,0.587,0.114)));
}`;

const FXAA = /* glsl */ `
in vec2 vUv; out vec4 o;
uniform sampler2D tSrc, tBlue, tMain, tSpace; uniform vec2 uTx; uniform float uGrain, uSeed;
float solid(vec2 u){ return max(texture(tMain,u).a, smoothstep(0.5,1.0,texture(tSpace,u).a)); }
void main(){
  vec4 M = texture(tSrc,vUv);
  // las estrellas no se tocan: solo se suaviza donde hay algo solido cerca
  float cv = solid(vUv)+solid(vUv+uTx*vec2(1.5,0.0))+solid(vUv-uTx*vec2(1.5,0.0))+solid(vUv+uTx*vec2(0.0,1.5))+solid(vUv-uTx*vec2(0.0,1.5));
  float nw=texture(tSrc,vUv+uTx*vec2(-1,-1)).a, ne=texture(tSrc,vUv+uTx*vec2(1,-1)).a, sw=texture(tSrc,vUv+uTx*vec2(-1,1)).a, se=texture(tSrc,vUv+uTx*vec2(1,1)).a;
  float mn=min(M.a,min(min(nw,ne),min(sw,se))), mx=max(M.a,max(max(nw,ne),max(sw,se)));
  vec3 c = M.rgb;
  if(cv>0.02 && mx-mn>max(0.045,mx*0.12)){
    vec2 d = vec2(-((nw+ne)-(sw+se)), (nw+sw)-(ne+se));
    float rd = max((nw+ne+sw+se)*0.03125,0.0078125);
    float k = 1.0/(min(abs(d.x),abs(d.y))+rd);
    d = clamp(d*k,-8.0,8.0)*uTx;
    vec3 A = 0.5*(texture(tSrc,vUv+d*(1.0/3.0-0.5)).rgb+texture(tSrc,vUv+d*(2.0/3.0-0.5)).rgb);
    vec3 B = A*0.5+0.25*(texture(tSrc,vUv-d*0.5).rgb+texture(tSrc,vUv+d*0.5).rgb);
    float lb = dot(B,vec3(0.299,0.587,0.114));
    c = (lb<mn||lb>mx)?A:B;
  }
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec4 n = texelFetch(tBlue,(ip+ivec2(int(uSeed*61.0),int(uSeed*37.0)))&63,0);
  float l = dot(c,vec3(0.3333));
  c += (n.r+n.g-1.0)*uGrain*(1.0-0.65*l);
  c += (n.rgb-0.5)/255.0;
  o = vec4(c,1.0);
}`;

export class Post {
  constructor(renderer, tex) {
    this.r = renderer;
    this.clamp = 9;
    const n = () => ({ value: null });
    this.down = new Pass(DOWN, { tSrc: n(), tSpace: n(), tSky: n(), uTx: { value: new THREE.Vector2() }, uFirst: { value: 0 }, uClamp: { value: this.clamp } });
    this.up = new Pass(UP, { tSrc: n(), tBase: n(), uTx: { value: new THREE.Vector2() }, uMix: { value: 0.6 } });
    this.streak = new Pass(STREAK, { tSrc: n(), uDx: { value: 0 }, uThr: { value: 0 } });
    this.shaft = new Pass(SHAFT, { tMain: n(), tSpace: n(), tBlue: { value: tex.blue }, uLight: { value: new THREE.Vector2(0.5, 0.5) }, uLen: { value: 0.6 }, uCap: { value: 14 }, uAsp: { value: new THREE.Vector2(1, 1) } });
    this.final = new Pass(FINAL, {
      tMain: n(), tSpace: n(), tSky: n(), tBloom: n(), tStreak: n(), tShaft: n(),
      uExpo: { value: 1 }, uBloom: { value: 0.10 }, uStreak: { value: 0.10 }, uShaft: { value: 0 }, uClamp: { value: this.clamp },
      uVig: { value: 0.45 }, uCA: { value: 0.006 }, uFlash: { value: 0 }, uFlashCol: { value: new THREE.Color(1, 0.96, 0.9) },
      uSat: { value: 1.06 }, uRed: { value: 0 }, uAsp: { value: new THREE.Vector2(1, 1) },
    });
    this.fxaa = new Pass(FXAA, { tMain: n(), tSpace: n(), tSrc: n(), tBlue: { value: tex.blue }, uTx: { value: new THREE.Vector2() }, uGrain: { value: 0.030 }, uSeed: { value: 0 } });
    this.levels = 7;
  }
  resize(w, h) {
    this.dispose();
    this.w = w; this.h = h;
    this.mips = []; this.ups = [];
    let a = w, b = h;
    for (let i = 0; i < this.levels; i++) {
      a = Math.max(2, a >> 1); b = Math.max(2, b >> 1);
      this.mips.push(RT(a, b)); this.ups.push(RT(a, b));
    }
    this.sa = [RT(w >> 2, h >> 2), RT(w >> 2, h >> 2)];
    this.sh = [RT(w >> 1, h >> 1), RT(w >> 1, h >> 1)];
    this.ldr = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    this.final.u.uAsp.value.set(Math.min(1.6, w / h), 1).multiplyScalar(1.0);
  }
  dispose() {
    for (const t of [...(this.mips || []), ...(this.ups || []), ...(this.sa || []), ...(this.sh || []), this.ldr]) t && t.dispose();
  }
  render(main, space, sky, out, p) {
    const r = this.r;
    // cadena de reduccion
    let src = main.texture, sw = this.w, sh = this.h;
    this.mips.forEach((m, i) => {
      const u = this.down.u;
      u.tSrc.value = src; u.tSpace.value = space.texture; u.tSky.value = sky.texture; u.uFirst.value = i === 0 ? 1 : 0;
      u.uTx.value.set(1 / sw, 1 / sh);
      this.down.render(r, m);
      src = m.texture; sw = m.width; sh = m.height;
    });
    // subida
    let prev = this.mips[this.levels - 1];
    for (let i = this.levels - 2; i >= 0; i--) {
      const u = this.up.u;
      u.tSrc.value = prev.texture; u.tBase.value = this.mips[i].texture;
      u.uTx.value.set(1 / prev.width, 1 / prev.height);
      u.uMix.value = p.bloomSpread ?? 0.62;
      this.up.render(r, this.ups[i]);
      prev = this.ups[i];
    }
    // destello horizontal
    const s = this.streak.u;
    s.tSrc.value = this.mips[1].texture; s.uThr.value = p.streakThr ?? 3.5; s.uDx.value = 1.5 / this.sa[0].width;
    this.streak.render(r, this.sa[0]);
    let ping = 0;
    for (const k of [5, 17, 52]) {
      s.tSrc.value = this.sa[ping].texture; s.uThr.value = 0; s.uDx.value = k / this.sa[0].width;
      this.streak.render(r, this.sa[1 - ping]);
      ping = 1 - ping;
    }
    // haces de luz desde las ventanas
    if (p.shaft > 0 && !p.airTex) {
      const h = this.shaft.u;
      h.tMain.value = main.texture; h.tSpace.value = space.texture; h.uLight.value.copy(p.lightUv); h.uLen.value = p.shaftLen ?? 0.7;
      this.shaft.render(r, this.sh[0]);
    }
    const f = this.final.u;
    f.tMain.value = main.texture; f.tSpace.value = space.texture; f.tBloom.value = this.ups[0].texture;
    f.tStreak.value = this.sa[ping].texture; f.tShaft.value = p.airTex || this.sh[0].texture;
    f.uShaft.value = p.shaft || 0; f.uExpo.value = p.expo; f.uBloom.value = p.bloom; f.uStreak.value = p.streak;
    f.uFlash.value = p.flash || 0; f.uCA.value = p.ca ?? 0.006; f.uRed.value = p.red || 0;
    if (p.flashCol) f.uFlashCol.value.copy(p.flashCol);
    this.final.render(r, this.ldr);
    const x = this.fxaa.u;
    x.tSrc.value = this.ldr.texture; x.tMain.value = main.texture; x.tSpace.value = space.texture; x.uTx.value.set(1 / this.w, 1 / this.h); x.uSeed.value = p.seed ?? 0;
    this.fxaa.render(r, out);
  }
}
export { RT };
