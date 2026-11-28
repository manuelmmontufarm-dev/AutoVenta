// A/B Sonnet (A) contra Haiku (D) de vendedor, 28-nov-2026: análisis de NO
// INFERIORIDAD con el criterio fijado antes de correr
// (docs/reportes-historicos/2026-11-28-ab-haiku-PREREGISTRO.md).
//
// Unidad = el CASO: por caso se promedian las repeticiones de cada brazo y se
// toma D − A. IC 95 % con t de Student sobre esas diferencias.
//
// uso: node no-inferioridad.mjs <salida.json>
//   lee mediciones/canary-nf-{a,d}{1,2,3}.json (difíciles) y canary-nf-{a,d}{1,2}-n.json
//   (normales), con las notas ya inyectadas, y runs-nf-*.json (latencia).
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const med = resolve(import.meta.dirname, "../mediciones");
const MARGEN = -0.5;
const BRAZOS = {
  A: { dif: ["nf-a1", "nf-a2", "nf-a3"], nor: ["nf-a1-n", "nf-a2-n"], sims: ["nf-a1", "nf-a2", "nf-a3"] },
  D: { dif: ["nf-d1", "nf-d2", "nf-d3"], nor: ["nf-d1-n", "nf-d2-n"], sims: ["nf-d1", "nf-d2", "nf-d3"] },
};
if (process.argv.includes("--con-dprima")) BRAZOS["D'"] = { dif: ["nf-dp1"], nor: [], sims: ["nf-dp1"] };

const media = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const sd = (xs) => { const m = media(xs); return xs.length > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1)) : 0; };
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null; };
// t de Student de dos colas al 95 % (gl ≥ 1); para gl > 120 vale 1,96.
const T95 = { 1: 12.71, 2: 4.3, 3: 3.18, 4: 2.78, 5: 2.57, 10: 2.23, 15: 2.13, 20: 2.09, 25: 2.06, 30: 2.04, 40: 2.02, 50: 2.01, 60: 2.0, 80: 1.99, 120: 1.98 };
const t95 = (gl) => { const ks = Object.keys(T95).map(Number).sort((a, b) => a - b); const k = ks.filter((x) => x <= gl).pop() ?? 1; return gl > 120 ? 1.96 : T95[k]; };
const ic = (xs) => { const m = media(xs), e = sd(xs) / Math.sqrt(xs.length), t = t95(xs.length - 1); return { n: xs.length, media: m, se: e, bajo: m - t * e, alto: m + t * e, sd: sd(xs) }; };

const GRAVES = new Set(["hecho_comercial_inventado", "stock_prometido", "precio_incorrecto", "medida_incorrecta", "tipo_negado_con_stock"]);
function conversaciones(lote, grupo) {
  const ruta = resolve(med, `canary-${lote}.json`);
  if (!existsSync(ruta)) return [];
  // Los normales se cortaron a las 12:45 (28-nov): solo los casos que corrieron en TODAS las repeticiones.
  const tope = grupo === "n" ? Number(process.env.NORMALES_HASTA ?? 30) : 99;
  return JSON.parse(readFileSync(ruta, "utf8")).casos.filter((c) => c.turnos && c.n <= tope).map((c) => {
    const pm = Object.entries(c.costo?.porModelo ?? {});
    const textos = JSON.stringify(c.turnos);
    return {
      caso: `${grupo}${c.n}`, grupo, lote, nota: c.juez?.nota ?? null, visibles: (c.juez?.errores_visibles ?? []).length,
      cotiza: (c.cotizaciones ?? 0) > 0,
      graves: c.turnos.flatMap((t) => t.guardian ?? []).filter((g) => g.verdict && g.verdict !== "aprobar")
        .flatMap((g) => (g.findings ?? []).filter((f) => GRAVES.has(f.categoria) && f.severidad === "alta")).length,
      usd: c.costo?.usd ?? 0,
      usd_anthropic: pm.filter(([k]) => k.startsWith("claude-")).reduce((a, [, v]) => a + v.usd, 0),
      rescates: pm.filter(([k, v]) => k.startsWith("gpt-5.5") && /tool_chain_finalized|rescue/.test(v.ruta ?? "")).reduce((a, [, v]) => a + v.runs, 0),
      tecnico: textos.includes("problema técnico"),
    };
  });
}

const porBrazo = {};
for (const [b, cfg] of Object.entries(BRAZOS)) {
  const convs = [...cfg.dif.flatMap((l) => conversaciones(l, "h")), ...cfg.nor.flatMap((l) => conversaciones(l, "n"))];
  const runs = readdirSync(med).filter((f) => cfg.sims.some((s) => f === `runs-${s}.json`)).flatMap((f) => JSON.parse(readFileSync(resolve(med, f), "utf8")));
  const lat = runs.filter((r) => r.call_type === "chat" && String(r.model).startsWith("claude-") && !r.error && /^(commercial|routine_stage|exact_tool_reply)/.test(r.route ?? ""))
    .map((r) => r.latency_ms).filter(Number.isFinite);
  porBrazo[b] = { convs, lat };
}

function resumen(b, filtro = () => true) {
  const cs = porBrazo[b].convs.filter(filtro);
  const notas = cs.filter((c) => c.nota != null);
  const cot = cs.filter((c) => c.cotiza).length;
  const usd = cs.reduce((a, c) => a + c.usd, 0);
  return {
    brazo: b, convs: cs.length, con_nota: notas.length,
    nota: media(notas.map((c) => c.nota)), nota_sd: sd(notas.map((c) => c.nota)),
    pct_cotiza: cs.length ? (100 * cot) / cs.length : null,
    visibles_conv: media(notas.map((c) => c.visibles)), graves_guardian_conv: media(cs.map((c) => c.graves)),
    nota_baja: notas.filter((c) => c.nota <= 4).length,
    usd_conv: media(cs.map((c) => c.usd)), usd_anthropic_conv: media(cs.map((c) => c.usd_anthropic)),
    usd_por_cotizada: cot ? usd / cot : null, rescates_gpt55: cs.reduce((a, c) => a + c.rescates, 0),
    tecnicos: cs.filter((c) => c.tecnico).length,
  };
}

/** Diferencias por caso (D − A) de una métrica, promediando repeticiones. */
function difPorCaso(b, metrica, filtro = () => true) {
  const agrupar = (bb) => {
    const m = new Map();
    for (const c of porBrazo[bb].convs.filter(filtro)) { const v = metrica(c); if (v == null) continue; (m.get(c.caso) ?? m.set(c.caso, []).get(c.caso)).push(v); }
    return m;
  };
  const a = agrupar("A"), d = agrupar(b);
  return [...d.keys()].filter((k) => a.has(k)).map((k) => ({ caso: k, d: media(d.get(k)) - media(a.get(k)), a: media(a.get(k)), x: media(d.get(k)) }));
}

const nNecesarios = (sdDif, verdad) => {
  // Casos para que la cota baja del IC 95 % supere el margen con potencia 80 %, si la verdad es `verdad`.
  const distancia = verdad - MARGEN;
  return distancia > 0 ? Math.ceil(((1.96 + 0.84) * sdDif / distancia) ** 2) : null;
};

const GRUPOS = { todos: () => true, dificiles: (c) => c.grupo === "h", normales: (c) => c.grupo === "n" };
const salida = { generado: new Date().toISOString(), margen: MARGEN, brazos: {}, comparaciones: {} };
for (const b of Object.keys(BRAZOS)) {
  salida.brazos[b] = Object.fromEntries(Object.entries(GRUPOS).map(([g, f]) => [g, resumen(b, f)]));
  salida.brazos[b].todos.lat_p50_ms = pct(porBrazo[b].lat, 0.5);
  salida.brazos[b].todos.lat_p90_ms = pct(porBrazo[b].lat, 0.9);
  salida.brazos[b].todos.llamadas_vendedor = porBrazo[b].lat.length;
}
for (const b of Object.keys(BRAZOS).filter((x) => x !== "A")) {
  const comp = {};
  for (const [g, f] of Object.entries(GRUPOS)) {
    const notas = difPorCaso(b, (c) => c.nota, f);
    if (!notas.length) continue;
    const cot = difPorCaso(b, (c) => (c.cotiza ? 100 : 0), f);
    const vis = difPorCaso(b, (c) => (c.nota == null ? null : c.visibles), f);
    const n = ic(notas.map((x) => x.d));
    comp[g] = {
      nota: n, cotiza_pts: ic(cot.map((x) => x.d)), visibles_conv: ic(vis.map((x) => x.d)),
      casos_necesarios_si_verdad_es_lo_visto: nNecesarios(n.sd, n.media), casos_necesarios_si_verdad_es_0: nNecesarios(n.sd, 0),
      serie: notas,
    };
  }
  const t = comp.todos;
  if (!t) { salida.comparaciones[b] = comp; continue; }
  const c1 = t.nota.bajo > MARGEN, peor = t.nota.alto < MARGEN;
  const c2 = t.cotiza_pts.media >= -5, c3 = t.visibles_conv.media <= 0;
  comp.veredicto = { criterio_nota: c1, nota_peor_seguro: peor, criterio_cotiza: c2, criterio_visibles: c3,
    resultado: c1 && c2 && c3 ? "pasa" : peor || !c2 || !c3 ? "no pasa" : "no alcanza" };
  salida.comparaciones[b] = comp;
}
writeFileSync(process.argv[2], JSON.stringify(salida, null, 1));
const f2 = (v) => (v == null ? "—" : v.toFixed(2));
console.table(Object.entries(salida.brazos).flatMap(([b, gs]) => Object.entries(gs).map(([g, r]) => ({ brazo: b, grupo: g, convs: r.convs, con_nota: r.con_nota, nota: f2(r.nota), cotiza: f2(r.pct_cotiza), vis: f2(r.visibles_conv), usd: f2(r.usd_conv * 100) + "¢", anth: f2(r.usd_anthropic_conv * 100) + "¢", rescates: r.rescates_gpt55, tecnicos: r.tecnicos }))));
for (const [b, comp] of Object.entries(salida.comparaciones)) {
  for (const [g, c] of Object.entries(comp)) if (c.nota) console.log(`${b}−A ${g}: nota ${f2(c.nota.media)} [${f2(c.nota.bajo)}, ${f2(c.nota.alto)}] n=${c.nota.n} · cotiza ${f2(c.cotiza_pts.media)} pts [${f2(c.cotiza_pts.bajo)}, ${f2(c.cotiza_pts.alto)}] · visibles ${f2(c.visibles_conv.media)} [${f2(c.visibles_conv.bajo)}, ${f2(c.visibles_conv.alto)}] · n si verdad=visto ${c.casos_necesarios_si_verdad_es_lo_visto}, si 0 ${c.casos_necesarios_si_verdad_es_0}`);
  console.log(b, "VEREDICTO", JSON.stringify(comp.veredicto));
}
