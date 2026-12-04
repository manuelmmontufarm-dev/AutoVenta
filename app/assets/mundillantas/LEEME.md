# Archivos de marca de Mundillantas / Competimotor

Esta carpeta es la de `NEGOCIO=mundillantas`. Las piezas y los PDF buscan acá los logos.

## Lo que hay (3-dic-2026)

Desde el cierre del 18-nov **cada servicio es una sola marca** (`IDENTIDAD`, ver
`perfilDelServicio` en `src/negocio/identidad.ts`). Cada servicio encabeza todo con
SU logo y nunca con el combinado ni con el de la otra marca.

| Archivo | Qué es | Dónde se usa |
|---|---|---|
| `logo-competimotor-blanco.png` | Competimotor solo, blanco, horizontal, 1487×300 (recortado de `logo-blanco.png`) | Encabezado oscuro de las piezas y de los PDF del servicio de Competimotor |
| `logo-competimotor.png` | Competimotor solo, rojo, 1531×300 (recortado de `logo.png`) | Plantilla día y noche en modo día |
| `logo-mundillantas-blanco.png` | Mundillantas solo, amarillo, 1017×300 (la mitad derecha de `logo-blanco.png`, sin tocar) | Encabezado oscuro de las piezas y de los PDF del servicio de Mundillantas |
| `logo-mundillantas.png` | Mundillantas solo, azul, 1017×300 (la mitad derecha de `logo.png`, sin tocar) | Plantilla día y noche en modo día |
| `logo-blanco.png` | Competimotor (blanco) │ Mundillantas (amarillo), 2630×300 | Ya no lo usa ningún servicio: quedó como respaldo |
| `logo.png` | Lo mismo para fondo claro | Ídem |

`depotLogo` busca `logo-<identidad>-blanco.png` (fondo oscuro), después
`logo-<identidad>.png`, y recién después los combinados. Hasta el 3-dic faltaban los
dos de Mundillantas y ese servicio caía al combinado, con Competimotor a la izquierda
(`test/mundillantasMarcaUnica.test.ts` lo deja amarrado).

**El logo de Mundillantas sigue saliendo de una captura de 270 px.** Se lee bien al
tamaño del encabezado, pero ampliado se ve blando. Falta el archivo original (PNG con
fondo transparente, PDF o AI): al llegar, se reemplazan estos dos archivos con el mismo
nombre y alto 300, y no hay que tocar código.

## De dónde salen (`fuentes/`)

- `competimotor-rojo.png`, `competimotor-blanco.png`: los que mandó Jenny el 6-nov
  (1080×1080, transparentes). La versión horizontal separa el ícono de puntos y
  la palabra y los pone lado a lado.
- `mundillantas-captura.png`: **captura de 270×130** del logo «MUNDI LLANTAS ONLINE»
  sobre círculo azul. El texto amarillo se recortó de ahí.

Colores: Competimotor rojo `#E42629`; Mundillantas amarillo `#F5D000` sobre azul `#3D508E`.

## Otros archivos

`escalera-precio.json`, `conocimiento-marcas.json` y `base_llantas_tipos.json`.
