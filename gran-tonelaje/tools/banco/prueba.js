import * as THREE from 'three';
import { Engine } from '../../js/engine.js';
import { Ship, PLUME } from '../../js/world/ship.js';
import { makePanels } from '../../js/world/panels.js';
import { shared } from '../../js/world/hullmat.js';
import { Cabin, grainTexture } from '../../js/cabin/cabin.js';
import { FX, makeShield } from '../../js/world/fx.js';
window.THREE = THREE;
const Q = new URLSearchParams(location.search);
const e = (window.E = new Engine(document.getElementById('c'), { keep: true }));
const pn = makePanels(1024); shared.uPA.value = pn.a; shared.uPB.value = pn.b; shared.uNoise.value = e.tex.noise;
const FLEET = {
  own: { seed: 47, own: true, shape: 'ariete', c1: 0xe9e4da, c2: 0xd8380a, c3: 0x101215, livery: { style: 0, n: '47' }, plume: PLUME.azul },
  a: { seed: 88, shape: 'hacha', c1: 0x0b4a57, c2: 0xe9e2d2, c3: 0x15181b, livery: { style: 1, n: '88', numFill: '#0f0', numEdge: '#00f' }, plume: PLUME.ambar },
  b: { seed: 13, shape: 'yunque', c1: 0x1a1b1e, c2: 0xf2ae00, c3: 0xe8e4da, livery: { style: 2, n: '13', numFill: '#0f0', numEdge: '#00f' }, plume: PLUME.blanco },
};
const N = (window.N = {});
for (const k of (Q.get('n') ?? 'a').split(',').filter(Boolean)) { N[k] = new Ship(FLEET[k]); e.space.add(N[k].group); }
const sun = (e.sun = new THREE.DirectionalLight(0xffffff, 6)); sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096); Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 120 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.012;
e.space.add(sun, sun.target); e.space.add((e.amb = new THREE.HemisphereLight(0x8fb0ff, 0x30241a, 0.12)));
await Promise.all([500, 700, 900].map(async (w) => { const f = new FontFace('Saira Condensed', `url(../../lib/saira-condensed-${w}.woff2)`, { weight: String(w) }); document.fonts.add(await f.load()); }));
const FXX = (window.FX = new FX(e)); window.mkShield = makeShield;
let C = null;
if (Q.get('cab') !== '0') {
  const j = await (await fetch('../../lib/luz-cabina.json')).json(); const gi = new Uint8Array(await new Response(new Blob([Uint8Array.from(atob(j.datos), (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  C = window.C = new Cabin(e, gi, { grain: grainTexture(e.tex.noise) }); e.cab = C;
  console.log('cabina lista', C.model.shell.index.count / 3);
}
e.resize(innerWidth, innerHeight, 1); e.setFov(55);
const ST = (window.ST = { steer: 0.1, lever: 0, ready: true, shield: 0.8, hull: 0.8, time: 3, energy: 0.72, speed: 3.42, pos: 2, total: 4, progress: 0.3, lamp: 1 });
// coloca la camara en el puente y la luz del agujero
window.puente = (yaw = 0, pitch = -0.07) => { const h = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')); e.cabCam.quaternion.copy(h); e.cam.quaternion.copy(e.shipQ).multiply(h); e.cam.position.set(0, 2.42, 3.9).applyQuaternion(e.shipQ); };
window.luzAgujero = (I = 26) => { const R = e.skyCam.length(); const d = e.skyCam.clone().multiplyScalar(-1 / R).applyQuaternion(e.skyQ); sun.position.copy(d).multiplyScalar(40); sun.color.setRGB(1, 0.80, 0.56); sun.intensity = I * Math.pow(10 / R, 1.4); const dc = d.clone().applyQuaternion(e.shipQ.clone().invert()); if (C) C.setSun(dc, new THREE.Color(1, 0.80, 0.56).multiplyScalar(sun.intensity * 0.8), 0.045); return d; };
window.shot = (fn) => { new Function('E', 'THREE', 'N', 'S', 'C', 'ST', 'F', fn)(e, THREE, N, shared, C, ST, FXX); shared.uTime.value = e.time; for (const k in N) N[k].update(0); if (C) { for (let i = 0; i < 40; i++) C.update(0.1, ST); C.screens.update(ST, true); } const t = performance.now(); e.render(); const gl = e.renderer.getContext(); const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t; };
window.listo = true;
