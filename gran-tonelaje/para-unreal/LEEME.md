# Material del juego web para Unreal

Sacado de Gran Tonelaje (carpeta de arriba) para la versión de Unreal 5.9.

| Carpeta o archivo | Qué hay | Estado |
|---|---|---|
| `agujero-negro/` | Agujero negro, planeta y túnel en HLSL para nodos Custom, con sus texturas e imágenes de referencia | Listo |
| `reglas.json` | Números del juego con nombre y unidad: tramos, corriente, vuelo, energía, armas, rivales, agujero | Listo |
| `sonido/` | Efectos y bucles en WAV de 48 kHz | En camino |

## Escala

1 unidad del juego web son 100 metros, o sea 10 000 unidades de Unreal (cm). Las naves miden unas 30 unidades: 3 km.

El juego web usa X a la derecha, Y arriba y −Z hacia delante. En Unreal, (x, y, z) pasa a ser (−z, x, y).

## Lo que no hay

- **Blender**: nada a medias. Se llegó a instalar en la nube, pero no se modeló nada.
- Aquí no hay Unreal, tarjeta gráfica ni altavoces, así que nada de esto está probado en Unreal ni escuchado. Cada carpeta cuenta qué se ha comprobado y cómo.
