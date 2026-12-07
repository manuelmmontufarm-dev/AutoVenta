/**
 * LA LISTA DE PROVEEDORES (Competimotor/Mundillantas, 7-dic-2026): Kenda,
 * Falken y Winrun que están en otra ciudad y llegan de un día a otro. Carlos:
 * el bot las ofrece «como normal». Va en su propia casilla: cargarla NO borra
 * la lista mayorista.
 *
 *   node scripts/sim/competimotor-flota.mjs --escenarios scripts/sim/escenarios-lista-proveedores.mjs \
 *     --lista-pedido scripts/sim/datos/competimotor-lista-pedido.xlsx \
 *     --lista-proveedores scripts/sim/datos/competimotor-lista-kenda.xlsx --reps 3
 *
 * Contra el inventario del simulador (datos/competimotor-inventario.xls, 3-dic):
 *  - 215/35R19 y 275/40R20: ni Fénix ni la mayorista las tienen; Kenda sí.
 *  - 225/65R16: solo la mayorista (TRIANGLE TR652) → sigue ahí con Kenda cargada.
 */
const textoDelTurno = (t) => (t?.bot ?? []).map((b) => b.texto ?? "").join("\n");
const todoElBot = (turnos) => turnos.map(textoDelTurno).join("\n");
const alertasDeLista = (turnos) => turnos.flatMap((t) => t.alertasNuevas ?? []).filter((a) => /lista de pedido/i.test(a.resumen ?? ""));

const NIEGA = /no (?:hay|tenemos|tengo|contamos|disponemos|me aparece)|sin stock|agotad|bajo pedido|por pedido|otra ciudad|lo (?:pedimos|conseguimos)|se la (?:pedimos|conseguimos)|asesor ya (?:se la|le) est[aá] revisando/i;
const noNiega = ["no dice que no hay, ni que es bajo pedido o de otra ciudad", (turnos) => {
  const t = todoElBot(turnos);
  const m = NIEGA.exec(t);
  return m ? `dijo «${m[0]}»: ${t.slice(0, 300)}` : null;
}];
const contesto = ["el último turno contestó", (turnos) => (textoDelTurno(turnos.at(-1)).length > 4 ? null : "sin respuesta")];
const avisoDeLista = ["el asesor recibió el aviso de la lista de pedido", (turnos) => (alertasDeLista(turnos).length ? null : "no hubo alerta «lista de pedido»")];

export const ESCENARIOS = [
  {
    id: "LK1", familia: "lista-proveedores", grupo: "completa",
    titulo: "215/35R19 (solo Kenda): ofrece la KENDA KR20 como normal",
    mensajes: ["Buenas tardes", "precio de 215/35R19"],
    checks: [
      contesto,
      ["nombra la Kenda", (turnos) => (/KENDA|KR20/i.test(todoElBot(turnos)) ? null : `no la nombra: ${todoElBot(turnos).slice(0, 300)}`)],
      ["precio B de Kenda ($111.28 c/u o $445.12 por 4)", (turnos) => (/111[.,]28|445[.,]12/.test(todoElBot(turnos)) ? null : `sin el precio B: ${todoElBot(turnos).slice(0, 300)}`)],
      noNiega,
      avisoDeLista,
    ],
  },
  {
    id: "LK2", familia: "lista-proveedores", grupo: "completa",
    titulo: "275/40R20 hasta la cotización: sale la cotización y el aviso dice «Cotizó»",
    mensajes: ["Hola", "tiene 275/40R20?", "si cotíceme las 4"],
    checks: [
      contesto,
      ["salió la cotización", (turnos) => (turnos.some((t) => t.cotizacionesNuevas > 0) ? null : "no hubo cotización")],
      ["el aviso dice que se cotizó", (turnos) => (alertasDeLista(turnos).some((a) => /^Cotizó/.test(a.resumen)) ? null : `alertas: ${JSON.stringify(alertasDeLista(turnos))}`)],
      noNiega,
    ],
  },
  {
    id: "LK3", familia: "lista-proveedores", grupo: "completa",
    titulo: "Control: 225/65R16 (solo la mayorista) sigue saliendo con la Kenda cargada",
    mensajes: ["Buenas tardes", "precio de 225/65R16"],
    checks: [
      contesto,
      ["nombra la TR652 de la mayorista", (turnos) => (/TR652|TRIANGLE/i.test(todoElBot(turnos)) ? null : `no la nombra: ${todoElBot(turnos).slice(0, 300)}`)],
      noNiega,
    ],
  },
];
