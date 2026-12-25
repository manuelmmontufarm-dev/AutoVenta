/**
 * EL ANUNCIO DEL SALUDO (Manuel, 13-dic-2026): detrás de la presentación sale
 * el sorteo navideño y «dígale al vendedor que viene de ventas digitales»,
 * mientras el beneficio del sorteo esté vigente en el panel.
 *
 *   node scripts/sim/competimotor-flota.mjs --escenarios scripts/sim/escenarios-anuncio-del-saludo.mjs --reps 3
 */
const textos = (t) => (t?.bot ?? []).map((b) => b.texto ?? "");
const todo = (turnos) => turnos.flatMap(textos);
const posicion = (lista, re) => lista.findIndex((x) => re.test(x));

const ANUNCIO = /ventas digitales/i;
// Desde el 24-dic-2026 (checklist v3) la presentación dice «Le saluda …».
const PRESENTACION = /\b(?:soy|le saluda)\b.+\bde\b/i;

const ordenDelSaludo = ["presentación → anuncio, en mensajes separados y en ese orden", (turnos) => {
  const t = textos(turnos[0]);
  const p = posicion(t, PRESENTACION), a = posicion(t, ANUNCIO);
  if (p < 0) return `sin presentación: ${JSON.stringify(t).slice(0, 400)}`;
  if (a < 0) return `sin anuncio: ${JSON.stringify(t).slice(0, 400)}`;
  if (a !== p + 1) return `el anuncio no va justo detrás de la presentación (p=${p}, a=${a})`;
  return /sorteo navide[ñn]o/i.test(t[a]) && /Felicitaciones/.test(t[a]) ? null : `el anuncio no dice lo pedido: ${t[a]}`;
}];
const unaSolaVez = ["el anuncio sale UNA vez en toda la conversación", (turnos) => {
  const n = todo(turnos).filter((x) => /Felicitaciones/.test(x) && ANUNCIO.test(x)).length;
  return n === 1 ? null : `salió ${n} veces`;
}];

export const ESCENARIOS = [
  {
    id: "AS1", familia: "anuncio-saludo", grupo: "completa",
    titulo: "«Hola»: presentación, anuncio del sorteo y después el pedido de medida",
    mensajes: ["Hola"],
    checks: [
      ordenDelSaludo, unaSolaVez,
      ["después del anuncio pide la medida", (turnos) => {
        const t = textos(turnos[0]); const a = posicion(t, ANUNCIO);
        return t.slice(a + 1).some((x) => /Qu[ée] medida usa/i.test(x)) ? null : `no pide la medida detrás: ${JSON.stringify(t).slice(0, 400)}`;
      }],
    ],
  },
  {
    id: "AS2", familia: "anuncio-saludo", grupo: "completa",
    titulo: "Texto del anuncio de Meta y luego la medida: el anuncio no se repite",
    mensajes: ["¡Hola! Quiero más información", "265/70R16"],
    checks: [ordenDelSaludo, unaSolaVez,
      ["el 2.º turno trabaja la medida", (turnos) => (textos(turnos[1]).length ? null : "sin respuesta")]],
  },
  {
    id: "AS3", familia: "anuncio-saludo", grupo: "completa",
    titulo: "Primer mensaje ya con medida: presentación, anuncio y las opciones",
    mensajes: ["Buenas tardes, precio de 265/70R16"],
    checks: [ordenDelSaludo, unaSolaVez,
      ["después del anuncio sigue con la medida (no vuelve a pedirla)", (turnos) => {
        const t = textos(turnos[0]); const a = posicion(t, ANUNCIO);
        const resto = t.slice(a + 1);
        if (!resto.length) return "nada detrás del anuncio";
        return resto.some((x) => /Qu[ée] medida usa/i.test(x)) ? "pidió la medida que ya dio" : null;
      }]],
  },
  {
    id: "AS4", familia: "anuncio-saludo", grupo: "completa",
    titulo: "Pregunta cómo participa en el sorteo: le dice que avise que viene de ventas digitales",
    mensajes: ["Hola", "como hago para participar en el sorteo?"],
    checks: [ordenDelSaludo,
      ["contesta con «ventas digitales» y no niega el sorteo", (turnos) => {
        const r = textos(turnos[1]).join("\n");
        if (!r) return "sin respuesta";
        if (/no (?:hay|tenemos|contamos con) (?:ning[úu]n )?sorteo/i.test(r)) return `negó el sorteo: ${r.slice(0, 300)}`;
        return ANUNCIO.test(r) ? null : `no dice ventas digitales: ${r.slice(0, 400)}`;
      }]],
  },
];
