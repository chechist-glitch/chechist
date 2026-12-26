# Agujero negro, planeta y túnel para Unreal

Los tres fondos del juego web pasados a HLSL para un nodo **Custom**. Cada archivo se pega entero en el campo *Code*, con la salida en `CMOT Float 4`. Devuelven luz HDR lineal en `rgb` y, en `a`, cuánto se ve de lo que haya detrás (para las estrellas).

## Comprobado y sin comprobar

- Compilan en dos compiladores de HLSL: Slang, con el código tal cual se pega, y glslang.
- Pintados junto al original con las mismas cámaras (9 vistas), la diferencia máxima es de 1,02 niveles sobre 255 y la media, de 0,014 en la peor.
- **No están probados en Unreal ni con su compilador (DXC)**, y no hay medida de rendimiento: aquí no hay ni una cosa ni la otra.

## Ejes y unidades

`Dir`, `Cam` y `Sol` van en ejes de Unreal: X delante, Y derecha, Z arriba. La conversión se hace dentro.

| Archivo | Origen | Plano | 1 unidad de `Cam` |
|---|---|---|---|
| `agujero-negro.hlsl` | centro del agujero | disco en Z = 0 | 1 radio de Schwarzschild |
| `planeta.hlsl` | centro del planeta | anillos en Z = 0 | 1 radio del planeta |
| `tunel.hlsl` | no usa cámara | avanza hacia +X | |

`Cam` es (posición de la cámara − centro) / radio en cm. Para inclinar el disco o los anillos, giro inverso del objeto aplicado a `Dir` y a `Cam`.

El disco va de 2,55 a 15 radios. En una carrera normal, la cámara pasa entre 5,9 y 34,6 radios del centro y entre 0,34 y 3,9 por encima del disco.

## Entradas

Los nombres tienen que ser exactamente estos. El nodo crea solo los `...Sampler`.

**Comunes**

| Entrada | Tipo | Valor en el juego | Qué es |
|---|---|---|---|
| `Dir` | Float3 | | Hacia dónde mira el píxel: `-CameraVector` |
| `Cam` | Float3 | | Posición de la cámara, como arriba |
| `Tiempo` | Float1 | | Segundos |
| `AngPixel` | Float1 | | Ángulo de un píxel: `2 * tan(FOV vertical / 2) / alto en píxeles` (60° a 1440p: 0,0008) |
| `GanCielo` | Float1 | 0,13 | Brillo de la galaxia de fondo |
| `Ruido` | Texture Object | `ruido.png` | |
| `Volumen` | Texture Object (volumen) | `ruido-volumen.png` | |
| `Cielo` | Texture Object (cubo) | `cielo-profundo.dds` | |

**Agujero negro** (con las comunes)

| Entrada | Tipo | Valor en el juego | Qué es |
|---|---|---|---|
| `Pixel` | Float2 | | Posición del píxel en pantalla, para tramar el primer paso |
| `Disco` | Float1 | 1 | Brillo del disco |
| `Doppler` | Float1 | 0,42 | Cuánto se nota que un lado viene y el otro se va |
| `Giro` | Float1 | 1 | Velocidad y sentido de giro |
| `Pasos` | Float1 | 230 | Pasos máximos del rayo. Bajarlo abarata y estropea el borde |
| `Azul` | Texture Object | `ruido-azul.png` | |

**Planeta** (con las comunes)

| Entrada | Tipo | Primer tramo | Último tramo |
|---|---|---|---|
| `Sol` (dirección hacia el sol) | Float3 | 0,9246 / −0,3736 / 0,0748 | 0,9303 / −0,3301 / 0,1600 |
| `ColorSol` | Float3 | (1; 0,95; 0,88) × 9 | (1; 0,56; 0,30) × 11 |
| `BandaA` | Float3 | 0,20 / 0,34 / 0,48 | 0,44 / 0,16 / 0,09 |
| `BandaB` | Float3 | 0,58 / 0,66 / 0,70 | 0,72 / 0,42 / 0,26 |
| `BandaC` | Float3 | 0,80 / 0,70 / 0,56 | 0,28 / 0,09 / 0,07 |
| `Atmosfera` | Float3 | 0,30 / 0,58 / 1,0 | 1,0 / 0,42 / 0,20 |
| `VerSol` | Float1 | 1 | 1 |

**Túnel** (`Dir`, `GanCielo`, `Ruido`, `Volumen`, `Cielo` y estas)

| Entrada | Tipo | Valor en el juego | Qué es |
|---|---|---|---|
| `Entrada` | Float1 | 0 a 1 | 0 fuera, 1 dentro del salto |
| `Avance` | Float1 | recorrido × 0,05 | Hace correr las hebras. En el salto crece 45 por segundo |
| `TinteA` | Float3 | 0,75 / 0,86 / 1,0 | Hebras frías |
| `TinteB` | Float3 | 1,0 / 0,72 / 0,42 | Hebras cálidas |

## Texturas

Todas son datos, no color: **sRGB desactivado**.

| Archivo | Tamaño y formato | Se repite | Mips | Al importar |
|---|---|---|---|---|
| `ruido.png` | 512 × 512, RGBA de 8 bits | Sí, en X e Y | Sí, el código las usa | Compresión `VectorDisplacementmap` (sin pérdida) |
| `ruido-azul.png` | 64 × 64, RGBA de 8 bits | Sí (lo hace el código) | No | `VectorDisplacementmap`, filtro `Nearest`, `NoMipmaps` |
| `ruido-volumen.png` | 512 × 512: 64 capas de 64 × 64, en 8 × 8, por filas | Sí, en los tres ejes | Sí | Crear una Volume Texture con *Tile Size* 64 × 64 y direccionamiento `Wrap`. `VectorDisplacementmap` |
| `cielo-profundo.dds` | Cubo de 768 por cara, RGBA de 16 bits en coma flotante, caras +X −X +Y −Y +Z −Z | No | No | Compresión `HDR` |
| `cielo-profundo-latlong.exr` | 3072 × 1536, RGB de 16 bits | Sí en X, no en Y | No | Plan B del cubo: importar como textura 2D |

Si el DDS no entra bien, se usa el EXR: textura 2D en `Cielo` y, en la primera parte del código, `AN_LATLONG` (o `PL_LATLONG`, `TU_LATLONG`) a 1. También está comprobado contra el original.

## Imágenes de referencia

En `referencia/`, sacadas del juego web a 960 × 540. Curva de tono: `x = color * exposición`, `x (2,51 x + 0,03) / (x (2,43 x + 0,59) + 0,14)` y gamma 2,2. El FOV es el vertical.

| Imagen | `Cam` | Delante | Arriba | FOV | `Tiempo` | Exposición |
|---|---|---|---|---|---|---|
| `agujero-negro-lejos.png` | −15 / 8 / 1,6 | 0,9382 / −0,3425 / −0,05 | 0,0056 / −0,1295 / 0,9916 | 58° | 30 | 0,70 |
| `agujero-negro-cerca.png` | −7,1 / 2 / 0,62 | 0,7315 / −0,6815 / 0,02 | 0,1545 / 0,1942 / 0,9687 | 62° | 12,5 | 0,45 |
| `planeta.png` | −1,25 / 1,7 / 0,03 | 0,9131 / −0,4078 / 0 | −0,0407 / −0,0912 / 0,995 | 58° | 12 | 0,95 |
| `tunel.png` (`Avance` 12,3, `Entrada` 1) | | 0,9788 / −0,1984 / 0,05 | −0,049 / 0,0099 / 0,9988 | 78° | 5 | 0,74 |

En `planeta.png`, los valores del primer tramo salvo `ColorSol`, que es (1; 0,96; 0,90) × 9.

## A tener en cuenta

- El agujero hace hasta 230 pasos por píxel. En el juego web se pinta aparte, entre el 50 y el 100 % de resolución, y se amplía. En Unreal se puede hacer igual con un Render Target.
- El tramado del primer paso es fijo. Con TSR puede quedar más fino sumándole a `Pixel` un desplazamiento distinto en cada fotograma.
- Las estrellas no van aquí: son 12 000 puntos aparte (`js/gfx/stars.js`), que también se desvían cerca del agujero.
