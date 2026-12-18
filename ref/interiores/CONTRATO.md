# Contrato calle ↔ interiores

Cada local de la calle tiene una sala de verdad detrás del escaparate, y al jugar se entra
andando desde la calle. La calle (`src/world/market.js`) da los huecos y el kit de interiores
(`src/art/city/interiors.js`) da las salas. Este documento es lo que comparten.

## Unidades

- X e Y en px del mundo, con Y = 0 en el suelo. Una persona mide 74 px (1,75 m), así que 1 m ≈ 42 px.
- La planta baja mide 92 px y cada planta superior 74 px.
- Z como en `LAYERS`: plano de juego 0, fachada 38.4 y segunda fila de edificios ≥ 340.
- Dentro de una sala, la profundidad va en `zRel`: los px de Z por detrás del plano de la fachada.
  `zRel = 0` es el cristal o la persiana, y la Z absoluta es `38.4 + zRel`.
- Las piezas se dibujan en px del mundo sin escalar: la perspectiva ya las encoge.
  Por ejemplo, con `zRel = 100` una persona se ve de unos 55 px.

## Hueco (lo da la calle)

`buildMarket(engine).shops` es una lista con un registro por local:

```js
{
  id: 'shop3',          // único en la calle
  kind: 'bar',          // tipo pedido (ver lista abajo); la sala puede elegir variante
  x0, x1,               // abertura del escaparate en X del mundo
  openH,                // alto de la abertura (px)
  doorX, doorW,         // puerta por la que entra el jugador (dentro de x0..x1)
  roomX0, roomX1,       // ancho que puede ocupar la sala por detrás (puede ser más que la abertura)
  roomH,                // alto libre: 92 (una planta) o 166 (dos plantas)
  maxDepth,             // zRel máximo disponible antes de chocar con lo de detrás (120..260)
  building,             // id del edificio al que pertenece
}
```

La calle marca sus piezas así:
- `cutaway: id` en la pared de planta baja que tapa la sala: el juego las desvanece cuando el
  jugador está dentro.
- `door: id` en el cristal, la persiana o la puerta del hueco.

Mientras no haya sala, la calle pone una caja oscura con una luz, para que el hueco tenga fondo.

## Sala (la da el kit de interiores)

```js
makeRoom(kind, slot, seed) → {
  layers: [{ piece, x, y, zRel }],     // capas planas (lonchas); x e y en px del mundo
  lights: [{ x, y, zRel, color, intensity, radius, ... }],   // luces del motor
  walk: { zRel, x0, x1, floorY },       // plano por el que anda el jugador dentro
  levels: [{ floorY, x0, x1 }],         // plantas extra (entreplanta), si las hay
  stairs: [{ x0, x1, fromY, toY }],     // escaleras entre plantas, si las hay
  door: { x, w },                       // tiene que coincidir con slot.doorX / slot.doorW
  fx: [{ type: 'steam' | 'smoke' | 'flicker' | 'screen', ... }],
  info: { kind, width, depth, storeys },
}
```

Reglas de la sala:
- Todo cabe en `slot.roomX0..roomX1`, en `0 < zRel ≤ slot.maxDepth` y por debajo de `slot.roomH`.
  Nada sale por delante del cristal.
- La pared del fondo va en `zRel = depth` (de 120 a 260, es decir, de 3 a 6 m).
- El plano de andar va en `walk.zRel` ≈ 0,35–0,5 × depth, y deja libre el paso desde la puerta.
- El volumen es solo de capas planas separadas (con `gap`), nunca relieve inflado.
- Como mucho 6 luces por sala, y 2 de ellas con sombra.

Tamaños que tiene que haber en la calle:

| Tamaño | Ancho | Ejemplo |
|---|---|---|
| kiosco | ~1,5 m (65 px) | móviles, tabaco, comida para llevar |
| pequeño | ~3 m (130 px) | taller, clínica estrecha, farmacia |
| mediano | ~5 m (210 px) | bar, fideos, lavandería |
| ancho | 8–10 m (350–420 px) | súper 24 h, recreativos |
| doble altura | 2 plantas (166 px) | hotel cápsula, salón de juego con entreplanta |

Tipos (`kind`): `bar`, `fideos`, `taller`, `recreativos`, `lavanderia`, `farmacia`, `kiosco`,
`clinica`, `capsulas`, `salon`, `club`, `super`.

## Entrar (lo hace el juego, todavía sin hacer)

1. El jugador anda por la calle en Z = 0. En `doorX` pulsa arriba.
2. Pasa de Z = 0 a `38.4 + walk.zRel` en ~0,5 s, encogiéndose con la perspectiva.
3. Las piezas `cutaway` de ese local se desvanecen, la cámara se acerca y enmarca la sala,
   y la luz de la calle baja un poco.
4. Para salir, pulsa abajo junto a la puerta y se deshace todo lo anterior.

## Salas de las plantas altas (para Destrucción)

Además de los 12 locales, cada planta de cada edificio de la primera fila (bases y fustes de las torres) tiene
una sala detrás de la fachada. No se crean al cargar: se crean cuando hacen falta (la primera vez que se abre un
agujero en esa planta). El kit está en `src/art/city/floors.js`.

- `buildMarket(engine).floors`: una entrada por planta y por tramo de fachada, sin construir nada:
  `{ id, building, floor, x0, x1, y0, y1, zFacade, depth, kind, seed }` en px del mundo. `y0` es el suelo de la
  planta y `zFacade` la Z de la cara de la fachada de ese tramo; la sala ocupa de `zFacade` a `zFacade + depth`.
- `buildMarket(engine).placeFloorRoom(engine, floor)` construye la sala y devuelve
  `{ room, sprites, pieces, grounds, lights, remove() }`. Con `{ light: true }` añade una luz pequeña sin sombra;
  por defecto no hay ninguna luz: las capas brillan solas.
- Cada sala son 3 capas (`sala-<tipo>-fondo`, `-medio`, `-frente`) y un plano de suelo. Las piezas empiezan por
  `sala-`, que Destrucción ya trata como edificio. Las capas de un mismo tipo y tamaño se comparten entre plantas.
- `room.spots` da sitios para poner gente, como en los locales.
- Tipos: vivienda, abarrotada, oficina, almacen, hotel, capsulas, taller, servidores, gimnasio, karaoke, cocina,
  escalera y consulta. El tipo encaja con el edificio: en la torre del hotel, habitaciones y cápsulas; encima de
  la clínica, consultas; en el taller, talleres, servidores y almacén.

## Estructura dentro de los muros y cimientos (para Destrucción)

- Cada planta trae su estructura escondida en el grosor del muro, entre la cara de la fachada y la capa delantera
  de la sala: pilares y vigas de acero, borde de forjado con ferralla, mallazo, tubos de agua y gas, conductos,
  bandejas y mazos de cables, cajas de registro y, en un tramo de cada tres, un trozo de escalera o de ascensor.
  El kit está en `src/art/city/structure.js`.
- Se crea a la vez que la sala, la primera vez que se pide: `placeFloorRoom` devuelve también `structure`
  (`{ sprites, pieces, parts, remove() }`). Con `{ structure: false }` sale la sala sola, y
  `placeFloorStructure(engine, planta)` crea solo la estructura.
- Nombres de pieza: `estructura-pilar-…`, `estructura-viga-…`, `estructura-forjado-…`, `estructura-ferralla-…`
  (y `estructura-ferralla-malla-…`), `estructura-cable-…`, `estructura-tubo-…`, `estructura-conducto-…`,
  `estructura-escalera-…`, `estructura-ascensor-…` y `cimiento-<edificio>`.
- Cada sprite lleva `structure = { floor, kind, id, loose }`. La ferralla y los mazos de cables llevan
  `loose: true`: son los que deben asomar por delante al quedar sueltos.
- Apoyos: cada registro de planta trae `pillars` (sus pilares, `{ id, x }`) y `supports` (los ids de los pilares
  de la planta de abajo que la sostienen; en la primera planta, `cimiento-<edificio>`).
- Cimientos: `buildMarket(engine).foundations` da una losa de cimentación por edificio, a ras de suelo, que se
  pone al cargar y queda siempre aunque se venga todo abajo.

## Muros en lonchas y mapa de juntas (para romper ladrillo a ladrillo)

- Cada planta tiene el muro en capas separadas, cada una a su Z (px detrás de `zFacade`, `WALL_DZ` en
  `src/art/city/structure.js`):
  1. la piel exterior, que es la fachada de la calle, puesta al cargar;
  2. la hoja interior (`muro-bloque-…`, `muro-ladrillo-…` o `muro-panel-…`) a 24, detrás de las salitas
     pintadas de las ventanas (8 y 20 en las torres, 10 en las bases);
  3. la estructura, de 26 a 44;
  4. el acabado del lado de la sala (`muro-yeso-…` o `muro-papel-…`) a 47;
  5. la sala, de 52 hacia dentro.
- Las dos hojas vienen con la estructura de la planta (`placeFloorRoom` o `placeFloorStructure`). Sus tipos van en
  el registro de la planta: `floor.wall = { skin, inner, finish }`.
- Mapa de juntas: cada pieza de muro lleva `piece.bonds` (la regla del aparejo de cada zona pintada) y
  `piece.bond` (la mayor). Cada sprite colocado lleva `kitBonds` y `kitTrim`, el recorte del atlas.
  `bondAt(bonds, x, y)` (en `src/art/city/bond.js`) dice si un texel es junta o pieza, y el id de cada ladrillo,
  bloque o baldosa.
- Aparejos según el edificio: ladrillo visto, bloque de hormigón, azulejo, chapa ondulada, panel prefabricado,
  cristal con montantes, papel pintado y enfoscado. El detalle está en `docs/kit_api.md`, sección 10.

## Objetos sueltos, materiales y edificios conectados

- Todo lo que puede caer o romperse por su cuenta es una pieza suelta en las capas de la sala, con
  `layer.loose = { material, breaks }` y nombre `sala-<material>-<cosa>`.
  - Materiales que se rompen: vidrio, cerámica, madera, papel y pantalla.
  - Materiales que caen enteros: metal, plástico y tela (una llave inglesa no se rompe).
  - Hoy son sueltos: botellas, taburetes, bombillas, fluorescentes, carteles, monitores, productos del súper, caja
    registradora, macetas, cestas, tele, portátil, móvil y botes; en las plantas altas, cajas, teles, monitores,
    macetas, herramientas y ollas.
- Las capas de la sala llevan su material en el nombre: `sala-<material>-…`. En las plantas altas, la del fondo es
  `sala-<material>-pared-<tipo>`.
- Cada tramo de cada edificio tiene un núcleo de escalera o ascensor en todas sus plantas: `floor.core` y
  `floor.coreX`. Todos los tabiques de una planta tienen puerta.
- `buildMarket(engine).cores`: un núcleo por tramo, de la planta más baja a la más alta. El de las bases baja hasta
  la calle, así que se puede entrar y subir por todos los edificios. El detalle está en `docs/kit_api.md`,
  sección 14.

## Salas por zonas, naves y muros entre salas (para Destrucción)

- Cada planta de cada tramo se reparte a su manera en salas chicas, medianas y grandes, cada una con su registro
  en `floors` y su tipo. A veces la planta entera es una sola sala.
- Las naves (`size: 'nave'`) ocupan dos o tres plantas (`storeys`), con un altillo por planta (`floor.mezz`), su
  barandilla y una escalera desde el suelo. `walk.levels` y `walk.stairs` dicen por dónde se anda arriba.
- Entre dos salas hay un tabique con puerta, pintado en las cartas de la sala de la derecha. En los extremos del
  tramo hay una medianera de ladrillo maciza, que es pieza propia (`sala-ladrillo-medianera`, con su mapa de juntas).
- Detrás de cada sala de planta hay una pieza opaca más: un pasillo (`sala-<material>-pasillo-<tipo>`), o un relleno
  de hormigón en las naves (`sala-hormigon-relleno`). Así un agujero en el fondo nunca enseña las filas lejanas.
- Las tiendas de la calle llevan sus medianeras y su relleno en `room.layers`, igual que sus cartas.
- Puertas en altura: `buildMarket(engine).entrances`, cada una con la sala a la que da (`floor`). El detalle está en
  `docs/kit_api.md`, sección 15.

## Entrar a distintas alturas (para Jugabilidad y Destrucción)

- `buildMarket(engine).entrances`: cada entrada tiene su punto de paso (x, y del suelo, z), su tipo (`pasarela`,
  `terraza`, `balcon`, `escalera`, `ventana`) y la sala de detrás (`room`). Es el mismo registro de planta que abre
  Destrucción: la misma sala sirve para entrar y para reventar.
- Las que llevan `to` comunican dos salas: una puerta en el tabique, una puerta a través de la medianera entre dos
  edificios o el núcleo (escalera o ascensor) entre una planta y la siguiente.
- Hay patios de luces de tres o cuatro plantas, naves con altillo, balcones corridos, azoteas en todas las bases y
  todas las torres, y la plaza en altura abre a los edificios de detrás. El detalle está en `docs/kit_api.md`,
  sección 16.

## Salas en profundidad y la última capa (para Destrucción)

- Cada sala de planta de los edificios de delante tiene tres espacios hacia dentro, cada uno a su z: la sala, el
  pasillo (`sala-<mat>-pasillo-<tipo>`) y la sala de atrás, horneada en una carta (`sala-<mat>-trasera-<tipo>`:
  una sala, dos o una entreplanta). Se rompen como el edificio.
- La última capa es gruesa y lleva nombre propio, para que Destrucción la deje en pie: `estructura-muro-carga`,
  `estructura-nucleo-escalera` / `estructura-nucleo-ascensor` y `estructura-medianera-ladrillo`. Detrás de las
  tiendas también hay `estructura-muro-carga`.
- Todo se crea al abrir la fachada. El detalle está en `docs/kit_api.md`, sección 17.
