// Motor de imagen: cielo -> espacio -> cabina -> revelado. Todo en HDR hasta el ultimo paso.
import * as THREE from 'three';
import { fsMaterial, fsQuad, Pass } from './gfx/pass.js';
import { makeNoise2D, makeNoise3D, makeBlueNoise } from './gfx/noise.js';
import { makeSky, bakeDeepSky } from './gfx/sky.js';
import { makeStars, makeLineField } from './gfx/stars.js';
import { Post, RT } from './gfx/post.js';

const SKY_BLIT = /* glsl */ `
in vec2 vUv; out vec4 o; uniform sampler2D tSky; uniform vec2 uSz; uniform float uCubic, uClamp;
void main(){
  if(uCubic<0.5){ o = texture(tSky,vUv); o = vec4(min(o.rgb,vec3(uClamp)), o.a*0.5); return; }
  vec2 p = vUv*uSz-0.5, f = fract(p); p -= f;
  vec2 w0=(1.0-f)*(1.0-f)*(1.0-f)/6.0, w1=(4.0-6.0*f*f+3.0*f*f*f)/6.0, w3=f*f*f/6.0, w2=1.0-w0-w1-w3;
  vec2 s0=w0+w1, s1=w2+w3; vec2 a=(p-0.5+w1/s0)/uSz, b=(p+1.5+w3/s1)/uSz;
  a += 0.5/uSz*vec2(0.0); 
  o = (texture(tSky,a+0.0/uSz)*s0.x + texture(tSky,vec2(b.x,a.y))*s1.x)*s0.y + (texture(tSky,vec2(a.x,b.y))*s0.x + texture(tSky,b)*s1.x)*s1.y;
  o = vec4(min(o.rgb,vec3(uClamp)), o.a*0.5);
}`;

// El espacio visto desde la cabina: desenfoque radial con la velocidad y recorte suave para que los bordes no sierren
const SPACE_BLIT = /* glsl */ `
in vec2 vUv; out vec4 o; uniform sampler2D tSpace, tBlue; uniform vec2 uVan, uAsp; uniform float uBlur, uClamp, uWob, uTime;
void main(){
  vec2 u = vUv;
  if(uWob>0.0){ vec2 q=(u-0.5)*uAsp; float r=length(q); u += q/uAsp*sin(r*26.0-uTime*30.0)*uWob*0.012; }
  vec3 c;
  if(uBlur<=0.0005) c = min(texture(tSpace,u).rgb,vec3(uClamp));
  else {
    float j = texelFetch(tBlue, ivec2(gl_FragCoord.xy)&63,0).r;
    vec2 d = (u-uVan); float r = length(d*uAsp);
    d *= uBlur*smoothstep(0.03,0.9,r);
    vec3 s = vec3(0.0); 
    for(int i=0;i<14;i++){ float t=(float(i)+j)/14.0; s += min(textureLod(tSpace,u-d*t,0.0).rgb,vec3(uClamp*2.0)); }
    c = min(s/14.0,vec3(uClamp));
  }
  o = vec4(c,0.0);
}`;

export class Engine {
  constructor(canvas, opts = {}) {
    const r = (this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, alpha: false, depth: false, stencil: false,
      powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.keep,
    }));
    r.autoClear = false;
    r.toneMapping = THREE.NoToneMapping;
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = false;
    r.setPixelRatio(1);
    this.tex = { noise: makeNoise2D(512), vol: makeNoise3D(64), blue: makeBlueNoise(64) };
    this.galN = new THREE.Vector3(0.36, 0.84, 0.40).normalize();
    const galC = new THREE.Vector3(0.55, -0.1, -0.83);
    galC.addScaledVector(this.galN, -galC.dot(this.galN)).normalize();
    this.tex.deep = bakeDeepSky(r, this.tex, {
      n: this.galN, c: galC,
      a: new THREE.Color(0.80, 0.84, 1.0), b: new THREE.Color(0.16, 0.24, 0.46), h: new THREE.Color(0.95, 0.22, 0.30),
    });
    this.sky = makeSky(this.tex);
    this.skyPass = {};
    for (const k in this.sky) {
      const s = new THREE.Scene();
      s.add(fsQuad(this.sky[k]));
      this.skyPass[k] = s;
    }
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.space = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.05, 9000);
    this.cabin = new THREE.Scene();
    this.cabCam = new THREE.PerspectiveCamera(55, 16 / 9, 0.03, 30);

    this.skyBlit = fsMaterial(SKY_BLIT, { tSky: { value: null }, uSz: { value: new THREE.Vector2() }, uCubic: { value: 0 }, uClamp: { value: 9 } });
    this.space.add(fsQuad(this.skyBlit, -1000));
    this.stars = makeStars(12000, this.galN);
    this.space.add(this.stars);
    this.dust = makeLineField(1500, { rMin: 0.8, rMax: 26, depth: 150, back: 14, seed: 4, gain: 0.8 });
    this.space.add(this.dust);
    this.warp = makeLineField(5200, { rMin: 2.2, rMax: 90, depth: 900, back: 60, seed: 9, warm: 0.28, gain: 3 });
    this.warp.visible = false;
    this.space.add(this.warp);

    this.spaceBlit = fsMaterial(SPACE_BLIT, {
      tSpace: { value: null }, tBlue: { value: this.tex.blue }, uVan: { value: new THREE.Vector2(0.5, 0.5) }, uAsp: { value: new THREE.Vector2(1, 1) },
      uBlur: { value: 0 }, uClamp: { value: 9 }, uWob: { value: 0 }, uTime: { value: 0 },
    });
    this.cabin.add(fsQuad(this.spaceBlit, -1000));

    this.post = new Post(r, this.tex);
    this.zone = 'hole';
    this.shipQ = new THREE.Quaternion();
    this.skyQ = new THREE.Quaternion();   // marco del cielo respecto a la pista
    this.skyCam = new THREE.Vector3(0, 2.4, 34);
    this.look = { expo: 1, bloom: 0.09, streak: 0.05, shaft: 0.0, flash: 0, ca: 0.0016, blur: 0, red: 0, lightUv: new THREE.Vector2(0.5, 0.5) };
    this.warpAmt = 0;
    this.time = 0;
    this.travel = 0;
    this.skyScale = opts.skyScale ?? 1;
    this.samples = opts.samples ?? 4;
    this._m4 = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._v = new THREE.Vector3();
  }

  resize(w, h, scale = 1) {
    this.cssW = w; this.cssH = h;
    const W = Math.max(320, Math.round(w * scale)), H = Math.max(180, Math.round(h * scale));
    if (W === this.W && H === this.H) return;
    this.W = W; this.H = H;
    this.renderer.setSize(W, H, false);
    for (const t of [this.rtSky, this.rtSpace, this.rtMain]) t && t.dispose();
    this.rtSky = RT(W * this.skyScale, H * this.skyScale);
    this.rtSpace = RT(W, H, { depthBuffer: true, samples: this.samples });
    this.rtMain = RT(W, H, { depthBuffer: true, samples: this.samples });
    this.rtMain.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
    this.rtMain.depthTexture.format = THREE.DepthFormat; this.rtMain.depthTexture.minFilter = this.rtMain.depthTexture.magFilter = THREE.NearestFilter;
    for (const t of this.rtAir || []) t.dispose();
    this.rtAir = [RT(W >> 1, H >> 1), RT(W >> 1, H >> 1)];
    this.post.resize(W, H);
    this.cam.aspect = this.cabCam.aspect = w / h;
    this.spaceBlit.uniforms.uAsp.value.set(w / h, 1);
  }

  setFov(f) {
    // en pantallas estrechas se abre el campo para no perder los lados
    const a = this.cam.aspect; if (a < 1.35) f = Math.min(100, (360 / Math.PI) * Math.atan((Math.tan((f * Math.PI) / 360) * 1.35) / a));
    this.cam.fov = this.cabCam.fov = f;
    this.cam.updateProjectionMatrix();
    this.cabCam.updateProjectionMatrix();
  }

  render(out = null) {
    const r = this.renderer, cam = this.cam;
    cam.updateMatrixWorld();
    const ty = Math.tan((cam.fov * Math.PI) / 360), tx = ty * cam.aspect;
    const mat = this.sky[this.zone];
    const u = mat.uniforms;
    // camara -> cielo
    this._q.copy(this.skyQ).invert().multiply(cam.quaternion);
    this._m4.makeRotationFromQuaternion(this._q);
    u.uRot.value.setFromMatrix4(this._m4);
    u.uTan.value.set(tx, ty);
    u.uPix.value = (2 * ty) / this.rtSky.height;
    u.uCam.value.copy(this.skyCam);
    u.uTime.value = this.time;
    if (this.zone === 'tunnel') { u.uFlow.value = this.travel * 0.05; u.uWarp.value = this.warpAmt; }

    // estrellas
    const s = this.stars.material.uniforms;
    s.uToCam.value.setFromMatrix4(this._m4).transpose();
    s.uProj.value.set(1 / tx, 1 / ty);
    s.uRes.value.set(this.W, this.H);
    s.uPx.value = Math.max(0.85, this.H / 1080);
    if (this.zone === 'hole') {
      const R = this.skyCam.length();
      s.uHole.value.set(-this.skyCam.x / R, -this.skyCam.y / R, -this.skyCam.z / R, Math.sqrt(2 / R));
    } else s.uHole.value.w = 0;
    s.uTravel.value.set(0, 0, -1).applyQuaternion(this._q.copy(this.skyQ).invert());
    for (const l of [this.dust, this.warp]) {
      l.material.uniforms.uRes.value.set(this.W, this.H);
      l.material.uniforms.uPx.value = Math.max(0.85, this.H / 1080);
      l.material.uniforms.uTravel.value = this.travel;
    }

    if (this.cab) {
      this.cab.light.updateEnv(this.shipQ);
      u.uRot.value.setFromMatrix4(this._m4.makeRotationFromQuaternion(this._q.copy(this.skyQ).invert().multiply(cam.quaternion)));
      u.uTan.value.set(tx, ty); u.uPix.value = (2 * ty) / this.rtSky.height;
    }
    r.setRenderTarget(this.rtSky);
    r.render(this.skyPass[this.zone], this.ortho);

    this.skyBlit.uniforms.tSky.value = this.rtSky.texture;
    this.skyBlit.uniforms.uSz.value.set(this.rtSky.width, this.rtSky.height);
    this.skyBlit.uniforms.uCubic.value = this.skyScale < 0.99 ? 1 : 0;
    r.setRenderTarget(this.rtSpace);
    r.clear(true, true, false);
    r.shadowMap.needsUpdate = true;
    r.render(this.space, cam);

    // punto de fuga del avance en pantalla
    const L = this.look, sb = this.spaceBlit.uniforms;
    this._v.set(0, 0, -1).applyQuaternion(this._q.copy(cam.quaternion).invert());
    const vz = Math.min(this._v.z, -0.12);
    sb.uVan.value.set(0.5 + (0.5 * this._v.x) / -vz / tx, 0.5 + (0.5 * this._v.y) / -vz / ty);
    sb.tSpace.value = this.rtSpace.texture;
    sb.uBlur.value = L.blur; sb.uWob.value = L.wob || 0; sb.uTime.value = this.time; sb.uClamp.value = this.post.clamp;
    r.setRenderTarget(this.rtMain);
    r.clear(true, true, false);
    r.shadowMap.needsUpdate = true;
    r.render(this.cabin, this.cabCam);
    if (this.cab) this.air(tx, ty);

    this.post.render(this.rtMain, this.rtSpace, this.rtSky, out, { ...L, seed: (this.time * 7.13) % 1 });
  }

  // haces de luz en el aire de la cabina
  air(tx, ty) {
    const L = this.cab.light, a = L.air.u, b = L.blur.u, sun = this.cab.sun, r = this.renderer; if (!sun.shadow.map) return;
    a.tDepth.value = this.rtMain.depthTexture; a.tShadow.value = sun.shadow.map.texture; a.uShadow.value.copy(sun.shadow.matrix);
    this.cabCam.updateMatrixWorld(); a.uCam.value.setFromMatrix4(this.cabCam.matrixWorld); a.uPos.value.copy(this.cabCam.position); a.uTan.value.set(tx, ty); a.uNear.value = this.cabCam.near; a.uFar.value = this.cabCam.far;
    a.uL.value.copy(sun.position).normalize(); a.uCol.value.copy(sun.color); a.uTime.value = this.time; a.uSeed.value = (this.time * 9.7) % 1;
    L.air.render(r, this.rtAir[0]);
    b.tDepth.value = this.rtMain.depthTexture;
    b.tSrc.value = this.rtAir[0].texture; b.uD.value.set(1.6 / this.rtAir[0].width, 0); L.blur.render(r, this.rtAir[1]);
    b.tSrc.value = this.rtAir[1].texture; b.uD.value.set(0, 1.6 / this.rtAir[0].height); L.blur.render(r, this.rtAir[0]);
    this.look.airTex = this.rtAir[0].texture;
  }
}
export { Pass };
