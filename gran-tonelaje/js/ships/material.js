// Material de las naves: chapa a tres escalas, contenedores, tanques, radiadores, mugre segun lo hundido que este cada rincon y quemaduras.
import * as THREE from 'three';
import { LZ, TIDE, LUZ_GLSL } from '../gfx/luz.js';

export const TX = { uPA: { value: null }, uPB: { value: null }, uMA: { value: null }, uMB: { value: null } };

const VERT = /* glsl */ `
precision highp float; precision highp int;
in vec3 position; in vec4 normal; in vec4 aInfo;
#ifdef BAKE
in vec4 aGlow; uniform sampler2D tBake;
#endif
#ifdef INST
in mat4 instanceMatrix;
#endif
uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform float uTime;
${TIDE}
out vec3 vP, vW, vN, vO; flat out vec4 vI; out vec4 vB; out vec3 vG; invariant gl_Position;
void main(){
  mat4 M = modelMatrix;
  #ifdef INST
    M = modelMatrix*instanceMatrix;
  #endif
  vP = position;
  #ifdef INST
    vP += vec3(float(gl_InstanceID%37)*0.05,float(gl_InstanceID%23)*0.0545,float(gl_InstanceID)*0.25);
  #endif
  vO = normal.xyz; mat3 R = mat3(M); vN = normalize(R*normal.xyz); vI = aInfo; vec4 w = M*vec4(position,1.0); w.xyz = tide(w.xyz,uTime); vW = w.xyz;
  #ifdef BAKE
    ivec2 s = textureSize(tBake,0); vec4 b = texelFetch(tBake, ivec2(gl_VertexID%s.x, gl_VertexID/s.x), 0); vB = vec4(normalize(R*(b.xyz*2.0-1.0)+vN*0.001), b.w); vG = aGlow.rgb*aGlow.rgb*8.0*(aGlow.a*4.0+0.0);
  #else
    vB = vec4(vN,0.9); vG = vec3(0.0);
  #endif
  gl_Position = projectionMatrix*viewMatrix*w;
}`;

const FRAG = /* glsl */ `
precision highp float; precision highp int; precision highp sampler3D;
in vec3 vP, vW, vN, vO; flat in vec4 vI; in vec4 vB; in vec3 vG; out vec4 o;
uniform vec3 cameraPosition; uniform sampler2D uPA, uPB, uMA, uMB; uniform mat4 modelMatrix; uniform vec3 uPal[10]; uniform float uHeat, uEngZ, uDirt, uVida; uniform vec3 uEngC; uniform vec4 uHit[12]; uniform float uHitR[12]; uniform vec2 uCell;
#ifdef DBG
uniform int uDbg;
#endif
${LUZ_GLSL}
float h1(vec3 p){ p = fract(p*vec3(0.1031,0.11369,0.13787)); p += dot(p,p.yzx+19.19); return fract((p.x+p.y)*p.z); }
vec3 ccol(float h){ // colores de contenedor, gastados
  float k = floor(h*13.0); if(k<2.0) return vec3(0.250,0.045,0.028); if(k<4.0) return vec3(0.030,0.075,0.150); if(k<5.0) return vec3(0.030,0.105,0.070); if(k<6.0) return vec3(0.330,0.110,0.025); if(k<7.0) return vec3(0.300,0.290,0.265); if(k<8.0) return vec3(0.110,0.120,0.130); if(k<9.0) return vec3(0.360,0.230,0.035); if(k<10.0) return vec3(0.120,0.028,0.040); if(k<11.0) return vec3(0.055,0.150,0.170); if(k<12.0) return vec3(0.180,0.070,0.030); return vec3(0.050,0.055,0.062); }
void main(){
  int mat = int(vI.x)>>4, pn = int(vI.x)&15; float tone = vI.y/255.0, edge = vI.z/255.0, lit = vI.w/255.0;
  vec3 N0 = normalize(vO), an = abs(N0), T, B; vec2 uv;
  if(an.x>an.y&&an.x>an.z){ uv = vP.zy; T = vec3(0,0,1); B = vec3(0,1,0); } else if(an.y>an.z){ uv = vP.zx; T = vec3(0,0,1); B = vec3(1,0,0); } else { uv = vP.xy; T = vec3(1,0,0); B = vec3(0,1,0); }
  float dist = length(cameraPosition-vW); float ao = vB.w; vec3 alb, n = N0, em = vec3(0.0); float ro = 0.55, mt = 0.0, cav = 1.0;
  float big = texture(uNoise, uv*0.17+0.31).r, streak = texture(uNoise, vec2(uv.x*0.045,uv.y*1.10)).g, drip = texture(uNoise, vec2(uv.x*2.3, uv.y*0.16+0.4)).g;
  if(mat==3){ // contenedores
    vec3 cs = vec3(0.0500,0.0545,0.2500), p = vP-N0*0.012, q = p/cs, id = floor(q), f = fract(vP/cs); float h = h1(id+7.0), h2 = h1(id.zxy+31.0), h3 = h1(id.yzx+3.0); vec3 fw = fwidth(vP/cs); float far = smoothstep(0.35,1.1,max(fw.x*an.z+fw.z*an.x,fw.y)); 
    alb = ccol(fract(h+floor(id.z*0.25)*0.37*step(0.55,h3)))*(0.75+0.6*h2); vec2 e; float cor = 0.0;
    if(an.x>0.5){ e = f.zy; float w = fwidth(vP.z*96.0); float s = vP.z*96.0*6.2831853/6.2831853; cor = cos(s*6.2831853*0.8)*(1.0-smoothstep(0.25,0.8,w)); n = normalize(N0+vec3(0,0,cor*0.75)); if(h2>0.62){ vec2 g = (f.zy-vec2(0.10,0.30))/vec2(0.42,0.40); if(all(greaterThan(g,vec2(0)))&&all(lessThan(g,vec2(1)))) alb = mix(alb, h3>0.5?vec3(0.42,0.41,0.38):alb*0.35, (0.55+0.45*step(0.5,h1(vec3(floor(g*vec2(7.0,1.0)),h*91.0))))*0.85); } }
    else if(an.z>0.5){ e = f.xy; float rod = 0.0; for(int i=0;i<4;i++) rod = max(rod, 1.0-smoothstep(0.012,0.030,abs(f.x-(0.17+0.22*float(i))))); alb = mix(alb,vec3(0.22),rod*0.6*(1.0-far)); cav *= 1.0-0.6*(1.0-smoothstep(0.0,0.022,abs(f.x-0.5)))*(1.0-far); }
    else { e = f.zx; float w = fwidth(vP.z*70.0); cor = cos(vP.z*70.0*6.2831853*0.5)*(1.0-smoothstep(0.25,0.8,w)); n = normalize(N0+vec3(0,0,cor*0.4)); }
    vec2 ed = min(e,1.0-e)*(an.x>0.5?vec2(4.5,1.0):an.z>0.5?vec2(1.0,1.0):vec2(4.5,1.0)); float gp = smoothstep(0.02,0.075,min(ed.x,ed.y)); cav *= mix(mix(0.12,1.0,gp),0.80,far); float post = 1.0-smoothstep(0.10,0.13,ed.x); alb *= mix(1.0,1.25,post*(1.0-far));
    alb = mix(alb, vec3(0.105,0.090,0.078), 0.55*far); alb = mix(alb, vec3(0.13,0.055,0.028), smoothstep(0.52,0.80,drip+0.25*h3)*0.55); ro = 0.62;
  } else if(mat==4){ // tanque
    float lo = atan(vO.z,vO.x), la = asin(clamp(normalize(vO).y,-1.0,1.0)); vec2 g = vec2(lo*3.8197,la*4.4563); vec2 fg = abs(fract(g)-0.5), fwg = fwidth(g); fwg.x = min(fwg.x,0.2); float seam = 1.0-min(smoothstep(0.482-fwg.x,0.496,fg.x)*step(-0.99,-abs(la)/1.45)*1.0, 1.0)*0.55; seam *= 1.0-smoothstep(0.480-fwg.y,0.496,fg.y)*0.55; vec4 a = texture(uPA, uv*1.6);
    alb = uPal[pn]*(0.80+0.40*tone)*(0.86+0.28*h1(vec3(floor(g),tone*9.0))); cav *= seam; n = normalize(N0+(T*(a.x-0.5)+B*(a.y-0.5))*0.16); ro = 0.40+(a.w-0.5)*0.35; alb = mix(alb, vec3(0.16,0.075,0.035), smoothstep(0.56,0.86,drip*0.8+big*0.35)*0.55); alb *= mix(1.0,0.55,smoothstep(0.5,0.95,streak));
  } else if(mat==5){ alb = vec3(0.10,0.095,0.09)*(0.6+0.8*tone); ro = 0.45; mt = 0.9; float hh = lit*uHeat; em = mix(vec3(0.75,0.05,0.004),mix(vec3(1.0,0.22,0.025),vec3(1.0,0.66,0.30),smoothstep(0.62,1.0,hh)),smoothstep(0.10,0.60,hh))*hh*hh*hh*13.0*(0.45+1.1*big*big*1.8);
  } else if(mat==6){ vec2 g = abs(fract(uv*vec2(85.0,170.0))-0.5); float w = max(fwidth(uv.x*85.0),fwidth(uv.y*170.0)); float hole = smoothstep(0.30,0.22,max(g.x,g.y))*(1.0-smoothstep(0.35,0.9,w)); alb = uPal[pn]*0.6*(1.0-0.9*hole)*mix(0.62,1.0,1.0-smoothstep(0.35,0.9,w)); ro = 0.6; mt = 0.5;
  } else if(mat==7){ vec4 a = texture(uNoise,uv*0.9), b = texture(uNoise,uv*3.7); float g = a.g*0.6+b.b*0.4; alb = mix(vec3(0.030,0.024,0.020),vec3(0.17,0.12,0.085),g)*(0.6+0.8*tone); alb = mix(alb,vec3(0.30,0.12,0.03),smoothstep(0.62,0.8,b.r)*0.5); ro = 0.85; n = normalize(N0+(T*(b.r-0.5)+B*(b.g-0.5))*0.9);
  } else if(mat==8){ alb = vec3(0.006); ro = 0.9; }
  else {
    float mec = mat==1?1.0:0.0, met = mat==2?1.0:0.0; vec4 a1,a2,a3,b1,b2,b3;
    if(mat==1){ a1 = texture(uMA,uv*1.7); a2 = texture(uMA,uv*6.1+0.37); b1 = texture(uMB,uv*1.7); b2 = texture(uMB,uv*6.1+0.37); } else { a1 = texture(uPA,uv*0.95); a2 = texture(uPA,uv*3.6+0.37); b1 = texture(uPB,uv*0.95); b2 = texture(uPB,uv*3.6+0.37); }
    float nr = 1.0-smoothstep(3.0,11.0,dist); a3 = texture(uPA,uv*13.0+0.71); float k1 = 1.0-0.75*met, k2 = 1.0-0.6*met;
    n = normalize(N0+(T*(a1.x-0.5)+B*(a1.y-0.5))*0.85*k1+(T*(a2.x-0.5)+B*(a2.y-0.5))*0.85*k2+(T*(a3.x-0.5)+B*(a3.y-0.5))*0.55*nr*k2);
    cav = mix(1.0,b1.x,0.80*k1)*mix(1.0,b2.x,0.62*k2); float gr = (a1.z-0.5)+(a2.z-0.5)*0.7;
    vec3 pc = uPal[pn]*(0.52+0.96*tone)*(1.0+gr*0.55);
    // desgaste en cantos y desconchones
    float chip = texture(uNoise,uv*2.6).b*0.6+texture(uNoise,uv*8.0).a*0.4; float wear = max(edge*smoothstep(0.42,0.62,chip)*0.80, smoothstep(0.70,0.78,chip+(big-0.5)*0.26+(1.0-cav)*0.10)*0.75);
    vec3 bare = mix(pc*1.35+0.02, vec3(0.20,0.195,0.19)*(0.7+0.6*tone), 0.45); alb = mix(pc,bare,wear*(1.0-mec)); mt = mix(0.0,0.75,wear); ro = mix(0.50,0.40,wear)+(a1.w-0.5)*0.26+(a2.w-0.5)*0.24;
    if(mat==1){ alb = vec3(0.060,0.063,0.068)*(0.45+1.2*tone)*(1.0+gr*0.8); mt = 0.55; ro = 0.48+(a2.w-0.5)*0.3; } if(mat==2){ alb = mix(vec3(0.30,0.295,0.285),vec3(0.42,0.33,0.24),step(0.72,tone)*0.6)*(0.45+0.9*tone); mt = 1.0; ro = 0.33+(a2.w-0.5)*0.28+0.15*big; }
    // oxido que chorrea y hollin hacia popa
    alb = mix(alb, vec3(0.130,0.052,0.022), smoothstep(0.60,0.88,drip*0.80+big*0.30+(1.0-cav)*0.12)*0.55*(1.0-0.5*met)*uDirt); alb *= mix(1.0,0.66,smoothstep(0.50,0.95,streak*0.8+big*0.25)*uDirt);
  }
  // mugre en los rincones: lo que ve poco cielo esta mas sucio
  float hid = smoothstep(0.75,0.18,ao); alb = mix(alb, alb*vec3(0.50,0.44,0.38), hid*0.80*uDirt); ro = clamp(mix(ro,0.85,hid*0.5),0.12,1.0);
  float soot = smoothstep(uEngZ-3.0,uEngZ+0.4,vP.z); alb *= 1.0-0.55*soot*smoothstep(0.35,0.75,big+0.2*streak);
  // quemaduras de impactos
  for(int i=0;i<12;i++){ float a = uHit[i].w; if(a<=0.0) continue; vec3 d = vP-uHit[i].xyz; float r = length(d)/uHitR[i]; if(r>1.6) continue; float nz = texture(uNoise,uv*1.9+float(i)*0.37).g*0.55+texture(uNoise,uv*6.0).r*0.35; float q = r+(nz-0.45)*0.8; float bl = smoothstep(1.25,0.35,q); alb *= 1.0-0.93*bl; mt *= 1.0-bl; ro = mix(ro,0.95,bl); float hot = smoothstep(0.75,0.05,q+0.55*(1.0-a)); float crk = pow(texture(uNoise,uv*4.5+0.2).g,3.0); em += mix(vec3(1.0,0.16,0.02),vec3(1.0,0.62,0.22),hot)*hot*(0.35+2.2*crk)*a*a*13.0; cav *= 1.0-0.5*bl; }
  mat3 R = mat3(modelMatrix); vec3 N = normalize(vN+R*(n-N0)); vec3 V = normalize(cameraPosition-vW);
  vec3 c = iluminar(vW,N,V,alb,ro,mt,ao,normalize(vB.xyz),cav);
  c += vG*alb*(0.35+0.65*cav)*uVida; // luces fijas de la propia nave, horneadas
  float ez = smoothstep(uEngZ-4.0,uEngZ,vP.z); c += alb*uEngC*ez*ez*max(n.z*0.75+0.25,0.0)*ao;
  if(uWarp>0.001){ float a = atan(vW.y,vW.x)*0.95493; float f1 = texture(uNoise,vec2(vW.z*0.010-uFlow*0.9,a*0.50)).g, f2 = texture(uNoise,vec2(vW.z*0.031-uFlow*2.1,a*1.7+0.3)).r; float pul = pow(clamp(f1*0.8+f2*0.5-0.46,0.0,1.0),2.4)*13.0; vec3 wc = mix(vec3(0.62,0.80,1.15),vec3(1.15,0.78,0.48),f2); vec3 Rr = reflect(-V,N); float st = pow(texture(uNoise,vec2(atan(Rr.y,Rr.x)*1.9,Rr.z*0.06-uFlow*1.6)).g,5.0); c += (alb*wc*pul*(0.12+0.88*pow(max(-N.z*0.8+N.y*0.35,0.0),1.2))+wc*st*(0.15+pul)*(1.0-ro))*uWarp*ao*cav; }
  o = vec4(c+em,1.0);
  #ifdef DBG
    if(uDbg==1) o.rgb = vec3(ao); if(uDbg==2) o.rgb = vec3(sombra(vW,N)); if(uDbg==3) o.rgb = alb*2.0; if(uDbg==4) o.rgb = N*0.5+0.5; if(uDbg==5) o.rgb = vec3(cav); if(uDbg==6) o.rgb = vG;
  #endif
}`;

export function shipMaterial(pal, o = {}) {
  const u = { ...LZ, ...TX, uPal: { value: pal.map((c) => new THREE.Color(...c)) }, tBake: { value: o.bake || null }, uHeat: { value: 0.7 }, uEngZ: { value: 999 }, uEngC: { value: new THREE.Color(0, 0, 0) }, uDirt: { value: o.dirt ?? 1 }, uVida: { value: 1 }, uHit: { value: Array.from({ length: 12 }, () => new THREE.Vector4(0, 0, 0, 0)) }, uHitR: { value: new Float32Array(12).fill(1) }, uCell: { value: new THREE.Vector2() } };
  return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, uniforms: u, defines: { ...(o.bake ? { BAKE: 1 } : {}), ...(o.inst ? { INST: 1 } : {}) } });
}

// luces de ventanas y focos: color de una tabla corta
const RGB = 'const vec3 LC[8] = vec3[8](vec3(1.0,0.60,0.28),vec3(0.62,0.80,1.0),vec3(1.0,0.36,0.05),vec3(1.0,0.05,0.02),vec3(0.10,1.0,0.32),vec3(0.16,0.46,1.0),vec3(1.0,0.90,0.76),vec3(1.0,0.26,0.04));';
export function glowMat() {
  return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { ...LZ, uGain: { value: 1 } },
    vertexShader: `precision highp float; in vec3 position; in vec4 aInfo; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform float uTime; uniform vec3 cameraPosition; ${TIDE} ${RGB} out vec3 vC; out vec3 vQ; void main(){ int k = int(aInfo.x)&15; float t = aInfo.y/255.0; float f = aInfo.z>1.0 ? step(0.25,fract(sin(floor(uTime*9.0+position.z*7.0)*91.7)*437.5)) : 1.0; vC = LC[k]*t*t*20.0*f; vec4 w = modelMatrix*vec4(position,1.0); w.xyz = tide(w.xyz,uTime); vQ = w.xyz-cameraPosition; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: 'precision highp float; in vec3 vC, vQ; out vec4 o; uniform float uGain; void main(){ o = vec4(vC*uGain*mix(0.05,1.0,smoothstep(0.7,4.5,length(vQ))),1.0); }' });
}
