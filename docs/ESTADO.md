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
| Explosiones | `claude/azahar-explosiones` | `src/destruct/booms/*`, `src/dev/boom_lab*.js`, `tools/boom_*.cjs`, `ref/explosiones/` |
| Rendimiento y escalado | `claude/azahar-rendimiento-final` (la pasada final) | `src/engine/upscale.js`, `src/engine/display.js`, las páginas de texturas y `autoQuality` de `src/engine/index.js`, `tools/perf.cjs` |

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

## Tanda 2: CERRADA (18-12-2026, principal 4b61c6e)

Todo lo de abajo está unido en la principal y en `dist/play.html`, incluida la pasada final de rendimiento:
- 95–99 fps de media en vivo a 1920×1080 en la RTX 2080 Ti, y 60 fps clavados a 60 Hz con el p99 en 16,8 ms;
- 58 fps en gama media aproximada con `autoQuality`;
- llamadas de dibujo: 557 → 419 en reposo y 1261 → 850 con explosiones, con la misma imagen.
Ninguna rama hija tiene trabajo sin unir. Lo que quedó fuera:
- que una explosión tumbe al personaje;
- los poderes de agujero de gusano y de metralla;
- las volutas del humo;
- comprobar a mano el mando y el ratón dentro de los locales.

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

**Vida: HECHO y unido (2bd8662, 3311dae, 66bd08d y d4a4332). Los objetos de la acera de delante pasan a Suelo:**
- Más claroscuro en la luz, sobre todo en los personajes.
- Luces en la acera de delante, como si salieran de comercios fuera de cuadro, para que el primer plano no se vea
  apagado ni plano y tenga brillos que hagan bokeh.
- Una capa de material por encima de todo (reflejo o barniz sutil, tipo transparencia) para darle un toque.
- Asfalto mucho más trabajado.
- La carretera y la acera de primer plano llenas de elementos, en muchas capas, para que funcione el paralaje
  delante (ahora solo funciona en los edificios).
- Vehículos mucho mejores: cyberpunk, varios modelos y en movimiento, construidos en lonchas con piezas por dentro
  para que Destrucción los despiece.

**Edificios: HECHO y unido (082238c, 49863b7, 5042c6e, bf25512, 5c441a1, 2176f1e, 00ceef8 y 520f1f5): interiores por zonas, medianeras, relleno detrás, galerías a tres alturas, entradas con sala detrás, patios de luces, balcones corridos, salas en profundidad, última capa gruesa y fondos más cyberpunk:**
- Mucha más verticalidad: niveles, balcones y plazas a los que se puede subir, muchos accesos y paredes que no se
  sientan planas.
- Muros entre locales como piezas rompibles.
- Densidad detrás: al reventar un edificio nunca debe verse el fondo. Que se vea masivo: estructura, plantas y relleno
  hasta atrás.
- Rótulos y banderolas que cruzan hacia la cámara, en profundidad, y no solo en horizontal.
- Interiores en altura trabajados como niveles: pisos, áticos, azoteas, terrazas, balcones corridos, galerías, plazas en
  altura y escaleras interiores, con entradas claras marcadas en `buildMarket().entrances`.
- En los edificios de delante, interiores de 2 o 3 salas de fondo, con plantas y salas de tamaños distintos, para que se
  vea macizo. La última capa (núcleo o medianera, `estructura-nucleo-…`) es casi indestructible y la endurece
  Destrucción.
- **Fondo de la ciudad: HECHO y unido (53ca8d9, ad0e44c y ffc61a7):** `farcity.js` con 14 formas de edificio y ventanas por estados, filas lejanas, torres altas y segunda fila variadas, piezas lejanas prehorneadas y planas, y el neón de la calle reflejado en las torres lejanas. (Antes: fustes y filas lejanas sin variedad; se reparte
  `towers.js` con Edificios.)

**Destrucción: HECHO y unido (ca0921a, ef3bb5a, a3d410e, 0723b4f y 6324d74), con plantas altas y su estructura, locales rotos desde fuera, cubitos limpios, poderes del tiempo, meteorito desde el fondo, imán con física, colores por poder, humo en vóxeles, coches que se despiezan, tiro curvo en 3D y primer plano rompible:**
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

**Jugabilidad: bloque 1 y cámara hechos y unidos (898da06, c534a68, ae72ebf, 3ec5d0e y b684a59). Modos fija, operador y a mano corriendo, cámara baja, ajustes para el menú, disparo curvo hacia la cámara, zoom hacia el personaje y guía láser:**
- el fogonazo sale de la boca del arma hacia la mira;
- la cámara está más cerca;
- mira y menú nuevos;
- se entra por los agujeros;
- el humo del cañón usa el de Destrucción (`muzzleSmoke`, si está) y el mazo explota en ámbar.

Hecho y unido (85601f0, 53bfbfe y 7380efb): el jugador nunca sale del cuadro (margen seguro del 15 %), el zoom del operador se aleja con la acción, y entrar a distintas alturas (`src/game/heights.js`, que se activa con las `entrances` de Edificios). Pendiente antes:
- Bloque 2: entrar en los edificios a cualquier altura, fácil e intuitivo (indicación clara junto a cada entrada, la E o
  entrar directo saltando o trepando, cámara bien colocada en cada interior y moverse dentro como en un nivel). Espera a
  las `entrances` de Edificios.
- Encargo nuevo: cámara de seguimiento a mano, como un operador corriendo detrás (pasos, inercia humana, reencuadres
  torpes y caza del foco). Modos `fija`, `operador` y `a mano corriendo`, y todos los parámetros de cámara expuestos en
  `DIRECTOR_TUNING` para el menú de opciones.

**Encargos añadidos el 18-12-2026 (segunda ronda de notas del propietario):**
- **Óptica: HECHO y unido (95674dd y a12de5f).**
  - Investigación: el informe está en `optica_investigacion_dof.md`, en la carpeta de notas. La conclusión es seguir
    por capas, con sprites para los brillos.
  - Fallo arreglado: suelo, piezas y primer plano comparten los mismos radios, y los reflejos se desenfocan con el
    suelo (`reflectionDof 0`).
  - Bokeh redondo y orgánico por defecto: borde irregular, anillos, polvo, rayas (`post.scratches`) y una semilla de
    objetivo (`post.lensSeed`). El cuadrado sigue disponible.
  - Las chispas, las trazadoras y las balas se desenfocan según su propia profundidad.
  - Cuesta algo menos que antes.
- **Jugabilidad:** cámara más desde abajo, en contrapicado más marcado. Mecánica nueva: al apuntar por debajo del
  personaje, el tiro se curva hacia la cámara (z negativa), más cuanto más abajo, y las balas pasan silbando por el
  primer plano con estela, desenfoque y zumbido. Destrucción tiene que cubrir esas profundidades en su `hitTest`.
  FALLO: el zoom no se acerca hacia el personaje. Además: una guía visible del arma al punto (haz fino de color por
  arma), una luz en el punto de impacto, y que el personaje se vea más.
  FALLO NUEVO: al subir o alejarse, la cámara pierde al personaje de cuadro; hace falta una restricción dura de margen
  seguro. Y que el zoom dinámico se aleje cuando hay mucha acción alrededor y se acerque cuando está tranquilo.
- **Vida:** textura del suelo mucho mejor, luz de borde en todo lo que tiene volumen, y luz frontal sutil, por zonas y con
  tonos distintos. Los elementos del suelo pasan a la sesión nueva.
- **Rendimiento y escalado: el escalado y el formato ya están UNIDOS (fff14cd): `display.js` (16:9 con bandas, F11 o botón), `upscale.js` (FSR 1 dentro del pase de la lente), resolución interna fija de 900p y `autoQuality`. Con `manual=1` todo queda nativo. La lista de optimizaciones está en `rendimiento.md`, en la carpeta compartida; las páginas de texturas siguen como prototipo en `claude/azahar-rendimiento-6849e7`. LA PASADA FINAL DE OPTIMIZACIÓN ES EL ÚLTIMO ENCARGO.** Escalado tipo DLSS
  (lo mejor que haya en WebGL2), formato fijo 16:9 con resolución interna fija, pantalla completa, ventana libre y
  optimización a tope. Mientras las demás trabajan, solo investiga y prepara prototipos aislados en su rama. La pasada
  definitiva se hace sobre la principal cuando todo esté integrado.
- **Suelo y primer plano: HECHO y unido (a3d43a8 y b6e43b6); Destrucción las registra con su material (0442692):** muchos elementos en el suelo y en la acera de
  delante, en muchas capas, horneados para no bajar los fps.

**Carga: opciones de cámara en el menú, HECHO (676d7e0): pestañas, y una pestaña «Cámara» con modo, encuadre, seguimiento, desenfoque y efectos, en vivo y con valores por defecto por pestaña.** Encargo: Distancia o zoom, FOV y ojo de pez, inclinación, órbita,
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

**Movimiento: CERRADO tras la segunda pasada (60ca75d, viajero del tiempo con gabardina de plástico, aparatos, electricidad y animación procedural con física):** rediseño como viajero del tiempo con plástico por encima, aparatos y
electricidad, y una animación procedural con física (investigada en la web: ragdoll activo, IK de pies, inercia,
anticipación, aplastar y estirar, verlet en el plástico y los cables).
**Movimiento: personaje en VOLUMEN unido (e05aca6): 22 lonchas de piezas redondeadas, unos 19 px de fondo, casco con cresta, visor, hombreras, rodilleras, guantes, botas, cinturón, colgante, cable, antena y cápsula de mensajero con la flor de azahar; abrigo marfil con acentos naranja. Antes (5acd1a2 y a079dd1):**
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

## Explosiones (rama `claude/azahar-explosiones`, 18-12-2026): PROPUESTAS, falta que el propietario elija

Lo que pidió: las explosiones de ahora (la columna de llamas y humo que sube entre las torres) son «feísimas»; las quiere
de bloques gordos y redondeados (palomitas), con el corazón amarillo, una capa crema y bordes naranjas y rojos, que se
hinchan rápido y se enfrían a humo carbón que se queda colgado y suelta jirones; que la explosión ilumine la escena y
apague lo demás un momento, y que haya sombras por todos lados. **Nada de esto está enganchado al juego**: `fx.js` sigue
igual hasta que elija.

**Dónde verlo.** Clips de 2,75 s a 24 fps (1280 × 536, cámara del juego) y tiras de 6 fotogramas en `ref/explosiones/`
(`boom_A..F.mp4`, `boom_*_tira.jpg`, `boom_actual.*` = la de hoy, y `sombras_*.jpg`). En vivo:

```bash
node tools/build.cjs --entry src/dev/boom_lab_entry.js --template src/dev/blank.html --out out/boom_lab.html
# out/boom_lab.html?boom=A&loop=1   (loop=all: A..F seguidas; boom=0: la de hoy; botones abajo a la izquierda)
node tools/boom_clips.cjs --boom A      # clip, tira y medidas      node tools/boom_shadows.cjs   # hoja de sombras
```
Parámetros del laboratorio (cabecera de `src/dev/boom_lab.js`): `boom=A..F|0|none`, `t0`, `t` (con `manual=1`),
`loop=1|all`, `every`, `bx`/`bz` (sitio respecto al jugador; por defecto −100, 0), `escala` (1,3), `sombras=0|1`,
`luces=0|1`, `duck=0|1`. AVISO: cada página de la calle ocupa unos 3,5 GB en el navegador sin gráfica; más de tres a la
vez en esta máquina de 15 GB y el sistema mata alguna.

**Las propuestas** (`src/destruct/booms/`, una por fichero; `index.js` las lista en `BOOMS`):

| | Cómo se ve | Peor momento: draws / lonchas / luces / bloques |
|---|---|---|
| A · Palomitas (`a_palomitas.js`) | Racimo de bloques que revienta en 4 tandas, se hincha en 0,15 s y RUEDA sobre sí mismo; se enfría de fuera adentro a una nube baja de bloques carbón que suelta jirones. Cascotes con estela de humo y brasas cuadradas. | +2 / +370 / +5 / 370 |
| B · Cúpula baja (`b_cupula.js`) | Media esfera ancha pegada al suelo que se enfría rápido y se aplasta en una nube a ras de acera; anillo de polvo en bloques y piedras que rebotan. El humo bajo se lee poco de noche. | +2 / ≤ +800 / +4 / 300 |
| C · Escalones (`c_escalones.js`) | Stop motion a 12 fps y a píxel entero: los bloques no escalan, BAJAN de tamaño a saltos (24→19→15→…→3) mientras se enfrían, y los gordos se parten en tres. Brasas cuadradas. La más discreta. | +2 / +280 / +4 / 102 |
| D · Dirigida (`d_dirigida.js`) | Un chorro de fuego sale de la fachada hacia la calle durante un tercio de segundo, con una lluvia de cristales que centellean y rebotan y chispas rápidas; luego una nube oscura que sube rizándose. | +2 / +350 / +3 / 389 |
| E · Plasma (`e_plasma.js`) | Bloques magenta, cian y violeta que parpadean de uno a otro y giran rápido; a los 0,6 s se los traga el centro y revientan en un estallido blanco; barras de píxeles rotos alrededor y humo frío azulado. Luz que tiembla magenta y cian. | +2 / +180 / +3 / 43 |
| F · Grande (`f_grande.js`) | Bola grande de bloques gordos, tallo CORTO, hongo pequeño (dos remolinos), anillo de polvo, cascotes y brasas; luego una nube ancha que tapa la fachada y las torres un rato. Más luz y más apagón. | +2 / ≤ +1800 / +4 / 588 |
| La de hoy (`fx.js` + humo de fluido) | Columna de llamas y humo que sube entre las torres. | **+180** / +3900 / **+25** / — |

- Todas viven 2–4 s y no suben más allá de la segunda planta. Los bloques son de 3 a 30 texels (con `escala` 1,3), la
  persona mide unos 57. Cada bloque es un volumen de lonchas de verdad (una cúpula de 1–4 rebanadas, sombreado a 3 tonos
  dibujado en el píxel), iluminado por las luces de la calle y por las de la explosión, tapado por lo que tenga delante y
  desenfocado por la lente como lo demás. Todos los bloques salen de UNA hoja (`kit.js`, `makeBlockSheet`): una
  explosión entera son 2–4 llamadas de dibujo.
- Coste medido en SwiftShader (aquí no hay gráfica): el fotograma con la explosión y sin ella tarda lo mismo dentro del
  ruido (10,4–10,6 s; el pase de la calle manda). Las cifras de fps de verdad hay que sacarlas con `tools/bench.cjs` en
  la RTX: la de hoy añadía +180 draws y +25 luces; las propuestas, +2–4 draws y 3–5 luces.

**La luz** (`common.js`, `blastLight`), igual en todas salvo matices:
- fogonazo: luz puntual pequeña (sombras duras), muy fuerte y de 0,14 s, un poco por delante de la explosión para que lo
  que hay entre ella y las paredes proyecte; casi sin volumétrico (con más, la lluvia y la niebla se ponían lechosas);
- bola: luz naranja que tiembla y muere en 1–2,4 s siguiendo el centro de la nube, también con sombra;
- brasas: una luz baja, tenue y cálida 3,4 s, que ilumina el humo desde abajo (sin ella el humo carbón no se leía);
- **apagón**: `engine.post.duck` (0..0,95). Durante el fogonazo la escena baja un 70 % y vuelve en ~1 s. Medido: la
  esquina de arriba de la imagen pasa de 50 a 28 de luminancia media.

**Motor (aditivo, apagado por defecto, en el commit «Motor: apagón…»):** `renderer.js` exporta `lightDuck(L, post)` y
`glowDuck(post)`; el pase de luz escala el ambiente y las luces que no son `lookFree`; `shaders/lighting.js` (BASE_FS)
recibe `u_glow`, que escala el emisivo y el cielo; `atmos.js` aplica lo mismo a los rayos, a las partículas, a la lluvia
y al ambiente de la niebla. Con `post.duck = 0` la imagen es idéntica. Los bloques emisivos de la explosión dividen su
ganancia por `glowDuck()` para no apagarse.

**Sombras** (`src/destruct/booms/shadows.js`, `moreShadows`; hojas `ref/explosiones/sombras_explosion.jpg` y
`sombras_calle.jpg`):
- el problema: casi nada de la calle es `caster`. Hoy proyectan 39 instancias (el jugador, las farolas, unos pocos
  objetos y los coches aparcados): la gente, el tráfico, los animales y el mobiliario no proyectan nada;
- la propuesta: todo lo pequeño (marco < 200 × 160 texels) de las capas iluminadas entre la calzada y las fachadas pasa a
  proyectar en el plano de sombra más cercano a su profundidad (0 juego, 1 calzada, 2 voladizos). Pasa de 39 a ~460
  casters (~700 con una explosión), +14 draws (el pase de la máscara), y el mismo tiempo de fotograma en SwiftShader;
- con eso el fogonazo ya proyecta la moto, al motorista y a la gente sobre la fachada y el suelo de detrás;
- sin explosión NO cambia nada (0 píxeles). Con `luces=1` (las 14 luces más fuertes por delante de la gente, sobre todo
  los focos de las farolas a z −22 y −148, pasan a echar sombra: de 16 a 29 luces con sombra, +5 % de tiempo de
  fotograma en SwiftShader) tampoco: solo cambia la silueta de un coche (546 píxeles). La noche de la calle la llenan
  muchas luces blandas (neones, ventanas, escaparates) y ninguna manda, así que las sombras no se leen aunque estén. Lo
  que se ve en `sombras_calle.jpg` es eso. Para que haya sombras claras sin explosión hace falta una luz que mande en
  cada zona (un foco bajo y fuerte delante: un escaparate de la acera de delante, un coche con los faros, un cartel
  grande), y eso es del frente de Vida;
- 4 planos bastan para esto: la gente y los coches están a menos de 10 px de su plano. No hizo falta tocar `CASTER_Z`.
- Para integrarlo de verdad (Vida): `{ caster: 0 }` en las piezas de `people.js` y `street.js`, `{ caster: 1 }` en las de
  `traffic.js`, y `castShadow: true` en los focos de las farolas de `market.js`.

**Cómo se integra la que elija en `fx.js`:**
1. `createFx` crea un kit (`createBoomKit(engine, { scale })`) y llama a `kit.update(dt)` en su `update`.
2. `explosion(X, Y, Z, R, E, color)` llama a `BOOMS[x].fn(kit, X, Y, Z, { R: R * k })` en vez de los vóxeles de llama, el
   brillo suave y las chispas; la escala sale de `R` (granada 64 → 1,3) y `color` se pasa para teñir el fogonazo y la bola
   (en el kit falta una paleta por color de arma: se añade una fila a la hoja por cada color).
3. `index.js`: `voxelSmoke` y la columna del humo de fluido sobran en las explosiones (se quedan para los fuegos);
   `bounceLight` y `flashCasters` se pueden quitar (el kit ya pone el fogonazo y la bola).
4. La destrucción (cuerpos, cascotes de verdad, cráteres, onda de polvo con `shockDust`) no cambia.
5. `moreShadows` o, mejor, los casters en los ficheros de Vida (arriba).

### Segunda tanda: explosiones con FÍSICA (corrección del propietario, 18-12-2026)

La referencia buena no eran las palomitas, sino vóxeles con física simulada que se mueven con el viento, las
explosiones y las ondas («necesitamos mucha física en este juego»). Hecho en la misma rama, reutilizando la hoja de
bloques, `blastLight`, `post.duck` y las herramientas de grabación:

- **`src/engine/forces.js`** (nuevo, aditivo: `installForces(engine)` deja `engine.forces`; el laboratorio lo instala, el
  juego aún no). Es el campo de fuerzas común: viento de fondo con ráfagas que corren por la calle y remolinos lentos,
  ONDAS EXPANSIVAS (frente esférico a velocidad finita que se frena hacia su alcance; dentro de la cáscara el aire sale
  disparado), gas caliente que se expande, y `forces.air(x, y, z)` = la velocidad del aire en un punto. Cada sistema la
  sigue con su propia tasa de arrastre: lo ligero se va con cada ráfaga y lo pesado casi no se entera.
  `forces.windSource(fn)` toma el viento del clima (`claude/azahar-clima` ya tiene `wind.at(X)`); `forces.waves` es
  público para que otros reaccionen al frente.
- **`src/destruct/booms/voxels.js`**: cada vóxel (fuego, humo, ceniza, polvo, cascote, chispa) es un cuerpo con
  velocidad, tamaño, masa (arrastre ∝ 1/tamaño), peso, flotación por calor y temperatura. Choca con el suelo, la fachada y
  las cornisas, balcones y pasarelas (`buildMarket().platforms`): rebota, rueda y se queda dormido hasta que lo despierta
  una onda. Se enfría (los pequeños antes) y cambia de color y de tipo: el fuego pasa a humo si es grande y a ceniza si
  es pequeño. El humo frío pesa un poco más que el aire: sin viento se abre de lado y baja despacio, no sube en columna.
  Las ondas LEVANTAN POLVO del suelo por donde pasa el frente (así se ve la onda) y empujan el humo que ya había.
- **La lluvia** se inclina con el aire que hay delante de la cámara (`scene.rain.wind`): con viento, y de golpe cuando
  pasa una onda.
- **Propuestas** (`src/destruct/booms/physical.js`, `?boom=<nombre>`; clips `ref/explosiones/fisica_*.mp4` y tiras):

| | Física | Peor momento: vóxeles / draws / lonchas |
|---|---|---|
| viento | mediana, onda fuerte, VIENTO LATERAL FUERTE (170 px/s con ráfagas): el fuego se tumba y el humo se va calle abajo | 870 / +10 / +2900 |
| pesada | vóxeles gordos y cascotes grandes, onda débil, sin viento: caen, rebotan, ruedan y se quedan. OJO: los bloques de fuego gordos aún suben demasiado (la flotación no depende del tamaño); falta un factor de peso por explosión | 640 / +10 / +2100 |
| ligera | muchos granos pequeños y ligeros, onda muy fuerte, sin viento: la onda los lanza lejos y el humo se abre de lado y baja | 1270 / +10 / +3700 |
| fuego | mucho fuego y poco humo, brisa: sube, se consume y apenas deja nube | 770 / +10 / +2500 |
| humo | poca llama y mucho humo oscuro que se queda colgado; ráfagas de derecha a izquierda se lo llevan (y la lluvia se inclina a la izquierda) | 950 / +10 / +3500 |
| cadena | cuatro explosiones seguidas a 0,45 s a lo largo de la calle: cada onda empuja el fuego y el humo de la anterior, y la lluvia se agita con cada golpe | 1840 / +9 / +6200 (1 ms de simulación por paso) |

- **Coste**: la simulación va en la CPU, 0,5–0,6 ms por paso con 900–1300 vóxeles en esta máquina (el pico de 4–7 ms es el
  paso en que nacen todos de golpe; se puede repartir en varios pasos). Con eso caben unos pocos miles sin GPU. El dibujo
  son unas 10 llamadas más y 2–4 mil lonchas (cada vóxel, de 1 a 3 rebanadas); en la RTX hay que medirlo con
  `tools/bench.cjs`. Si hicieran falta decenas de miles, el siguiente paso es simularlos en textura (como el humo de
  fluido de `smoke.js`) y dibujarlos con las instancias en textura de `spritelist.js`.
- **Ganchos apuntados, no enganchados** (son de otros frentes): `sway.js` del clima puede tomar el viento de
  `forces.air`; la gente y los coches de Vida pueden leer `forces.waves` (un frente con k > 0,4 que pasa por una persona:
  tambalearse o caer, si hay ragdoll); los cuerpos de `destruct/physics.js` pueden recibir el aire igual que los vóxeles
  (arrastre muy bajo: solo los mueve una onda fuerte).
- **Integración**: `installForces` en `createEngine` (una línea en `index.js`) y `forces.update(dt)` al principio de
  `engine.update`; en `fx.js`, `explosion()` llama a `blast(ctx, X, Y, Z, params)` con los parámetros de la propuesta
  elegida (escala con `R` y `E`) y `index.js` de destrucción llama a `vox.update(dt)`.

### Tercera y cuarta tanda (18-12-2026): experimentos y TÉCNICAS DISTINTAS

**Tercera tanda, experimentos con la destrucción real** (`src/destruct/booms/scenarios.js`, `?boom=acera|bombona|coche|
escaparate|cornisa|calzada|lluvia|onda|techo`). `bridgeDestruction` pasa lo visual de la destrucción del juego a los
vóxeles físicos sin editar `src/destruct` (cambia en vivo `sys.fx.explosion`, `sys.flame`, `sys.smokeVoxel` y
`sys.smoke.emit`): lo que se rompe, se rompe de verdad (cristal, coche, bombona, plantas) y lo que se ve es de vóxeles.
`createShove`: la onda empuja con muelles a la gente, los carteles, la basura y los bolardos (sustituto de los ganchos
de Vida y Clima). La explosión ocupa varias capas en Z, la luz de la bola cambia de color con la temperatura y el humo
choca por debajo con pasarelas y cornisas. Grabados: `exp_acera` (con la cámara en marcha), `exp_onda`, `exp_coche`,
`exp_bombona`, `exp_escaparate` y `exp_cornisa`. **El propietario no quiere más bolitas**: calzada, lluvia y techo se
quedaron sin grabar a propósito.

**Cuarta tanda, laboratorio de técnicas** (`src/destruct/booms/tech.js`, `?boom=<técnica>`). La misma explosión real
(granada de energía 120 en x = jugador − 100, z = −4), el mismo sitio, la misma cámara, viento de 70 px/s y la misma
onda. Solo cambia la técnica. Todas dibujan en CUATRO LIENZOS PLANOS de píxel a z −48, −22, 2 y 24 (de la calzada a la
fachada; el de delante tapa a la gente y el de detrás queda tapado por ella) o en cubos duros. Son prototipos rápidos,
sin pulir. Clips de 2 s en `ref/explosiones/tec_*.mp4`:
- `rejilla`: los cuerpos físicos (ocultos) se agrupan en una rejilla 3D de 8 px; cada celda con materia es un cubo de
  canto duro con su cara y sus lados en lonchas;
- `automata`: autómata celular de 2 px, una rejilla por capa (el fuego sube y se apaga en humo, el humo va con el
  viento, la arenilla cae y se amontona, la onda empuja las celdas);
- `fluido`: un fluido 2D por capa (densidad, calor y velocidad, flotación y el aire del campo de fuerzas) pintado a 4–6
  tonos con tramado Bayer y píxel de 4 px; ha salido pequeño;
- `dibujada`: animación 2D a 12 fps hecha por código, en capas: bola con bandas de color, contorno y picos, nubes de
  contorno con lóbulos, chispas y rayas de velocidad;
- `cascotes`: la destrucción real a 260 de energía, mucho polvo fino y poco fuego;
- `finas`: miles de puntos de 1–2 px (chispas, granos de humo y arena) con física y viento;
- `hilos`: cada trozo deja una cinta de píxeles que el viento retuerce;
- `luz`: casi solo luz (fogonazo enorme y apagón del 88 %) y onda: anillo tramado, polvo levantado y cosas que tiemblan;
- `mezcla`: núcleo de cubos (rejilla) con humo de fluido posterizado.

### Quinta tanda (19-12-2026): la BOLA DE FUEGO como fluido 3D, plano protagonista

El propietario esperaba «más variedad y más espectacular la explosión del principio, de cómo se infla la bola de fuego».
- **`src/destruct/booms/fireball.js`**: una rejilla de fluido propia por explosión, en la GPU (4 px por celda,
  56 × 64 × 24: 224 × 256 px y de la calzada a la fachada), a 90 pasos por segundo. Lleva combustible, calor y hollín: el
  combustible arde en calor y hollín, el calor sube y la turbulencia (ruido de rizo) más el confinamiento de vórtices hacen
  que la superficie HIERVA en lóbulos. La proyección de presión la hace rodar hacia fuera y arriba, y un anillo cuando se
  despega. El empuje inicial la infla muy rápido y el arrastre la frena. Lleva lenguas secundarias (cargas pequeñas que
  salen un instante después) y la onda empuja el gas al pasar. El núcleo del solver está COPIADO de `smoke.js`, que no se
  toca; las fuentes, las fuerzas y el dibujo son propios.
- **Dibujo en pixel art**: una loncha plana por capa de la rejilla y un píxel de 2 px. Cada píxel toma UNO de pocos tonos:
  blanco, amarillo, naranja, rojo y rojo oscuro según la temperatura (en `plasma`, violeta y cian), y negro y carbón donde
  el hollín se come el fuego. La cobertura es dura, con tramado Bayer solo en el borde fino. El humo lo alumbran las luces
  (la de la bola desde dentro y desde abajo). El fuego es HDR: brilla y hace bloom.
- **Tipos** (`KINDS`; se distinguen por cómo entra el gas, cómo arde, sube y hierve, y por su paleta): `gasolina` (bola
  ancha y naranja, mucho hollín), `gas` (frente rápido y fino que barre la calle a ras de suelo), `seco` (fogonazo blanco,
  casi sin fuego, mucho polvo y cascotes), `anillo` (el depósito de un coche: sube y rueda en anillo), `soplete` (desde
  dentro de un local, sale por el escaparate), `rodante` (se arrastra y sube por la fachada), `plasma`, `granada` y
  `enorme`.
- **Laboratorio**: `?boom=<tipo>`. El fogonazo quema la imagen dos fotogramas (exposición ×7 y ×3); la onda sale por
  delante levantando polvo; los cascotes con estela de humo atraviesan la bola; hay apagón y luz que cambia de color.
- `cadena`: tres bolas a lo largo de la calle, separadas 0,35 s, que se empujan el gas.
- Grabados los nueve: `hero_{gasolina,gas,seco,anillo,soplete,rodante,plasma,cadena,enorme}.mp4` y su cuadrícula a
  velocidad real, `bolas_cuadricula.mp4`. Pendiente: con el fogonazo, la lluvia de delante se ilumina mucho (se ve un
  velo de rayas blancas en el plano cercano) y hay que bajarla; la bola de la granada pequeña no se ha grabado sola.
- **`tools/boom_hero.cjs`**: plano cercano y bajo (`cam=zoom:1.3,y:2,…`, sin el alejamiento automático) a velocidad real
  2 s, luego los primeros 0,75 s a ×4 y luego el plano de juego. Clips en `ref/explosiones/hero_<tipo>.mp4`.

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

**Páginas de texturas (`index.js`, pasada final).** Las cosas pequeñas traen cada una su textura, y cada lote que
cambia de texturas cuesta varios microsegundos de GPU en ANGLE / D3D11. La primera vez que una textura de hasta 1024 px
se dibuja como sprite, se copia en la GPU a una página compartida de 2048 × 2048 y libera la suya. `spritelist.js`
suma `tex.ox / tex.oy` al marco y corta los lotes por textura GL, no por SpriteData. Los suelos y paredes (mipmaps,
REPEAT) salen de la página al pedir mipmaps. Nadie debe hacer `gl.deleteTexture` sobre las texturas de un sprite: pueden
ser una página compartida (`craters.js` solo borra las de suelos, que nunca se quedan en página).

**Datos de instancia en textura (`spritelist.js` y `SPRITE_VS` de `shaders/gbuffer.js`, pasada final).** Cada lote ya no
re-apunta 7 atributos de vértice: los datos de cada instancia van en una textura RGBA32F (7 texels por instancia, en la
unidad 7). El sombreador lee los suyos con `texelFetch`, a partir de la primera instancia del lote (un atributo
constante) más `gl_InstanceID`. Mismo píxel.

**Presupuesto de luces (`renderer.js`, `quality.maxLights`).** En calidad media 64 luces y en baja 40. Quedan las más
importantes (intensidad × canal más vivo × píxeles que iluminan) y las `lookFree` siempre. La calidad alta no tiene
tope, así que el aspecto por defecto no cambia; solo actúa si autoQuality baja de preset en una máquina muy lenta.

**autoQuality (`index.js`).** `engine.autoQuality = true` (el juego lo enciende al arrancar, salvo `auto=0`) mantiene
`engine.autoTarget` (60) fps. Mira el tiempo entre fotogramas y el tiempo de GPU de cada fotograma (con una consulta de
tiempo). Si los fotogramas llegan tarde o la GPU se come el 92 % del presupuesto durante 1,5 s, baja la resolución
interna (×1, 0,9, 0,8, 0,7, 0,6 y 0,5). Si va muy por encima, reacciona a los 0,6 s y salta hasta tres pasos de golpe,
según los píxeles que sobran: una máquina lenta encuentra su resolución en uno o dos cambios, en 3–5 s. Por debajo del
último paso baja el preset. Sube un paso tras 5 s con la GPU por debajo del 60 %. Como mucho, un cambio cada 2 s. El
formato no cambia nunca: solo se nota más blando.
`stats.autoScale` y `stats.gpuMs` dicen dónde está.

**Pasada final: antes y después** (18-12-2026, con el ordenador ENTERO: las otras sesiones paradas, la GPU al
4–5 % antes de cada tanda). Antes = la principal bf15082, que ya llevaba el escalado; después = esta rama. Bucle real en
vivo con `tools/perf.cjs live`, 6 s por toma, alternando antes y después:

| Toma, 1920 × 1080 por defecto (16:9, 900p + FSR) | Antes, sin límite | Después, sin límite | Después, a 60 Hz |
|---|---|---|---|
| Calle en reposo (x = 620) | 94,8 / 94,5 fps | 99,0 fps | 60 fps, p99 16,8 ms |
| Junto al bar (x = 1400) | 92,4 / 92,5 fps | 96,2 fps | — |
| Dentro del bar (`script=enter`) | 91,8 / 92,3 fps | 95,5 fps | 60 fps, p99 16,8 ms |
| Parkour | 94,8 / 95,6 fps | 99,3 fps | 60 fps, p99 16,8 ms |
| Armas físicas (`script=armas`) | 91,7 / 91,7 fps | 95,2 fps | 60 fps, p99 16,8 ms |
| Una explosión cada 0,7 s | 84,2 / 88,0 fps | 91,4 fps | 60 fps, p99 16,8 ms (un fotograma de 33 ms) |
| Parkour a 1080p nativa (sin escalar) | 72,4 fps | 76,4 fps | — |
| Parkour a 1920 × 804 nativa (2,39:1, como antes) | 86,5 / 86,8 fps | 90,8 fps | — |

| Llamadas de dibujo | Antes | Después |
|---|---|---|
| Reposo / parkour / armas / explosiones | 557 / 640 / 882 / 1261 | 419 / 504 / 596 / 850 |

- **Gama media aproximada** (cada pase de render 3 veces: una máquina 3 veces más lenta en GPU y en el dibujo, con
  autoQuality y a 60 Hz, parkour de 24 s). Antes: tardaba unos 15 s en bajar de 900p a 540p y daba 50,7 fps de media.
  Después: llega a 540p en 3–5 s, da 58,2 fps de media y 60 clavados una vez asentado, con el p99 en 16,8 ms.
- GPU por fotograma a 900p, x = 620: 10,9 ms (G-buffer 5,1; luz 1,5; ningún otro pase llega a 0,6). CPU de
  `engine.draw`: 2,2 ms.
- Aspecto: la captura por defecto sale idéntica a la de antes salvo 12 píxeles en el filo de un brillo (diferencia
  sub-píxel de cobertura en un borde; con lupa a 6× no se distingue). Comparativas en `out/final/` del worktree.
- Los percentiles sin límite de 60 Hz no valen (son la cola de fotogramas del navegador sin sincronía vertical): la
  estabilidad se mide a 60 Hz (`--vsync`).

**Lo que no hizo falta** (los objetivos se cumplen sin ello; queda medido para otra vez):
- el margen de 0,52 de la lente: dibujar el G-buffer ya girado daría unos −40 % de GPU, pero toca los pases de luz,
  niebla, reflejos y DOF;
- bajar la resolución de algún pase: ninguno pasa de 0,6 ms;
- el horneado: con las páginas, las salas y los objetos ya se agrupan solos;
- la CPU: va en 2,2 ms;
- los tirones: a 60 Hz no hay ninguno, salvo un fotograma de 33 ms entre explosiones.

**Medidas del 18-12-2026 por la mañana, con la GPU COMPARTIDA** (20–100 % de uso por otras sesiones; para la historia):

| Toma | Antes (9f3722a) | Después |
|---|---|---|
| 1920 × 804, 2,39:1, nativa | 72 / 73 fps | 92 / 76 fps (con páginas) |
| 1920 × 1080: antes nativa; después 900p + FSR 1 | 75 / 65 fps | 106 / 104 fps (con páginas) |
| 1920 × 1080, 720p + FSR 1 | — | 155 fps |
| Tirón al cambiar de resolución (autoQuality), 1080p | — | 50–80 ms, como mucho uno cada 2 s |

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

**Ficheros de otras sesiones tocados (lo mínimo).**
- Con el escalado, ya en la principal: `src/engine/atmos.js` (3 líneas en el pase de la lente) y `src/dev/play_entry.js`.
- En la pasada final:
  - `src/engine/spritelist.js` (Destrucción): la página en el marco, el corte de lotes y las instancias en textura;
  - `src/engine/shaders/gbuffer.js` (Vida): la cabecera de `SPRITE_VS` lee la textura de instancias;
  - `src/engine/atmos.js`: el muestreador `u_inst` del pase adelante.
- Herramienta nueva: `tools/perf.cjs` (`live` sin límite o con `--vsync`, `passes`, `ab` y `batches`).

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
