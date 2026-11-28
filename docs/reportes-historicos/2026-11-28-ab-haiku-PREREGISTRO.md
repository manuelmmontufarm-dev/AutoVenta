# A/B Sonnet contra Haiku de vendedor — criterio fijado ANTES de correr (28-nov-2026)

Escrito y commiteado antes del primer lote, para que el resultado no mueva la vara.

## Brazos (configuración de producción desde el 27-nov 14:41, main 59a2fd1)

- **A** = vendedor `claude-sonnet-5-5`, esfuerzo `low` (lo que atiende hoy).
- **D** = vendedor `claude-haiku-5-5`, esfuerzo `medium`.
- Igual en los dos: Guardián `claude-haiku-5-5` en `medium`, clasificador y visión en
  `claude-haiku-5-5`, caché de 1 h del vendedor, rescate `gpt-5.5`, resto de variables de Depot.
- (D' = Haiku `high`, solo si sobra plata del tope de $15.)

## Casos

- Los 50 de `dificiles-50.json`, **3 repeticiones por brazo** (150 por brazo).
- 30 conversaciones **normales** de Depot del 20 al 27-nov (`normales-prod.mjs`, semilla 28, sin
  fotos ni audios, 2–8 mensajes), **2 repeticiones por brazo**.
- Juez: subagentes de Claude Code a ciegas, misma rúbrica del 24-nov, variantes de un caso
  barajadas en el mismo paquete.

## Unidad de análisis

El **caso** (no la conversación): para cada caso se promedia la nota de sus repeticiones en cada
brazo y se toma la diferencia D − A. IC 95 % con t de Student sobre esas diferencias (80 casos;
también se reporta difíciles y normales por separado).

## Haiku PASA si se cumplen las tres

1. **Nota:** la cota baja del IC 95 % de (D − A) es **mayor que −0,5** puntos.
2. **Cotiza:** la tasa de conversaciones que cotizan de D **no cae más de 5 puntos** contra A
   (estimación puntual, sobre todas las conversaciones; se reporta también su IC).
3. **Graves que ve el cliente** (etiquetas `errores_visibles` del juez: medida equivocada, precio o
   stock contradictorio, dato inventado): **por conversación, D no tiene más que A** (estimación
   puntual; se reporta su IC).

- **No pasa** si la cota ALTA del IC de la nota es menor que −0,5 (es peor con seguridad), o si
  falla el criterio 2 o el 3.
- **No alcanza** si el criterio 1 queda indeciso (el IC cruza −0,5) y los otros dos se cumplen; en
  ese caso se calcula cuántos casos harían falta con la σ observada (potencia 80 %, α 2,5 % de una cola).

Tope de gasto en la API de Anthropic: $15. Se para si una corrida responde «problema técnico».
