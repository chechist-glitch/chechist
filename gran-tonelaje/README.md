# Gran Tonelaje

Carreras espaciales entre naves de 3 km, vistas desde la cabina. Pensado para PC con ratón y teclado. Se abre en el navegador (WebGL 2), sin instalar nada.

El proyecto pasa a Blender y Unreal: el rumbo nuevo y los primeros pasos están en [TRASPASO.md](TRASPASO.md). Este juego web se queda como prueba.

## Cómo se juega

- **Ratón**: guiar el morro y apuntar. **Clic**: disparar.
- **1, 2, 3** o rueda: cambiar de arma.
- **A / D**: empuje lateral; dentro del salto, mirar a los lados. **W / S**: turbo y freno.
- **Shift**: quiebro para esquivar; contra otro, barrigazo.
- **Espacio**: palanca del salto cuando hay energía; si no, escudo. **Clic derecho**: escudo.
- **C**: ver la nave por fuera. **F**: modo foto. **H**: bocina. **Esc** o **P**: pausa y opciones.

La carrera tiene tres tramos y dos saltos: el astillero, el agujero negro y la recta final. En los tramos se sigue la corriente de luz para cargar el salto. En los saltos se dispara de costado, se recarga acertando en la zona verde y se devuelven los cañonazos con el escudo justo antes del golpe.

## Por dentro

- `js/engine.js`: orden de pintado (cielo, espacio, cabina, revelado). Todo en HDR.
- `js/gfx/`: agujero negro con curvatura de la luz, planeta con anillos, túnel del salto, estrellas y revelado.
- `js/ships/`: las cuatro naves, su material y la luz horneada.
- `js/world/`: explosiones, corriente de luz, meteoritos y decorado.
- `js/cabin/`: modelo de la cabina, luz que entra por los cristales y pantallas.
- `js/game.js`: reglas de la carrera. `js/rivals.js` y `js/weapons.js`: rivales y armas. `js/menu.js`: opciones. `js/audio.js`: sonido sintetizado.
- `lib/luz-cabina.json`: luz rebotada de la cabina, precalculada con `node tools/hornea.mjs`. Hay que repetirlo si cambia la forma de la cabina.

## Herramientas

- `node tools/foto.mjs "index.html?foto" salida.png 1280 720 "codigo"`: avanza la partida a mano y saca una foto.
- `node tools/pagina.mjs salida 1280 720 0.3`: abre el juego de verdad, pulsa teclas y guarda pantallazos.

No hay compilación: es código tal cual, servido desde esta carpeta con cualquier servidor web.
