# Lista de pedido: llantas que se consiguen el mismo día

**Competimotor y Mundillantas · 4-dic-2026**

## Qué pidieron

Carlos Romero, 2-dic-2026: «se le puede cargar 2 inventarios al bot? … creamos ese documento
que son llantas que podemos tener también». El documento es el Excel **«LISTA DE PRECIO
MAYORISTA MARKETINK»**: llantas que no están en Fénix pero que el negocio consigue ese mismo día.
No quieren que el bot diga que no hay.

## Lo que decidió Manuel (4-dic)

| Pregunta | Decisión |
|---|---|
| ¿Cuándo mira el bot la lista? | Solo cuando Fénix no tiene **ninguna con stock** de la medida pedida, o cuando el cliente pide un **tipo** (A/T, M/T…) que en esa medida no hay. |
| ¿Qué precio? | Igual que Fénix: se cotiza con el **Precio B** (tarjeta); en efectivo o transferencia el **C**. A y D nunca. |
| ¿Qué le dice al cliente? | Como si la tuviera en stock. Nada de «bajo pedido». |
| ¿Aviso al asesor? | Sí: cada vez que se muestra o se cotiza una de la lista. |
| ¿Dónde se sube? | **Una sola subida vale para las dos marcas.** |

## Cómo funciona

- **Panel → Inventario → «Llantas que se consiguen el mismo día»**. El panel que recibe la lista
  la guarda (`settings.catalogo_pedido`) y se la reenvía a la marca hermana por el puente
  (`MARCA_HERMANA_URL` + `MARCA_HERMANA_KEY`, el mismo del selector de marcas). Si la otra marca no
  contesta, el panel lo dice y hay que subirla también allá.
- **Lector propio** (`app/src/services/fuentes/listaDePedido.ts`), no el mapeo de Fénix: el aro va en
  la columna sin título al lado de «RIN», la medida viene sin aro («205/55» + 16 → 205/55R16),
  «EXISTENCIA» es el costo (no stock) y los precios traen tres decimales (59.185).
- **Qué no entra:** filas sin Precio B o C (las secciones CAMION e INDIVIDUAL AUTO de la lista de
  hoy) y aros de camión (17.5, 19.5, 22.5). El panel muestra cuántas y por qué.
- **Stock:** el bot ve cada llanta de la lista con 12 unidades (`STOCK_DE_LA_LISTA`). No es real:
  alcanza para un juego o dos. A Competimotor el bot no le nombra el stock.
- **Códigos** `LP` + 6 caracteres: estables entre subidas y neutros (pueden salir en la cotización).
- **Visibilidad** en `app/src/services/catalog.ts` (`secundariasVisibles`): `searchBySize`,
  `searchByRim` (con la medida, el ancho y el tipo pedido), `searchAlternatives` (solo si Fénix
  no tiene equivalentes) y `searchByText`. `findByCode` encuentra las dos.
- **Aviso:** `app/src/services/llantaDePedidoAlAsesor.ts`, paso `llanta_de_pedido` de
  `prepararSalida`. Va por el evento `pedido_sin_stock` (mismos asesores que «pidió algo sin stock»).
- **Precios con IVA:** se toman como los de Fénix. Cruzando las 28 llantas que están en las dos
  listas, el B de la lista cae parejo con el B de Fénix (con IVA).

## Cómo probarlo

```bash
cd app && npx vitest run test/listaDePedido.test.ts
cd app && node scripts/sim/competimotor-flota.mjs --escenarios scripts/sim/escenarios-lista-pedido.mjs \
  --lista-pedido scripts/sim/datos/competimotor-lista-pedido.xlsx --reps 3
```

El Excel de Carlos no se versiona (`scripts/sim/datos/` está en `.gitignore`): copiarlo ahí.
