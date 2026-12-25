// Permite importar los modulos del juego desde node (three se resuelve a la copia local)
import { pathToFileURL } from 'url';
import path from 'path';
const lib = pathToFileURL(path.resolve(path.dirname(new URL(import.meta.url).pathname), '../lib/three.module.min.js')).href;
export async function resolve(s, c, n) { return s === 'three' ? { url: lib, shortCircuit: true, format: 'module' } : n(s, c); }
export async function load(u, c, n) { return u.startsWith('file:') && u.endsWith('.js') ? n(u, { ...c, format: 'module' }) : n(u, c); }
