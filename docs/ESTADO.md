# Estado del proyecto (17-12-2026, noche)

Una demo jugable de un trocito de ciudad cyberpunk en pixel art fino, en WebGL2 y sin dependencias
en tiempo de ejecución. El volumen se hace por capas planas apiladas ("lonchas").

## Ramas

| Rama | Qué lleva |
|---|---|
| `claude/sleepy-bell-x45bpo` | Principal: motor, kit, calle cañón y referencias. Aquí se unen las demás. |
| `claude/azahar-edificios-capas` | Kit de ciudad e interiores de los locales (`makeRoom`, `src/art/city/*`). |
| `claude/azahar-jugabilidad` | Jugador, controles, cámara de juego y entrar en los locales (`src/game/*`). |
| `claude/azahar-destruccion` | Materiales, fractura, física de escombros y explosiones (`src/destruct/*`). |
| `claude/azahar-vida` | Gente, tráfico, coches voladores, humo, asfalto y shader (`src/life/*`). |
| `claude/azahar-clima` | Partes meteorológicos: lluvia con paralaje, salpicaduras, mojado, niebla de frío, viento que balancea carteles, cables y árboles (`src/weather/*`). |

Las cinco ramas hijas parten de la principal y hacen merge de ella. Para unirlas desde la principal:

```bash
git fetch origin claude/azahar-edificios-capas && git merge --no-edit FETCH_HEAD
```

y lo mismo con cada rama. El reparto de ficheros entre ramas está pensado para que no haya
conflictos: cada una tiene su carpeta, y en el motor solo hacen cambios aditivos.

## Qué hay hecho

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
- Pendiente: que el motor baje solo la calidad si una máquina no llega (`autoQuality`).

## Pendiente

- Unir las cuatro ramas hijas cuando tengan avances.
- Decidir si los rótulos del juego pasan de español a japonés y glifos futuristas.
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
