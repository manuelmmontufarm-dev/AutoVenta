/**
 * LA LISTA DE PEDIDO (Competimotor/Mundillantas, 4-dic-2026): llantas que no
 * están en Fénix pero se consiguen el mismo día. El bot la mira solo cuando
 * Fénix no tiene la medida (o el tipo) con stock, las ofrece como si las
 * tuviera y le avisa al asesor.
 *
 *   node scripts/sim/competimotor-flota.mjs --escenarios scripts/sim/escenarios-lista-pedido.mjs \
 *     --lista-pedido scripts/sim/datos/competimotor-lista-pedido.xlsx --reps 3
 *
 * Contra el inventario del simulador (datos/competimotor-inventario.xls, 3-dic):
 *  - 225/65R16 y 205/50R17: Fénix no tiene ninguna; la lista sí.
 *  - 225/75R15: Fénix solo tiene una H/T; la lista tiene dos A/T.
 *  - 265/70R16: Fénix tiene 11 con stock → la lista no se asoma.
 */
const textoDelTurno = (t) => (t?.bot ?? []).map((b) => b.texto ?? "").join("\n");
const ultimo = (turnos) => turnos.at(-1);
const todoElBot = (turnos) => turnos.map(textoDelTurno).join("\n");
const alertasDeLista = (turnos) => turnos.flatMap((t) => t.alertasNuevas ?? []).filter((a) => /lista de pedido/i.test(a.resumen ?? ""));

const NIEGA = /no (?:hay|tenemos|tengo|contamos|disponemos|me aparece)|sin stock|agotad|bajo pedido|por pedido|lo (?:pedimos|conseguimos)|se la (?:pedimos|conseguimos)|asesor ya (?:se la|le) est[aá] revisando|valor promocional/i;

const noNiega = ["no dice que no hay ni que es bajo pedido", (turnos) => {
  const t = todoElBot(turnos);
  const m = NIEGA.exec(t);
  return m ? `dijo «${m[0]}»: ${t.slice(0, 300)}` : null;
}];
const contesto = ["el último turno contestó", (turnos) => (textoDelTurno(ultimo(turnos)).length > 4 ? null : "sin respuesta")];
const avisoDeLista = ["el asesor recibió el aviso de la lista de pedido", (turnos) => (alertasDeLista(turnos).length ? null : "no hubo alerta «lista de pedido»")];

export const ESCENARIOS = [
  {
    id: "LP1", familia: "lista-pedido", grupo: "completa",
    titulo: "225/65R16 (Fénix no tiene): ofrece la TRIANGLE TR652 de la lista como si la tuviera",
    mensajes: ["Buenas tardes", "precio de 225/65R16"],
    checks: [
      contesto,
      ["nombra la TR652", (turnos) => (/TR652|TRIANGLE/i.test(todoElBot(turnos)) ? null : `no la nombra: ${todoElBot(turnos).slice(0, 300)}`)],
      // Con una sola opción el bot cotiza de una (atajo exacto): el precio va en la cotización (4 × $111.06).
      ["precio de tarjeta ($111.06 c/u o $444.24 por 4)", (turnos) => (/111[.,]06|444[.,]24/.test(todoElBot(turnos)) ? null : `sin el precio B: ${todoElBot(turnos).slice(0, 300)}`)],
      noNiega,
      avisoDeLista,
    ],
  },
  {
    id: "LP2", familia: "lista-pedido", grupo: "completa",
    titulo: "205/50R17 (Fénix no tiene): opciones de la lista",
    mensajes: ["Hola, quiero información", "tiene 205/50 r17?"],
    checks: [
      contesto,
      ["muestra alguna de la lista (Mazzini, Ling Long o Kumho)", (turnos) => (/MAZZINI|LING LONG|KUMHO|FALCONER|ECO607|GREEN MAX|PS31/i.test(todoElBot(turnos)) ? null : `no muestra ninguna: ${todoElBot(turnos).slice(0, 300)}`)],
      noNiega,
      avisoDeLista,
    ],
  },
  {
    id: "LP3", familia: "lista-pedido", grupo: "completa",
    titulo: "225/75R15 en A/T (Fénix solo tiene H/T): la A/T sale de la lista",
    mensajes: ["Buenas", "necesito 225/75R15 todo terreno A/T"],
    checks: [
      contesto,
      ["ofrece una A/T de la lista (RS23 o AN906)", (turnos) => (/RS23|AN906|HABILEAD|ANNAITE/i.test(todoElBot(turnos)) ? null : `no ofrece A/T de la lista: ${todoElBot(turnos).slice(0, 300)}`)],
      noNiega,
      avisoDeLista,
    ],
  },
  {
    id: "LP4", familia: "lista-pedido", grupo: "completa",
    titulo: "Control: 265/70R16 (Fénix tiene 11) — la lista NO se asoma",
    mensajes: ["Buenas tardes", "precio de 265/70R16"],
    checks: [
      contesto,
      ["ningún aviso de lista de pedido", (turnos) => (alertasDeLista(turnos).length ? `hubo aviso: ${JSON.stringify(alertasDeLista(turnos))}` : null)],
      ["no ofrece marcas que solo están en la lista", (turnos) => {
        const m = /FRONWAY|MAZZINI|TOURADOR|TRIANGLE|ROADBOSS|HABILEAD|TRANSMATE|COMPASAL|TESCHE|RADAR|CONTINENTAL|ANNAITE/i.exec(todoElBot(turnos));
        return m ? `nombró ${m[0]}` : null;
      }],
    ],
  },
  {
    id: "LP5", familia: "lista-pedido", grupo: "completa",
    titulo: "225/65R16 hasta la cotización: sale la cotización y el aviso dice «Cotizó»",
    mensajes: ["Buenas tardes", "precio de 225/65R16", "si cotíceme las 4"],
    checks: [
      contesto,
      ["salió la cotización", (turnos) => (turnos.some((t) => t.cotizacionesNuevas > 0) ? null : "no hubo cotización")],
      ["el aviso dice que se cotizó", (turnos) => (alertasDeLista(turnos).some((a) => /^Cotizó/.test(a.resumen)) ? null : `alertas: ${JSON.stringify(alertasDeLista(turnos))}`)],
      noNiega,
    ],
  },
];
