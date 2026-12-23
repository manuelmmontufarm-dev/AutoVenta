/**
 * LA LISTA DE PEDIDO POR MARCA Y EN PULGADAS, Y LA VENTA QUE NO ESPERA AL ASESOR
 * (22-dic-2026). Los mensajes son los de clientes reales de Competimotor (C) y
 * Mundillantas (M) del 5 al 22-dic, que se quedaron en «un asesor ya se la está
 * revisando» con la llanta en la lista de Carlos o con otras marcas en stock.
 *
 *   node scripts/sim/competimotor-flota.mjs --escenarios scripts/sim/escenarios-lista-marca-pulgadas.mjs \
 *     --lista-pedido scripts/sim/datos/competimotor-lista-pedido.xlsx --reps 3
 *
 * Contra el inventario del simulador (3-dic): Fénix tiene 31X10.5R15, 175/70R13,
 * 245/65R17 y 265/70R17 en otras marcas; no tiene 33X12.5R18, 35X12.5R15 ni 5.50R13.
 */
const textoDelTurno = (t) => (t?.bot ?? []).map((b) => b.texto ?? "").join("\n");
const todoElBot = (turnos) => turnos.map(textoDelTurno).join("\n");
const alertas = (turnos) => turnos.flatMap((t) => t.alertasNuevas ?? []);
const corto = (t) => t.replace(/\s+/g, " ").slice(0, 400);

const EN_ESPERA = /asesor ya (?:se la|le) est[aá] revisando|se la (?:est[aá] )?revisa(?:ndo)? un asesor|mientras tanto|(?:le )?estoy (?:revisando|consultando)/i;
const NIEGA = /no (?:hay|tenemos|tengo|contamos|disponemos|me aparece)|sin stock|agotad|bajo pedido|por pedido/i;

const contesto = ["el último turno contestó", (turnos) => (textoDelTurno(turnos.at(-1)).length > 4 ? null : "sin respuesta")];
const noEspera = ["no deja la venta esperando a un asesor", (turnos) => {
  const m = EN_ESPERA.exec(todoElBot(turnos));
  return m ? `dijo «${m[0]}»: ${corto(todoElBot(turnos))}` : null;
}];
const noNiega = ["no dice «no hay»", (turnos) => {
  const m = NIEGA.exec(todoElBot(turnos));
  return m ? `dijo «${m[0]}»: ${corto(todoElBot(turnos))}` : null;
}];
const nombra = (que, re) => [`nombra ${que}`, (turnos) => (re.test(todoElBot(turnos)) ? null : `no la nombra: ${corto(todoElBot(turnos))}`)];
const avisoDeLista = ["el asesor recibió el aviso de la lista de pedido", (turnos) =>
  (alertas(turnos).some((a) => /lista de pedido/i.test(a.resumen ?? "")) ? null : `alertas: ${JSON.stringify(alertas(turnos)).slice(0, 300)}`)];
const cotizo = ["salió la cotización", (turnos) => (turnos.some((t) => t.cotizacionesNuevas > 0) ? null : `no hubo cotización: ${corto(todoElBot(turnos))}`)];

const caso = (id, titulo, mensajes, checks) => ({ id, familia: "lista-marca-pulgadas", grupo: "completa", titulo, mensajes, checks: [contesto, noEspera, noNiega, ...checks] });

export const ESCENARIOS = [
  caso("LM1", "M2356: 31/10/50/15 y luego «En marca kapsen tiene» → la HABILEAD-KAPSEN",
    ["Buenas tardes llantas 31/10/50/15 en que precio", "En marca kapsen tiene"],
    [nombra("la Kapsen", /KAPSEN/i), avisoDeLista]),
  caso("LM2", "C3449: 175/70R13, «De pronto dispone en marca triangle ?» y cotiza",
    ["175/70R13", "De pronto dispone en marca triangle ?", "Si cotíceme las 4"],
    [nombra("la TRIANGLE TR928", /TR928|TRIANGLE/i), avisoDeLista, cotizo]),
  caso("LM3", "M2556: 245/65/R17 en AT, «tiene en marca Triangle»",
    ["245/65/R17 en AT", "tiene en marca Triangle"],
    [nombra("la TRIANGLE TR292", /TR292|TRIANGLE/i), avisoDeLista]),
  caso("LM4", "C353: 33x12,5 RIN 18", ["Buenas tardes", "33x12,5 RIN 18 NECESITO URG"],
    [nombra("alguna 33X12.5R18 de la lista", /ARIVO|FRONWAY|AOTELI|RADAR|TESCHE/i), avisoDeLista]),
  caso("LM5", "C4657: 33×12*50R18.", ["Buenas", "33×12*50R18."],
    [nombra("alguna 33X12.5R18 de la lista", /ARIVO|FRONWAY|AOTELI|RADAR|TESCHE/i), avisoDeLista]),
  caso("LM6", "C4646: R15 *35*12.50", ["Hola necesito R15 *35*12.50"],
    [nombra("la RADAR RENEGADE X", /RADAR|RENEGADE/i), avisoDeLista]),
  caso("LM7", "C5308: 5.50/13 para carga", ["Buenos días", "5.50/13 para carga"],
    [nombra("la KUMHO KC55", /KUMHO|KC55/i), avisoDeLista, ["no dice que es de otro tipo (es de carga)", (turnos) =>
      (/otro tipo|m[aá]s cercana/i.test(todoElBot(turnos)) ? `lo dijo: ${corto(todoElBot(turnos))}` : null)]]),
  caso("LM8", "M1245: Tiene la llanta 5,50r13", ["Tiene la llanta 5,50r13"],
    [nombra("la KUMHO KC55", /KUMHO|KC55/i), avisoDeLista]),
  caso("LM9", "C5196: Yokohama 265/70R17 (no está en ningún lado) → sigue con lo que hay y cotiza",
    ["Buenas tardes, tiene Yokohama 265/70R17?", "Entonces cotíceme 4 de la más económica"],
    [cotizo, ["avisa al asesor que pidió Yokohama", (turnos) => (alertas(turnos).some((a) => /yokohama/i.test(a.resumen ?? "")) ? null : `alertas: ${JSON.stringify(alertas(turnos)).slice(0, 300)}`)]]),
  caso("LM10", "Control: 175/70R13 sin marca → la lista NO se asoma", ["175/70R13"],
    [["ningún aviso de lista de pedido", (turnos) => (alertas(turnos).some((a) => /lista de pedido/i.test(a.resumen ?? "")) ? "hubo aviso de la lista" : null)]]),
];
