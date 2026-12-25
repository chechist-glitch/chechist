// Luz de la cabina: ventanas como fuentes, rebote horneado en un volumen 3D, sombras de penumbra real y haces en el aire.
import * as THREE from 'three';
import { SILL, FLARE, yHead } from './model.js';
import { Pass } from '../gfx/pass.js';
import { shared } from '../world/hullmat.js';

// Caras acristaladas: normal hacia fuera, distancia, antepecho; centro y semilargo
export const FACETS = [0, 1, 2, 3, 4].map((i) => {
  const [x0, z0] = SILL[i], [x1, z1] = SILL[i + 1], l = Math.hypot(x1 - x0, z1 - z0);
  let nx = -(z1 - z0) / l, nz = (x1 - x0) / l;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  if (nx * cx + nz * cz < 0) { nx = -nx; nz = -nz; }
  return { nx, nz, d: nx * cx + nz * cz, ys: i === 0 || i === 4 ? -0.385 : -0.305, cx, cz, h: l / 2, tx: (x1 - x0) / l, tz: (z1 - z0) / l };
});
export const GRID = { min: [-1.35, -0.87, -1.27], max: [1.35, 0.53, 1.13], n: [54, 28, 48] };

export const WIN_GLSL = /* glsl */ `
uniform vec4 uWinA[5]; uniform vec4 uWinB[5];
// 1 si el rayo sale por un cristal (con borde blando segun la rugosidad)
float winHit(vec3 p, vec3 r, float soft){
  float tb = 1e9; int kb = -1;
  for(int i=0;i<5;i++){ float q = dot(r.xz,uWinA[i].xy); if(q>1e-4){ float t = (uWinA[i].z-dot(p.xz,uWinA[i].xy))/q; if(t>0.0 && t<tb){ tb = t; kb = i; } } }
  if(kb<0) return 0.0;
  vec3 h = p+r*tb; vec4 A = uWinA[kb], B = uWinB[kb];
  float s = 0.004+soft*tb*0.55;
  vec2 tg = vec2(-A.y,A.x); float a = abs(dot(h.xz-B.xy,tg)), L = B.z*(1.0+0.05*(h.y-A.w))-0.05;
  return smoothstep(A.w-s,A.w+s,h.y)*(1.0-smoothstep(${yHead.toFixed(3)}-s,${yHead.toFixed(3)}+s,h.y))*(1.0-smoothstep(L-s,L+s,a));
}
`;
export const winUniforms = () => ({
  uWinA: { value: FACETS.map((f) => new THREE.Vector4(f.nx, f.nz, f.d, f.ys)) },
  uWinB: { value: FACETS.map((f) => new THREE.Vector4(f.cx, f.cz, f.h, 0)) },
});

// Media del cielo que entra por cada ventana -> textura de 8x1
const PORTAL = /* glsl */ `
in vec2 vUv; out vec4 o; uniform samplerCube uEnv;
const vec3 D[6] = vec3[6](vec3(-0.42,0.02,-1.0),vec3(0.42,0.02,-1.0),vec3(-0.85,0.02,-0.62),vec3(0.85,0.02,-0.62),vec3(-1.0,0.02,0.15),vec3(1.0,0.02,0.15));
void main(){
  int k = int(gl_FragCoord.x); if(k>5){ o = vec4(0.0); return; }
  vec3 d = normalize(D[k]), u = normalize(cross(vec3(0,1,0),d)), v = cross(d,u); vec3 s = vec3(0.0); float w = 0.0;
  for(int i=0;i<40;i++){ float r = sqrt((float(i)+0.5)/40.0)*0.85, a = float(i)*2.39996; vec3 q = normalize(d+u*cos(a)*r+v*sin(a)*r*0.8); float g = exp(-r*r*0.9); s += min(textureLod(uEnv,q,1.0).rgb,vec3(60.0))*g; w += g; }
  o = vec4(s/w,1.0);
}`;

// Marcha por el aire de la cabina contra el mapa de sombras de la luz principal
const AIR = /* glsl */ `
in vec2 vUv; in vec2 vNdc; out vec4 o;
uniform sampler2D tDepth, tShadow, tBlue; uniform mat4 uShadow; uniform mat3 uCam; uniform vec2 uTan; uniform float uNear, uFar, uSeed; uniform vec3 uL, uCol, uPos; uniform sampler3D uVol; uniform float uTime;
const float U = 255.0/256.0; const vec4 UP = vec4(1.0/(256.0*256.0*256.0),1.0/(256.0*256.0),1.0/256.0,1.0)*U;
void main(){
  float z = texture(tDepth,vUv).r; float vz = uNear*uFar/(uFar-z*(uFar-uNear));
  vec3 rv = vec3(vNdc*uTan,-1.0); vec3 rd = uCam*rv; // por unidad de profundidad
  float len = length(rv); float mx = min(vz, 1.62/len);
  float j = fract(texelFetch(tBlue, ivec2(gl_FragCoord.xy)&63,0).r+uSeed);
  float s = 0.0; const int N = 40; float dz = (mx-0.10)/float(N);
  for(int i=0;i<N;i++){
    vec3 p = uPos+rd*(0.10+dz*(float(i)+j)); vec4 c = uShadow*vec4(p,1.0); c.xyz /= c.w;
    float lit = 1.0;
    if(all(greaterThan(c.xy,vec2(0.0)))&&all(lessThan(c.xy,vec2(1.0)))) lit = step(c.z-0.002, dot(textureLod(tShadow,c.xy,0.0),UP));
    float m = textureLod(uVol, p*0.9+vec3(uTime*0.01,uTime*0.006,0.0), 0.0).g; 
    s += lit*(0.70+0.6*m);
  }
  float c = dot(normalize(rd),uL); float g = 0.60; float ph = (1.0-g*g)/pow(1.0+g*g-2.0*g*c,1.5)*0.011+0.006;
  o = vec4(uCol*s*dz*len*ph,1.0);
}`;
const BLUR = /* glsl */ `
in vec2 vUv; out vec4 o; uniform sampler2D tSrc, tDepth; uniform vec2 uD;
void main(){ float z0 = texture(tDepth,vUv).r; vec3 s = vec3(0.0); float w = 0.0;
  for(int i=-4;i<=4;i++){ vec2 u = vUv+uD*float(i); float z = textureLod(tDepth,u,0.0).r; float k = exp(-float(i*i)*0.10)*exp(-abs(z-z0)*900.0); s += textureLod(tSrc,u,0.0).rgb*k; w += k; }
  o = vec4(s/max(w,1e-4),1.0); }`;

export class CabinLight {
  constructor(engine) {
    this.e = engine;
    this.env = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    this.port = new THREE.WebGLRenderTarget(8, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    this.portal = new Pass(PORTAL, { uEnv: { value: this.env.texture } });
    const n = () => ({ value: null });
    this.air = new Pass(AIR, { tDepth: n(), tShadow: n(), tBlue: { value: engine.tex.blue }, uShadow: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Matrix3() }, uTan: { value: new THREE.Vector2() }, uNear: { value: 0.03 }, uFar: { value: 30 }, uSeed: { value: 0 }, uPos: { value: new THREE.Vector3() }, uL: { value: new THREE.Vector3(0, 0, -1) }, uCol: { value: new THREE.Color(1, 1, 1) }, uVol: { value: engine.tex.vol }, uTime: { value: 0 } });
    this.blur = new Pass(BLUR, { tSrc: n(), tDepth: n(), uD: { value: new THREE.Vector2() } });
    const F = [[[0, 0, -1], [0, -1, 0], [-1, 0, 0]], [[0, 0, 1], [0, -1, 0], [1, 0, 0]], [[1, 0, 0], [0, 0, 1], [0, -1, 0]], [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[1, 0, 0], [0, -1, 0], [0, 0, -1]], [[-1, 0, 0], [0, -1, 0], [0, 0, 1]]];
    this.faces = F.map(([a, b, c]) => new THREE.Matrix3().set(a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]));
    this.m3 = new THREE.Matrix3(); this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion();
  }
  // cielo visto en el marco de la nave
  updateEnv(shipQ) {
    const e = this.e, r = e.renderer, u = e.sky[e.zone].uniforms;
    this.q.copy(e.skyQ).invert().multiply(shipQ); this.m4.makeRotationFromQuaternion(this.q); this.m3.setFromMatrix4(this.m4);
    u.uTan.value.set(1, 1); u.uPix.value = 2 / 64; u.uCam.value.copy(e.skyCam); u.uTime.value = e.time; u.uEnv.value = 1;
    if (e.zone === 'tunnel') { u.uFlow.value = e.travel * 0.05; u.uWarp.value = e.warpAmt; }
    for (let f = 0; f < 6; f++) { u.uRot.value.multiplyMatrices(this.m3, this.faces[f]); r.setRenderTarget(this.env, f); r.render(e.skyPass[e.zone], e.ortho); }
    u.uEnv.value = 0;
    shared.uEnvC.value = this.env.texture; shared.uEnvK.value = this.envK ?? 0.8; shared.uEnvM.value.setFromMatrix4(this.m4.makeRotationFromQuaternion(this.q.copy(shipQ).invert()));
    this.portal.render(r, this.port);
  }
}
