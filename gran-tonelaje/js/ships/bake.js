// Oclusion horneada al arrancar, en la grafica: se fotografia la nave desde muchas direcciones y cada vertice apunta desde cuales se le ve.
// Resultado por vertice: direccion media despejada (xyz) y cuanto cielo ve (w).
import * as THREE from 'three';

export function bakeAO(renderer, geos, verts, box, { dirs = 96, res = 2048, lod = 0 } = {}) {
  const W = Math.ceil(Math.sqrt(verts)), H = Math.ceil(verts / W), opt = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false };
  const acc = new THREE.WebGLRenderTarget(W, H, { ...opt, type: THREE.HalfFloatType }), out = new THREE.WebGLRenderTarget(W, H, { ...opt, type: THREE.UnsignedByteType });
  const dep = new THREE.WebGLRenderTarget(res, res, { ...opt, depthBuffer: true, type: THREE.UnsignedByteType }); dep.depthTexture = new THREE.DepthTexture(res, res, THREE.UnsignedIntType); dep.depthTexture.minFilter = dep.depthTexture.magFilter = THREE.NearestFilter;
  const c = box.getCenter(new THREE.Vector3()), R = box.getSize(new THREE.Vector3()).length() / 2 + 0.1, cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1);
  const sc = new THREE.Scene(), flat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, vertexShader: 'precision highp float; in vec3 position; uniform mat4 modelViewMatrix, projectionMatrix; void main(){ gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }', fragmentShader: 'precision mediump float; out vec4 o; void main(){ o = vec4(1.0); }' });
  for (const g of geos) { const m = new THREE.Mesh(g, flat); m.frustumCulled = false; sc.add(m); }
  const pt = new THREE.BufferGeometry(); pt.setAttribute('position', geos[0].attributes.position); pt.setAttribute('normal', geos[0].attributes.normal); pt.setDrawRange(0, verts);
  const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
    uniforms: { tD: { value: dep.depthTexture }, uM: { value: new THREE.Matrix4() }, uD: { value: new THREE.Vector3() }, uW: { value: new THREE.Vector2(W, H) }, uB: { value: 0 } },
    vertexShader: `precision highp float; precision highp sampler2D; in vec3 position; in vec4 normal; uniform sampler2D tD; uniform mat4 uM; uniform vec3 uD; uniform vec2 uW; uniform float uB; out vec4 vR;
      void main(){ float k = max(dot(normalize(normal.xyz),uD),0.0); vec4 q = uM*vec4(position+normalize(normal.xyz)*0.012+uD*0.010,1.0); vec3 s = q.xyz*0.5+0.5; float z = textureLod(tD,s.xy,0.0).r; float v = s.z-uB<=z ? 1.0 : 0.0; vR = vec4(uD*k*v,k*v); int id = gl_VertexID, w = int(uW.x); vec2 p = (vec2(float(id%w),float(id/w))+0.5)/uW*2.0-1.0; gl_Position = vec4(p,0.0,1.0); gl_PointSize = 1.0; }`,
    fragmentShader: 'precision highp float; in vec4 vR; out vec4 o; void main(){ o = vR; }' });
  const P = new THREE.Points(pt, mat); P.frustumCulled = false; const ps = new THREE.Scene(); ps.add(P); const dummy = new THREE.Camera();
  const keep = geos.map((g) => g.drawRange.count); geos.forEach((g) => g.setDrawRange(0, g.userData.lod[lod])); const ac = renderer.autoClear; renderer.autoClear = false; const cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha(); renderer.setClearColor(0, 0); renderer.setRenderTarget(acc); renderer.clear(true, false, false);
  for (let i = 0; i < dirs; i++) {
    const y = 1 - (2 * (i + 0.5)) / dirs, r = Math.sqrt(1 - y * y), a = i * 2.399963, d = mat.uniforms.uD.value.set(r * Math.cos(a), y, r * Math.sin(a)); cam.position.copy(c).addScaledVector(d, R + 0.2); cam.up.set(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0); cam.lookAt(c); cam.left = cam.bottom = -R; cam.right = cam.top = R; cam.near = 0.1; cam.far = 2 * R + 0.4; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    renderer.setRenderTarget(dep); renderer.clear(true, true, false); renderer.render(sc, cam); mat.uniforms.uM.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); mat.uniforms.uB.value = 0.004 / (2 * R); renderer.setRenderTarget(acc); renderer.render(ps, dummy);
  }
  const fs = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)), new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms: { tA: { value: acc.texture }, uN: { value: dirs } }, vertexShader: 'precision highp float; in vec3 position; void main(){ gl_Position = vec4(position.xy,0.0,1.0); }', fragmentShader: 'precision highp float; out vec4 o; uniform sampler2D tA; uniform float uN; void main(){ vec4 a = texelFetch(tA,ivec2(gl_FragCoord.xy),0); float k = clamp(a.w/(uN*0.25),0.0,1.0); vec3 d = length(a.xyz)>1e-4 ? normalize(a.xyz) : vec3(0.0,1.0,0.0); o = vec4(d*0.5+0.5,k); }' })); fs.frustumCulled = false; const s2 = new THREE.Scene(); s2.add(fs); renderer.setRenderTarget(out); renderer.render(s2, dummy); renderer.setRenderTarget(null);
  renderer.autoClear = ac; renderer.setClearColor(cc, ca); geos.forEach((g, i) => g.setDrawRange(0, keep[i])); acc.dispose(); dep.depthTexture.dispose(); dep.dispose(); mat.dispose(); flat.dispose(); return out.texture;
}

// Luces fijas de la nave derramadas sobre lo que tienen cerca. RGBM en 8 bits por vertice.
export function bakeLamps(pos, nrm, n, lamps) {
  const out = new Uint8Array(n * 4), P = pos.array, N = nrm.array, C = 1.2, grid = new Map(), key = (x, y, z) => (x + 64) * 65536 + (y + 64) * 256 + (z + 64);
  for (const l of lamps) { if (l.k <= 0) continue; const R = Math.min(2.6, l.R); const a = l.p, x0 = Math.floor((a.x - R) / C), x1 = Math.floor((a.x + R) / C), y0 = Math.floor((a.y - R) / C), y1 = Math.floor((a.y + R) / C), z0 = Math.floor((a.z - R) / C), z1 = Math.floor((a.z + R) / C); for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) { const k = key(x, y, z); let q = grid.get(k); if (!q) grid.set(k, (q = [])); q.push(l); } }
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], q = grid.get(key(Math.floor(x / C), Math.floor(y / C), Math.floor(z / C))); if (!q) continue; const nx = N[i * 4] / 127, ny = N[i * 4 + 1] / 127, nz = N[i * 4 + 2] / 127; let r = 0, g = 0, b = 0;
    for (let j = 0; j < q.length; j++) { const l = q[j]; let dx = l.p.x - x, dy = l.p.y - y, dz = l.p.z - z; const d2 = dx * dx + dy * dy + dz * dz, R = Math.min(2.6, l.R); if (d2 > R * R) continue; const d = Math.sqrt(d2) + 1e-4; dx /= d; dy /= d; dz /= d; let f = Math.max(0, nx * dx + ny * dy + nz * dz); if (f <= 0) continue; const w = 1 - d / R; f *= (w * w * l.k) / (0.03 + d2 / (R * R)) * 0.10; if (l.n) { const s = -(dx * l.n.x + dy * l.n.y + dz * l.n.z); f *= Math.max(0, (s - 0.35) / 0.65) * 2.2; } r += l.rgb[0] * f; g += l.rgb[1] * f; b += l.rgb[2] * f; }
    const m = Math.max(r, g, b); if (m <= 0.002) continue; const M = Math.min(1, Math.max(0.02, m / 32)), s = 1 / (M * 32); out[i * 4] = Math.min(255, Math.sqrt(r * s) * 255); out[i * 4 + 1] = Math.min(255, Math.sqrt(g * s) * 255); out[i * 4 + 2] = Math.min(255, Math.sqrt(b * s) * 255); out[i * 4 + 3] = Math.max(1, M * 255);
  }
  return new THREE.BufferAttribute(out, 4, true);
}
