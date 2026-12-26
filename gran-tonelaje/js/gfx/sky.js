// Los fondos del espacio. Tres sombreadores: agujero negro, planeta con anillos y tunel del salto.
import * as THREE from 'three';
import { fsMaterial, Pass } from './pass.js';

const COMMON = /* glsl */ `
in vec2 vNdc;
out vec4 o;
uniform mat3 uRot;      // camara -> marco del cielo
uniform vec2 uTan;      // tangentes de medio campo de vision
uniform vec2 uJ;        // desplazamiento de subpixel
uniform vec3 uCam;      // posicion de la camara en el marco del cielo
uniform float uTime;
uniform float uPix;     // angulo de un pixel
uniform sampler2D uNoise;
uniform sampler2D uBlue;
uniform sampler3D uVol;
#define PI 3.14159265
#define TAU 6.2831853
float sat(float x){ return clamp(x,0.0,1.0); }

// Color de cuerpo negro con luminancia 1 (Planck en tres longitudes de onda, blanco a 6500 K)
vec3 blackbody(float T){
  vec3 l = vec3(610.0,545.0,455.0);
  vec3 e = 1.0/(exp(1.4388e7/(l*T))-1.0) / pow(l/560.0, vec3(5.0));
  e *= vec3(1.126,1.0,0.914);
  return e/dot(e, vec3(0.2126,0.7152,0.0722));
}

// Cielo profundo, ya horneado en un cubo al arrancar
uniform samplerCube uDeep;
uniform float uGalGain;
vec3 deepSky(vec3 d){
  vec3 c = textureLod(uDeep, d, 0.0).rgb;
  float g = textureLod(uVol, d*17.0, 0.0).b * textureLod(uVol, d*29.0+0.4, 0.0).b;
  return c*uGalGain*(0.72+1.5*g);
}
`;

const BLACK_HOLE = COMMON + /* glsl */ `
uniform float uDisk;     // brillo del disco
uniform float uDop;      // cuanto se nota el efecto Doppler
uniform float uSpin;
#ifndef STEPS
#define STEPS 230
#endif
#define SHEETS 6
const float RIN = 2.55, ROUT = 15.0, RB = 30.0;

float hgt(float r){ return 0.018 + 0.030*r; }           // semigrosor de las laminas
float rim(float r){ return smoothstep(RIN*0.97, RIN*1.16, r)*(1.0-smoothstep(ROUT*0.52, ROUT, r)); }

float streaks(float ph, float r, float k, float lod){
  float q = ph/TAU;
  float a = textureLod(uNoise, vec2(q*3.0 + k*0.37, r*0.21 + k*0.23), max(0.0,lod-2.2)).r;
  float b = textureLod(uNoise, vec2(q*5.0 - k*0.11, r*0.62 + a*0.10 + k*0.51), max(0.0,lod-0.7)).g;
  float c = textureLod(uNoise, vec2(q*11.0 + k*0.7, r*1.75 + a*0.16), max(0.0,lod+0.8)).r;
  float d = textureLod(uNoise, vec2(q*17.0 + k*0.3, r*5.2 + b*0.12), max(0.0,lod+2.4)).b;
  float n = a*0.42 + b*0.30 + c*0.34 + (d-0.5)*0.26;
  return n;
}

// Una lamina de gas: rgb = luz emitida, a = opacidad
vec4 sheet(vec3 h, vec3 d, float s, float k, float path){
  float r = length(h.xz);
  float e = rim(r);
  if(e<=0.0) return vec4(0.0);
  float ph = atan(h.z,h.x);
  float cosT = abs(d.y)/length(d);
  float lod = log2(max(path*uPix,2e-5)*512.0) + 0.5*log2(1.0/max(cosT,0.05));
  float w = uSpin*2.3*pow(r,-1.5);
  const float P = 11.0;
  float t = uTime/P + k*0.31;
  float a = fract(t), b = fract(t+0.5);
  float wa = 1.0-abs(2.0*a-1.0);
  float n = mix(streaks(ph - w*(b-0.5)*P + 1.7, r, k+2.0, lod), streaks(ph - w*(a-0.5)*P, r, k, lod), smoothstep(0.0,1.0,wa));
  float fil = smoothstep(0.30,0.74,n);
  float x = RIN/r;
  // densidad: densa y lisa dentro, deshilachada fuera
  float dens = mix(0.10+1.55*fil*fil, 1.05*(0.45+0.8*fil), sat(x*1.5-0.55));
  float tau = dens*e*exp(-s*s*1.3)*(0.30+1.0*x)*0.62;
  float al = 1.0-exp(-tau/max(cosT,0.10));
  // brillo y temperatura
  float I = 34.0*pow(x,2.55)*(0.22+1.55*fil*fil) + 0.07*fil;
  float T = 1380.0 + 5300.0*pow(x,1.05) + 650.0*(fil-0.5);
  // Doppler y corrimiento gravitatorio, suavizados
  vec3 tg = vec3(-h.z,0.0,h.x)/r*sign(uSpin);
  float v = min(0.62, sqrt(0.5/max(r-1.0,0.6)));
  float D = sqrt(1.0-v*v)/(1.0 + v*dot(tg, normalize(d)));
  D *= sqrt(1.0-1.0/r)*1.12;
  float g = pow(D,uDop);
  return vec4(blackbody(T*g)*I*g*g*g*uDisk, al);
}

void main(){
  vec3 rd = normalize(uRot*vec3((vNdc-uJ)*uTan,-1.0));
  vec3 p = uCam, d = rd;
  float bn = texelFetch(uBlue, ivec2(gl_FragCoord.xy)&63, 0).r;
  float path = 0.0;
  float R0 = length(p);
  vec3 col = vec3(0.0); float T = 1.0;
  bool hit = false, inside = true;
  if(R0>RB){
    float b = dot(p,d), c = R0*R0-RB*RB, q = b*b-c;
    if(q<0.0 || b>0.0) inside = false;
    else { float t = -b-sqrt(q); p += d*t; path += t; }
  }
  if(!inside){
    // lejos del agujero: desvio debil y ya
    vec3 cl = p - d*dot(p,d);
    float bb = max(length(cl),1.0);
    float f = dot(uCam,d)<0.0 ? 2.0/bb : (1.0+dot(normalize(uCam),-d))/bb;
    d = normalize(d - cl/bb*f);
  } else {
    vec3 L = cross(p,d); float h2 = dot(L,L);
    float a0 = p.y/hgt(length(p.xz));
    for(int i=0;i<STEPS;i++){
      float r2 = dot(p,p), r = sqrt(r2);
      if(r<1.0){ hit = true; break; }
      if(r>RB && dot(p,d)>0.0) break;
      float rc = length(p.xz);
      float H = hgt(rc), Hz = H*2.3;
      float ay = abs(p.y);
      float dt = 0.085*r;
      if(rc<ROUT+1.5){
        float dy = max(abs(d.y),0.02);
        float lim = ay>Hz ? (ay-Hz)/dy*0.75+0.06 : max(0.05, Hz*0.42/max(abs(d.y),0.22));
        dt = min(dt, lim);
      }
      if(i==0) dt *= 0.35+0.65*bn;
      vec3 acc = -1.5*h2*p/(r2*r2*r);
      vec3 d1 = d + acc*dt;
      vec3 pn = p + (d+d1)*0.5*dt;
      float rcn = length(pn.xz);
      float a1 = pn.y/hgt(rcn);
      // laminas cruzadas en este paso, en orden
      if(min(a0,a1)<1.01 && max(a0,a1)>-1.01 && min(rc,rcn)<ROUT && max(rc,rcn)>RIN*0.95){
        for(int k=0;k<SHEETS;k++){
          float kk = a1<a0 ? float(SHEETS-1-k) : float(k);
          float s = (kk/float(SHEETS-1))*2.0-1.0;
          if((a0-s)*(a1-s)<0.0){
            float f = (a0-s)/(a0-a1);
            vec3 hp = mix(p,pn,f);
            vec4 q = sheet(hp, d1, s, kk, path + f*dt);
            col += T*q.rgb*q.a;
            T *= 1.0-q.a;
          }
        }
      }
      // neblina luminosa pegada al disco
      if(rc<ROUT && rc>RIN*0.9){
        float yy = p.y/Hz;
        float x = RIN/rc;
        float hz = exp(-yy*yy*1.6)*rim(rc);
        float wis = textureLod(uVol, vec3(p.xz*0.11, p.y*0.5)+vec3(0.0,uTime*0.004,0.0), 1.0).g;
        hz *= 0.35+1.5*smoothstep(0.35,0.75,wis);
        col += T*blackbody(1450.0+3600.0*x)*hz*pow(x,2.1)*1.35*uDisk*dt;
        T *= exp(-hz*0.10*x*dt);
      }
      path += dt; p = pn; d = d1; a0 = a1;
      if(T<0.004) { hit = true; break; }
    }
  }
  float esc = hit ? 0.0 : 1.0;
  if(esc>0.0) col += T*deepSky(normalize(d));
  o = vec4(min(col, vec3(900.0)), T*esc);
}
`;

const PLANET = COMMON + /* glsl */ `
uniform vec3 uSun;       // direccion al sol
uniform vec3 uSunCol;
uniform vec3 uPlA, uPlB, uPlC;  // colores de las bandas
uniform vec3 uAtm;       // color de la atmosfera
uniform float uEnv;
const float R1 = 1.30, R2 = 2.75;

float ringD(float r, float lod){
  float x = (r-R1)/(R2-R1);
  if(x<0.0||x>1.0) return 0.0;
  float a = textureLod(uNoise, vec2(x*0.9, 0.37), max(0.0,lod-3.0)).r;
  float b = textureLod(uNoise, vec2(x*3.7, 0.61), max(0.0,lod-1.0)).g;
  float c = textureLod(uNoise, vec2(x*13.0, 0.13), max(0.0,lod+0.8)).r;
  float d = textureLod(uNoise, vec2(x*41.0, 0.83), max(0.0,lod+2.5)).b;
  float n = a*0.6+b*0.34+c*0.34+(d-0.5)*0.30;
  float v = 0.06+0.94*smoothstep(0.42,0.92,n);
  v *= smoothstep(0.0,0.05,x)*smoothstep(1.0,0.94,x);
  v *= 1.0-0.94*smoothstep(0.018,0.010,abs(x-0.60));      // hueco limpio
  v *= 1.0-0.80*smoothstep(0.007,0.003,abs(x-0.83));
  return v;
}
float hg(float c,float g){ return (1.0-g*g)/pow(1.0+g*g-2.0*g*c,1.5); }

void main(){
  vec3 rd = normalize(uRot*vec3((vNdc-uJ)*uTan,-1.0));
  vec3 ro = uCam;
  float T = 1.0; vec3 col = vec3(0.0);
  float b = dot(ro,rd), c = dot(ro,ro)-1.0, q = b*b-c;
  float tp = q>0.0 && b<0.0 ? -b-sqrt(q) : 1e5;
  // aro de antialias en el borde del planeta
  float bd = sqrt(max(dot(ro,ro)-b*b,0.0));
  float cov = b<0.0 ? smoothstep(1.0+uPix*-b*0.8, 1.0-uPix*-b*0.8, bd) : 0.0;
  float tr = -ro.y/rd.y;
  vec4 ring = vec4(0.0);
  if(tr>0.0){
    vec3 h = ro+rd*tr;
    float r = length(h);
    float foot = tr*uPix/max(abs(rd.y),0.0012);
    float lod = log2(max(foot,1e-5)*512.0/(R2-R1));
    float dn = ringD(r,lod);
    if(dn>0.0){
      // grumos cercanos para que el plano tenga grano
      float l2 = log2(max(foot*0.6,1e-6)*512.0*9.0);
      float gr = textureLod(uNoise, h.xz*9.0, max(0.0,l2)).b*0.45 + textureLod(uNoise, h.xz*41.0, max(0.0,l2+2.2)).b*0.35 + textureLod(uNoise, h.xz*150.0, max(0.0,l2+4.1)).a*0.35;
      dn *= mix(1.0, 0.25+1.45*gr, smoothstep(7.0,1.0,l2));
      float al = 1.0-exp(-dn*1.5/max(abs(rd.y),0.16));
      // sombra del planeta sobre los anillos
      float s = dot(h,uSun); vec3 pr = h-uSun*s;
      float sh = s>0.0 ? 1.0 : smoothstep(0.985,1.03,length(pr));
      float cs = dot(rd,uSun);
      float ph = 0.10 + 0.13*hg(cs,0.55) + 0.55*pow(sat(cs),40.0);
      vec3 cc = mix(vec3(0.20,0.25,0.32), vec3(1.0,0.94,0.85), smoothstep(0.10,1.0,dn));
      // luz devuelta por el planeta
      vec3 bounce = uPlA*0.10*exp(-(r-1.0)*1.3)*sat(0.5+0.5*dot(-normalize(h),-uSun)*-1.0);
      ring = vec4(cc*(uSunCol*ph*sh*0.20 + bounce), al);
      ring.a *= smoothstep(0.0,0.002,abs(rd.y)+0.0006);
    }
  }
  vec3 pc = vec3(0.0);
  if(tp<1e4){
    vec3 n = ro+rd*tp;
    float lat = n.y, lon = atan(n.z,n.x)/TAU;
    float w1 = textureLod(uNoise, vec2(lon*4.0+uTime*0.0004, lat*0.9), 1.0).r-0.5;
    float w2 = textureLod(uNoise, vec2(lon*11.0-uTime*0.0009, lat*3.1+w1*0.10), 0.5).g-0.5;
    float w3 = textureLod(uNoise, vec2(lon*27.0+w2*0.05, lat*8.0+w1*0.2), 0.0).r-0.5;
    float y = lat + w1*0.075*(1.0-lat*lat) + w2*0.018 + w3*0.007;
    float band = textureLod(uNoise, vec2(0.21, y*0.85), 2.0).r;
    float band2 = textureLod(uNoise, vec2(0.71, y*2.7), 1.0).g;
    vec3 al = mix(uPlA,uPlB,smoothstep(0.30,0.70,band));
    al = mix(al,uPlC,smoothstep(0.45,0.95,band2+w3*0.5)*0.55);
    al *= 0.86+0.28*(w3+0.5);
    float nl = dot(n,uSun);
    float day = smoothstep(-0.05,0.06,nl)*sat(nl*0.94+0.06);
    // sombra de los anillos sobre las nubes
    float ts = -n.y/uSun.y; float rs = ts>0.0 ? length(n+uSun*ts) : 0.0;
    float rsh = 1.0-0.88*ringD(rs,2.6);
    float mu = max(dot(n,-rd),0.0);
    vec3 lit = al*uSunCol*day*rsh*0.32*(0.55+0.45*mu);
    float fr = pow(1.0-mu,3.2);
    lit += uAtm*uSunCol*fr*0.26*smoothstep(-0.30,0.35,nl);
    lit += uAtm*0.0035*(0.3+fr);
    // crepusculo rojizo en el terminador
    lit += vec3(1.0,0.36,0.12)*uSunCol*0.045*exp(-pow((nl-0.02)*13.0,2.0))*(0.4+fr);
    pc = lit;
  }
  // halo de atmosfera por fuera del disco
  vec3 halo = vec3(0.0);
  if(b<0.0){
    vec3 cl = ro-rd*b; float dd = max(bd-1.0,0.0);
    vec3 cn = cl/max(bd,1e-4);
    float nl = dot(cn,uSun);
    float fwd = hg(dot(rd,uSun),0.72)*0.10;
    halo = uAtm*uSunCol*exp(-dd*95.0)*smoothstep(-0.42,0.30,nl)*(0.12+fwd)*(1.0-cov);
    halo += vec3(1.0,0.75,0.5)*uSunCol*exp(-dd*260.0)*smoothstep(-0.35,0.1,nl)*fwd*0.6*(1.0-cov);
  }
  vec3 bg = deepSky(rd);
  // sol
  float cs = dot(rd,uSun);
  float ang = acos(clamp(cs,-1.0,1.0));
  float sd = smoothstep(0.0082,0.0066,ang);
  vec3 sun = uSunCol*(sd*240.0*(1.0-uEnv) + 0.55*exp(-ang*70.0) + 0.05*exp(-ang*14.0));
  float occ = cov;
  vec3 back = mix(bg+sun, pc, cov) + halo;
  float Tb = 1.0-cov;
  bool front = tr>0.0 && tr<(tp<1e4?tp:1e5);
  if(front){
    // anillo por delante de todo
    col = ring.rgb*ring.a + back*(1.0-ring.a*0.96);
    T = Tb*(1.0-ring.a);
  } else {
    vec3 bk = (bg+sun)*(1.0-ring.a*0.96) + ring.rgb*ring.a;
    col = mix(bk,pc,cov)+halo;
    T = Tb*(1.0-ring.a);
  }
  o = vec4(min(col,vec3(900.0)), T);
}
`;

const TUNNEL = COMMON + /* glsl */ `
uniform float uWarp;     // 0..1 entrada en el salto
uniform float uFlow;     // metros recorridos (para que las hebras corran)
uniform vec3 uTintA, uTintB;
// marco del cielo: el avance es -Z
float hebra(float a, float z, float fa, float fz, float sp, float seed){
  float n = textureLod(uNoise, vec2(a*fa+seed, z*fz - uFlow*sp), 0.0).g;
  return n;
}
void main(){
  vec3 rd = normalize(uRot*vec3((vNdc-uJ)*uTan,-1.0));
  float c = -rd.z;                       // 1 = justo delante
  float th = acos(clamp(c,-1.0,1.0));
  float a = atan(rd.y,rd.x)/TAU;
  float rr = max(tan(min(th,3.0)*0.5),1e-3);
  float z = 1.0/rr;                      // profundidad aparente en el tubo
  float lz = log(z);
  // cortinas de luz largas
  float n1 = hebra(a, z, 3.0, 0.020, 0.050, 0.10);
  float n2 = hebra(a, z, 7.0, 0.045, 0.110, 0.43);
  float n3 = textureLod(uNoise, vec2(a*23.0, z*0.030-uFlow*0.16), 0.0).r;
  float n4 = textureLod(uNoise, vec2(a*61.0, z*0.012-uFlow*0.21), 0.0).b;
  float cur = pow(sat(n1*0.62+n2*0.50-0.40),3.0)*2.6;
  float fine = pow(sat(n3*0.7+n4*0.62-0.44),3.2)*12.0;
  float depth = smoothstep(0.02,1.4,rr*1.6);
  float fwd = exp(-th*th*9.0), core = exp(-th*th*420.0), mid = exp(-th*th*60.0);
  vec3 ca = mix(uTintA, uTintB, smoothstep(0.25,0.75,textureLod(uNoise, vec2(a*2.0+0.3, z*0.01-uFlow*0.02),1.0).r));
  // azul por delante, ambar por detras: efecto Doppler
  vec3 dop = mix(vec3(1.25,0.62,0.30), vec3(0.62,0.86,1.30), smoothstep(-0.5,0.8,c));
  vec3 col = ca*dop*(cur*0.42 + fine*0.55*(0.35+cur))*(0.16+1.5*fwd+0.45*depth*exp(-th*0.9));
  col += vec3(0.80,0.92,1.10)*(core*85.0 + mid*4.2 + fwd*0.26);
  // anillos de choque que pasan
  float ring = fract(lz*0.55 + uFlow*0.055);
  float sh = exp(-pow((ring-0.5)*16.0,2.0));
  col += dop*sh*(0.25+1.2*n2)*0.42*(0.25+fwd);
  col *= uWarp;
  col += deepSky(rd)*(1.0-uWarp)*0.6;
  o = vec4(min(col,vec3(900.0)), (1.0-uWarp));
}
`;

// Horneado del cielo profundo: galaxia de canto con vetas de polvo y nebulosas flojas.
const DEEP = /* glsl */ `
in vec2 vUv; out vec4 o;
uniform sampler3D uVol; uniform int uFace; uniform vec3 uN, uC, uColA, uColB, uColC;
vec3 dirOf(vec2 s){
  if(uFace==0) return vec3(1.0,-s.y,-s.x); if(uFace==1) return vec3(-1.0,-s.y,s.x);
  if(uFace==2) return vec3(s.x,1.0,s.y);   if(uFace==3) return vec3(s.x,-1.0,-s.y);
  if(uFace==4) return vec3(s.x,-s.y,1.0);  return vec3(-s.x,-s.y,-1.0);
}
mat3 M = mat3(0.00,0.80,0.60,-0.80,0.36,-0.48,-0.60,-0.48,0.64);
float fbm(vec3 p){ float a=0.5,s=0.0; for(int i=0;i<7;i++){ s+=a*(textureLod(uVol,p,0.0).g-0.5)*2.0; p=M*p*2.03+0.137; a*=0.54; } return s; }
void main(){
  vec3 d = normalize(dirOf(vUv*2.0-1.0));
  vec3 w = vec3(fbm(d*0.11+0.31), fbm(d*0.11+0.77), fbm(d*0.11+0.13));
  vec3 q = d*0.16 + w*0.055;
  float n1 = fbm(q), n2 = fbm(q*2.6+w*0.10+0.4), n3 = fbm(d*0.62+w*0.16+0.2);
  float h = dot(d,uN) + n1*0.16 + w.x*0.05;
  float bulge = exp(-pow(acos(clamp(dot(d,uC),-1.0,1.0))*1.25,2.0));
  float thick = mix(0.105,0.24,bulge);
  float band = exp(-h*h/(thick*thick))*(0.30+1.7*bulge);
  float halo = exp(-h*h/(thick*thick*9.0))*(0.10+0.42*bulge);
  float hd = dot(d,uN) + n2*0.075 + n1*0.05;
  float lane = exp(-hd*hd/0.0055)*(0.70+1.1*n3) + 0.85*smoothstep(0.02,0.62,n2+0.28*n3)*exp(-hd*hd/0.055);
  float tr = exp(-max(lane,0.0)*2.6);
  vec3 c = mix(uColA, vec3(1.0,0.95,0.90), 0.25+0.5*bulge)*band*tr*(0.72+0.9*max(n3,-0.5));
  c += vec3(0.62,0.25,0.10)*band*(1.0-tr)*tr*0.85;
  c += uColB*halo*(0.6+0.8*n1)*(0.4+0.6*tr);
  // regiones de hidrogeno pegadas al plano y velos lejanos
  float hii = pow(clamp(n2*1.5-0.42,0.0,1.0),2.0)*exp(-h*h/0.05);
  c += uColC*hii*0.75*tr;
  float veil = pow(clamp(n1*1.2+0.12,0.0,1.0),2.2)*(0.35+0.65*clamp(n3+0.5,0.0,1.0));
  c += uColB*veil*0.22;
  o = vec4(max(c,0.0),1.0);
}`;
export function bakeDeepSky(renderer, tex, look, size = 768) {
  const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
  const p = new Pass(DEEP, {
    uVol: { value: tex.vol }, uFace: { value: 0 }, uN: { value: look.n }, uC: { value: look.c },
    uColA: { value: look.a }, uColB: { value: look.b }, uColC: { value: look.h },
  });
  for (let f = 0; f < 6; f++) {
    p.u.uFace.value = f;
    renderer.setRenderTarget(rt, f);
    renderer.render(p.scene, ortho);
  }
  renderer.setRenderTarget(null);
  p.material.dispose();
  return rt.texture;
}
const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

export function makeSky(tex) {
  const base = () => ({
    uRot: { value: new THREE.Matrix3() },
    uTan: { value: new THREE.Vector2(1, 1) }, uJ: { value: new THREE.Vector2(0, 0) },
    uCam: { value: new THREE.Vector3(0, 2, 30) },
    uTime: { value: 0 }, uEnv: { value: 0 },
    uPix: { value: 0.001 },
    uNoise: { value: tex.noise },
    uBlue: { value: tex.blue },
    uVol: { value: tex.vol },
    uDeep: { value: tex.deep },
    uGalGain: { value: 0.13 },
  });
  const hole = fsMaterial(BLACK_HOLE, {
    ...base(),
    uDisk: { value: 1 },
    uDop: { value: 0.42 },
    uSpin: { value: 1 },
  });
  const planet = fsMaterial(PLANET, {
    ...base(),
    uSun: { value: new THREE.Vector3(-0.3746, 0.075, -0.927).normalize() },
    uSunCol: { value: new THREE.Color(1.0, 0.96, 0.90).multiplyScalar(9) },
    uPlA: { value: new THREE.Color(0.20, 0.34, 0.48) },
    uPlB: { value: new THREE.Color(0.58, 0.66, 0.70) },
    uPlC: { value: new THREE.Color(0.80, 0.70, 0.56) },
    uAtm: { value: new THREE.Color(0.30, 0.58, 1.0) },
  });
  const tunnel = fsMaterial(TUNNEL, {
    ...base(),
    uWarp: { value: 1 },
    uFlow: { value: 0 },
    uTintA: { value: new THREE.Color(0.75, 0.86, 1.0) },
    uTintB: { value: new THREE.Color(1.0, 0.72, 0.42) },
  });
  return { hole, planet, tunnel };
}
