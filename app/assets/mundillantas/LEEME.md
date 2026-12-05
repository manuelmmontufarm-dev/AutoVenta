# Archivos de marca de Mundillantas / Competimotor

Esta carpeta es la de `NEGOCIO=mundillantas`. Las piezas y los PDF buscan acá los logos.

## Lo que hay (5-dic-2026)

Desde el cierre del 18-nov **cada servicio es una sola marca** (`IDENTIDAD`, ver
`perfilDelServicio` en `src/negocio/identidad.ts`). Cada servicio encabeza todo con
SU logo y nunca con el combinado ni con el de la otra marca.

| Archivo | Qué es | Dónde se usa |
|---|---|---|
| `logo-competimotor-blanco.png` | Competimotor solo, blanco, horizontal, 1487×300 (recortado de `logo-blanco.png`) | Encabezado oscuro de las piezas y de los PDF del servicio de Competimotor |
| `logo-competimotor.png` | Competimotor solo, rojo, 1531×300 (recortado de `logo.png`) | Plantilla día y noche en modo día |
| `logo-mundillantas-blanco.png` | Mundillantas solo, el logo ORIGINAL (amarillo con borde azul), 1093×300, transparente | Encabezado oscuro de las piezas y de los PDF del servicio de Mundillantas |
| `logo-mundillantas.png` | El mismo archivo: el borde azul hace que se lea igual sobre claro y sobre oscuro | Plantilla día y noche en modo día |
| `logo-blanco.png` | Competimotor (blanco) │ Mundillantas (amarillo), 2630×300 | Ya no lo usa ningún servicio: quedó como respaldo |
| `logo.png` | Lo mismo para fondo claro | Ídem |

`depotLogo` busca `logo-<identidad>-blanco.png` (fondo oscuro), después
`logo-<identidad>.png`, y recién después los combinados. Hasta el 3-dic faltaban los
dos de Mundillantas y ese servicio caía al combinado, con Competimotor a la izquierda
(`test/mundillantasMarcaUnica.test.ts` lo deja amarrado).

**El logo de Mundillantas ya es el original (5-dic-2026).** Lo mandó Carlos Romero:
`fuentes/mundillantas-original.png`, 1080×1080 con fondo transparente. Los dos archivos
de arriba son ese logo recortado a su contorno y llevado a 300 de alto. El mismo logo,
a 320 de ancho, es el del selector de marcas del panel (`hub/public/marcas/mundillantas.png`).
Los combinados (`logo.png`, `logo-blanco.png`) siguen con el recorte viejo: no los usa nadie.

## De dónde salen (`fuentes/`)

- `competimotor-rojo.png`, `competimotor-blanco.png`: los que mandó Jenny el 6-nov
  (1080×1080, transparentes). La versión horizontal separa el ícono de puntos y
  la palabra y los pone lado a lado.
- `mundillantas-original.png`: el logo que mandó Carlos el 5-dic (1080×1080, transparente). Es el que se usa.
- `mundillantas-captura.png`: (ya no se usa) **captura de 270×130** del logo «MUNDI LLANTAS ONLINE»
  sobre círculo azul. El texto amarillo se recortó de ahí.

Colores: Competimotor rojo `#E42629`; Mundillantas amarillo `#FFEB1E` con borde azul `#2F4A93` (del logo original).

## Otros archivos

`escalera-precio.json`, `conocimiento-marcas.json` y `base_llantas_tipos.json`.
