# Material del juego web para Unreal

Sacado de Gran Tonelaje (carpeta de arriba) para la versión de Unreal 5.9.

| Carpeta o archivo | Qué hay | Estado |
|---|---|---|
| `agujero-negro/` | Agujero negro, planeta y túnel en HLSL para nodos Custom, con sus texturas e imágenes de referencia | Listo |
| `reglas.json` | Números del juego con nombre y unidad: tramos, corriente, vuelo, energía, armas, rivales, agujero | Listo |
| `sonido/` | 30 efectos y 10 bucles en WAV de 48 kHz, con `lista.json`: si van en bucle, volumen relativo y cuándo suenan | Listo |

## Escala

1 unidad del juego web son 100 metros, o sea 10 000 unidades de Unreal (cm). Las naves miden unas 30 unidades: 3 km.

El juego web usa X a la derecha, Y arriba y −Z hacia delante. En Unreal, (x, y, z) pasa a ser (−z, x, y).

## Sonido

Sale del mismo código que suena en el juego (`js/audio.js`), generado sin tiempo real. Medido en cada archivo: que no satura, que no tiene huecos ni valores raros y, en los bucles, que el final empalma con el principio sin salto. **Nadie los ha escuchado**, así que conviene darles una pasada de oído antes de colocarlos.

`bucle_motor`, `bucle_motor_turbo` y `bucle_motor_al_ralenti` son el mismo motor a tres velocidades: mejor fundir de uno a otro que cambiar el tono.

## Lo que no hay

- **Blender**: nada a medias. Se llegó a instalar en la nube, pero no se modeló nada.
- Aquí no hay Unreal, tarjeta gráfica ni altavoces, así que nada de esto está probado en Unreal ni escuchado. Cada carpeta cuenta qué se ha comprobado y cómo.

## Si algo falla

Pásale el error tal cual a la sesión de la nube que ha preparado esto. Puede leer mensajes de otras sesiones, pero no contestarlos: la respuesta llegará como un cambio en esta rama.
