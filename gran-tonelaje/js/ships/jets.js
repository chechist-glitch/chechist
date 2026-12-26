// Chorros de los motores: gas integrado a lo largo de la mirada dentro de un cilindro, sin caras visibles.
import * as THREE from 'three';
import { LZ, TIDE } from '../gfx/luz.js';

export function makeJets(list, color, len = 9) {
  const g = new THREE.InstancedBufferGeometry(), b = new THREE.BoxGeometry(2, 2, 1); b.translate(0, 0, 0.5); g.setAttribute('position', b.attributes.position); g.setIndex(b.index); g.instanceCount = list.length;
  const a = new Float32Array(list.length * 4), s = new Float32Array(list.length * 2); list.forEach((e, i) => { a.set([e.p[0], e.p[1], e.p[2], e.r], i * 4); s.set([i * 0.37, e.l ?? 1], i * 2); });
  g.setAttribute('iP', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('iS', new THREE.InstancedBufferAttribute(s, 2));
  const m = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    uniforms: { ...LZ, uLen: { value: len }, uThrust: { value: 1 }, uCol: { value: new THREE.Color(color) }, uGain: { value: 1 } },
    vertexShader: `precision highp float; in vec3 position; in vec4 iP; in vec2 iS; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform float uLen, uThrust, uTime; ${TIDE}
      out vec3 vR, vO; flat out vec4 vA; void main(){ float L = uLen*(0.35+0.65*uThrust)*(0.4+iP.w)*iS.y, R = iP.w*1.75; vec3 p = vec3(position.xy*R, -iP.w*0.9+position.z*(L+iP.w)); vec4 w = modelMatrix*vec4(iP.xyz+p,1.0); mat3 inv = transpose(mat3(modelMatrix)); vO = inv*(cameraPosition-modelMatrix[3].xyz)-iP.xyz; w.xyz = tide(w.xyz,uTime); vR = p-vO; vA = vec4(iP.w,L,iS.x,0.0); gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `precision highp float; precision highp sampler3D; in vec3 vR, vO; flat in vec4 vA; out vec4 o; uniform sampler3D uVol; uniform sampler2D uBlue; uniform vec3 uCol; uniform float uTime, uThrust, uGain, uFrame;
      void main(){ float r0 = vA.x, L = vA.y; vec3 d = normalize(vR); float R = r0*1.72; vec2 q = vO.xy, e = d.xy; float a = dot(e,e), b = dot(q,e), c = dot(q,q)-R*R, h = b*b-a*c; if(h<0.0||a<1e-8) discard; h = sqrt(h); float t0 = (-b-h)/a, t1 = (-b+h)/a; float z0 = -r0*0.9, z1 = L; float ta = (z0-vO.z)/d.z, tb = (z1-vO.z)/d.z; t0 = max(max(t0,min(ta,tb)),0.0); t1 = min(t1,max(ta,tb)); if(t1<=t0) discard;
        const int N = 18; float dt = (t1-t0)/float(N), j = fract(texelFetch(uBlue,ivec2(gl_FragCoord.xy)&63,0).r+uFrame*0.618); vec3 s = vec3(0.0);
        for(int i=0;i<N;i++){ vec3 p = vO+d*(t0+dt*(float(i)+j)); float t = max(p.z,0.0)/L; float rr = length(p.xy)/r0; vec3 np = vec3(p.xy*0.35/r0, p.z*0.10/r0-uTime*1.9)+vA.z; float n = textureLod(uVol,np*0.55,0.0).g; float n2 = textureLod(uVol,np*1.7+0.4,0.0).g; float w = mix(0.90,0.34,pow(t,0.55))*(1.0+(n-0.5)*0.9*smoothstep(0.02,0.35,t)); float x = rr/w; float body = exp(-x*x*2.6); float core = exp(-x*x*11.0);
          float dia = 0.55+0.75*pow(0.5+0.5*cos(p.z/r0*2.75),3.0)*exp(-t*5.5); float fall = exp(-t*4.4)*(1.0-smoothstep(0.75,1.0,t)); float inn = smoothstep(z0,0.0,p.z); float f = fall*(0.30+1.35*n2)*inn;
          s += (uCol*body*0.95+mix(uCol,vec3(1.0,0.97,0.93),0.80)*core*dia*2.8*exp(-t*3.0))*f; }
        o = vec4(s*dt/r0*7.5*uGain*uThrust*uThrust,0.0); }`,
  });
  const q = new THREE.Mesh(g, m); q.frustumCulled = false; q.renderOrder = 60; return q;
}
