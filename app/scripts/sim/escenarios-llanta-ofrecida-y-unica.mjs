/**
 * 9-DIC-2026 · dos arreglos de Competimotor en el simulador.
 *
 *   node scripts/sim/competimotor-flota.mjs --escenarios scripts/sim/escenarios-llanta-ofrecida-y-unica.mjs --reps 2
 *
 * LO1/LO2 — chat 3733: la lámina de 215/60R16 sale, el cliente pide Maxxis, el
 * bot ofrece la MAXXIS MAP5 y el «Ok» tiene que cotizar ESA, no la de la lámina.
 * UN1 — chat de Tania: «185/65R14» tras «Me gustaría cotizar» con una sola
 * llanta en la medida: sale solo la cotización, sin la lámina de opciones.
 */
const textoDelTurno = (t) => (t?.bot ?? []).map((b) => b.texto ?? "").join("\n");
const todoElBot = (turnos) => turnos.map(textoDelTurno).join("\n");
const marcasCotizadas = (estado) => (estado?.cotizaciones ?? []).flatMap((q) => (q.items ?? []).map((i) => String(i.brand ?? "").toUpperCase()));
const laminas = (turnos) => turnos.flatMap((t) => t.bot ?? []).filter((b) => b.tipo === "image" && /^Opciones enviadas/.test(b.texto ?? ""));

const cotizoMaxxis = ["la cotización es de la MAXXIS", (_t, estado) => {
  const marcas = marcasCotizadas(estado);
  if (!marcas.length) return "no salió ninguna cotización";
  return marcas.every((m) => m.includes("MAXXIS")) ? null : `cotizó: ${marcas.join(", ")}`;
}];

export const ESCENARIOS = [
  {
    id: "LO1", familia: "llanta-ofrecida", grupo: "completa",
    titulo: "Chat 3733: lámina de 215/60R16 → «y en maxxis?» → «Ok» cotiza la Maxxis",
    mensajes: ["Me gustaría cotizar unas llantas", "215/60/16", "y en maxxis que tiene?", "Ok"],
    checks: [cotizoMaxxis],
  },
  {
    id: "LO2", familia: "llanta-ofrecida", grupo: "completa",
    titulo: "Chat 3733 con el modelo nombrado: «Maxxis MAP5» → «ok» cotiza la MAP5",
    mensajes: ["Hola", "precio 215/60R16", "tiene la maxxis map5?", "ok"],
    checks: [cotizoMaxxis],
  },
  {
    id: "UN1", familia: "una-sola-opcion", grupo: "completa",
    titulo: "Tania: una sola llanta en la medida → solo la cotización, sin lámina",
    mensajes: ["Me gustaría cotizar unas llantas", "185/65R14"],
    checks: [
      ["salió la cotización", (turnos) => (turnos.some((t) => t.cotizacionesNuevas > 0) ? null : `no hubo cotización: ${todoElBot(turnos).slice(0, 300)}`)],
      ["no salió la lámina de opciones", (turnos) => {
        const l = laminas(turnos);
        return l.length ? `salió: ${l.map((b) => b.texto).join(" | ")}` : null;
      }],
    ],
  },
];
