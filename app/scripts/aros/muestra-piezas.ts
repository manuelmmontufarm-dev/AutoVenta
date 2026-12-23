/** Dibuja las piezas de aros sin bot ni base: `NEGOCIO=mundillantas IDENTIDAD=competimotor npx tsx scripts/aros/muestra-piezas.ts <carpeta>`. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { aroPorCodigo, INCLUYE_CON_SERVICIO, INCLUYE_SIN_SERVICIO, precioDesde, type AroDeVenta } from "../../src/domain/arosDeVenta.js";
import { renderCotizacionDeAros, renderOpcionesDeAros } from "../../src/render/arosPiezas.js";

import { negocio } from "../../src/negocio/index.js";

const identidad = negocio.identidadPorDefecto;
const salida = process.argv[2] ?? ".sim-data/aros";
mkdirSync(salida, { recursive: true });
const todos = JSON.parse(readFileSync("assets/mundillantas/aros.json", "utf8")).aros as AroDeVenta[];
const el = (c: string) => aroPorCodigo(c, todos)!;
const piezas = (modo: string) => ({ modo });
const oferta15 = todos.filter((a) => a.diametro === 15 && precioDesde(a)).slice(0, 2);
await Promise.all([
  renderOpcionesDeAros({ aros: [...oferta15, todos.find((a) => a.diametro === 15 && precioDesde(a) && !oferta15.includes(a))!], fecha: "22/12/2026", piezas: piezas("dia"), identidad }).then((b) => writeFileSync(`${salida}/opciones-dia.png`, b)),
  renderOpcionesDeAros({ aros: todos.filter((a) => a.diametro === 17 && a.perforaciones.some((p) => p.pernos === 6)).slice(0, 3), fecha: "22/12/2026", piezas: piezas("noche"), identidad, titulo: "PARA SU D-MAX" }).then((b) => writeFileSync(`${salida}/opciones-noche.png`, b)),
  renderCotizacionDeAros({ aro: el("803.163924"), juegos: 1, numero: "COT-MUESTRA1", fecha: "22/12/2026", total: 355, precioAros: 355, incluye: INCLUYE_CON_SERVICIO, llanta: null, piezas: piezas("dia"), identidad, vehiculo: "Grand Vitara" }).then((b) => writeFileSync(`${salida}/cotizacion-dia.png`, b)),
  renderCotizacionDeAros({ aro: el("A15.1544"), juegos: 1, numero: "COT-MUESTRA2", fecha: "22/12/2026", total: 625.4, precioAros: 305, incluye: INCLUYE_SIN_SERVICIO.concat("balanceo de las 4", "alineación"), llanta: { item: { brand: "WINRUN", design: "R380", sizeLabel: "195/55R15", imageUrl: null }, cantidad: 4, total: 320.4 }, piezas: piezas("noche"), identidad }).then((b) => writeFileSync(`${salida}/cotizacion-combo-noche.png`, b)),
]);
