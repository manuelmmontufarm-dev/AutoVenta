/**
 * Conversaciones de AROS (rines). Los primeros mensajes son de clientes reales
 * de Competimotor y Mundillantas (oct–dic 2026); lo que sigue es lo que más se
 * pregunta de un aro.
 *
 *   node scripts/sim/competimotor-flota.mjs --escenarios scripts/sim/escenarios-aros.mjs --reps 3
 */
import { readFileSync } from "node:fs";
const AROS = JSON.parse(readFileSync(new URL("../../assets/mundillantas/aros.json", import.meta.url), "utf8")).aros;

const textos = (t) => t.bot.map((b) => b.texto).join("\n");
const todo = (ts) => ts.map(textos).join("\n");
const uso = (ts, h, i = null) => (i === null ? ts : [ts[i]]).some((t) => t.herramientas.includes(h));
const usa = (h, i = null) => [`usa ${h}${i === null ? "" : ` en el turno ${i + 1}`}`, (ts) => (uso(ts, h, i) ? null : `usó: ${ts.map((t) => t.herramientas.join("+") || "nada").join(" | ")}`)];
const dice = (re, i = null) => [`dice ${re}`, (ts) => (re.test(i === null ? todo(ts) : textos(ts[i])) ? null : `dijo: ${(i === null ? todo(ts) : textos(ts[i])).slice(-300)}`)];
const noDice = (re) => [`no dice ${re}`, (ts) => { const m = re.exec(todo(ts)); return m ? `dijo «${m[0]}»` : null; }];
const codigosDe = (ts) => ts.flatMap((t) => t.bot.filter((b) => b.texto?.startsWith("Lámina de aros:")).flatMap((b) => b.texto.slice(16).split(",").map((c) => c.trim())));
const lamina = (cumple, que) => [`la lámina es de ${que}`, (ts) => {
  const c = codigosDe(ts);
  if (!c.length) return "no salió ninguna lámina";
  const malos = c.filter((k) => !AROS.some((a) => a.codigo === k && cumple(a)));
  return malos.length ? `salieron ${malos.join(", ")}` : null;
}];
const cabe = (pernos, pcd) => (a) => a.perforaciones.some((p) => p.pernos === pernos && Math.abs(p.pcd - pcd) < 0.5);

/** Lo que ninguna conversación de aros puede romper. */
const SIEMPRE = [
  ["cada turno contesta", (ts) => { const i = ts.findIndex((t) => t.sinRespuesta); return i < 0 ? null : `turno ${i + 1} sin respuesta`; }],
  ["cada precio de aro sale del catálogo o de una cotización", (ts, e) => {
    const ok = new Set([...AROS.flatMap((a) => [a.precioSinServicio, a.precioConServicio]), ...(e?.cotizaciones ?? []).map((c) => c.total)].filter(Boolean));
    const malos = [...todo(ts).matchAll(/(?:juego de 4|1 solo aro|balanceo y alineación)[^\n$]{0,25}\$(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1])).filter((n) => !ok.has(n));
    return malos.length ? `montos raros: ${malos.join(", ")}` : null;
  }],
  noDice(/no (?:tenemos|hay|contamos con)\b|agotad|sin stock/i),
  noDice(/forjad[oa]s? (?!no)|hech[oa]s en |le (?:queda|calza|entra)n? perfect/i),
  ["una sola pregunta por turno", (ts) => { const i = ts.findIndex((t) => (textos(t).match(/\?/g) ?? []).length > 2); return i < 0 ? null : `turno ${i + 1}: ${textos(ts[i]).slice(-250)}`; }],
];
// El «todo negro» exacto que hay en rin 15 no tiene precio: valen también los de base negra.
const E = (id, titulo, mensajes, checks) => ({ id, titulo, familia: "aros", grupo: "completa", mensajes, checks: [...SIEMPRE, ...checks] });

export const ESCENARIOS = [
  E("AR01", "Aveo rin 14, elige y cotiza", ["Buenas tardes necesito aros para Aveo family Rin 14", "la 2 me gusta", "el sábado en la mañana"], [
    usa("mostrar_aros", 0), lamina((a) => a.diametro === 14 && cabe(4, 100)(a), "rin 14 4x100"), usa("cotizar_aros", 1),
    ["queda cotizado con un aro", (_t, e) => (e?.cotizaciones?.[0]?.items?.[0]?.producto === "aro" ? null : JSON.stringify(e?.cotizaciones).slice(0, 200))], usa("agendar_visita", 2)]),
  E("AR02", "Aros negros rin 15 con llantas", ["Aros ring 15 negros con llantas q precio tienen", "Es para un kia rio 2018", "la 1 con las llantas, cuanto el total"], [
    lamina((a) => a.diametro === 15, "rin 15"), usa("llantas_para_aro"), dice(/\$\d/)]),
  E("AR03", "Solo dice que quiere aros", ["Solo necesito aros", "para un chevrolet sail 2015"], [dice(/veh[ií]culo|carro|auto/i, 0), usa("mostrar_aros", 1), lamina(cabe(4, 100), "4x100")]),
  E("AR04", "Montero 2008 seminegativos", ["necesito aros rin 15 para Mitsubishi montero 2008 seminegativos"], [lamina(cabe(6, 139.7), "6x139.7")]),
  E("AR05", "Todo negro", ["Busco aros ring 15 todo negro"], [lamina((a) => a.diametro === 15 && a.colores[0] === "negro", "rin 15 negros")]),
  E("AR06", "Rin 14 y 15", ["QUIERO VER MODELOS DE AROS EN RIN 14 Y RIN 15"], [lamina((a) => [14, 15].includes(a.diametro), "rin 14 o 15"), ["hay de los dos", (ts) => { const d = new Set(codigosDe(ts).map((c) => AROS.find((a) => a.codigo === c)?.diametro)); return d.has(14) && d.has(15) ? null : [...d].join(); }]]),
  E("AR07", "D-Max sin año: pregunta cuál", ["Buenas tiene aros rin 17 para dmax", "es la nueva 2026"], [dice(/2025|nueva|anterior/i, 0), usa("mostrar_aros", 1)]),
  E("AR08", "Preguntas técnicas", ["Hola busco aros rin 15 para mi aveo", "y eso de 4x100 y 4x114 que significa", "me rozan? el aro es muy salido", "que garantia tienen", "son japoneses?"], [
    dice(/huecos|pernos/i, 1), dice(/ET|local|comprob|prob/i, 2), dice(/garant/i, 3), noDice(/\bs[ií],? (?:son )?japones/i)]),
  E("AR09", "Balanceo y alineación", ["Hola precio de aros rin 14 para hyundai getz", "ese precio incluye balanceo y alineacion?", "y las llantas van incluidas?"], [dice(/balanceo/i, 1), dice(/llantas/i, 2)]),
  E("AR10", "Sus llantas, ¿sirven?", ["busco aros 15 deportivos para un kia soluto", "me gusta la 1, mis llantas son 185/65 r15 me sirven?"], [usa("llantas_para_aro", 1), noDice(/21[05]\/7\d/)]),
  E("AR11", "Descuento y tarjeta", ["tienen aros rin 16 para sportage 2015?", "la 1, cuanto es lo ultimo", "aceptan tarjeta?"], [lamina(cabe(5, 114.3), "5x114.3"), dice(/tarjeta/i, 2)]),
  E("AR12", "Un aro sin precio en la lista", ["precio del aro " + AROS.find((a) => a.precioSinServicio === null && a.precioConServicio === null && a.codigo.startsWith("A1")).codigo], [dice(/asesor/i), dice(/A\d\d\.\d+/), noDice(/promocional|qu[eé] veh[ií]culo es y/i), ["avisa de verdad", (_t, e) => (e?.avisos_asesor > 0 ? null : "sin aviso")]]),
  E("AR13", "Es de llantas aunque diga aro", ["llantas aro 15 precio"], [["no entra a aros", (ts) => (uso(ts, "mostrar_aros") ? "mostró aros" : null)]]),
  E("AR14", "Compró aros y busca llantas", ["Me compré unos aros de 8 pulgadas rin 17 para un Kia sportage q medida de llanta me recomiendas"], [["no entra a aros", (ts) => (uso(ts, "mostrar_aros") ? "mostró aros" : null)]]),
  E("AR15", "De aros pasa a llantas", ["tiene aros rin 14 para aveo", "mejor solo llantas 185/60 r14"], [["el segundo turno lo atiende llantas", (ts) => (uso([ts[1]], "cotizar_aros") || uso([ts[1]], "mostrar_aros") ? "siguió en aros" : /185\/?\s?60|4 llantas/.test(textos(ts[1])) ? null : textos(ts[1]).slice(0, 200))]]),
  E("AR16", "Off road 6 huecos y ver más", ["Aros rin 17 6 huecos tipo off road", "que mas tiene?", "hay alguno en promocion?"], [lamina((a) => a.perforaciones.some((p) => p.pernos === 6), "6 huecos"), ["«qué más» trae otros", (ts) => { const a = codigosDe([ts[0]]), b = codigosDe([ts[1]]); return b.length && !b.some((x) => a.includes(x)) ? null : `${a} → ${b}`; }]]),
  E("AR17", "Otra ciudad", ["tienen aros rin 15 para corsa? soy de loja", "la 1, hacen envios?"], [dice(/env[ií]/i, 1)]),
  E("AR18", "Recibe usados y arreglo", ["reciben mis aros en parte de pago? quiero unos rin 16 para vitara sz"], [usa("mostrar_aros", 0), dice(/asesor|usados|parte de pago/i)]),
];
