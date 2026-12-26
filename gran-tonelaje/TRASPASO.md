# Traspaso: seguir Gran Tonelaje en el PC

Hoja para quien retome el proyecto. Escrita el 26 de diciembre de 2026.

## Qué se quiere ahora

- Carreras espaciales en primera persona, desde la cabina, entre **megadestructores de los imperios más peligrosos de la galaxia**. Ni cargueros ni naves de carreras.
- Naves gigantes, serias y amenazantes, cada una con la identidad de su imperio. **Diseños claros**, no oscuros.
- **Hiperrealismo**. Luz blanca de foto de la NASA: un sol duro, sombras negras de verdad y blancos casi quemados pero limpios. Referencia principal, Gravity; también algo de Interstellar.
- Solo PC, con los gráficos a tope. Nada de versión para móvil.
- Plan: primero las naves, modeladas en Blender con muchísimo detalle, y luego a Unreal 5 con Nanite. El resto del juego va después.

## Cómo está todo

- En Blender y en Unreal no hay nada hecho todavía.
- En esta carpeta hay un juego web (WebGL 2) que ya se juega. La versión 2 está a medias: motor nuevo, hangar con cuatro naves, ocho armas, rivales que atacan, embestidas, menú de gráficos. Las naves todavía son cargueros.
- Nunca se ha probado en una tarjeta gráfica de verdad ni se ha escuchado el sonido, porque la nube no tiene ni una cosa ni la otra.

## Por qué no valieron las naves del juego web

Se veían falsas. Estaban hechas por código a base de repetir piezas, con el mismo tamaño de detalle por todas partes, colores de juguete y materiales sin textura propia. Para no repetirlo:

1. Primero la silueta. Enseñar varias en gris y no detallar ninguna hasta que se elija.
2. Detalle a tres escalas (volúmenes, estructuras, remates) y zonas lisas donde descanse la vista. Es lo que da el tamaño.
3. Geometría de verdad en planchas, biseles y juntas, con referencias reales: transbordador, estación espacial, portaaviones, plataformas petrolíferas.
4. Pintura clara con desgaste contenido, y cosas de tamaño conocido (ventanas, esclusas, antenas) para medir la nave a ojo.

## Qué se puede aprovechar

- **El diseño del juego**: tres tramos y dos saltos a la luz, unos dos minutos y medio. Se guía con el ratón, se carga energía siguiendo la corriente y arrimándose al agujero negro, y en el salto se dispara de costado. Reglas y números en `js/game.js`, `js/rivals.js`, `js/weapons.js` y `js/naves.js`.
- **El agujero negro**: `js/gfx/sky.js` traza la curvatura de la luz rayo a rayo. Se puede pasar a un material de Unreal.
- **La cabina**: `js/cabin/model.js` sirve de plano para la distribución de pantallas, palanca, escudos y ventanas.
- **El sonido**: `js/audio.js` lo sintetiza todo; vale de guía.

## Primeros pasos

1. Mirar qué gráfica, memoria y disco libre tiene el equipo. Unreal ocupa muchísimo.
2. Instalar Blender. Preguntar antes de instalar cualquier cosa grande.
3. Un solo destructor: varias siluetas en gris para elegir, y a partir de ahí el detalle.
4. Unreal 5 desde el lanzador de Epic, que necesita la cuenta de quien lo use.
5. Enseñar cada avance con imágenes en el chat, aunque luego se cambie de rumbo.

## Abrir el juego web en local

Dentro de `gran-tonelaje`, arrancar un servidor cualquiera, por ejemplo `python -m http.server 8000`, y abrir `http://localhost:8000`. Con doble clic en el archivo no funciona.
