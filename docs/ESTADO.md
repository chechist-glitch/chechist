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
