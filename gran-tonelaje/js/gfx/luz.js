// Luz comun del exterior: sol con sombra de penumbra, cielo real como relleno, fogonazos y deformacion por gravedad.
import * as THREE from 'three';

const v4 = (n) => Array.from({ length: n }, () => new THREE.Vector4(0, 0, 0, 1)), v3 = (n) => Array.from({ length: n }, () => new THREE.Vector3());
export const LZ = {
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, tShadow: { value: null }, uShM: { value: new THREE.Matrix4() }, uShOn: { value: 0 }, uShT: { value: 1 / 4096 },
  uEnv: { value: null }, uEnvM: { value: new THREE.Matrix3() }, uEnvK: { value: 0.8 }, uAmb: { value: new THREE.Color(0.02, 0.022, 0.026) },
  tSSAO: { value: null }, uSSAO: { value: 0 }, uInv: { value: new THREE.Vector2(1, 1) },
  uBlue: { value: null }, uFrame: { value: 0 }, uNoise: { value: null }, uVol: { value: null },
  uLP: { value: v4(8) }, uLC: { value: v3(8) }, uTime: { value: 0 }, uWarp: { value: 0 }, uFlow: { value: 0 },
  uTide: { value: new THREE.Vector4(0, 0, -1, 0) }, uEyeW: { value: new THREE.Vector3() },
};

// marea: estira hacia el agujero y ondula. La misma en todo lo que se ve.
export const TIDE = /* glsl */ `
uniform vec4 uTide; uniform vec3 uEyeW;
vec3 tide(vec3 p, float t){ float k = uTide.w; if(k<0.0005) return p; vec3 q = p-uEyeW, d = uTide.xyz; float a = dot(q,d); vec3 r = q-d*a; float l = length(r);
  float s = a*0.9/(1.0+abs(a)*0.05); return p + k*(d*(s*0.55+0.35*sin(l*0.55-t*2.2)*min(l,8.0)*0.35) - r*0.20*(1.0/(1.0+abs(a)*0.06)) + cross(d,r)*0.16*sin(a*0.22+t*0.7)); }
`;

export const LUZ_GLSL = /* glsl */ `
#define PI 3.14159265
uniform vec3 uSunDir, uSunCol, uAmb; uniform sampler2D tShadow, tSSAO, uBlue, uNoise; uniform mat4 uShM; uniform float uShOn, uShT, uSSAO, uEnvK, uFrame, uTime, uWarp, uFlow; uniform samplerCube uEnv; uniform mat3 uEnvM; uniform vec2 uInv; uniform vec4 uLP[8]; uniform vec3 uLC[8];
const vec4 UPK = vec4(255.0/256.0, 255.0/65536.0, 255.0/16777216.0, 1.0/16777216.0);
float bn(int k){ return fract(texelFetch(uBlue, (ivec2(gl_FragCoord.xy)+ivec2(k*17,k*29))&63, 0).r + uFrame*0.61803399); }
float sombra(vec3 P, vec3 N){
  if(uShOn<0.5) return 1.0; float nl0 = clamp(dot(N,uSunDir),0.0,1.0); vec3 c = (uShM*vec4(P+N*(0.010+0.024*(1.0-nl0))+uSunDir*0.006,1.0)).xyz; vec2 e = min(c.xy,1.0-c.xy); if(min(e.x,e.y)<0.002||c.z>1.0) return 1.0;
  float a0 = bn(1)*6.2831853, s = 0.0; for(int i=0;i<9;i++){ float r = sqrt((float(i)+0.5)/9.0)*2.1*uShT, a = a0+float(i)*2.39996; s += step(c.z-0.00012-0.00030*(1.0-nl0), dot(textureLod(tShadow,c.xy+vec2(cos(a),sin(a))*r,0.0),UPK)); }
  return mix(1.0, s/9.0, smoothstep(0.002,0.04,min(e.x,e.y)));
}
vec3 brdf(vec3 N, vec3 V, vec3 L, vec3 alb, float ro, float mt, vec3 F0){
  float nl = max(dot(N,L),0.0); if(nl<=0.0) return vec3(0.0); float nv = max(dot(N,V),1e-3); vec3 H = normalize(L+V); float nh = max(dot(N,H),0.0), vh = max(dot(V,H),0.0);
  float a = max(ro*ro,0.003), a2 = a*a, d = nh*nh*(a2-1.0)+1.0, D = a2/(PI*d*d), k = (ro+1.0)*(ro+1.0)*0.125, G = 0.25/((nl*(1.0-k)+k)*(nv*(1.0-k)+k)); vec3 F = F0+(1.0-F0)*pow(1.0-vh,5.0);
  return (alb*(1.0-mt)*(1.0-F)/PI + min(D*G,60.0)*F)*nl; }
// P,N,V en mundo; bent = direccion media despejada; ao horneada
vec3 iluminar(vec3 P, vec3 N, vec3 V, vec3 alb, float ro, float mt, float ao, vec3 bent, float cav){
  vec3 F0 = mix(vec3(0.04),alb,mt); float ss = mix(1.0, texture(tSSAO, gl_FragCoord.xy*uInv).r, uSSAO); float A = ao*ss*cav;
  vec3 c = vec3(0.0); float nl = dot(N,uSunDir); if(nl>0.0) c += brdf(N,V,uSunDir,alb,ro,mt,F0)*uSunCol*sombra(P,N)*mix(1.0,min(1.0,ss*1.15),0.55)*mix(0.55,1.0,cav);
  vec3 bn2 = normalize(mix(N,bent,0.45)); vec3 E = min(textureLod(uEnv,uEnvM*bn2,4.6).rgb,vec3(14.0))*uEnvK+uAmb; c += E*alb*(1.0-mt)*A;
  float nv = max(dot(N,V),0.0); vec3 R = reflect(-V,N); vec4 r = ro*vec4(-1.0,-0.0275,-0.572,0.022)+vec4(1.0,0.0425,1.04,-0.04); float a4 = min(r.x*r.x,exp2(-9.28*nv))*r.x+r.y; vec2 ab = vec2(-1.04,1.04)*a4+r.zw;
  float so = clamp(pow(nv+A,exp2(-16.0*ro-1.0))-1.0+A,0.0,1.0); c += min(textureLod(uEnv,uEnvM*R,ro*5.0).rgb,vec3(24.0))*uEnvK*(F0*ab.x+ab.y)*so;
  for(int i=0;i<8;i++){ vec3 L = uLP[i].xyz-P; float d2 = dot(L,L), rr = uLP[i].w; if(d2>rr*rr*60.0) continue; float at = 1.0/(1.0+d2/(rr*rr)); at *= at; L /= sqrt(d2+1e-5); c += uLC[i]*at*(brdf(N,V,L,alb,max(ro,0.25),mt,F0)*3.0+alb*0.05)*A; }
  return c; }
`;
export const lightUniforms = () => LZ;
