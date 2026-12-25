// Material de casco: chapa a dos escalas, pintura de carreras con desgaste, luces dinamicas y barrido de luz en el salto.
import * as THREE from 'three';

export const shared = {
  uPA: { value: null }, uPB: { value: null },
  uFlashP: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 0, 1)) },  // xyz en mundo, w radio
  uFlashC: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) },
  uWarp: { value: 0 }, uFlow: { value: 0 }, uTime: { value: 0 },
  uNoise: { value: null },
  uEnvC: { value: null }, uEnvM: { value: new THREE.Matrix3() }, uEnvK: { value: 0 },
  uBounceDir: { value: new THREE.Vector3(0, -1, 0) }, uBounceCol: { value: new THREE.Color(0, 0, 0) },
};

export function hullMaterial(o = {}) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.0, envMapIntensity: o.env ?? 1 });
  const u = {
    uC1: { value: new THREE.Color(o.c1 ?? 0xe8e4dc) }, uC2: { value: new THREE.Color(o.c2 ?? 0xd8400c) }, uC3: { value: new THREE.Color(o.c3 ?? 0x14161a) },
    uSide: { value: o.side ?? null }, uTop: { value: o.top ?? null }, uNum: { value: o.num ?? null },
    uExt: { value: new THREE.Vector4(-12.6, 23.4, -1.45, 2.9) },   // z0, largo, y0, alto de la pintura lateral
    uNumR: { value: new THREE.Vector4(-6.2, 3.1, 0.0, 0.62) },     // centro z, semilargo, centro y, semialto del dorsal
    uTopR: { value: new THREE.Vector4(2.5, 0, 0, 0) },
    uEngZ: { value: 8.6 }, uEngC: { value: new THREE.Color(0, 0, 0) },
    uTr: { value: new THREE.Vector4(0, 1, 0, 0) },
    uHeat: { value: 0 }, uScale: { value: o.scale ?? 1 },
  };
  m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aInfo; varying vec3 vOP; varying vec3 vON; varying vec4 vInfo; varying vec3 vWP; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal; vInfo = aInfo;')
      .replace('#include <worldpos_vertex>', `
        vec4 worldPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          worldPosition = instanceMatrix * worldPosition;
        #endif
        worldPosition = modelMatrix * worldPosition;
        vWP = worldPosition.xyz;
        vec3 wn = objectNormal;
        #ifdef USE_INSTANCING
          wn = mat3(instanceMatrix) * wn;
        #endif
        vWN = normalize(mat3(modelMatrix) * wn);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vOP; varying vec3 vON; varying vec4 vInfo; varying vec3 vWP; varying vec3 vWN;
        uniform mat3 normalMatrix;
        uniform sampler2D uPA, uPB, uSide, uTop, uNum, uNoise;
        uniform vec3 uC1, uC2, uC3, uEngC; uniform vec4 uExt, uNumR, uTopR;
        uniform vec4 uFlashP[6]; uniform vec3 uFlashC[6];
        uniform float uWarp, uFlow, uTime, uEngZ, uHeat, uScale; uniform vec4 uTr;
        uniform vec3 uBounceDir, uBounceCol; uniform samplerCube uEnvC; uniform mat3 uEnvM; uniform float uEnvK;
        float gAO; vec3 gAlb; vec3 gN;`)
      .replace('#include <color_fragment>', `
        vec3 an = abs(vON); vec2 tuv; vec3 tT, tB; int ax;
        if(an.x>an.y && an.x>an.z){ tuv = vOP.zy; tT = vec3(0.,0.,1.); tB = vec3(0.,1.,0.); ax = 0; }
        else if(an.y>an.z){ tuv = vOP.zx; tT = vec3(0.,0.,1.); tB = vec3(1.,0.,0.); ax = 1; }
        else { tuv = vOP.xy; tT = vec3(1.,0.,0.); tB = vec3(0.,1.,0.); ax = 2; }
        tuv *= uScale;
        vec4 a1 = texture2D(uPA, tuv*0.52), a2 = texture2D(uPA, tuv*2.3+0.37);
        vec4 b1 = texture2D(uPB, tuv*0.52), b2 = texture2D(uPB, tuv*2.3+0.37);
        float mech = step(0.3, vInfo.w)*step(vInfo.w, 0.7), metal = step(0.7, vInfo.w);
        vec3 pn = vON + (tT*(a1.x-0.5) + tB*(a1.y-0.5))*1.05 + (tT*(a2.x-0.5) + tB*(a2.y-0.5))*0.95;
        gN = normalize(pn);
        gAO = mix(1.0, b1.x, 0.92)*mix(1.0, b2.x, 0.72);
        float grime = b1.z*0.6 + b2.z*0.4, fine = a2.z-0.5, big = a1.z-0.5;
        // metal desnudo
        vec3 base = vec3(0.180,0.188,0.200)*(1.0+big*1.0+fine*0.6)*(0.55+0.85*vInfo.x);
        base = mix(base, vec3(0.045,0.048,0.054)*(0.7+0.9*vInfo.x+fine), mech);
        base = mix(base, vec3(0.50,0.49,0.47)*(0.55+0.6*vInfo.x), metal);
        float rough = mix(0.60, 0.42, metal) + (a1.w-0.5)*0.30 + (a2.w-0.5)*0.22;
        float mtl = mix(0.55, 1.0, metal); mtl = mix(mtl, 0.35, mech);
        // pintura de carreras
        #ifdef LIVERY
        if(vInfo.y>0.02){
          vec4 k = vec4(0.0); float inNum = 0.0, nm = 0.0;
          float zz = (vOP.z-uExt.x)/uExt.y;
          if(ax==1 || an.y>0.80){
            vec2 q = vec2(vOP.x/uTopR.x*0.5+0.5, zz);
            k = texture2D(uTop, vec2(q.x, 1.0-q.y));
          } else {
            vec2 q = vec2(zz, (vOP.y-uExt.z)/uExt.w);
            k = texture2D(uSide, q);
            float sg = vON.x>0.0 ? -1.0 : 1.0;
            vec2 w = vec2(sg*(vOP.z-uNumR.x)/uNumR.y, (vOP.y-uNumR.z)/uNumR.w)*0.5+0.5;
            if(all(greaterThan(w,vec2(0.0))) && all(lessThan(w,vec2(1.0)))){ vec4 t = texture2D(uNum, w); nm = t.a; k = mix(k, vec4(t.rgb,1.0), t.a); }
          }
          float chip = texture2D(uNoise, tuv*1.9).b*0.55+texture2D(uNoise, tuv*6.3).a*0.45; float wear = smoothstep(0.60,0.74, chip + (1.0-gAO)*0.30 + (texture2D(uNoise, tuv*0.21).r-0.5)*0.42);
          float mask = k.a*vInfo.y*(1.0-wear*0.92);
          vec3 pc = (uC1*k.r + uC2*k.g + uC3*k.b)/max(k.r+k.g+k.b, 0.001);
          pc *= 0.86+0.24*big+0.20*fine;
          float drip = texture2D(uNoise, vec2(tuv.x*0.09, tuv.y*2.1)).g*0.55+texture2D(uNoise, vec2(tuv.x*0.025+0.3, tuv.y*0.7)).r*0.55; pc *= 0.82*mix(1.0, 0.44, smoothstep(0.50,0.95,drip+(1.0-gAO)*0.25)); pc = mix(pc, vec3(dot(pc,vec3(0.33)))*vec3(1.0,0.95,0.88), 0.20+0.30*smoothstep(0.5,0.9,grime));
          base = mix(base, pc, mask); mtl = mix(mtl, 0.0, mask); rough = mix(rough, 0.36+(a2.w-0.5)*0.34+(a1.w-0.5)*0.20, mask);
        }
        #endif
        base *= mix(0.42,1.0,gAO);
        diffuseColor.rgb = base; gAlb = base;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rough, 0.16, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mtl;')
      .replace('#include <normal_fragment_maps>', `
        #ifdef USE_INSTANCING
          vec3 wnn = normalize(vWN + (gN - vON)*0.8); normal = normalize((viewMatrix*vec4(wnn,0.0)).xyz);
        #else
          normal = normalize(normalMatrix*gN);
        #endif
        vec3 wN = inverseTransformDirection(normal, viewMatrix);`)
      .replace('#include <emissivemap_fragment>', `
        // ventanillas de la textura
        float win = (b2.y*0.75+b1.y*0.35)*(1.0-metal)*(1.0-mech)*step(0.35,vInfo.x);
        totalEmissiveRadiance += mix(vec3(1.0,0.74,0.42), vec3(0.75,0.88,1.0), step(0.62,fract(a2.z*37.0)))*win*2.6;
        totalEmissiveRadiance += vec3(1.0,0.30,0.06)*vInfo.z*vInfo.z*14.0*uHeat*(0.55+0.6*b2.w);
        // reflejo de los motores en la popa
        float ez = max(0.0, vOP.z-uEngZ+3.2); totalEmissiveRadiance += gAlb*uEngC*max(gN.z*0.8+0.2,0.0)*smoothstep(0.0,3.4,ez)*0.9;
        // focos ambar que bañan la zanja de los cañones
        if(uTr.w>0.5 && abs(vOP.x)>1.2 && vOP.y<uTr.z+0.10 && vOP.y>uTr.z-0.62){
          float i0 = clamp(floor((vOP.z-uTr.x)/uTr.y+0.5),0.0,uTr.w-1.0); vec2 q = vec2(vOP.z-uTr.x-i0*uTr.y, vOP.y-uTr.z);
          float cone = exp(-pow(q.x/(0.15+max(-q.y,0.0)*0.55),2.0)*1.6); totalEmissiveRadiance += gAlb*vec3(1.0,0.45,0.14)*cone*7.5/(1.0+q.y*q.y*26.0)*smoothstep(0.10,-0.02,q.y)*(0.35+0.65*max(gN.y+0.75*abs(gN.x),0.0))*gAO;
        }
        // fogonazos y explosiones cercanas
        for(int i=0;i<6;i++){
          vec3 L = uFlashP[i].xyz-vWP; float d2 = dot(L,L), R = uFlashP[i].w;
          float at = 1.0/(1.0+d2/(R*R)); at *= at;
          totalEmissiveRadiance += gAlb*uFlashC[i]*at*(0.18+0.82*max(dot(wN,L)/sqrt(d2+1e-4),0.0));
        }
        // rebote grande del entorno (disco, planeta)
        totalEmissiveRadiance += gAlb*uBounceCol*pow(max(dot(wN,-uBounceDir)*0.5+0.5,0.0),1.6)*gAO;
        if(uWarp>0.001){
          // en el salto la luz corre por el casco de proa a popa
          float a = atan(vWP.y, vWP.x)*0.95493;
          float f1 = texture2D(uNoise, vec2(vWP.z*0.010-uFlow*0.9, a*0.50)).g, f2 = texture2D(uNoise, vec2(vWP.z*0.031-uFlow*2.1, a*1.7+0.3)).r;
          float pul = pow(clamp(f1*0.8+f2*0.5-0.46,0.0,1.0),2.4)*13.0;
          vec3 R = reflect(normalize(vWP-cameraPosition), wN);
          float st = pow(texture2D(uNoise, vec2(atan(R.y,R.x)*1.9, R.z*0.06-uFlow*1.6)).g, 5.0);
          vec3 wc = mix(vec3(0.62,0.80,1.15), vec3(1.15,0.78,0.48), f2);
          totalEmissiveRadiance += (gAlb*wc*pul*(0.12+0.88*pow(max(-wN.z*0.8+wN.y*0.35,0.0),1.2)) + wc*st*(0.15+pul)*1.1*(1.0-rough))*uWarp*gAO;
        }`)
      .replace('#include <lights_fragment_maps>', `
        if(uEnvK>0.0){ vec3 vR = inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix);
          irradiance += min(textureLod(uEnvC, uEnvM*wN, 5.0).rgb,vec3(20.0))*PI*uEnvK; vec3 rr = min(textureLod(uEnvC, uEnvM*vR, 0.5+roughnessFactor*5.0).rgb,vec3(30.0))*uEnvK; radiance += rr*mix(0.55,1.0,gAO); iblIrradiance += rr; }
      `)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= gAO; reflectedLight.indirectSpecular *= gAO*0.9; reflectedLight.directDiffuse *= mix(1.0,gAO,0.70); reflectedLight.directSpecular *= mix(0.25,1.0,gAO);');
    m.userData.shader = s;
  };
  if (o.side) m.defines = { ...(m.defines || {}), LIVERY: 1 };
  m.customProgramCacheKey = () => 'casco' + (o.side ? 'L' : '');
  return m;
}

// Ventanas, faros y luces fijas: color por vertice, HDR
export function glowMaterial() {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { uGain: { value: 1 }, uTime: shared.uTime },
    vertexShader: `precision highp float; in vec3 position; in vec4 aInfo; uniform mat4 modelViewMatrix, projectionMatrix; out vec4 vC; void main(){ vC = aInfo; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `precision highp float; in vec4 vC; out vec4 o; uniform float uGain; void main(){ o = vec4(vC.rgb*vC.a*vC.a*60.0*uGain, 1.0); }`,
  });
}
