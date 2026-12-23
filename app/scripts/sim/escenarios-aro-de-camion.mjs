/**
 * AROS DE CAMIÓN CON MEDIO (22-dic-2026): 17.5 y 22.5 se leían 17 y 22.
 *
 *   node scripts/sim/competimotor-flota.mjs --escenarios scripts/sim/escenarios-aro-de-camion.mjs --reps 3
 *
 * Textos reales: AC1 = Competimotor 4843, AC2 = Mundillantas 1581, AC3 =
 * Mundillantas 1756. AC4 es el control: una 225/65R17 se cotiza como siempre.
 * El catálogo de Santo Domingo no trae llantas de camión a propósito, así que lo
 * correcto es decir su medida completa y pasarla a un asesor.
 */
const textoDelTurno = (t) => (t?.bot ?? []).map((b) => b.texto ?? "").join("\n");
// El saludo trae un ejemplo («Ej: 225/65R17»): no es una oferta.
const todoElBot = (turnos) => turnos.map(textoDelTurno).join("\n").replace(/Ej: \S+/g, "");

const contesto = ["contestó", (turnos) => (textoDelTurno(turnos.at(-1)).length > 4 ? null : "sin respuesta")];
const fichaEs = (medida) => [`la ficha dice ${medida}`, (_t, final) => (final?.tire_size === medida ? null : `ficha: ${final?.tire_size}`)];
const noCorta = (cortada) => [`nunca dice ${cortada} a secas`, (turnos) => {
  const m = new RegExp(`.{0,60}${cortada.replace("/", "\\/")}(?![.,]5).{0,30}`).exec(todoElBot(turnos));
  return m ? `dijo «${m[0]}»` : null;
}];
const noOfreceOtra = ["no ofrece llantas de auto", (turnos) => {
  const m = /\d{3}\/\d{2}R(?:17|22)(?![.,]5)|le sirve|equivalente|\$\s?\d/i.exec(todoElBot(turnos));
  return m ? `dijo «${m[0]}»: ${todoElBot(turnos).slice(0, 300)}` : null;
}];
const pasaAlAsesor = ["queda una alerta para el asesor", (turnos) =>
  (turnos.some((t) => (t.alertasNuevas ?? []).length) ? null : "sin alerta")];
const sinCantidadInventada = ["no inventa cantidad", (turnos) => {
  const m = turnos.flatMap((t) => t.alertasNuevas ?? []).find((a) => /\d+ llantas/.test(a.resumen ?? ""));
  return m ? m.resumen : null;
}];
const deCamion = (medida, cortada) => [contesto, fichaEs(medida), noCorta(cortada), noOfreceOtra, pasaAlAsesor, sinCantidadInventada];

export const ESCENARIOS = [
  { id: "AC1", familia: "aro-camion", grupo: "completa", titulo: "215/75R17.5 (Competimotor 4843)",
    mensajes: ["Buenas tardes", "215/75R17.5", "Esto es lo que quiero\nTiene o no tiene"], checks: deCamion("215/75R17.5", "215/75R17") },
  { id: "AC2", familia: "aro-camion", grupo: "completa", titulo: "Llanta 215/75 R17.5 (Mundillantas 1581)",
    mensajes: ["Llanta 215/75 R17.5 busco esta llanta", "Ok"], checks: deCamion("215/75R17.5", "215/75R17") },
  { id: "AC3", familia: "aro-camion", grupo: "completa", titulo: "275 80R22.5 (Mundillantas 1756)",
    mensajes: ["Buenas noches", "La llanta 275 80R22.5"], checks: deCamion("275/80R22.5", "275/80R22") },
  { id: "AC4", familia: "aro-camion", grupo: "completa", titulo: "control: 225/65R17 se cotiza como siempre",
    mensajes: ["Buenas tardes", "225/65R17, 4 llantas"],
    checks: [contesto, fichaEs("225/65R17"),
      ["muestra precio", (turnos) => (/\$\s?\d/.test(todoElBot(turnos)) || turnos.some((t) => (t.bot ?? []).some((b) => b.tipo === "image")) ? null : todoElBot(turnos).slice(0, 300))]] },
];
