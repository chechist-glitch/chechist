// Montaje de la cabina: materiales, pantallas, cristales y piezas que se mueven.
import * as THREE from 'three';
import { buildCabin, LED, SILL, yHead, FLARE, ySill } from './model.js';
import { CabinLight, WIN_GLSL, winUniforms, GRID } from './light.js';
import { Screens } from './screens.js';
import { TIDE } from '../gfx/luz.js';

// color+rugosidad, metal+desgaste+grano+polvo
const PAL = [
  [0.040, 0.050, 0.058, 0.46, 0.0, 1.0, 0.5, 0.6],   // pintura oscura
  [0.255, 0.250, 0.232, 0.50, 0.0, 1.0, 0.6, 0.6],   // gris calido
  [0.016, 0.016, 0.017, 0.72, 0.0, 0.0, 0.8, 0.9],   // goma
  [0.560, 0.550, 0.530, 0.34, 1.0, 0.0, 0.7, 0.2],   // acero
  [0.760, 0.170, 0.020, 0.36, 0.0, 0.9, 0.3, 0.4],   // naranja
  [0.780, 0.450, 0.020, 0.42, 0.0, 1.0, 0.4, 0.5],   // amarillo
  [0.060, 0.034, 0.022, 0.56, 0.0, 0.0, 1.6, 0.5],   // cuero
  [0.020, 0.021, 0.023, 0.80, 0.0, 0.0, 1.2, 1.0],   // salpicadero mate
  [0.560, 0.016, 0.008, 0.26, 0.0, 0.3, 0.2, 0.3],   // rojo
  [0.600, 0.550, 0.450, 0.60, 0.0, 0.0, 0.4, 0.5],   // crema
  [0.007, 0.007, 0.008, 0.16, 0.0, 0.0, 0.1, 0.5],   // negro brillante
  [0.720, 0.480, 0.200, 0.30, 1.0, 0.0, 0.7, 0.2],   // laton
  [0.880, 0.540, 0.015, 0.24, 0.0, 0.0, 0.1, 0.25],  // pato
  [0.120, 0.100, 0.080, 0.90, 0.0, 0.0, 1.4, 0.4],
];

export function grainTexture(noise, size = 512) { // R mancha  G arañazos  B cuero  A grano
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, size, size);
  let s = 7; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 900; i++) { const x = R() * size, y = R() * size, a = R() * 6.28, l = 6 + R() * R() * 90, w = 0.4 + R() * 0.8; g.strokeStyle = `rgba(255,255,255,${0.08 + R() * 0.5})`; g.lineWidth = w; for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.quadraticCurveTo(x + ox + Math.cos(a) * l * 0.5 + R() * 6, y + oy + Math.sin(a) * l * 0.5, x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); g.stroke(); } }
  const sc = g.getImageData(0, 0, size, size).data, n = noise.image.data, d = new Uint8Array(size * size * 4);
  const cells = Array.from({ length: 24 * 24 }, () => [R(), R()]);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const k = (y * size + x) * 4, u = (x / size) * 24, v = (y / size) * 24, ix = u | 0, iy = v | 0; let a = 9, b = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const q = cells[((iy + j + 24) % 24) * 24 + ((ix + i + 24) % 24)], dx = ix + i + q[0] - u, dy = iy + j + q[1] - v, e = dx * dx + dy * dy; if (e < a) { b = a; a = e; } else if (e < b) b = e; }
    d[k] = n[k]; d[k + 1] = sc[k]; d[k + 2] = Math.min(255, (Math.sqrt(b) - Math.sqrt(a)) * 420); d[k + 3] = n[k + 3];
  }
  const t = new THREE.DataTexture(d, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 16; t.needsUpdate = true; return t;
}

function vol3D(buf, off) {
  const [a, b, c] = GRID.n, n = a * b * c * 4;
  const t = new THREE.Data3DTexture(new Uint8Array(buf.buffer, buf.byteOffset + off, n), a, b, c);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}

export class Cabin {
  constructor(engine, gi, tex) {
    this.e = engine; const scene = engine.cabin;
    const M = (this.model = buildCabin());
    this.light = new CabinLight(engine);
    const [a, b, c] = GRID.n;
    if (!gi) { gi = new Uint8Array(a * b * c * 8).fill(60); }
    this.u = {
      uPal: { value: PAL.flatMap((p) => [new THREE.Vector4(...p.slice(0, 4)), new THREE.Vector4(...p.slice(4))]) },
      uGI0: { value: vol3D(gi, 0) }, uGI1: { value: vol3D(gi, a * b * c * 4) },
      uGMin: { value: new THREE.Vector3(...GRID.min) }, uGInv: { value: new THREE.Vector3(...GRID.max.map((v, i) => 1 / (v - GRID.min[i]))) },
      uPort: { value: this.light.port.texture }, uEnv: { value: this.light.env.texture }, uGrain: { value: tex.grain },
      uGiK: { value: 1.6 }, uScreenCol: { value: new THREE.Color(0.9, 0.5, 0.25) }, uLampCol: { value: new THREE.Color(1.0, 0.56, 0.26) },
      uFlashIn: { value: new THREE.Color(0, 0, 0) }, uAlarm: { value: new THREE.Vector2(0, 0) }, uPen: { value: 0.045 }, uBlue: { value: engine.tex.blue }, uTime: { value: 0 },
      ...winUniforms(), ...engine.cabTide,
    };
    this.sun = new THREE.DirectionalLight(0xffffff, 1); this.sun.castShadow = true;
    const sh = this.sun.shadow; sh.mapSize.set(2048, 2048); Object.assign(sh.camera, { left: -1.75, right: 1.75, top: 1.35, bottom: -1.35, near: 0.2, far: 8 }); sh.bias = -0.0008; sh.normalBias = 0.004;
    scene.add(this.sun, this.sun.target);

    const mat = (this.mat = this.material());
    this.shell = this.add(new THREE.Mesh(M.shell, mat));
    // luces de botones
    this.led = new Float32Array(48).fill(1);
    this.leds = new THREE.Mesh(M.leds.geometry(), new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: { uLed: { value: this.led }, uGain: { value: 1 }, uTime: this.u.uTime, ...engine.cabTide }, side: THREE.DoubleSide,
      vertexShader: `precision highp float; in vec3 position; in vec4 aInfo; uniform mat4 viewMatrix, projectionMatrix; uniform float uLed[48], uTime; ${TIDE} out vec3 vC; void main(){ int i = int(aInfo.w*255.0+0.5); vC = aInfo.rgb*aInfo.rgb*uLed[i]; gl_Position = projectionMatrix*viewMatrix*vec4(tide(position,uTime),1.0); }`,
      fragmentShader: 'precision highp float; in vec3 vC; out vec4 o; uniform float uGain; void main(){ o = vec4(vC*uGain,1.0); }',
    }));
    scene.add(this.leds);

    // rotulos
    this.addLabels(M.decals);
    // pantallas
    this.screens = new Screens();
    this.scr = {};
    for (const k in M.screens) {
      const s = M.screens[k], g = new THREE.PlaneGeometry(s.w, s.h), t = this.screens.tex[k];
      const m = this.material({ SCREEN: 1 }, { uScr: { value: t }, uScrGain: { value: 1.5 }, uGlitch: { value: 0 } });
      const q = new THREE.Mesh(g, m); q.matrixAutoUpdate = false; q.matrix.makeBasis(s.u, s.v, s.n).setPosition(s.c); q.receiveShadow = true; scene.add(q); this.scr[k] = q;
    }
    // relojes de aguja
    this.needles = M.gauges.map((g) => {
      const f = new THREE.Mesh(new THREE.CircleGeometry(g.r * 0.93, 40), this.material({ SCREEN: 1 }, { uScr: { value: this.screens.dial(g.kind) }, uScrGain: { value: 1.0 }, uGlitch: { value: 0 } }));
      const v = new THREE.Vector3().crossVectors(g.n, g.u); f.matrixAutoUpdate = false; f.matrix.makeBasis(g.u, v, g.n).setPosition(g.c); scene.add(f);
      const nd = new THREE.Mesh(new THREE.BoxGeometry(0.0016, g.r * 0.86, 0.001).translate(0, g.r * 0.30, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 0.42, 0.08) }));
      const p = new THREE.Group(); p.matrixAutoUpdate = false; const base = new THREE.Matrix4().makeBasis(g.u, v, g.n).setPosition(g.c.clone().addScaledVector(g.n, 0.0025)); p.add(nd); scene.add(p); return { p, base, v: 0.4, t: 0.4 };
    });
    // tubos de escudo: cristal con plasma
    this.tubes = M.tubes.map((t) => {
      const h = t.a.distanceTo(t.b), g = new THREE.CylinderGeometry(t.r, t.r, h, 36, 1, true), m = new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
        uniforms: { uLevel: { value: 1 }, uTime: this.u.uTime, uNoise: { value: engine.tex.noise }, uCol: { value: new THREE.Color(0.16, 0.62, 1.0) }, uEnv: this.u.uEnv, ...engine.cabTide, uKick: { value: 0 }, uWinA: this.u.uWinA, uWinB: this.u.uWinB },
        vertexShader: `precision highp float; in vec3 position, normal; in vec2 uv; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform float uTime; ${TIDE} out vec3 vN, vW; out vec2 vU; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vN = mat3(modelMatrix)*normal; vU = uv; gl_Position = projectionMatrix*viewMatrix*vec4(tide(w.xyz,uTime),1.0); }`,
        fragmentShader: `precision highp float; precision highp samplerCube; in vec3 vN, vW; in vec2 vU; out vec4 o; uniform float uLevel, uTime, uKick; uniform sampler2D uNoise; uniform vec3 uCol; uniform samplerCube uEnv; ${WIN_GLSL}
          void main(){ vec3 n = normalize(vN), v = normalize(-vW); float f = abs(dot(n,v)); float fr = 0.04+0.96*pow(1.0-f,5.0); vec3 R = reflect(-v,n);
            vec3 c = textureLod(uEnv,R,1.0).rgb*fr*(0.05+winHit(vW,R,0.02));
            float a = vU.x*6.2831853*3.0; float w1 = texture(uNoise, vec2(vU.x*2.0+uTime*0.05, vU.y*1.2-uTime*0.35)).g, w2 = texture(uNoise, vec2(vU.x*5.0-uTime*0.11, vU.y*2.6-uTime*0.8)).r;
            float lv = smoothstep(uLevel+0.012, uLevel-0.012, vU.y+(w2-0.5)*0.03); float arc = pow(max(0.0,1.0-abs(w1-0.55)*7.0),3.0);
            vec3 pl = uCol*(0.55+1.6*w2*w2)*pow(f,0.7)+ mix(uCol,vec3(1.0),0.7)*arc*3.5*pow(f,1.5); pl += vec3(0.7,0.95,1.0)*exp(-abs(vU.y-uLevel)*90.0)*4.0*step(0.02,uLevel);
            c += pl*lv*(1.0+uKick*5.0); o = vec4(c, 0.10+0.5*(1.0-f)); }`,
      });
      const q = new THREE.Mesh(g, m); q.position.copy(t.a).lerp(t.b, 0.5); q.renderOrder = 20; scene.add(q); return q;
    });

    // piezas moviles
    const P = M.parts; this.parts = {};
    const grp = (geo, pv) => { const g = new THREE.Group(); g.position.copy(pv); const m = this.add(new THREE.Mesh(geo, mat), g); scene.add(g); return { g, m }; };
    { const w = grp(P.wheel.geo, P.wheel.pivot); w.g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), P.wheel.n); this.parts.wheel = w; }
    { const w = grp(P.lever.geo, P.lever.pivot); w.g.rotation.set(0, P.lever.yaw, 0); this.parts.lever = w; }
    for (const k of ['fireL', 'fireR']) { const w = grp(P.cap, P[k].c); w.g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), P[k].n); this.parts[k] = w; }
    this.parts.orn = grp(P.orn.geo, P.orn.pivot);
    { const w = grp(P.duck.geo, P.duck.pivot); w.g.rotation.y = P.duck.yaw; this.parts.duck = w; }
    this.sw = { x: 0, z: 0, vx: 0, vz: 0 }; this.dk = { x: 0, z: 0, vx: 0, vz: 0 };

    this.addGlass(tex.grain);
    this.leverT = 0; this.leverA = 0; this.kick = { fireL: 0, fireR: 0 }; this.objs = scene.children.filter((c) => c !== engine.lienzo);
  }
  show(on) { for (const o of this.objs) o.visible = on; }
  add(m, to) { m.castShadow = m.receiveShadow = true; (to || this.e.cabin).add(m); this.e.preC && this.e.preC.add(m); return m; }

  material(def = {}, extra = {}) {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0 }); m.defines = { ...m.defines, ...def };
    const U = this.u;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, U, extra);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        #ifndef SCREEN
          attribute vec4 aInfo;
        #endif
        varying vec4 vInfo; varying vec3 vOP, vON, vWP; varying vec2 vU; uniform float uTime; ${TIDE}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        vOP = position; vON = normal; vU = uv;
        #ifndef SCREEN
          vInfo = aInfo;
        #else
          vInfo = vec4(10.0/255.0,0.0,0.4,1.0);
        #endif`)
        .replace('#include <project_vertex>', 'vec4 wpT = modelMatrix*vec4(transformed,1.0); wpT.xyz = tide(wpT.xyz,uTime); vec4 mvPosition = viewMatrix*wpT; gl_Position = projectionMatrix*mvPosition;')
        .replace('#include <worldpos_vertex>', 'vec4 worldPosition = modelMatrix*vec4(transformed,1.0); vWP = worldPosition.xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec4 vInfo; varying vec3 vOP, vON, vWP; varying vec2 vU;
        uniform vec4 uPal[28]; uniform sampler2D uGrain, uPort, uBlue; precision highp sampler3D; uniform sampler3D uGI0, uGI1; uniform samplerCube uEnv; uniform vec3 uGMin, uGInv, uScreenCol, uLampCol, uFlashIn; uniform float uGiK, uPen, uTime; uniform vec2 uAlarm;
        #ifdef SCREEN
          uniform sampler2D uScr; uniform float uScrGain, uGlitch;
        #endif
        #ifdef DECAL
          uniform sampler2D uDecal;
        #endif
        ${WIN_GLSL}
        vec3 PORT(int k){ return texelFetch(uPort, ivec2(k,0), 0).rgb; }
        float gR, gM, gH;`)
        // sombra con penumbra: busca quien tapa y abre el filtro con la distancia
        .replace('#include <shadowmap_pars_fragment>', THREE.ShaderChunk.shadowmap_pars_fragment.replace('float getShadow(', `
          float pcss( sampler2D m, vec4 c ){
            c.xyz /= c.w; if(any(lessThan(c.xy,vec2(0.0)))||any(greaterThan(c.xy,vec2(1.0)))||c.z>1.0) return 1.0;
            c.z -= 0.0012; float a0 = texelFetch(uBlue, ivec2(gl_FragCoord.xy)&63, 0).r*6.2831853; float b = 0.0, n = 0.0;
            for(int i=0;i<14;i++){ float r = sqrt((float(i)+0.5)/14.0), a = a0+float(i)*2.39996; float d = unpackRGBAToDepth(textureLod(m, c.xy+vec2(cos(a),sin(a))*r*uPen, 0.0)); if(d<c.z){ b += d; n += 1.0; } }
            if(n<0.5) return 1.0; b /= n; float w = clamp((c.z-b)*2.6, 0.02, 1.0)*uPen; float s = 0.0;
            for(int i=0;i<26;i++){ float r = sqrt((float(i)+0.5)/26.0), a = a0+float(i)*2.39996; s += step(c.z, unpackRGBAToDepth(textureLod(m, c.xy+vec2(cos(a),sin(a))*r*w, 0.0))); }
            return s/26.0; }
          float getShadow(`))
        .replace('#include <color_fragment>', `
          int id = int(vInfo.x*255.0+0.5); vec4 A = uPal[id*2], B = uPal[id*2+1];
          vec3 an = abs(vON); vec2 tv = an.x>an.y&&an.x>an.z ? vOP.zy : an.y>an.z ? vOP.xz : vOP.xy;
          vec4 g1 = texture2D(uGrain, tv*2.3), g2 = texture2D(uGrain, tv*9.0+0.31), g3 = texture2D(uGrain, tv*26.0);
          float smu = g1.r*0.6+g2.r*0.4; float scr = max(g1.g*0.9, g2.g*0.6);
          vec3 base = A.rgb*(0.72+0.56*vInfo.z)*(0.86+0.28*smu); gR = A.w + (smu-0.5)*0.26 + (g3.a-0.5)*0.10*B.z; gM = B.x;
          float wear = B.y*smoothstep(0.62,0.30, g2.r*0.7+g1.r*0.5)*smoothstep(0.35,1.0,vInfo.y);
          wear = max(wear, B.y*smoothstep(0.55,0.9,scr)*0.35);
          base = mix(base, vec3(0.50,0.48,0.45), wear); gM = mix(gM,1.0,wear); gR = mix(gR,0.36,wear);
          gR += scr*0.12;
          float up = smoothstep(0.35,0.95,normalize(vON).y)*B.w; base = mix(base, vec3(0.21,0.185,0.155), up*0.16*smoothstep(0.30,0.75,g1.r)*(0.6+0.8*g3.a)); gR = mix(gR, 0.9, up*0.30);
          gH = (g3.a*0.6+g2.b*0.55*step(1.0,B.z)+g2.a*0.3)*B.z*0.00030 - scr*0.00010;
          #ifdef DECAL
            vec4 dc = texture2D(uDecal, vU); base = pow(dc.rgb,vec3(2.2))*0.85; diffuseColor.a = dc.a*(0.78+0.22*smu)*smoothstep(0.75,0.45,scr); gR = 0.55; gM = 0.0; gH = 0.0;
          #endif
          #ifdef SCREEN
            base = vec3(0.004); gR = 0.13+0.10*smu; gM = 0.0; gH = 0.0;
          #endif
          diffuseColor.rgb = base;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gR,0.07,1.0);')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gM;')
        .replace('#include <normal_fragment_maps>', `
          { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition); float hx = dFdx(gH), hy = dFdy(gH); vec3 r1 = cross(sy,normal), r2 = cross(normal,sx); float det = dot(sx,r1); vec3 gr = sign(det)*(hx*r1+hy*r2); normal = normalize(abs(det)*normal-clamp(gr,-abs(det)*0.6,abs(det)*0.6)); }
          vec3 wN = inverseTransformDirection(normal, viewMatrix);`)
        .replace('#include <emissivemap_fragment>', `
          #ifdef SCREEN
            vec2 su = vU; float gl = uGlitch; if(gl>0.001){ float ln = floor(su.y*46.0); float h = fract(sin(ln*91.7+floor(uTime*24.0)*13.1)*43758.5); su.x += (h-0.5)*step(1.0-gl*0.8,h)*0.22; }
            vec3 sc = texture2D(uScr, su).rgb; sc *= sc; vec2 fw = fwidth(vU*vec2(380.0,172.0)); float px = 0.80+0.20*sin(vU.y*172.0*6.2831853)*(1.0-smoothstep(0.25,0.7,fw.y));
            if(gl>0.001) sc *= 0.6+0.8*fract(sin(dot(floor(su*vec2(90.0,40.0)),vec2(12.9,78.2))+floor(uTime*30.0))*4375.0)*gl+0.4*(1.0-gl);
            totalEmissiveRadiance += (sc*px+vec3(0.0035,0.0035,0.0045))*uScrGain;
          #endif`)
        .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] )', 'pcss( directionalShadowMap[ i ], vDirectionalShadowCoord[ i ] )'))
        .replace('#include <lights_fragment_maps>', `
          vec3 gp = (vWP+wN*0.075-uGMin)*uGInv; vec4 G0 = texture(uGI0,gp), G1 = texture(uGI1,gp);
          vec3 E = G0.r*PORT(0)+G0.g*PORT(1)+G0.b*PORT(2)+G0.a*PORT(3)+G1.r*PORT(4)+G1.g*PORT(5);
          float open = dot(G0,vec4(1.0))+G1.r+G1.g;
          E += uFlashIn*open*0.55;
          float own = vInfo.w; irradiance += (E*PI*uGiK + G1.b*uScreenCol + G1.a*uLampCol*(0.35+0.65*max(wN.y,0.0)))*own;
          irradiance += vec3(1.0,0.07,0.02)*(uAlarm.x*max(0.15+0.85*dot(wN,normalize(vec3(-1.05,0.36,-0.45)-vWP)),0.0)+uAlarm.y*max(0.15+0.85*dot(wN,normalize(vec3(1.05,0.36,-0.45)-vWP)),0.0));
          vec3 vR = inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix); float wh = winHit(vWP, vR, roughnessFactor*0.8);
          vec3 inn = (E*0.10+G1.b*uScreenCol*0.10+G1.a*uLampCol*0.16);
          radiance += mix(inn, min(textureLod(uEnv, vR, roughnessFactor*5.5).rgb,vec3(40.0))+uFlashIn*0.4, wh)*own; iblIrradiance += E*uGiK*PI*own;`);
      m.userData.s = s;
    };
    m.customProgramCacheKey = () => 'cab' + JSON.stringify(def);
    return m;
  }

  addLabels(list) {
    const W = 1024, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); let x = 6, y = 6; const px = 46;
    const P = [], N = [], U = [], A = [], I = []; g.textBaseline = 'top';
    for (const d of list) {
      g.font = `${d.w || 700} ${px}px "Saira Condensed", "Arial Narrow", sans-serif`; const w = Math.ceil(g.measureText(d.txt).width) + 8;
      if (x + w > W) { x = 6; y += px + 14; }
      g.fillStyle = d.ink || '#e9e2d2'; g.fillText(d.txt, x + 4, y + 4);
      const h = d.h * 1.3, ww = (h * w) / (px + 8), k = P.length / 3, n = new THREE.Vector3().crossVectors(d.u, d.v).normalize();
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const q = d.c.clone().addScaledVector(d.u, (i * ww) / 2).addScaledVector(d.v, (j * h) / 2).addScaledVector(n, 0.0009);
        P.push(q.x, q.y, q.z); N.push(n.x, n.y, n.z); U.push((x + (i + 1) * 0.5 * w) / W, 1 - (y + (1 - (j + 1) * 0.5) * (px + 8)) / H); A.push(9 / 255, 0, 0.6, 1);
      }
      I.push(k, k + 1, k + 2, k, k + 2, k + 3); x += w + 8;
    }
    const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); b.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); b.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); b.setAttribute('aInfo', new THREE.Float32BufferAttribute(A, 4)); b.setIndex(I);
    const t = new THREE.CanvasTexture(c); t.anisotropy = 16;
    const m = this.material({ DECAL: 1 }, { uDecal: { value: t } }); m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2;
    const q = new THREE.Mesh(b, m); q.receiveShadow = true; q.renderOrder = 5; this.e.cabin.add(q);
  }

  // cristales: reflejo de las pantallas, polvo y arañazos que prenden cuando les da la luz
  addGlass(grain) {
    const P = [], N = [], U = [], I = [];
    for (let i = 0; i < 5; i++) {
      const a = SILL[i], b = SILL[i + 1], y0 = i === 0 || i === 4 ? -0.40 : -0.32, k = P.length / 3; const f = (p, q) => (q === 0 || q === 5 ? 1 : FLARE);
      const A = [[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0] * FLARE, yHead, b[1] * f(b, i + 1)], [a[0] * FLARE, yHead, a[1] * f(a, i)]]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = new THREE.Vector3(b[0] - a[0], 0, b[1] - a[1]).cross(new THREE.Vector3(0, 1, 0)).normalize(); if (n.x * (a[0] + b[0]) + n.z * (a[1] + b[1]) > 0) n.negate();
      A.forEach((q, j) => { P.push(...q); N.push(n.x, n.y, n.z); U.push((j === 1 || j === 2 ? l : 0) + i * 1.7, j > 1 ? 0.78 : 0); }); I.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
    const S = this.model.screens, R = ['main', 'radar', 'casco', 'tiroI', 'tiroD'];
    this.glass = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: {
        uGrain: { value: grain }, uL: { value: new THREE.Vector3(0, 0, -1) }, uLC: { value: new THREE.Color(1, 1, 1) }, uPort: this.u.uPort, uCrack: { value: 0 }, uTime: this.u.uTime, uFlashIn: this.u.uFlashIn, ...this.e.cabTide, uShield: { value: new THREE.Vector4(0, 0, -1, 0) },
        uT: { value: R.map((k) => this.screens.tex[k]) }, uC: { value: R.map((k) => S[k].c) }, uX: { value: R.map((k) => S[k].u.clone().multiplyScalar(2 / S[k].w)) }, uY: { value: R.map((k) => S[k].v.clone().multiplyScalar(2 / S[k].h)) }, uNn: { value: R.map((k) => S[k].n) },
      },
      vertexShader: `uniform float uTime; ${TIDE} out vec3 vW, vN; out vec2 vU; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vN = normal; vU = uv; gl_Position = projectionMatrix*viewMatrix*vec4(tide(w.xyz,uTime),1.0); }`,
      fragmentShader: `precision highp float; in vec3 vW, vN; in vec2 vU; out vec4 o; uniform sampler2D uGrain, uPort, uT[5]; uniform vec3 uL, uLC, uC[5], uX[5], uY[5], uNn[5], uFlashIn; uniform float uCrack, uTime; uniform vec4 uShield;
        vec3 scr(int i, vec2 q){ if(i==0) return textureLod(uT[0],q,3.0).rgb; if(i==1) return textureLod(uT[1],q,3.0).rgb; if(i==2) return textureLod(uT[2],q,3.0).rgb; if(i==3) return textureLod(uT[3],q,3.0).rgb; return textureLod(uT[4],q,3.0).rgb; }
        float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
        void main(){
          vec3 v = normalize(vW), n = normalize(vN); vec3 R = reflect(v,n); float cs = abs(dot(v,n)); float F = 0.045+0.955*pow(1.0-cs,5.0);
          vec3 c = vec3(0.0);
          for(int i=0;i<5;i++){ float d = dot(R,uNn[i]); if(d<-1e-3){ float t = dot(uC[i]-vW,uNn[i])/d; if(t>0.0){ vec3 h = vW+R*t-uC[i]; vec2 q = vec2(dot(h,uX[i]),dot(h,uY[i])); float m = smoothstep(1.06,0.94,abs(q.x))*smoothstep(1.06,0.94,abs(q.y)); if(m>0.0){ vec3 s = scr(i,q*0.5+0.5); c += s*s*m*F*1.6; } } } }
          vec4 a = texture(uGrain, vU*1.1), b = texture(uGrain, vU*4.3+0.2), e = texture(uGrain, vU*13.0);
          float dust = smoothstep(0.78,0.95,e.a)*0.9+smoothstep(0.62,0.95,b.a*0.7+e.a*0.3)*0.15; float smear = smoothstep(0.40,0.80,texture(uGrain,vec2(vU.x*0.35+vU.y*0.18,vU.y*1.3)).r*0.6+b.r*0.4);
          float edge = smoothstep(0.10,0.0,min(vU.y,0.78-vU.y));
          float ph = max(dot(v,uL),0.0); float f1 = pow(ph,10.0), f2 = pow(ph,90.0);
          // arañazos: solo brillan los que quedan en circulo alrededor de la luz
          vec3 up = vec3(0.0,1.0,0.0); vec2 rel = vec2(dot(v-uL*dot(v,uL),normalize(cross(up,uL))), dot(v-uL*dot(v,uL),up)); float an = atan(rel.y,rel.x);
          float sc = max(texture(uGrain, vec2(an*0.9, length(rel)*2.2)).g, texture(uGrain, vec2(an*1.7+0.4, length(rel)*4.6)).g*0.7);
          c += uLC*(dust*(0.0012+0.012*f1+0.09*f2) + smear*(0.00012+0.0011*f1+0.006*f2) + sc*(0.0014*f1+0.030*f2) + edge*0.0016*f1);
          c += (dust*0.0012+smear*0.00012)*(texelFetch(uPort,ivec2(0,0),0).rgb+texelFetch(uPort,ivec2(1,0),0).rgb);
          c += uFlashIn*(dust*0.05+smear*0.012+0.004);
          float al = dust*0.06+smear*0.006+edge*0.10;
          // grietas
          if(uCrack>0.0){ vec2 q = vU*7.0; vec2 ip = floor(q); float d1 = 9.0,d2 = 9.0; for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g2 = vec2(i,j); vec2 r = g2+vec2(hash(ip+g2),hash(ip+g2+7.7))-fract(q); float dd = dot(r,r); if(dd<d1){ d2=d1; d1=dd; } else if(dd<d2) d2=dd; } float cr = smoothstep(0.012,0.0,sqrt(d2)-sqrt(d1))+0.35*smoothstep(0.05,0.0,sqrt(d2)-sqrt(d1))*step(0.75,hash(ip+3.3)); vec2 cc = vec2(1.7*2.0+1.05,0.52); float rg = smoothstep(uCrack*0.55,uCrack*0.12,length((vU-cc)*vec2(1.0,1.3))+0.12*a.r); c += cr*rg*(uLC*(0.004+0.10*f1)+vec3(0.022)+uFlashIn*0.05); al += cr*rg*0.30; }
          o = vec4(c, clamp(al,0.0,1.0));
        }`,
    });
    const q = new THREE.Mesh(g, this.glass); q.renderOrder = 30; this.e.cabin.add(q);
  }

  // s: estado del juego que afecta a la cabina
  update(dt, s) {
    const u = this.u, P = this.parts, M = this.model.parts, t = this.e.time; u.uTime.value = t;
    // volante: pesado, con holgura
    this.wh = (this.wh || 0) + ((s.steer || 0) * -1.5 - (this.wh || 0)) * Math.min(1, dt * 5);
    P.wheel.m.rotation.z = this.wh;
    this.leverT = s.lever ?? 0; this.leverA += (this.leverT - this.leverA) * Math.min(1, dt * 14);
    P.lever.m.rotation.x = -0.62 + this.leverA * 1.30;
    for (const k of ['fireL', 'fireR']) { this.kick[k] = Math.max(0, this.kick[k] - dt * 6); P[k].m.position.z = -0.013 * this.kick[k]; }
    // colgante y pato: pendulos movidos por las fuerzas de la nave
    const gx = s.gx || 0, gz = s.gz || 0, st = Math.min(dt, 0.03), w = this.sw, d = this.dk;
    w.vx += (-w.x * 70 - w.vx * 1.3 - gx * 60) * st; w.vz += (-w.z * 70 - w.vz * 1.3 + gz * 60) * st; w.x += w.vx * st; w.z += w.vz * st;
    P.orn.g.rotation.set(THREE.MathUtils.clamp(w.z, -1, 1), 0.5 + w.x * 0.8 + Math.sin(t * 0.7) * 0.15, THREE.MathUtils.clamp(w.x, -1, 1));
    d.vx += (-d.x * 900 - d.vx * 9 - gx * 260) * st; d.vz += (-d.z * 900 - d.vz * 9 + gz * 260) * st; d.x += d.vx * st; d.z += d.vz * st;
    P.duck.g.rotation.set(THREE.MathUtils.clamp(d.z, -0.35, 0.35), M.duck.yaw, THREE.MathUtils.clamp(d.x, -0.35, 0.35));
    // agujas
    const nv = s.needles || [0.6, 0.4, 0.5, 0.7];
    this.needles.forEach((n, i) => { n.v += (nv[i] + Math.sin(t * (7 + i * 3)) * 0.008 - n.v) * Math.min(1, dt * 6); n.p.matrix.copy(n.base).multiply(this._r || (this._r = new THREE.Matrix4())); n.p.matrix.copy(n.base).multiply(new THREE.Matrix4().makeRotationZ(2.2 - n.v * 4.4)); });
    // luces
    const L = this.led; const on = (id, v) => (L[id] = v);
    for (let i = 0; i < 10; i++) L[LED.ruido + i] = Math.sin(t * (1.1 + i * 0.37) + i * 5) > 0.2 ? 2.4 : 0.05;
    L[LED.fijo] = 1.7; on(LED.techo, 7 * (s.lamp ?? 1)); on(LED.radio, 2.6 + (s.talk ? Math.sin(t * 40) * 0.8 : 0));
    on(LED.listo, s.ready ? 6 + 5 * Math.sin(t * 9) : 0.12); on(LED.boton, 1.2 + 4 * (s.parry || 0)); on(LED.casco, s.hull < 0.35 ? (Math.sin(t * 9) > 0 ? 6 : 0.2) : 0.25);
    const al = s.alarm || [0, 0], bl = Math.pow(0.5 + 0.5 * Math.sin(t * 13), 2); on(LED.alarmaI, 0.15 + al[0] * bl * 26); on(LED.alarmaD, 0.15 + al[1] * bl * 26); u.uAlarm.value.set(al[0] * bl * 1.1, al[1] * bl * 1.1);
    const am = s.ammo || [6, 6]; for (let i = 0; i < 6; i++) { on(LED.bala + i, i < am[0] ? 3.2 : 0.06); on(LED.bala + 6 + i, i < am[1] ? 3.2 : 0.06); }
    this.tubes.forEach((q, i) => { const lv = THREE.MathUtils.clamp((s.shield ?? 1) * 3 - i, 0, 1); const m = q.material.uniforms; m.uLevel.value += (lv - m.uLevel.value) * Math.min(1, dt * 7); m.uKick.value = s.parry || 0; });
    u.uLampCol.value.setRGB(1.0, 0.56, 0.26).multiplyScalar(1.5 * (s.lamp ?? 1));
    u.uScreenCol.value.setRGB(0.95, 0.60, 0.34).multiplyScalar(0.9);
    if (s.flash) u.uFlashIn.value.copy(s.flash); else u.uFlashIn.value.setRGB(0, 0, 0);
    const gl = s.glitch || 0; for (const k in this.scr) this.scr[k].material.userData.s && (this.scr[k].material.userData.s.uniforms.uGlitch.value = gl);
    this.glass.uniforms.uCrack.value = s.crack || 0;
  }
  // direccion y color de la luz principal, en el marco de la cabina
  setSun(dir, col, pen) {
    this.sun.position.copy(dir).multiplyScalar(4); this.sun.target.position.set(0, 0, 0); this.sun.color.copy(col); this.sun.intensity = 1; this.u.uPen.value = pen; this.glass.uniforms.uL.value.copy(dir); this.glass.uniforms.uLC.value.copy(col);
    this.sun.updateMatrixWorld(); this.sun.target.updateMatrixWorld();
  }
}
export { LED };
