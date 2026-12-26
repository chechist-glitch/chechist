// Estrellas nitidas (puntos que se curvan con la gravedad y se estiran al saltar) y campo de lineas de velocidad.
import * as THREE from 'three';
import { rng } from './noise.js';

const QUAD = new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 0, 0, 1, 1, 0, -1, 1, 0]);

const FRAG = /* glsl */ `
precision highp float;
in vec2 vP; in float vL; in vec3 vC; in float vS;
out vec4 o;
void main(){
  float dy = max(0.0, max(-vP.y, vP.y-vL));
  float d2 = (vP.x*vP.x + dy*dy)/(vS*vS);
  float f = exp(-d2);
  if(f<0.004) discard;
  o = vec4(vC*f, 0.0);
}
`;

function tempColor(T) {
  const l = [610, 545, 455], k = [1.126, 1, 0.914];
  const e = l.map((w, i) => (k[i] / (Math.exp(1.4388e7 / (w * T)) - 1)) / Math.pow(w / 560, 5));
  const y = 0.2126 * e[0] + 0.7152 * e[1] + 0.0722 * e[2];
  return e.map((v) => v / y);
}

export function makeStars(count, galN) {
  const r = rng(2024);
  const dir = new Float32Array(count * 3), col = new Float32Array(count * 4);
  const v = new THREE.Vector3();
  let i = 0;
  while (i < count) {
    v.set(r.gauss(), r.gauss(), r.gauss()).normalize();
    const h = v.dot(galN);
    if (r() > 0.28 + 0.72 * Math.exp(-h * h * 14)) continue;
    const I = Math.min(46, 0.085 * Math.pow(1 - r() * 0.99997, -0.66));
    const T = r() < 0.24 ? r.range(3000, 4600) : r.range(5200, 13000);
    const c = tempColor(T);
    dir.set([v.x, v.y, v.z], i * 3);
    const sat = 0.7;
    col.set([1 + (c[0] - 1) * sat, 1 + (c[1] - 1) * sat, 1 + (c[2] - 1) * sat].map((q) => q * I), i * 4);
    col[i * 4 + 3] = 0.74 + Math.min(0.85, Math.log2(1 + I) * 0.19);
    i++;
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(QUAD, 3));
  g.setAttribute('iDir', new THREE.InstancedBufferAttribute(dir, 3));
  g.setAttribute('iCol', new THREE.InstancedBufferAttribute(col, 4));
  g.instanceCount = count;
  const m = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uToCam: { value: new THREE.Matrix3() },
      uProj: { value: new THREE.Vector2(1, 1) }, uJ: { value: new THREE.Vector2(0, 0) },
      uRes: { value: new THREE.Vector2(1, 1) },
      uHole: { value: new THREE.Vector4(0, 0, -1, 0) },
      uTravel: { value: new THREE.Vector3(0, 0, -1) },
      uStretch: { value: 0 },
      uGain: { value: 1 },
      uPx: { value: 1 },
    },
    vertexShader: /* glsl */ `
      precision highp float;
      in vec3 position; in vec3 iDir; in vec4 iCol;
      uniform mat3 uToCam; uniform vec2 uProj, uRes, uJ; uniform vec4 uHole; uniform vec3 uTravel;
      uniform float uStretch, uGain, uPx;
      out vec2 vP; out float vL; out vec3 vC; out float vS;
      void main(){
        vec3 d = iDir; float boost = 1.0;
        if(uHole.w>0.0){
          float c = dot(d,uHole.xyz), be = acos(clamp(c,-1.0,1.0));
          vec3 pr = d-uHole.xyz*c; float l = length(pr); pr = l>1e-5 ? pr/l : vec3(1.0,0.0,0.0);
          float th = 0.5*(be+sqrt(be*be+4.0*uHole.w*uHole.w));
          th = mix(th, be, smoothstep(1.4,3.1,be));
          float q = uHole.w/th; q *= q; q *= q;
          boost = min(1.0/max(1.0-q,0.14),7.0);
          d = cos(th)*uHole.xyz + sin(th)*pr;
        }
        vec3 a = uToCam*d;
        vec3 b = uStretch>0.0 ? uToCam*normalize(d*(0.35+0.65*fract(iCol.a*91.7)) - uTravel*uStretch) : a;
        gl_Position = vec4(2.0,2.0,2.0,1.0);
        vP = vec2(0.0); vL = 0.0; vC = vec3(0.0); vS = 1.0;
        if(a.z>-0.05 || b.z>-0.05) return;
        vec2 sa = a.xy/-a.z*uProj*uRes*0.5, sb = b.xy/-b.z*uProj*uRes*0.5;
        vec2 e = sb-sa; float L = length(e);
        vec2 t = L>0.01 ? e/L : vec2(1.0,0.0); vec2 n = vec2(-t.y,t.x);
        float s = iCol.a*uPx, h = s*2.4;
        vec2 p = mix(sa,sb,position.y) + n*position.x*h + t*(position.y*2.0-1.0)*h;
        vP = vec2(position.x*h, position.y>0.5 ? L+h : -h); vL = L; vS = s;
        vC = 2.0*iCol.rgb*uGain*boost*(1.0+uStretch*2.5)/(1.0+L*0.10/s);
        gl_Position = vec4(p/(uRes*0.5)+uJ, 1.0, 1.0);
      }`,
    fragmentShader: FRAG,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: false,
    transparent: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.DstAlphaFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = -900;
  return mesh;
}

// Lineas paralelas al avance que envuelven a la camara. Sirven de polvo a velocidad normal y de rayas en el salto.
export function makeLineField(count, { rMin, rMax, depth, back, seed = 1, warm = 0.3, gain = 1 }) {
  const r = rng(seed);
  const pos = new Float32Array(count * 4), col = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const a = r() * 6.2831853, q = Math.sqrt(r());
    const R = rMin + (rMax - rMin) * Math.pow(q, 1.25);
    pos.set([Math.cos(a) * R, Math.sin(a) * R, r() * depth, 0.35 + 1.3 * r() * r()], i * 4);
    const T = r() < warm ? r.range(2900, 4800) : r.range(6500, 14000);
    const c = tempColor(T), I = gain * (0.25 + 2.6 * Math.pow(r(), 3.5));
    col.set([c[0] * I, c[1] * I, c[2] * I, r()], i * 4);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(QUAD, 3));
  g.setAttribute('iPos', new THREE.InstancedBufferAttribute(pos, 4));
  g.setAttribute('iCol', new THREE.InstancedBufferAttribute(col, 4));
  g.instanceCount = count;
  const m = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uRes: { value: new THREE.Vector2(1, 1) },
      uTravel: { value: 0 },
      uDepth: { value: depth },
      uBack: { value: back },
      uLen: { value: 1 },
      uGain: { value: 1 },
      uPx: { value: 1 },
      uW: { value: 0.95 },
      uCol: { value: new THREE.Color(1, 1, 1) },
    },
    vertexShader: /* glsl */ `
      precision highp float;
      in vec3 position; in vec4 iPos, iCol;
      uniform mat4 viewMatrix, projectionMatrix, modelMatrix;
      uniform vec2 uRes; uniform float uTravel, uDepth, uBack, uLen, uGain, uPx, uW; uniform vec3 uCol;
      out vec2 vP; out float vL; out vec3 vC; out float vS;
      void main(){
        gl_Position = vec4(2.0,2.0,2.0,1.0);
        vP = vec2(0.0); vL = 0.0; vC = vec3(0.0); vS = 1.0;
        float z = mod(iPos.z+uTravel, uDepth) - uDepth + uBack;
        mat4 mv = viewMatrix*modelMatrix;
        vec3 A = (mv*vec4(iPos.xy, z, 1.0)).xyz, B = (mv*vec4(iPos.xy, z-uLen*iPos.w, 1.0)).xyz;
        const float N = 0.06;
        if(A.z>-N && B.z>-N) return;
        if(A.z>-N) A = mix(A,B,(A.z+N)/(A.z-B.z)); else if(B.z>-N) B = mix(B,A,(B.z+N)/(B.z-A.z));
        vec2 f = vec2(projectionMatrix[0][0], projectionMatrix[1][1])*uRes*0.5;
        vec2 sa = A.xy/-A.z*f, sb = B.xy/-B.z*f;
        vec2 e = sb-sa; float L = length(e);
        vec2 t = L>0.01 ? e/L : vec2(1.0,0.0), n = vec2(-t.y,t.x);
        float dist = length(0.5*(A+B));
        float s = max(uW*uPx, uW*uPx*2.6/(1.0+dist*0.35)), h = s*2.4;
        vec2 p = mix(sa,sb,position.y) + n*position.x*h + t*(position.y*2.0-1.0)*h;
        vP = vec2(position.x*h, position.y>0.5 ? L+h : -h); vL = L; vS = s;
        float fz = smoothstep(-uDepth+uBack, -uDepth*0.62+uBack, z);
        vC = iCol.rgb*uCol*uGain*fz/(1.0+dist*0.05)*(6.0/(6.0+L*0.012));
        vec4 cp = projectionMatrix*vec4(mix(A,B,position.y),1.0);
        gl_Position = vec4(p/(uRes*0.5), cp.z/cp.w, 1.0);
      }`,
    fragmentShader: FRAG,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: false,
    transparent: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 50;
  return mesh;
}
