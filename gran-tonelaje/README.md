# Gran Tonelaje

Carreras espaciales de destructores de 2 km, vistas desde la cabina. Pensado para PC con ratón y teclado. Se abre en el navegador (WebGL 2), sin instalar nada.

## Cómo se juega

- **W A S D** o flechas: conducir. La nave pesa, así que hay que girar antes de la curva.
- **Ratón y clic**: apuntar y disparar.
- **Espacio**: palanca del salto cuando hay energía. Dentro del salto, escudo.
- **A / D** dentro del salto: girarse a cada costado. **W**: mirar al frente.
- **H**: bocina. **P**: pausa.

La carrera tiene tres tramos y dos saltos: los anillos, el agujero negro y la recta final. En los tramos se sigue la corriente de luz para cargar el salto. En los saltos no se conduce: se dispara de costado, se recarga acertando en la zona verde y se devuelven los cañonazos con el escudo justo antes del golpe.

## Por dentro

- `js/engine.js`: orden de pintado (cielo, espacio, cabina, revelado). Todo en HDR.
- `js/gfx/`: agujero negro con curvatura de la luz, planeta con anillos, túnel del salto, estrellas y revelado.
- `js/world/`: destructores, material del casco, explosiones, corriente de luz, rocas y aros.
- `js/cabin/`: modelo de la cabina, luz que entra por los cristales y pantallas.
- `js/game.js`: reglas de la carrera. `js/audio.js`: sonido sintetizado.
- `lib/luz-cabina.json`: luz rebotada de la cabina, precalculada con `node tools/hornea.mjs`. Hay que repetirlo si cambia la forma de la cabina.

## Herramientas

- `node tools/foto.mjs "index.html?foto" salida.png 1280 720 "codigo"`: avanza la partida a mano y saca una foto.
- `node tools/pagina.mjs salida 1280 720 0.3`: abre el juego de verdad, pulsa teclas y guarda pantallazos.

No hay compilación: es código tal cual, servido desde esta carpeta con cualquier servidor web.
