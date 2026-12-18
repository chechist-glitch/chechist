# Estado del proyecto (18-12-2026)

Una demo jugable de un trocito de ciudad cyberpunk en pixel art fino, en WebGL2 y sin dependencias
en tiempo de ejecución. El volumen se hace por capas planas apiladas ("lonchas").

## Cómo se trabaja ahora

Desde el 18-12-2026 el trabajo va en local, con una rama principal y un frente por rama. Cada frente trabaja en
su propio worktree (`.claude/worktrees/<nombre>`) y hace commits en su rama. La principal une esas ramas en
local, regenera `dist/play.html` (solo lo regenera ella) y sube a GitHub.

| Frente | Rama local | Dueño de |
|---|---|---|
| Principal | `claude/sleepy-bell-x45bpo` | `src/world/*` (comparte `market.js` y `towers.js` con Edificios), `docs/*`, `tools/*`, `src/engine/index.js` y `renderer.js`, `dist/play.html` |
| Edificios en capas | `claude/azahar-edificios-6e2657` (también se sube a `claude/azahar-edificios-capas`) | `src/art/city/*`, `src/art/font.js`, interiores, salas de las plantas, estructura y verticalidad en `market.js` y `towers.js` |
| Jugabilidad y cámara | `claude/azahar-jugabilidad-357409` | `src/game/*` (salvo `player.js` y `physics.js`), `src/dev/play_entry.js`, `lens.js`, `camera.js` y `cinecam.js` |
| Destrucción | `claude/azahar-destruccion-357ff4` | `src/destruct/*`, `src/dev/destruct*_entry.js`, `scene.js`, `spritelist.js` |
| Vida y ambiente | `claude/azahar-vida-1cc89d` | `src/life/*`, `src/art/people/*`, `src/art/traffic/*`, `src/art/dress/*`, `atmos.js` y shaders (salvo la profundidad de campo) |
| Óptica y foco | `claude/azahar-optica-7c3f8d` | profundidad de campo, bokeh y brillos especulares (`atmos.js`, `shaders/dof.js`) |
| Movimiento y escalada | `claude/agitated-kilby-ec94f4` | `src/game/player.js`, `src/game/physics.js`, `src/art/player/*` (clips nuevos en `poses.js`) |
| Pantalla de carga | `claude/azahar-carga` | `src/ui/*` y el arranque por pasos de `play_entry.js` |
| Rendimiento y escalado | `claude/azahar-rendimiento-6849e7` | `src/engine/upscale.js`, `src/engine/display.js`, las páginas de texturas y `autoQuality` de `src/engine/index.js` |

En GitHub siguen las ramas de la etapa en la nube (`claude/azahar-jugabilidad`, `-destruccion` y `-vida`), ya
unidas y sin uso. Hay anotada una rama de clima (`claude/azahar-clima`, `src/weather/*`) que todavía no existe.
Choca con lo que lleva Vida (lluvia y mojado), así que hay que decidir quién la hace antes de empezarla.

Normas de todas las ramas: nada de `dist/` en los commits de las ramas hijas; en los commits, ni identificadores
de modelo ni líneas Co-Authored-By; capturas a 1280×536 en `out/` (que no se sube).

Para unir una rama desde la principal:

```bash
git merge --no-edit claude/azahar-vida-1cc89d
node tools/build.cjs --entry src/dev/play_entry.js --template src/dev/blank.html --out dist/play.html --minify
```

## Qué hay unido en la principal (18-12-2026)

- **Calle y ciudad:**
  - los 12 locales completos, con sala de verdad en cada hueco;
  - salas detrás de todas las plantas, que se crean solo cuando se abre la fachada;
  - estructura escondida en los muros (pilares, vigas, ferralla, cables y tubos) y cimientos;
  - muros en lonchas con mapa de juntas;
  - más volumen en las fachadas y un segundo nivel sobre la calle;
  - plaza elevada con autovía y ruta de escalada (`climb` y `platforms` en `buildMarket()`);
  - ciudad más honda para la cámara lejana;
  - edificios conectados por núcleos de escalera o ascensor;
  - rótulos en japonés y glifos inventados (`src/art/font.js`).
- **Juego:**
  - cámara de operador lejana y orbitada (zoom 0,62, órbita de reposo de −6°; 98b5be4): retraso, zoom dinámico,
    cámara al hombro (`DIRECTOR_TUNING.handheld`, o `cam=handheld:x` en la URL) y REVEAL (se aleja hasta un 40 %
    con explosiones grandes). Ojo: la escena ya pinta unos 668 draws (antes 375), y este plano añade un 15 % de draws
    y un 34 % de lonchas. Falta una pasada de rendimiento al final;
  - menú radial a cámara lenta (`src/game/wheel.js`): se abre manteniendo Tab, el botón central o LB; los
    poderes que se registran en el arsenal salen solos (con `entry.desc` como descripción);
  - apuntado libre con el ratón (`src/game/aim.js`), una mira animada por arma (`sights.js`) y ayuda con H;
  - arsenal único (`arsenal.js`): 0 carabina, 1–6 poderes, 7 arpón, 8 imán, 9 mazo, y la onda y la sierra con
    la rueda; clic derecho, granada a la mira;
  - entrar en los locales con el personaje bien iluminado (la niebla y la exposición se adaptan);
  - parámetro `ui=0` para grabar sin interfaz;
  - movimiento nuevo (Movimiento, 0fc9a45): saltos, deslizamiento, derrape, rebote en paredes, escalada y una pista
    de parkour en x 660–980 (`src/game/course.js`, `course=0|1`, `script=parkour`). El mundo recibe `ledges`,
    `climbs` (los de `buildMarket().climb` más los de la pista) y `platforms`.
- **Destrucción:**
  - ladrillo a ladrillo, con escombros horneados;
  - desgarro progresivo (`destruct.tear`), fragmentación en vuelo y `crush`;
  - seis poderes que apuntan a la mira (`powers.js`);
  - explosiones con humo de fluido en GPU (rejilla de vóxeles) que sube entre las torres, onda de polvo, brasas
    y fuego que se propaga y chamusca; se pinta antes del DOF mediante `r.forwardHooks` de `atmos.js`, que
    además exporta `PLIGHTS_GLSL`. Como mucho dos rejillas de humo a la vez;
  - API en la cabecera de `src/destruct/index.js`.
- **Vida:**
  - gente, tráfico, coches voladores, animales, lluvia y asfalto;
  - salas vestidas al entrar (`src/life/dress.js`): cada cosa es una pieza `sala-<material>-<cosa>`;
  - la gente y el gato reaccionan a los tiros;
  - gente a la escala nueva: adultos de 53, 57 y 61 px y niños de 42, en pixel art nativo;
  - luz con menos alcance y más contraste (d4b34f8, 48e4ea8): alcance, ganancia y ambiente en `renderer.js`
    (`lookReach`, `lookFalloff`); las luces marcadas con `lookFree` no se recortan;
- **Personaje:** 58 px dibujado nativo, caja de 15,7 × 53,3 px y saltos escalados (Movimiento, 8314831). La pista de
  parkour es ahora un andamio y una máquina expendedora junto a la escalera de la plaza, que mide 320 px y se trepa.
  Guion `parkour` de 12,3 s.
  - textos en japonés.

## Estado al cerrar la tanda (18-12-2026)

Todas las ramas hijas están unidas en la principal y en el HTML (`dist/play.html`). Esto es lo último que entró:

- **Óptica:** lente fina por lonchas, bokeh CUADRADO por defecto (`post.bokehShape`: `'square'`, `'round'` o
  `'blades'`) y brillos especulares (`post.glints = 1`). Los brillos salen en la carretera mojada, los charcos, el
  metal, el cristal y la chapa; siguen el especular de cada luz (`L.specular × post.specular`, 0cdb901), titilan y se
  vuelven bokeh. Ningún pase usa más de 4 salidas, así que va también en SwiftShader. Coste: +2,2 ms de GPU a
  1920×804 en high.
- **Jugabilidad:**
  - fogonazo nuevo, con llama en lonchas, luz fuerte con sombras duras y distorsión de calor (2852325; especular del
    fogonazo a 2,2);
  - armas físicas dentro de los locales y medidas del personaje de 58 px (7ebb21d);
  - el menú de armas ya no deja la calle desenfocada (01213ab);
  - profundidad del plano del jugador al trepar, puertas y seguimiento en altura (f1b6ccd).
- **Destrucción:**
  - dentro de los locales, cada cosa de la sala es un cuerpo propio, con cupo propio y disparos a las paredes;
  - cráteres quemados con el borde roto;
  - cuatro poderes nuevos en el arsenal;
  - luces con `lookFree`;
  - alturas ajustadas al personaje de 58 px.
- **Movimiento:** muñeco dinámico (`src/art/player/puppet.js`, redibujado cada fotograma desde un esqueleto con
  muelles). `game.js` carga `puppet.js` y `avatar.js` queda sin uso. Rinde 90 fps en vivo a 1920×804.
- **Pantalla de carga:** primero una ciudad de neón en 3D, y al final nuestra propia calle: un cartel CARGANDO en el
  letrero de una tienda de fideos y la esquina que se va montando (d5cc717). Carga por pasos con progreso real, se
  juega con el ratón y se dibuja en un worker (`src/ui/loader.js`). Parámetros: `loader=0` sin pantalla, `loader=page`
  en la propia página, `loader=demo:0.55` congelada en un porcentaje y `loaderDebug=1`.
- **Capturas:** `tools/shot.cjs --gpu` dibuja en la GPU de verdad (ANGLE / D3D11). Es unas tres veces más rápido que
  SwiftShader y tiene los mismos límites que un navegador. Sin `--gpu` sigue usando SwiftShader.

## Tanda 2 (encargada el 18-12-2026, tras la primera partida del propietario)

**Pantalla de carga y menú de opciones (Carga): CERRADO (cdbe5bb, ea741f8 y d6821da):**
- los textos son pequeños y van integrados en los rótulos de la calle; las piezas llegan poco a poco, con luces;
- menú de opciones en `src/ui/options.js`: se abre con Esc, se guarda en `localStorage` (`azahar.options.v1`) y se
  quita con `options=0`. Con `manual=1` no se leen los ajustes guardados, para que las capturas salgan siempre igual.

**Óptica: CERRADO tras la segunda pasada (087a8c1):**
- bokeh fuerte delante: las luces por delante del foco abren en discos cuadrados grandes (`post.nearBokeh` y
  `post.nearBokehMax`, con un tope del 7,5 % de la altura);
- caída de foco hacia arriba tipo tilt-shift (`post.tilt`, `tiltStart`);
- fondo más tranquilo (`farBokehThreshold`).
- Primera pasada (41fcb25):
- menos desenfoque: objetivo de 200 mm y tope del 5 %, y el primer plano crece de forma progresiva
  (`post.nearDof`, `post.nearMax`);
- luz de borde en el primer plano (`post.rimLight`);
- bokeh analógico, cuadrado por defecto: ojo de gato, borde irregular, anillos, polvo y discos más grandes;
- looks en `src/engine/looks.js`: `engine.setLook('limpio' | 'cine' | 'pelicula' | 'neon')`, con la lista en
  `engine.looks`. Por defecto `'cine'`: grano, halación, LUT y viñeta;
- el bloom es el de Vida, sin tocar;
- la lente cuesta +1,5 ms de GPU a 1920×804.

**Vida:**
- Más claroscuro en la luz, sobre todo en los personajes.
- Luces en la acera de delante, como si salieran de comercios fuera de cuadro, para que el primer plano no se vea
  apagado ni plano y tenga brillos que hagan bokeh.
- Una capa de material por encima de todo (reflejo o barniz sutil, tipo transparencia) para darle un toque.
- Asfalto mucho más trabajado.
- La carretera y la acera de primer plano llenas de elementos, en muchas capas, para que funcione el paralaje
  delante (ahora solo funciona en los edificios).
- Vehículos mucho mejores: cyberpunk, varios modelos y en movimiento, construidos en lonchas con piezas por dentro
  para que Destrucción los despiece.

**Edificios:**
- Mucha más verticalidad: niveles, balcones y plazas a los que se puede subir, muchos accesos y paredes que no se
  sientan planas.
- Muros entre locales como piezas rompibles.
- Densidad detrás: al reventar un edificio nunca debe verse el fondo. Que se vea masivo: estructura, plantas y relleno
  hasta atrás.
- Rótulos y banderolas que cruzan hacia la cámara, en profundidad, y no solo en horizontal.
- Interiores en altura trabajados como niveles: pisos, áticos, azoteas, terrazas, balcones corridos, galerías, plazas en
  altura y escaleras interiores, con entradas claras marcadas en `buildMarket().entrances`.

**Destrucción:**
- LO MÁS URGENTE: enganchar las salas y la estructura de las plantas altas (`buildMarket().floors` y
  `placeFloorRoom`). Ahora no se crean nunca en el juego, así que al reventar una torre detrás no hay nada.
- Los locales se rompen también desde fuera hasta quedar inutilizados, y los muros entre locales se rompen.
- Rotura más limpia, de cubitos de vóxel, sin ruido.
- El meteorito llega desde la profundidad, para que se vea el agujero que hace.
- Imán más realista: los trozos orbitan despacio y con física.
- Humo con un toque sutil de vóxel, y el humo del cañón dura más.
- Explosiones y efectos más coloridos, con un color según el arma o el poder.
- Poderes meteorológicos potentes.
- Vehículos que se despiezan, con piezas por dentro (los de Vida).

**Jugabilidad: bloque 1 hecho y unido (898da06 y c534a68):**
- el fogonazo sale de la boca del arma hacia la mira;
- la cámara está más cerca;
- mira y menú nuevos;
- se entra por los agujeros;
- el humo del cañón usa el de Destrucción (`muzzleSmoke`, si está) y el mazo explota en ámbar.

Pendiente:
- Bloque 2: entrar en los edificios a cualquier altura, fácil e intuitivo (indicación clara junto a cada entrada, la E o
  entrar directo saltando o trepando, cámara bien colocada en cada interior y moverse dentro como en un nivel). Espera a
  las `entrances` de Edificios.
- Encargo nuevo: cámara de seguimiento a mano, como un operador corriendo detrás (pasos, inercia humana, reencuadres
  torpes y caza del foco). Modos `fija`, `operador` y `a mano corriendo`, y todos los parámetros de cámara expuestos en
  `DIRECTOR_TUNING` para el menú de opciones.

**Encargos añadidos el 18-12-2026 (segunda ronda de notas del propietario):**
- **Óptica:** investigar las mejores técnicas de DOF cinematográfico (y optimizarlo); arreglar que los objetos no se
  desenfoquen igual que el suelo a la misma distancia; y bokeh ORGÁNICO y redondo, con texturas de diafragma (deja de
  ser cuadrado).
- **Jugabilidad:** cámara más desde abajo, en contrapicado más marcado.
- **Vida:** textura del suelo mucho mejor, luz de borde en todo lo que tiene volumen, y luz frontal sutil, por zonas y con
  tonos distintos. Los elementos del suelo pasan a la sesión nueva.
- **Suelo y primer plano (sesión nueva, `claude/azahar-suelo-*`):** muchos elementos en el suelo y en la acera de
  delante, en muchas capas, horneados para no bajar los fps.

**Carga, encargo nuevo: opciones de cámara en el menú.** Distancia o zoom, FOV y ojo de pez, inclinación, órbita,
seguimiento de la mira, retraso, intensidad y modo de la cámara a mano, fuerza del DOF, bokeh delante, caída hacia
arriba y forma del bokeh, y fuerza de los golpes de cámara y de la cámara lenta. Con valores por defecto y en vivo.

**Óptica, trazado de rayos: HECHO (72d3dc5):**
- reflejos trazados en cristal, metal, chapa, azulejo, plástico y pantallas (`src/engine/ssr.js` y `shaders/ssr.js`):
  a media resolución, con rayos contra la pila de lonchas, cono por rugosidad, fundido en los bordes y acumulación
  temporal. Se controla con `post.reflectionsTraced`; el suelo mojado mantiene su reflejo exacto;
- sombras trazadas: la sombra corta de las lonchas para todas las luces (`post.tracedShadows`, solo en high);
- reflectancia y rugosidad salen del `gloss` de cada pieza (vidrio ~0,95, metal 0,8–0,9, azulejo y plástico 0,6–0,7,
  mate ≤ 0,3), pactado con Vida sin canal nuevo;
- presets: low apagado; medium con reflejos de 8 pasos; high con 14 pasos más las sombras (~0,8 + 0,4–1 ms).

**Movimiento: CERRADO (5acd1a2 y a079dd1, avisos de agarre y llegada en el bus y `player.place`):**
- personaje laminado como la ciudad: cada parte es una pila de cartas planas con un nivel entero por elemento y aire
  entre cartas;
- movimiento más ágil y rápido (el recorrido de parkour pasa de 12,3 a 9,9 s);
- relleno tenue y dos contraluces con el color de las dos luces que más pesan donde está el jugador, recortes de neón
  y luz propia en el visor y la mochila;
- la boca del arma apunta exactamente a `aimLocal`, lo que puede arreglar el fogonazo torcido.
- Pendiente: ragdoll con las explosiones.
- AVISO DE RENDIMIENTO: en vivo, el guion de parkour va a 49,5 fps a 1920×804 (antes 90). No es por el personaje, sino
  por la escena: 719 draws y 94 luces. La pasada de optimización de la principal ya es necesaria.

**Principal:**
- Estudiar cómo optimizar para que vaya más rápido sin perder el aspecto.
- Unir lo de cada sesión según termine y repartir la galería.

## Pendiente que venía de la tanda 1

- **Rendimiento:** la escena pasó de unos 375 draws a más de 650, con la cámara lejana, las salas de todas las plantas,
  la plaza y los objetos sueltos. En la RTX 2080 Ti va a 60 fps, pero hay que hacer una pasada (hornear lo lejano,
  `step: 2` en lo pequeño, `autoQuality`) para gráficas de gama media.
- **Humo:** volutas en lo alto de la columna (ahora arriba parece un velo).
- **Óptica:** densidad de brillos por material.
- **Por comprobar a mano en el navegador:** que el círculo oscuro al disparar ha desaparecido con el fogonazo nuevo;
  el mando físico; el ratón dentro de los locales.
- **Lección para la principal:** probar cada unión en una rama temporal y mover la principal solo cuando el juego
  arranca, porque las ramas hijas unen la principal en cualquier momento. Ya pasó una vez: un primer intento de
  Óptica (85e2dc2) se coló y se deshizo con el revert 54f5d73. Si alguna rama vieja vuelve a traer ese commit y choca
  en `dof.js`, `shaders/dof.js`, `atmos.js` o `director.js`, hay que quedarse con la versión de la principal.

## Qué había hecho la etapa en la nube

- **Motor** (`src/engine/*`):
  - lonchas con aire entre capas (`sprite.gap`);
  - atmósfera: rayos volumétricos, niebla, reflejos mojados exactos por capa, lluvia, desenfoque
    de campo con bokeh, bloom y etalonaje;
  - lente de cine (`lens.js`: pitch, roll y ojo de pez, como homografía exacta);
  - movimientos de cámara por claves (`cinecam.js`);
  - API de destrucción base (`updateTexture`).
- **Kit de ciudad** (`src/art/city/*`): seis estilos de edificio (12 edificios aprobados), rótulos,
  locales, puestos, vehículos, suelo y torres (`towers.js`). API resumida en `docs/kit_api.md`.
- **Calle** (`src/world/market.js`):
  - un cañón de torres que se salen del encuadre, con cuatro filas de fondo y sin cielo abierto;
  - 12 huecos de locales según `ref/interiores/CONTRATO.md`, con salas provisionales;
  - relleno de acera y de primer plano;
  - cuatro movimientos de cámara: `opening`, `market`, `walk` y `rise`.
  - Peor caso medido: 222 draws y 1701 lonchas.
- **Referencias de ambiente** (Seedream 5.5): `ref/calle/` y `ref/interiores/` (12 locales).

## Cómo verlo y medirlo

```bash
npm install
node tools/shot.cjs --entry src/dev/market_entry.js --out /tmp/calle.png --query "x=800" --size 1280x536
node tools/cine.cjs src/dev/market_entry.js opening /tmp/opening 24 1280 536
```

- Parámetros de la página de desarrollo: x, y, zoom, shift, pitch y roll (en grados), fish,
  `cine=<movimiento>`, t, debug, q, vol y explode.
- Desde JS: `window.__azahar.frame(x, t)`, `.shot(nombre, t)` y `.engine.stats`.
- En un navegador sin GPU (SwiftShader) la calle va a 3–7 s por frame. Con una GPU de verdad debería
  ir en tiempo real, pero aún no se ha medido.

## Rendimiento y escalado (Rendimiento, 18-12-2026)

**Formato fijo y escalado.** El juego arranca en 16:9 con bandas negras, dibuja a una resolución interna FIJA (900p por
defecto) y la sube a los píxeles de la pantalla con FSR 1 (EASU + RCAS). La imagen es la misma en cualquier ventana.
- `src/engine/display.js` (nuevo, lado de la página): formato (`16:9`, `2.39:1`, `16:10`, `libre`: este sigue a la
  ventana), pantalla completa con F11 o el botón pequeño de arriba a la derecha (Esc sigue abriendo el menú: Keyboard
  Lock; para salir, mantener Esc o pulsar F11). API: `display.set({ format, height, upscaler, sharpness })`,
  `display.toggleFullscreen()`, listas `FORMATS`, `HEIGHTS` y `UPSCALERS` para el menú.
- `src/engine/upscale.js` (nuevo): el pase de la lente de cine ya remuestreaba la imagen para girarla, así que el
  escalado no añade pase: RCAS (nitidez) a resolución interna y EASU como filtro de la lente. El viñeteado, la
  aberración y el grano van después, a resolución nativa, sin afilar. Con `upscaler: 'bicubic'` se usa el Catmull-Rom
  de siempre.
- Motor (`index.js`): el lienzo va siempre a resolución nativa y la imagen interna es `display.height × quality.scale
  × el paso de autoQuality`; `engine.display`, `engine.setDisplay()`, `stats.canvasW/canvasH`. Antes las calidades
  media y baja encogían el lienzo y lo estiraba el navegador con un bilineal borroso: ahora pasan por FSR.
- Parámetros de `play_entry`: `formato=`, `res=540|720|900|1080|1440|0` (0 = nativa), `escalado=fsr|bicubic`,
  `nitidez=0..1`, `auto=0`. Con `manual=1` (capturas y bench) queda libre y nativa, como antes.

**Por qué FSR 1 y no temporal.** DLSS, XeSS y FSR 2-4 no existen en WebGL; lo último (DLSS 4.5, FSR Redstone y el
neural «FSR Diamond», anunciado el 7-12-2026 pero sin publicar) es de drivers nativos. Un escalado temporal (TAAU,
estilo FSR 2) necesita fotogramas con jitter y vectores de movimiento, y aquí cada capa se mueve con su paralaje, las
lonchas se deslizan unas sobre otras, la lluvia y las chispas van después de la lente y el grano cambia en cada
fotograma: el historial dejaría estelas justo en los bordes del pixel art. Además WebGL2 no tiene `textureGather`.
El escalado entero tampoco sirve: la lente gira y curva la imagen, así que no queda rejilla entera. EASU estira su
núcleo a lo largo de los bordes y se limita a los 4 texels más cercanos (sin halos), y eso casa con los texels
«sharp bilinear» del G-buffer. Comparativa en `out/escalado/` (nativa, 900p y 720p con FSR, 720p bicúbico).

**Páginas de texturas (`index.js`).** Las cosas pequeñas traían cada una su textura (las 4 salas de x = 620 ponían
unos 240 lotes; una sola, 82). Cada lote con cambio de texturas cuesta varios microsegundos de GPU en ANGLE / D3D11.
Ahora, la primera vez que una textura de hasta 1024 px se dibuja como sprite, se copia en la GPU a una página
compartida de 2048 × 2048 y libera la suya; `spritelist.js` suma `tex.ox / tex.oy` al marco y corta los lotes por
textura GL, no por SpriteData. La imagen sale idéntica píxel a píxel. Los suelos y paredes (mipmaps, REPEAT) salen de
la página al pedir mipmaps. Resultado: 588 → 371 llamadas en x = 620 a 1080p.

**autoQuality (`index.js`).** `engine.autoQuality = true` (el juego lo enciende al arrancar, salvo `auto=0`) mantiene
`engine.autoTarget` (60) fps. Mira el tiempo entre fotogramas y el tiempo de GPU de cada fotograma (con una consulta de
tiempo). Si los fotogramas llegan tarde o la GPU se come el 92 % del presupuesto durante 1,5 s, baja la resolución
interna un paso (×1, 0,9, 0,8, 0,7, 0,6 y 0,5). Por debajo del último paso baja el preset. Sube un paso tras 5 s con la
GPU por debajo del 60 %. Como mucho, un cambio cada 2 s. El formato no cambia nunca: solo se nota más blando.
`stats.autoScale` y `stats.gpuMs` dicen dónde está.

**Antes y después** (RTX 2080 Ti COMPARTIDA con otras siete sesiones: la GPU estaba al 20–100 % de uso por otros
Chromium; bucle real con `requestAnimationFrame` sin límite de 60 Hz, guion `parkour`, `x = 470`, 5 s, medidas
alternadas antes / después; ver la nota de abajo):

| Toma | Antes (9f3722a) | Después |
|---|---|---|
| 1920 × 804, 2,39:1, nativa (como jugaba el propietario) | 72 / 73 fps | 92 / 76 fps (solo las páginas de texturas) |
| 1920 × 1080, 16:9: antes nativa; después 900p + FSR 1 (lo nuevo por defecto) | 75 / 65 fps | 106 / 104 fps |
| 1920 × 1080, 16:9, 720p + FSR 1 | — | 155 fps |
| Llamadas de dibujo en x = 620, 1080p | 588 | 371 |
| Tirón al cambiar de resolución (autoQuality), 1080p | — | 50–80 ms, como mucho uno cada 2 s |

(Dos rondas alternadas; el peor fotograma de cada toma, 35–120 ms antes y 55–85 ms después, viene de tirones del
propio recorrido que ya estaban: no es de esto.)

- Tiempo de GPU por fotograma en la misma página, alternando (x = 620, 1920 × 1080; mínimo de 5 rondas): nativa
  19,9 ms, 900p 13,9 ms, 720p 11,0 ms, 540p 8,5 ms.
- Dónde se va el tiempo: el margen de la lente de cine (0,52) hace que todo se dibuje 2,3 veces más grande que la
  pantalla (2918 × 1222 para 1920 × 804); con margen 0 la GPU baja de 25,9 a 7,4 ms. No se puede recortar: el giro de
  reposo (−6°), la inclinación (7°) y el ojo de pez lo piden de verdad (mediana de 0,57 en el parkour). Por eso la
  resolución interna es la palanca buena. El pase de lonchas (G-buffer) es casi todo lo demás y crece con el número
  de lotes, no con los píxeles: a un cuarto de píxeles solo bajaba de 10,1 a 8,8 ms.
- Las luces (1,3 ms) y el posproceso a media resolución no merecían tocarse en esta pasada.
- AVISO: los 49,5 fps del aviso de Movimiento se midieron también con la GPU compartida; con menos carga, el mismo
  código de antes da 72 fps a 1920 × 804. Todas las cifras de esta máquina bailan un 20–40 % según lo que hagan
  las otras sesiones; las comparaciones valen porque se alternaron.

**Ficheros de otras sesiones tocados (lo mínimo):** `src/engine/atmos.js` (Vida / Óptica: 3 líneas en el pase de la
lente, que llama a `r.upscale`), `src/engine/spritelist.js` (Destrucción: la página de la textura en el marco y el corte
de lotes), `src/dev/play_entry.js` (Jugabilidad / Carga: `layout()` pasa a `attachDisplay`, `display` llega a
`createOptions`, `autoQuality` al arrancar). El menú de opciones es de Carga: tiene la API en la nota
`rendimiento-para-carga.md` de la carpeta compartida.

**Pendiente:** hornear las salas en su atlas lo haría Jugabilidad con Destrucción (`registerRoom` busca las piezas por
`s.tex.data`, que sigue igual con las páginas); un escalado temporal, si algún día hace falta, pide vectores de
movimiento por capa; probar en una gráfica de gama media de verdad.

## Rendimiento (medido el 18-12-2026 en una RTX 2080 Ti)

Medido con `node tools/bench.cjs` (Chromium sin ventana sobre la GPU de verdad: ANGLE / D3D11). Cada número es
el tiempo de un fotograma entero, CPU más GPU, esperando a que la GPU acabe.

| Toma | 1280×536 | 1920×804 | 2560×1072 | draws | lonchas | luces |
|---|---|---|---|---|---|---|
| Calle, x = 800 | 6,3 ms (158 fps) | 8,5–10,4 ms (~100–118 fps) | — | 204 | 1286 | 51 |
| Calle, plano `opening` (peor caso) | — | 12,4 ms (81 fps) | — | 211 | 1771 | 49 |
| Calle, plano `rise` / `market` | — | 8,8 / 10,2 ms | — | 217 / 213 | 1309 / 1595 | 53 / 51 |
| Juego, x = 620 (cámara de cine, 12 salas reales) | 10,8 ms | 10,8 ms (93 fps) | — | 226 | 916 | 45 |
| Juego, junto al bar (x = 1400) | 8,4 ms | 12,2 ms (82 fps) | — | 229 | 933 | 45 |
| Juego, dentro del bar | 8,6 ms | 13,8 ms (72 fps) | — | 211 | 697 | 42 |
| Juego con todo unido (vida, destrucción, poderes), x = 700, en reposo | — | 13,5 ms (74 fps) | — | 343 | 1280 | 69 |
| Lo mismo usando las cinco armas físicas (`script=armas`) | — | 16,0 ms de media, p95 21,8 ms | — | 393 | 2043 | 54 |

- La CPU no es el problema: 1–2 ms por fotograma. Todo el peso está en la GPU y crece con los píxeles.
- Las lonchas son casi la mitad del coste: el peor plano baja de 12,4 a 6,7 ms con `vol=0`. El resto se lo
  llevan las luces y el posproceso. Solapamiento medio de lonchas: 8–9 capas por píxel (máximo 71).
- Calidad `medium` (80 % de resolución): 8,2 ms en el peor plano; `low` (60 %): 5,8 ms.
- La cámara de cine del juego (inclinación, giro y ojo de pez) dibuja un 45 % de margen alrededor de la pantalla
  para poder girar la imagen: eso cuesta píxeles, pero el encuadre más cerrado lo compensa.
- Las 12 salas en las que se puede entrar cuestan unos 2 ms a 1920×804 respecto a las cajas provisionales. Vistas
  desde la calle tienen solo 2 luces y sin sombra; con sombra costaban 4 ms más. Al entrar se encienden todas.
- Jugando en tiempo real a 60 Hz va a 60 fps clavados, también al entrar y salir de los locales. Había un tirón de 30–60 ms la primera vez que se veía
  cada parte de la calle (la GPU prepara texturas al primer uso). `game.warm()` recorre la calle durante la
  carga y lo quita. La carga tarda unos 10–14 s, casi todo en generar la calle.
- Carga: el primer fotograma tarda unos 3 s (shaders).

Presupuestos propuestos, para que en una gráfica de gama media (unas 3–4 veces más lenta que esta) vaya a 60 fps
en calidad `medium` a 1920×804:

| Por fotograma | Tope | Ahora (peor caso) |
|---|---|---|
| Draws | 250 | 229 (juego, junto al bar) |
| Lonchas visibles | 1800 | 1771 (plano `opening`) |
| Solapamiento medio de lonchas | 9 por píxel | 9,3 (plano `rise`) |
| Luces visibles | 56, de ellas como mucho 8 con sombra | 53 |
| Luces por local (CONTRATO.md) | 6, 2 con sombra | — |
| Tiempo en esta GPU a 1920×804, `high` | 10 ms | 13,8 ms (juego, dentro del bar) |

- Se pasan del tope de tiempo el plano `opening` (12,4 ms) y el juego junto al bar y dentro de él (12,2–13,8 ms).
  En la calle, lo más barato es poner `step: 2` o `relief: 0` en las piezas lejanas o pequeñas (consejo del kit
  de ciudad). En el juego, bajar el margen de la lente de 0,45 a 0,4 ahorra un 7 % de píxeles.
- El jugador (muñeco, disparos y su luz de relleno) añade 4–5 draws, 33 lonchas y 1 luz; mientras dispara,
  1–2 luces más (una con sombra).
- Hecho: el motor baja solo la resolución interna si una máquina no llega (`autoQuality`, ver «Rendimiento y escalado»).

## Pendiente de la etapa en la nube (sin revisar desde entonces)

- Peticiones al motor que salieron de la calle:
  - poder excluir un objeto de la niebla o del desenfoque;
  - techo para las salas;
  - más control del desenfoque lejano;
  - un tipo de luz más barato para los rótulos.
- Puntos flojos de la calle:
  - el contrapicado fuerte se lee plano;
  - las ventanas de las torres son bloques de color;
  - las salas provisionales son simples.
- Después: medir en GPU real, hacer el HTML jugable único y el artefacto final.
