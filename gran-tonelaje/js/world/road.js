// Trazado de la corriente. Igual en JS y en GLSL.
export const roadX = (s) => 9.5 * Math.sin(s * 0.0076) + 4.6 * Math.sin(s * 0.0178 + 1.3);
export const roadY = (s) => 4.2 * Math.sin(s * 0.0098 + 0.7) + 1.7 * Math.sin(s * 0.0235);
export const ROAD = 'vec2 road(float s){ return vec2(9.5*sin(s*0.0076)+4.6*sin(s*0.0178+1.3), 4.2*sin(s*0.0098+0.7)+1.7*sin(s*0.0235)); }';
