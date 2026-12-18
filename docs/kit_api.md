# City kit API (src/art/city/*) — from the kit author's final report, 17 Dec

Files: core, fixtures, windows, signs, attachments, shops, roofs, buildings, props, vehicles, skyline, foreground,
ground (.js). No index.js: import from the individual modules. The Piece typedef and the placement helpers are at
the end of core.js. Contact sheets: `node tools/sprites.cjs --module src/dev/city_sheets.js --export <name> --channels albedo --out <png>`;
finished sheets in /tmp/claude-0/s/800992831847/scratchpad/c1/final_*.png (look at final_buildings_night.png,
final_market_flat.png, final_street_flat.png, final_skyline.png, final_foreground.png, ground_street.png).
NOTHING of the kit has been tested on the real engine yet (placePiece, ground phase, light / emissive levels):
expect to tune intensities, radii and emissive gains.

## 1. Piece and placement
Piece = { name, sprite (SpriteData, one flat-layer slab), w, h, ax (texels from LEFT), ay (texels from BOTTOM),
parts?: [{ piece, dx, dy, dz }], lights?: [...], fx?: [{ kind, dx, dy, dz }], casts?: boolean, info?, ground?: true }.
- dx, dy: child anchor relative to parent anchor, texels (= layer px), +y up. dz: WORLD px relative to the parent,
  negative = nearer, positive = BEHIND (rooms behind glass, roofs, vehicle backing slabs).
- core.js helpers: `flattenPiece(piece)` -> [{ piece, sprite, x, y, dz, ax, ay }] far to near; `pieceLights(piece)`,
  `pieceFx(piece)` -> specs re-based on the root anchor;
  `placePiece(layer, piece, x, y, o)` -> { sprites, lights, fx (world coords) }. x, y = LAYER PX of the root anchor
  (y 0 = the layer's ground line). Options: dz, flipX (mirrors parts, lights, spot directions), scale, caster (root
  slab only), tint, emissive, lights (false or a filter such as l => l.tag === 'street'), lightGain, radiusGain,
  castShadow (default: only tags 'street' and 'shop'), flicker (false = no drivers), sprite (extra layer.add fields:
  order, relief, step).
- What placePiece does: p = parallax(layer.z); every flattened node -> layer.add(n.sprite, { x: x + n.x, y: y + n.y,
  ax, ay, dz }); every light -> scene.addLight({ type, x: (x + l.dx) / p, y: (y + l.dy) / p, z: layer.z + l.dz, color,
  intensity, radius, size, volumetric, dir, angle, x2, y2, driver: l.flicker ? scene.flicker({ type: l.flicker }) : null }).
- Scale is 1 on every layer (1 texel = 1 layer px). World X of a layer position is x / p: a building whose left
  edge is at world X goes at x = X * p; the next building at x + w.
- Do not flipX pieces with lettering; use the generator's `side` option (vehicles, lamp posts, shelters, blade signs).
- Ground pieces are not placed with placePiece: scene.addGround({ x0, x1, z0: info.z0, z1: info.z1, y: info.y,
  tex: piece.sprite, tileW: info.tileW, tileD: info.tileD, gloss: 0.9, puddles: 0.5 }).

## 2. Heights
Integer levels 0..12, one plateau per construction element (core.js LV: glass 0, leaf 1, sash 2, grille 3, wall 4,
band 5, frame 6, pilaster 7, sill 8, cornice 10, max 12). Stored as normal.A = 4 x level, sprite.relief = { scale:
0.25, max }. One level is about 1.1 world px on the facade plane (DZ_PER_LEVEL); DZ_FLUSH -5, DZ_CLEAR -12,
dzOf(levels). Anything deeper is a child slab. Far-city pieces are level 0 (one slice). Ground uses 0..3 (normals only).
The layer field `relief` of a sprite (placePiece option sprite: { relief }) multiplies the depth of its levels.

## 3. Generators (seed first; every one takes `name`; sizes in texels)
signs.js (one slab with its light, except 'cerrado' and 'zona-red'): makeNeonSign {text, sub, color, color2, font
'tall'|'display'|'bold', icon, border, broken, dead} ~90-113 x 24-40; makeOpenNeon {icon, text, color, color2, size};
makeBladeSign {text, color, color2, side, style 'neon'|'box'} ~24-28 x 81-159; makeSignStack {n, side, texts} 5-7
slabs; makeLightbox {text, sub, w, h, glow, inverse, icon, tired}; makeLedTicker {text, color, w, scroll} 96x23;
makeArrowSign {text, dir, color, bulbs}; makePharmacyCross {side, size, color}; makeAdPanel {brand (AD_BRANDS:
niebla, vertigo, orbita, caldo, credito, iris), w, h, tired} 136x80; makeHangingSign {text, side, lamp};
makeSmallSign {kind (SMALL_SIGNS), text, color}.
attachments.js: makeBalcony {w=64, style (RAILING_STYLES), railH, clutter}; makeRailing; makeACUnit {size}; makeDish;
makeLadder {h}; makeDuctRun {h}; makeAwning {w=70, drop, R, R2, text, valance}; makeCanopy {w, lamps, color, text} 2
lights; makeTarp; makeFireEscape {floors=3, floorH=74, w=78, ladder}; makeScaffold {w, lifts, liftH, net};
makeLaundryLine {w=90, drop, fill}; makePlanter {kind}; makeCableSpan {w=160, n, drop, festoon, lamp, shoes} 1 light;
makeBracketLamp {side, color, arm, style} 1 light; makeCage {w, h, bulb}; makeMezzanine {w, h, lit}.
shops.js: makeShop {type (SHOP_TYPES: bar, food, pharmacy, repair, laundromat, pawn, noodle, hotel, arcade, grocer,
locutorio, closed), w 96-140, h=92, wall, trim, door, sign, awning} 4-6 slabs, 1-4 lights.
roofs.js: makeRoofItem(kind, seed) (ROOF_ITEMS); makeBillboard {brand, w, h, neon} ~158x133; makeParapet {w, kind};
makeRoofSet {w, density=0.7, billboard, kinds}. ROOF_DZ = +26.
buildings.js: makeBuilding(seed, {style (BUILDING_STYLES: tenement, tile, workshop, plaster, glass, galeria),
w 230..460, floors 2..6, shops, lit=0.42, deep=0.5, roof, billboard, scaffold}). Anchor bottom-left. Wall slab
265-365 x 260-422; whole tree up to 371 x 535 with roof and billboard; 20-48 slabs, 108-289 slices, 7-19 lights.
info { style, floors, w, h, shops, roofY }. Shops, signs, balconies, AC, cables and the roof set already attached.
APPROVED SET: THESE 12 BUILDINGS (sheet final_buildings_night.png: two seeds of each style).
props.js (makeProp(kind, seed, o) dispatches): makeLampPost {style 'cobra'|'twin', side, color, h, banner} 62-72 x
148-176; makeTrafficLight; makeBollard {kind}; makeBin {kind}; makeHydrant; makeBench; makeBusShelter {side, line}
126x100; makeVendingMachine {kind drinks|snacks}; makeKiosk {kind phone|charge}; makeFoodStall {kind
noodles|grill|fruit, w 96..140, stools} ~112x112, 4-5 lights; makeStoolSet; makeMarketTable {goods
gadgets|clothes|jars} 78x62; makeMenuBoard {kind aframe|totem}; makeGasBottles; makeCrates; makePallet {load};
makeRubbishPile; makeDebris; makePottedPlant {kind}; makeStreetTree {kind plane|orange, h, layers, spread, bulbs}.
vehicles.js (facing right; side: 'left' mirrors keeping lettering): makeCar {body, roof, side, lights off|parked|on}
156x62; makeVan {livery 0..5, rack, side, lights} 204x92; makeScooter; makeBicycle; makeVehicle(kind, seed, o).
skyline.js (flat, PRE-LIT, for unlit layers; depth 'far'|'mid'|'near'): makeSkyline {depth, w 128..2048, h,
density, wrap, megablocks, chimneys, cranes, adverts, lowrise} tileable strip, anchor bottom-left (at w 704: far 208
tall, mid 316, near 452); makeTower {depth, kind slab|stepped|twin|needle|frame, w, h, advert}; makeMegablock;
makeGiantAd; makeChimneys; makeCrane; makeViaduct {depth mid|near, w, h} (info.railY); makeTrain {depth, cars, side}.
foreground.js (layer: 'fg1'|'fg2', FG_SCALE 1.6 / 2.667; dark, levels 0..4): makeFgRailing {w, style} 370x74;
makeFgCables {w, lamps, bare, color} 520x114 anchor TOP-left; makeFgPillar {kind, w, h, posters}; makeFgFoliage
{from top|bottom, w, h}; makeFgCanopy {w, bulbs, color} anchor TOP-left; makeFgMotorbike {side, lamp}.
ground.js: makeGroundTile(kind, seed, {w, d, lane, R, mode}); makeRoad {w (multiple of 128), edge, lane, crossing,
arrow, covers, gullies, steam} (z -128..-16, y -6, tileD 128); makeSidewalk {w, R, tactile, crossing, covers, vent,
glow} (z -16..38.4, tileD 64); makeKerbFace {w, paint, drains, crossing} (7-row sprite for layer 'kerb');
makeStreetGround {w, crossing, R, edge, tactile} -> { road, sidewalk, kerb } made to fit each other; makeCover.

## 4. Lights and glow
- Glow = the emissive map (windows, tubes, lightboxes, LEDs, lamps), authored for EMISSIVE_SCALE 6; tune per placement
  with placePiece's `emissive`.
- Lights are declared, never added by the kit: { dx, dy, dz, type point|spot|tube, color (linear), intensity, radius
  (world px), size?, dir?, angle?, x2?, y2?, volumetric?, flicker 'neon'|'buzz'|'tv'|null, tag }. Tags: 'street',
  'shop', 'sign', 'lamp', 'window', 'festoon', 'indicator', 'warning', 'vehicle', 'fg'. One 'tile' building declares
  16 lights. Keep 'street' and 'shop' first; merge or drop the rest (budget!).
- fx spots: 'steam' (manholes, vent gratings, stalls), 'drip', 'smoke', 'spark', 'beacon' -> particles / emitters.

## 5. Assembly advice of the kit author
- Use the standard layers of src/world/layout.js (LAYERS / LAYER_Z / GROUND / P). Buildings on 'facade' (z 38.4) at
  y 0; wall props and stalls on 'props' (z 16); lamp posts, bollards, bins, trees, parked scooters on 'kerb' (z -16);
  vehicles on 'road' (z -72) at y = -6 * p; skyline strips far -> far3/far2, mid -> far1/mid3, near -> mid2/mid1;
  viaduct on mid2 with the train added before it at y = info.railY; fg pieces on fg1/fg2 (hanging ones at the top of
  the visible range, about y 360 on fg1 and 540 on fg2).
- Kerb face: placePiece(kerbLayer, kerb, X0 * p, -6 * p, { scale: p }) with p = P(-16); start road, sidewalk and kerb
  on a multiple of 64 world px.
- Casters: `casts: true` on buildings, lamp posts, machines, vehicles, stalls, shelters, bins; pass `caster` yourself
  (CASTER_Z channels: 0 play, 1 road, 2 overhang, 3 back).
- Cost: building 108-289 slices, van 91, car 78, stall 41. Far or minor slabs: sprite: { step: 2 } or { relief: 0 }.

## 6. Known limits
dz constants assume the facade plane (off by up to ~10 % elsewhere); only 6 advert brands (NIEBLA repeats); LED
tickers in shop windows show few letters; vehicle backing slabs cost 13 slices each; 'frame' towers are wide; near-
class lit windows are bright; tree crowns use a speckle texture; bus-shelter glass is a dither; the asphalt tile
repeat is visible; the tactile tile is a large muted yellow area; the 'night' sheet panels over-light walls.

## 7. Lettering: Japanese and the invented glyphs (src/art/font.js, art in src/art/font_jp.js)
Since 17 Dec all signage is in Japanese (katakana + kanji) or in an invented futuristic script; no Spanish on signs.
Nothing changes in the drawing calls: `s.text(str, x, y, { font })`, `neonText`, `ledMatrix`, `drawText2D`,
`measureText` and `textSize` take Japanese strings as they are.
- Katakana, complete (voiced / half-voiced, small ァィゥェォャュョッ, ー, ・): FONT_SMALL (7 px), FONT_BOLD, FONT_TALL
  (11 px, the master size) and FONT_DISPLAY. `JP_KANA` lists them.
- Kanji (`JP_KANJI`, 90): FONT_BOLD, FONT_TALL, FONT_DISPLAY:
  一二三十大小上下中日月本円入口出人分生子工区号市時間営業酒屋店食堂肉丼茶薬局電気修理質金両替洗湯宿空室満医院新安特売地会員制
  夜星光雨竜花東車場次占品部映画華焼鳥割引無料休古充閉非常. FONT_SMALL draws only `JP_KANJI_SMALL`
  (一二三十大小上下中日月本円入口出人分生子工区市) at 7 px and borrows the others at 11 px (2 rows above and below its capitals).
- FONT_TINY (5 px) has no Japanese: it borrows FONT_SMALL's (1 row above and below). Use digits, ¥ or glyphs there.
- Sizes: BOLD draws the 11 px set with 2 px stems, 1 row above and below its 9 px capitals; DISPLAY draws it with 2 px
  stems centred in its 14 px capitals. Voiced marks go in the top-right corner, or just above the glyph like an accent.
- Vertical text (`vertical: true`, blade signs) turns ー into a vertical stroke (`vertChar`).
- Invented script: `toGlyphs('VUELA')` -> one glyph per Latin letter (accents dropped; digits, spaces and Japanese
  stay as they are), in every font. Code points U+E041..U+E05A (`GLYPH_BASE` + letter code).
- ¥ in every font; Japanese punctuation 、。！？～ and the ideographic space fall back to ASCII.
- A character outside these sets draws as '?'. To check a list of strings in node:
  `glyphOf(font, ch) === font.glyphs['?']` means missing.
- Still in Spanish, outside the kit: `src/art/city/vehicles.js` (BOX_WORDS and liveries, for «Vida y ambiente») and
  the defaults of `src/world/clutter.js` (GRATIS, DIARIO, NOTICIAS, SUERTE, CARGA, 1 €).

## 8. Floor rooms: a room behind every storey (src/art/city/floors.js)
For the facades that get blown open (src/destruct): every storey of every front building (plinths and tower
shafts) has a room behind it, built only when asked. Same build as the shop rooms (flat cards at real depths in
front of a floor plane), made cheap: 3 cards (`sala-<kind>-fondo|medio|frente`, names read as building by
src/destruct/materials.js) + 1 floor plane (pre-lit), no light unless asked. The cards of a kind at a given size are
cached and shared (3 variants), so many storeys share textures (destruct copies a texture before cutting it).
- `FLOOR_KINDS`: vivienda, abarrotada, oficina, almacen, hotel, capsulas, taller, servidores, gimnasio, karaoke,
  cocina, escalera, consulta. Wide storeys are split into units (flats, hotel rooms ...) by partition walls.
- `buildMarket(engine)` returns `floors` (one record per storey and stretch of facade, nothing built) and
  `placeFloorRoom(engine, floor, o)`. Record: `{ id, building, floor, x0, x1, y0, y1, zFacade, depth, kind, seed }`
  (world px; y0 = floor of the storey; zFacade = z of the facade face of that stretch; the room fills zFacade ..
  zFacade + depth). Ids: `b3-base-p2`, `b1-t1-p14` (building, plinth or shaft segment, storey); a storey split
  around a double-height shop gets `a` / `b`. Kinds follow the building (hotel tower: hotel rooms and capsule dorms;
  above the clinic: consulting rooms; workshop: workshops, servers, storage ...).
- `placeFloorRoom(engine, floor, { layer?, light? })` -> `{ room, sprites, pieces, grounds, lights, remove() }`:
  builds the room on the facade layer (about 11 ms the first time a kind / size / variant is painted, almost nothing
  after), `light: true` adds its one small light (no shadow). `remove()` takes it all out again. Sprites carry
  `floorRoom = floor.id`.
- `makeFloorRoom(kind, slot, seed)`: the room as data, shaped like makeRoom: `{ layers: [{piece, x, y, zRel}],
  lights: [1 spec], planes: { grounds, walls }, spots, walk, info }`.
- `floorSlots(o)`: the records of one stretch of facade (used by buildMarket and src/dev/floors_scene.js).
- Test page: `node tools/shot.cjs --entry src/dev/floors_entry.js --out <png> --query "x=615&y=1300&zoom=0.2&shift=0&t=1"`
  (towers=b1,b3,b5 without facades, every room built; the log prints the count and the cost).

## 9. Structure inside the walls and foundations (src/art/city/structure.js)
The bones of every storey, hidden in the thickness of the wall (between the facade face and the room's front card,
dz 26 .. 44 behind `zFacade`), built lazily WITH the floor room: `placeFloorRoom` returns `structure`
(`{ sprites, pieces, parts, remove() }`; `placeFloorStructure(engine, floor)` builds it alone; depths in WALL_DZ). Flat slabs with
integer levels; the pieces of a stretch are cached by size and shared by its storeys.
- Piece names (for the materials of src/destruct): `estructura-pilar-*` (rusty I columns seen web-on, rivets),
  `estructura-viga-*` (I beam under every ceiling), `estructura-forjado-*` (broken slab edge with rebar ends),
  `estructura-ferralla-*` (loose bent rebar) and `estructura-ferralla-malla-*` (slab mesh), `estructura-tubo-agua-*`
  / `-gas-*`, `estructura-conducto-*`, `estructura-cable-bandeja-*` (tray), `estructura-cable-*` (drooping loose
  bundle), `estructura-cable-caja-*` (junction box), `estructura-escalera-*` / `estructura-ascensor-*` (a piece of
  the stair core or lift shaft, the same up a whole stretch, one stretch in three each), `cimiento-<building>`.
- Every placed sprite carries `structure = { floor, kind, id, loose }`; `loose: true` on the rebar and the cable
  bundles (they should stick out once free); columns have `id`.
- Floor records now carry `pillars: [{ id, x }]` (the columns of the storey, world x), `core` and `supports`: the ids
  of the columns of the storey below under it, or `cimiento-<building>` for the first storey (`linkSupports`).
- `buildMarket(...).foundations`: `[{ id: 'cimiento-<building>', building, x0, x1, sprites }]`, one concrete band per
  front building at ground level (12 px below, 4 above), placed at load behind the ground storey: it is always there.
- Test page: `src/dev/floors_entry.js` (struct=0 hides the structure).

## 10. Walls in leaves and joint maps (src/art/city/bond.js, structure.js)
For breaking walls brick by brick: every wall is a stack of layers at their own z, with air between them, and every
wall area knows where its joints are.
- Layers of a storey, front to back (px behind `zFacade`, `WALL_DZ` in structure.js): the SKIN = the facade of the
  street (placed at load; its window rooms sit at 8 and 20 on the towers, 10 on the plinths) -> the INNER LEAF
  `muro-bloque|ladrillo|panel-*` at 24 -> the structure 26 .. 44 -> the ROOM-SIDE FINISH `muro-yeso|papel-*` at 47 ->
  the room (front card at 52 and deeper). An opened storey hides the back walls of its own tower windows behind
  its inner leaf (the furniture stays in front). The two leaves come with the structure (`placeFloorRoom` / `placeFloorStructure`; `{ walls: false }`
  leaves them out); their kinds are in the floor record: `floor.wall = { skin, inner, finish }`.
- BOND = the joint map of a wall area, as a rule: `{ kind, x, y, w, h, bw, bh, offset, ox, oy, mortar, joint }`.
  kind: ladrillo, bloque, azulejo, chapa, panel, vidrio, papel, enfoscado (no units). x y w h: the area in slab
  texels (top-left origin); bw bh: unit size with its joint; offset: texels every odd course shifts left; ox oy:
  shift at the origin; mortar: joint width; joint: 'end' (last column / row of each unit) or 'start'.
- Where: `piece.bonds` (every area painted, in order) and `piece.bond` (the largest), also on the piece's
  SpriteData (`sprite.bonds`). Placed sprites carry `kitBonds` + `kitTrim`: texel (fx, fy) of the sprite's frame is
  texel (fx + kitTrim.x, fy + kitTrim.y) of the slab (atlas frames are trimmed; src/world/atlas.js sets both, and
  the leaves / structure of floors.js set them with trim 0).
- `bondAt(bonds, x, y)` -> `{ id, row, col, mortar, bond }` (id unique per unit within the piece; the last area
  painted wins); `bondCell(bond, x, y)` for one area. Measured on the leaves: the rule matches the painted joints
  on 99.6 % of the texels (the misses are the clipped units at the right / bottom border).
- Facade painters with a bond: texBrick (ladrillo 8x4 running), texBlock (bloque 14x7, 18x9, 30x23 running),
  texTile (azulejo 6x6 stack), texConcrete (panel 44..60 x 37 formwork), texCorrugated (chapa 24 x 46, 2 px laps),
  texPlaster (enfoscado); tower shafts: tile (azulejo 5/6), ribbon / curtain (vidrio 8 x 37 between mullions),
  panel / loggia (panel 40..56 x 37, every other course shifted half a panel).
- Test page: `src/dev/floors_entry.js?cut=1` cuts the wall of every storey in steps (room, finish, structure,
  inner leaf, skin).

## 11. Volume of the towers and the second level (towers.js, attachments.js, market.js)
Everything that stands proud of a wall is its own slab at its own depth, with air between (no fake relief):
- Shaft segments (`VOL_DZ` in towers.js, world px in front of the wall face, before the exploded drawing): a grid of
  fins between the bays and ledges at every floor (`torre-reticula`, -8), the cornice (`torre-cornisa`, -13), a
  drainpipe standing off (`torre-bajante`, -5), a module standing out over one column of bays for a run of floors
  with the wall's windows sunk behind it (`torre-modulo`, -20), balconies on another column (-28), AC units on
  brackets (-14); banderolas now stand 34 .. 56 px off the wall. Lit windows show their room in two layers: the
  furniture and people (`torre-salas`, 8) and the back wall (`torre-salas-fondo`, 20).
- `makeGallery(seed, { w, h })`: a gallery on posts with its deck at h, the railing standing off in front, a festoon;
  `makeMetalStair(seed, { w, h, side })`: a metal stair from the street to a landing at h.
- market.js: galleries at the first floor of b0, b3 and b5 with their stairs and a stall up there; a rooftop set
  on every front tower (antennas, tanks, AC cages, beacons, a billboard now and then); laundry lines and cables
  between the shafts at 470, 820 and 1150; the shafts carry more signs and screens (signs 3, ads 0.9).
- For the climber (src/game), `buildMarket()` returns, in world px:
  - `climb: [{ kind, x0, x1, y0, y1, z }]`, what can be grabbed or climbed: `ledge` (the floor line of every upper
    storey, 74 px apart, and the edge of every gallery deck at 104), `fireEscape` (the metal stairs from the street
    to the galleries, the fire escapes of the shafts), `pipe` (the drainpipe of every shaft segment). The galleries
    are within reach from the street: their edge is 104 px up (a grab reaches ~110 above the feet).
  - `platforms: [{ kind, x0, x1, y, z }]`, what can be stood on: `pasarela` (the gallery decks, y 104) and `balcon`
    (the balconies of the shafts).
  - `makeShaft(...).info.climb / .platforms` carry the same in shaft texels (x from its left, y up from its bottom).

## 12. Verticality: the elevated plaza, the motorway and the climbing route (plaza.js, market.js)
- Kit (src/art/city/plaza.js): `makeDeckEdge` (lit front beam of a raised deck), `makeFountain` (basin and lit
  sculpture, steam fx), `makeMotorwaySpan` (girder, jersey barrier, lamps, a green 出口 sign now and then; 512 px
  spans reused, so they batch), `makePier` (concrete pier with cap and posters).
- The PLAZA (`buildMarket(...).plaza = { x0, x1, y: 320, z0, z1, stairs, spots }`): a wet deck with puddles (a real
  ground plane at y 320, z -6 .. 37) in front of b3 .. b5, its lit edge and glass railing on the play layer, a
  fountain, trees, benches, vending machines, a fruit stall, planters, lamp posts and festoons on the props layer,
  two giant panels on the facades behind; three flights of metal stairs from the street at its left end. `spots`:
  where to put people (Vida).
- The MOTORWAY: a deck at y 520, z -66 .. -22 across the whole street (x -1600 .. 3600), its girder on the 'near'
  layer, three piers (at x -520, the alley, 2700). Lanes for the traffic (Vida):
  `buildMarket(...).lanes.motorway = [{ z: -56, y: 520, x0, x1, dir: 1 }, { z: -32, y: 520, x0, x1, dir: -1 }]`.
- The CLIMBING ROUTE up b5: from the gallery (y 104) to y ~1340, one hold every storey (74 px), alternating sides
  (74 px apart): a balcony (`platforms` kind 'balcon'), an AC unit on its brackets ('aire') or a short fire escape
  (`climb` 'fireEscape' + `platforms` 'escalera'), at z = facade - 18; the plaza is one of the steps. Laundry lines
  between some of them.
- In `climb` / `platforms` (section 11): the plaza deck ('plaza', y 320, z 0) and its edge ('ledge'), its stairs
  ('fireEscape', 0 .. 320), and every hold of the route.

## 13. Depth for a far camera (market.js)
- Background rows, far to near (unlit, every card baked and hazed by distance): wall5000, row3400 (new), row2200,
  row1400 (new), row900, row560 (new), row2 (340, kit buildings with shafts baked, two more at the ends) — seven
  planes with their own parallax behind the street. Every row now covers about u -1800 .. 2300 (layer px), i.e. the
  frame of a camera at zoom 0.42 anywhere in x 300 .. 1300.
- The front row does not end at the frame: five more kit buildings with shafts at both ends, each baked into one
  pixel-volume card on the facade layer (no lights, no rooms, no floors / climb data); the road, sidewalk, near
  pavement and kerb run from x -3072 to 5120.
- Layer 'span' (z -100, in front of the street): two enclosed walkways crossing the frame high up (y 760, 1080) and
  five cable bundles with festoons (y 420 .. 620).

## 14. Loose things, room materials and connected buildings (interiors.js, floors.js, market.js)
- LOOSE THINGS: every thing that can fall or break on its own is its own piece in the room's layers (`layer.loose =
  piece.loose = { material, breaks }`), named `sala-<material>-<thing>`; materials (LOOSE_MATERIALS): vidrio,
  ceramica, madera, papel, pantalla (break) and metal, plastico, tela (do not: a wrench falls whole). Today:
  botella, taburete, bombilla, fluorescente, cartel, monitor (all rooms, through the painters), producto (a third of
  the super's stock), caja-registradora, maceta, cestas, tele, portatil, movil, bote; in the storeys caja, tele,
  monitor, maceta, herramienta, olla. Each sits 2 .. 4 px in front of its card. `loose(card, material, thing, x, y,
  w, h, paint)` (interiors.js, also in ROOM_KIT) adds more; Vida names what it adds the same way.
- ROOM CARDS by material: `sala-<material>-<card>` (shop rooms: ceramica, hormigon, madera, yeso, plastico by kind;
  storeys: `sala-<material>-pared-<kind>` for the back wall, `-<kind>-medio`, `-<kind>-frente`).
- CONNECTED: every stretch of every building has a vertical core (stairs or a lift, `floor.core`, x range
  `floor.coreX`) on every storey, and every partition of a storey has a doorway. `buildMarket(...).cores = [{ id,
  building, kind, x0, x1, y0, y1, z, floors }]`: one per stretch, from its lowest storey to its top; the plinths'
  go down to the street (y0 0), so every building can be walked into and up (a shaft's core starts on its lowest
  storey, over the plinth's top one).

## 15. Rooms by zones, halls, walls between rooms, depth signs and doors at height (floors.js, interiors.js, market.js)
- ZONES: `floorSlots()` splits every storey of a stretch its own way: small rooms (48 .. 64 px, `size: 'chica'`),
  rooms (96 .. 128, `'media'`), large rooms (160 .. 240, `'grande'`), now and then one open floor. The cuts fall on
  a 16 px grid and, in a stretch, a width keeps its kind and one of two card variants, so cards are shared (a test
  of 60 rooms: 41 card sets). Every room is its
  own record (id `<stretch>-p<floor><a, b, c ...>`) with its own kind (small rooms often a stairwell, capsules,
  servers, a store room, a surgery). The core (`core`, `coreX`) is on the room it crosses, at the same x on every
  storey; no cut goes through it.
- HALLS (`size: 'nave'`, `storeys: 2 | 3`): about one room in eight, never over the core, two (now and then three)
  storeys high (`y1 = y0 + storeys * floorH`; the storeys above have no record there). Kinds: almacen, taller,
  gimnasio, oficina, karaoke, servidores. `floor.mezz = [{ x0, x1, y, kind }]`: one mezzanine per storey above its
  floor, on alternate sides (42 .. 62 % of the width): a deck on posts with its railing, a stair up from the hall
  floor and on it a room of another kind. `makeFloorRoom().walk` adds `levels: [{ x0, x1, y, zRel }]` (the decks)
  and `stairs: [{ x0, x1, y0, y1, zRel }]`; its `planes.grounds` add a floor plane per deck. `linkSupports` hangs the
  storey above a hall on the hall's columns (it keys records by their top storey).
- WALLS BETWEEN ROOMS: `floor.ends = [left, right]`: 'tabique' between two rooms of a storey, 'medianera' at the
  ends of the stretch (the right end only on the last room). A partition is painted on the right room's three cards
  (a 62 px doorway through it: rooms open into each other); the party wall is two strips of its own, 8 px wide,
  solid brick (`sala-ladrillo-medianera`, front and back, with their bond, `kitBonds`).
- DENSITY BEHIND: behind the back card of every storey room one more opaque piece at D + 26: the corridor
  (`sala-<material>-pasillo-<kind>`, doors along it), for a hall the fill of cast concrete (`sala-hormigon-relleno`).
  A hole through the back wall shows it, never the far rows. The floor plane runs under it.
- COST of an opened storey: about 2.4 rooms instead of one, so about 2.5 times the sprites (dev page with every
  storey of three towers built: 268 -> 711 draws without structure, 295 -> 660 with it). The optional services of
  the structure (gas pipe, duct, junction boxes, loose rebar) thin out with the room's width.
- SHOP ROOMS: `makeRoom().layers` add the party walls (`sala-ladrillo-medianera`: one piece w + 8 wide with a brick
  strip at each side and their bonds, at the card depth nearest mid depth) and the fill behind the back wall
  (`sala-hormigon-relleno`, D + 30): placed with the room and registered by src/destruct like its cards. Cost: the
  game moves a room's cards to a layer per depth, where every sprite is a draw: +2 a room (playable page +24).
- DRAWS of the whole batch (GPU, 1280 x 536): market x800 351 -> 355, x2000 325 -> 331, far view 371 -> 383,
  playable page 758 -> 789.
- VERTICALITY of the street (all in `climb` / `platforms`):
  - galleries on posts at three heights (`pasarela`): b0, b3, b5 at y 104; b1, b4 at 178; b6, b2 at 252, each with
    its stair from the pavement (`fireEscape`) and two doors at height on its deck;
  - DOORS AT HEIGHT: `buildMarket(...).entrances = [{ x0, x1, y, z, floor }]`, `floor` = the id of the storey
    room they open into (or null): the gallery doors and one door per plinth roof into the tower shaft;
  - TERRACES: every plinth roof is a platform (`terraza`) with a railing at its edge and a ledge;
  - MIRADORES: bay windows standing 16 px out of the plinths over the galleries, their caps platforms (`mirador`);
  - three climbing routes (balconies, AC units, short fire escapes every storey): b5 from its gallery (104 ..
    1360), b1 from its gallery (178 .. 1500), b3 from the plaza (320 .. 1240).
- SIGNS IN DEPTH: seven blade signs out on poles in front of the facade (layer kerb, z -16, y 190 .. 240) and three
  from the near pavement over the street (layer span, z -100, y 370 .. 410). A pole is a row of short bars
  (`makeSignPole`, 'banderola-brazo') at the depths between: the parallax spreads them into a rod.
- DRAWS: a kit piece high up on the layer fg1 costs some forty draws in the far camera (three short bars there: +123;
  the props on the ground of fg1 cost about one each); the poles stay on the layer span.

## 16. Ways in at height and levels inside (market.js, floors.js)
- `buildMarket(...).entrances = [{ x, y, z, kind, room, floor, x0, x1, to?, toRoom? }]`: the point of passage (y =
  its floor, x0 .. x1 its width) and `room`, the floor record behind it (the same one src/destruct opens:
  `placeFloorRoom(engine, room).room.walk` = { floorY, x0, x1, zRel, levels, stairs }). `room` is null where nothing
  is behind (4 of 72: over a double-height shop).
  - from outside (no `to`): 'pasarela' (two doors on every gallery), 'terraza' (the plinth roof into the shaft, the
    elevated plaza into b3, b4, b5, the roof of every tower into its top storey), 'balcon' (the balcony doors of the
    climbing routes and of the balconies running along a storey of b0, b1, b3, b5), 'escalera' (every short fire
    escape of a route ends at a door), 'ventana' (the big window of every mirador: jump or climb through);
  - between rooms (with `to` = the other room's id, `toRoom` the record): 'puerta' (the doorway between two rooms of
    a storey, and through the party wall between two plinths side by side, on their second storey: `floor.ends`
    'medianera-puerta'), 'escalera' / 'ascensor' (the core, from each storey to the next).
- PLATFORMS added: 'balcon' (the running balconies), 'azotea' (the roof of every tower).
- LIGHT WELLS: `floor.size 'patio'`, kind 'patio': a narrow room (48 .. 64 px) three or four storeys high, the
  outside walls of the block round it with small windows storey after storey, a drain pipe, washing across.
- `floor.top`: the room's ceiling is the roof of its stretch (an attic; the topmost of a tower has the roof door).
- Sprites of `placeFloorRoom` carry `kitPiece` (the name of their piece) and, for a loose thing, `kitLoose`.
- Shop party walls are named `muro-local-<shop>` (brick, with their bonds).

## 17. Rooms in depth and the last layer (floors.js, interiors.js)
- Every storey room of the front buildings goes three spaces deep, each at its own z behind the facade: the room
  (its three cards, D), the corridor of the storey (`sala-<mat>-pasillo-<kind>`, D + 18 ..), the ROOM BEHIND,
  baked on one card with everything in it painted (`sala-<mat>-trasera-<kind>`: one room, two side by side, or an
  entreplanta of two half storeys; cached by size), and last the load-bearing back wall.
- THE LAST LAYER, thick and named so that src/destruct keeps it standing: `estructura-muro-carga` (8 px wider and
  6 px taller than the room, so neighbours close up), `estructura-nucleo-escalera` / `estructura-nucleo-ascensor`
  (the core, in front of that wall in the room it crosses) and `estructura-medianera-ladrillo` (the party wall at the
  ends of a stretch, now from the front to the room behind). Halls and light wells have the bearing wall right
  behind them. Shops: their back fill is `estructura-muro-carga` too (their party walls stay `muro-local-<shop>`).
- The depth used: up to 120 px behind the room, never past z 330 (the second row stands at 340).
- `makeFloorRoom().walk.depths = [{ zRel, kind: 'sala' | 'pasillo' | 'trasera', rooms?, split? }]`; `info.back`
  ({ kinds, split }), `info.last` (zRel of the last layer). The floor plane runs under the corridor and the room behind.
- `placeFloorRoom(..., { filter })`: which layers to place (dev pages); floors page `peel=1` peels them room after room.
- COST: built only when the facade opens; +2 sprites a room (+1 in the core room). Dev page with every storey of
  three towers open at once: 711 -> 936 draws without structure, 660 -> 787 with it.
