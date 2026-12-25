import * as THREE from 'three';
import { Engine } from './engine.js';
import { Ship, PLUME } from './world/ship.js';
import { makePanels } from './world/panels.js';
import { shared } from './world/hullmat.js';
window.THREE = THREE;
const e = (window.E = new Engine(document.getElementById('c'), { keep: true }));
const t0 = performance.now();
const pn = makePanels(1024); shared.uPA.value = pn.a; shared.uPB.value = pn.b; shared.uNoise.value = e.tex.noise;
const t1 = performance.now();
const FLEET = {
  own: { seed: 47, own: true, shape: 'ariete', c1: 0xe9e4da, c2: 0xd8380a, c3: 0x101215, livery: { style: 0, n: '47' }, plume: PLUME.azul },
  a: { seed: 88, shape: 'hacha', c1: 0x0d5663, c2: 0xefe9dc, c3: 0xf0a800, livery: { style: 1, n: '88', numFill: '#0f0', numEdge: '#00f' }, plume: PLUME.ambar },
  b: { seed: 13, shape: 'yunque', c1: 0x1a1b1e, c2: 0xf2ae00, c3: 0xe8e4da, livery: { style: 2, n: '13', numFill: '#0f0', numEdge: '#00f' }, plume: PLUME.blanco },
};
const N = (window.N = {});
for (const k of (new URLSearchParams(location.search).get('n') || 'a').split(',')) { N[k] = new Ship(FLEET[k]); e.space.add(N[k].group); console.log(k, 'triangulos', N[k].data.tris | 0); }
console.log('chapa', (t1 - t0) | 0, 'ms  naves', (performance.now() - t1) | 0, 'ms');
const sun = (e.sun = new THREE.DirectionalLight(0xffffff, 6)); sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096); Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 120 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.012;
e.space.add(sun, sun.target); e.space.add((e.amb = new THREE.HemisphereLight(0x8fb0ff, 0x30241a, 0.12)));
e.resize(innerWidth, innerHeight, 1); e.setFov(55);
window.shot = (fn) => { new Function('E', 'THREE', 'N', 'S', fn)(e, THREE, N, shared); shared.uTime.value = e.time; for (const k in N) N[k].update(0); e.renderer.shadowMap.needsUpdate = true; const t = performance.now(); e.render(); const gl = e.renderer.getContext(); const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t; };
window.listo = true;
