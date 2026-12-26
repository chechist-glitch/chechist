// Las cuatro naves: como se manejan, que llevan y como atacan cuando son rivales.
import { buildColoso } from './ships/coloso.js';
import { buildBarbara } from './ships/barbara.js';
import { buildMuela } from './ships/muela.js';
import { buildTizona } from './ships/tizona.js';

export const NAVES = [
  { id: 'tizona', name: 'TIZONA', tipo: 'Acorazado pesado', css: '#9cc4ea', build: buildTizona, texto: 'Tres torres triples y dos cañones de raíl a lo largo de la proa. Equilibrada en todo, y no perdona de lejos.', st: { Velocidad: 3, Manejo: 3, Blindaje: 5, Pegada: 4 }, man: { v: 1.0, giro: 1.0, lat: 1.0, hp: 1.15 }, armas: ['bateria', 'rail', 'enjambre'], firma: 'rail', esc: [4.6, 5.2, 16.6], ey: 1.6 },
  { id: 'coloso', name: 'COLOSO', tipo: 'Portacontenedores', css: '#f0a23c', build: buildColoso, texto: 'Medio millón de contenedores y mucha mala leche. Lenta de reflejos, pero aguanta lo que le echen y te tira la carga encima.', st: { Velocidad: 2, Manejo: 2, Blindaje: 5, Pegada: 4 }, man: { v: 0.95, giro: 0.85, lat: 0.85, hp: 1.35 }, armas: ['bateria', 'enjambre', 'carga'], firma: 'enjambre', esc: [4.6, 5.0, 16.4], ey: 1.4 },
  { id: 'barbara', name: 'SANTA BÁRBARA', tipo: 'Gasero', css: '#ff7a4a', build: buildBarbara, texto: 'Tres esferas de gas y tres toberas enormes. La más rápida, y la que peor lleva los golpes. Escupe plasma y fuego.', st: { Velocidad: 5, Manejo: 4, Blindaje: 2, Pegada: 4 }, man: { v: 1.09, giro: 1.12, lat: 1.1, hp: 0.8 }, armas: ['bateria', 'plasma', 'soplete'], firma: 'plasma', esc: [5.0, 5.0, 16.8], ey: 1.4 },
  { id: 'muela', name: 'LA MUELA', tipo: 'Minero', css: '#ffd23c', build: buildMuela, texto: 'Una trituradora con motores. Embiste como nadie, corta cascos con láser y lanza pedruscos.', st: { Velocidad: 3, Manejo: 2, Blindaje: 4, Pegada: 5 }, man: { v: 0.98, giro: 0.92, lat: 1.15, hp: 1.1, choque: 2 }, armas: ['bateria', 'corte', 'pedrada'], firma: 'pedrada', esc: [5.0, 5.0, 16.8], ey: 1.5 },
];
export const ARMAS = {
  bateria: { n: 'Batería', c: '#ffe9cf', d: 'Andanada de cañones. En el salto, recarga con el clic en lo verde' },
  rail: { n: 'Cañón de raíl', c: '#7db8ff', d: 'Mantén pulsado hasta que cierre el aro y suelta' },
  enjambre: { n: 'Enjambre', c: '#ffb45a', d: 'Mantén y pasa la mira por encima para fijar misiles; suelta para lanzarlos' },
  plasma: { n: 'Plasma', c: '#63b4ff', d: 'Bola lenta que persigue y se come los escudos' },
  soplete: { n: 'Soplete', c: '#ff7a1f', d: 'Mantén: chorro de fuego de cerca' },
  corte: { n: 'Láser de corte', c: '#ff5a3c', d: 'Mantén y arrastra por el casco. Se calienta' },
  pedrada: { n: 'Pedrada', c: '#d8b48c', d: 'Lanza una roca de 200 metros' },
  carga: { n: 'Soltar carga', c: '#f0a23c', d: 'Escopetazo de contenedores' },
};
