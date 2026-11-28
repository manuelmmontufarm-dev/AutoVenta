// Página HTML del A/B Sonnet (A) contra Haiku (D) del 28-nov-2026.
// Lee la salida de no-inferioridad.mjs y, opcional, un trozo de HTML con la conclusión.
// uso: node informe-ab.mjs <ni.json> [conclusion.html] > salida.html
import { readFileSync } from "node:fs";

const a = JSON.parse(readFileSync(process.argv[2], "utf8"));
const comp = a.comparaciones.D;
const A = a.brazos.A.todos, D = a.brazos.D.todos;
const f1 = (v) => (v == null ? "—" : v.toFixed(1).replace(".", ","));
const f2 = (v) => (v == null ? "—" : (v > 0 ? "+" : "") + v.toFixed(2).replace(".", ","));
const usd = (v) => (v == null ? "—" : `$${v.toFixed(3).replace(".", ",")}`);
const seg = (ms) => (ms == null ? "—" : (ms / 1000).toFixed(1).replace(".", ","));

/** Gráfico de individuos: cada punto es un caso (nota media de D − nota media de A). */
function control(serie) {
  const ds = serie.map((p) => p.d);
  const m = ds.reduce((x, y) => x + y, 0) / ds.length;
  const mr = ds.slice(1).map((d, i) => Math.abs(d - ds[i]));
  const mrBar = mr.reduce((x, y) => x + y, 0) / mr.length;
  const ucl = m + 2.66 * mrBar, lcl = m - 2.66 * mrBar;
  const W = 900, H = 260, M = { l: 36, r: 16, t: 16, b: 30 };
  const x = (i) => M.l + ((i + 0.5) / ds.length) * (W - M.l - M.r);
  const yMin = Math.min(-5, Math.floor(lcl) - 1), yMax = Math.max(5, Math.ceil(ucl) + 1);
  const y = (v) => M.t + ((yMax - v) / (yMax - yMin)) * (H - M.t - M.b);
  let g = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Diferencia de nota D menos A por caso">`;
  g += `<rect x="${M.l}" y="${y(ucl)}" width="${W - M.l - M.r}" height="${y(lcl) - y(ucl)}" fill="var(--band)"/>`;
  for (let v = Math.ceil(yMin); v <= yMax; v += 1) if (v % 2 === 0) g += `<line x1="${M.l}" x2="${W - M.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)"/><text x="${M.l - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${v > 0 ? "+" : ""}${v}</text>`;
  g += `<line x1="${M.l}" x2="${W - M.r}" y1="${y(0)}" y2="${y(0)}" stroke="var(--fg2)"/>`;
  g += `<line x1="${M.l}" x2="${W - M.r}" y1="${y(m)}" y2="${y(m)}" stroke="var(--d)" stroke-dasharray="5 4"/>`;
  g += `<text x="${M.l + 4}" y="${y(m) - 5}" font-size="11" fill="var(--d)">media ${f2(m)}</text>`;
  for (const [v, t] of [[ucl, "límite +3σ"], [lcl, "límite −3σ"]]) {
    g += `<line x1="${M.l}" x2="${W - M.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--muted)" stroke-dasharray="2 3"/>`;
    g += `<text x="${W - M.r}" y="${y(v) + (v > m ? -4 : 13)}" text-anchor="end" font-size="11" fill="var(--muted)">${t} ${f1(v)}</text>`;
  }
  const corte = serie.findIndex((p) => p.caso.startsWith("n"));
  if (corte > 0) {
    const xc = (x(corte - 1) + x(corte)) / 2;
    g += `<line x1="${xc}" x2="${xc}" y1="${M.t}" y2="${H - M.b}" stroke="var(--fg2)" stroke-dasharray="1 3"/>`;
    g += `<text x="${xc - 6}" y="${H - 10}" text-anchor="end" font-size="11" fill="var(--muted)">← 50 difíciles</text><text x="${xc + 6}" y="${H - 10}" font-size="11" fill="var(--muted)">normales →</text>`;
  }
  g += `<path d="${serie.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.d).toFixed(1)}`).join(" ")}" fill="none" stroke="var(--d)" stroke-width="1.3" opacity=".45"/>`;
  // Racha de 8 seguidos del mismo lado de la media.
  const racha = new Set();
  for (let i = 0, j = 0; i <= ds.length; i += 1) {
    const lado = (k) => Math.sign(ds[k] - m);
    if (i === ds.length || lado(i) === 0 || lado(i) !== lado(j)) { if (i - j >= 8) for (let k = j; k < i; k += 1) racha.add(k); j = i; }
  }
  serie.forEach((p, i) => {
    const fuera = p.d > ucl || p.d < lcl || racha.has(i);
    g += `<circle cx="${x(i)}" cy="${y(p.d)}" r="${fuera ? 5.5 : 3.6}" fill="${fuera ? "var(--d)" : "var(--card)"}" stroke="var(--d)" stroke-width="2"><title>${p.caso.startsWith("h") ? "Difícil" : "Normal"} ${p.caso.slice(1)}: D ${f1(p.x)} · A ${f1(p.a)}</title></circle>`;
    if (fuera) g += `<text x="${x(i)}" y="${y(p.d) + (p.d < 0 ? 17 : -9)}" text-anchor="middle" font-size="11" fill="var(--fg)">${p.caso}</text>`;
  });
  const fuera = serie.filter((p, i) => p.d > ucl || p.d < lcl || racha.has(i));
  return { svg: g + "</svg>", fuera, m, ucl, lcl };
}

/** Intervalos de confianza contra el margen de −0,5. */
function intervalos() {
  const filas = [["Nota · todos", comp.todos?.nota], ["Nota · difíciles", comp.dificiles?.nota], ["Nota · normales", comp.normales?.nota]].filter(([, v]) => v);
  const W = 900, fila = 34, H = 30 + filas.length * fila + 26, M = { l: 150, r: 20 };
  const lo = -1.5, hi = 1.5;
  const x = (v) => M.l + ((v - lo) / (hi - lo)) * (W - M.l - M.r);
  let g = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Intervalos de confianza de la diferencia de nota">`;
  g += `<rect x="${x(lo)}" y="14" width="${x(a.margen) - x(lo)}" height="${H - 40}" fill="var(--bad)"/>`;
  g += `<text x="${x(a.margen) - 6}" y="28" text-anchor="end" font-size="11" fill="var(--muted)">zona de «Haiku es peor» (más de 0,5 abajo)</text>`;
  for (let v = lo; v <= hi + 1e-9; v += 0.5) g += `<line x1="${x(v)}" x2="${x(v)}" y1="14" y2="${H - 26}" stroke="var(--grid)"/><text x="${x(v)}" y="${H - 8}" text-anchor="middle" font-size="11" fill="var(--muted)">${f2(v)}</text>`;
  g += `<line x1="${x(0)}" x2="${x(0)}" y1="14" y2="${H - 26}" stroke="var(--fg2)"/>`;
  g += `<line x1="${x(a.margen)}" x2="${x(a.margen)}" y1="14" y2="${H - 26}" stroke="var(--fg)" stroke-dasharray="4 3"/>`;
  filas.forEach(([t, v], i) => {
    const yy = 44 + i * fila;
    g += `<text x="${M.l - 10}" y="${yy + 4}" text-anchor="end" font-size="13" fill="var(--fg)">${t} (${v.n})</text>`;
    g += `<line x1="${x(Math.max(lo, v.bajo))}" x2="${x(Math.min(hi, v.alto))}" y1="${yy}" y2="${yy}" stroke="var(--d)" stroke-width="3"/>`;
    g += `<circle cx="${x(v.media)}" cy="${yy}" r="5" fill="var(--d)"/>`;
    g += `<text x="${x(Math.min(hi, v.alto)) + 8}" y="${yy + 4}" font-size="11" fill="var(--muted)">${f2(v.media)} [${f2(v.bajo)}; ${f2(v.alto)}]</text>`;
  });
  return g + "</svg>";
}

const c = control(comp.todos.serie);
const v = comp.veredicto;
const ok = (b) => (b ? "✔ cumple" : "✘ no cumple");
const filaBrazo = (nombre, r) => `<tr><td>${nombre}</td><td>${r.convs}</td><td>${f1(r.nota)}</td><td>${f1(r.pct_cotiza)} %</td><td>${f2(r.visibles_conv).replace("+", "")}</td><td>${r.nota_baja}</td>
  <td>${usd(r.usd_conv)}</td><td>${usd(r.usd_anthropic_conv)}</td><td>${usd(r.usd_por_cotizada)}</td><td>${seg(r.lat_p50_ms)} / ${seg(r.lat_p90_ms)} s</td><td>${r.rescates_gpt55}</td></tr>`;

process.stdout.write(`<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>A/B Sonnet contra Haiku</title>
<style>
:root{--bg:#fafaf8;--card:#fff;--fg:#1d1d1b;--fg2:#55554f;--muted:#7a7a73;--grid:#ecebe6;--line:#e4e3de;--band:#f1f0ea;--d:#1b8f66;--bad:#fbeaea}
@media (prefers-color-scheme:dark){:root{--bg:#161615;--card:#1f1f1d;--fg:#ecebe7;--fg2:#bdbcb5;--muted:#8f8e87;--grid:#2b2b28;--line:#33332f;--band:#262624;--d:#22c389;--bad:#3a2222}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:940px;margin:0 auto;padding:28px 16px 56px}h1{font-size:24px;margin:0 0 6px}h2{font-size:17px;margin:0 0 8px}
.sub{color:var(--muted);margin:0 0 18px;font-size:15px}.card{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:16px;margin:0 0 16px}
.tabla{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:14px;font-variant-numeric:tabular-nums}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-weight:600;color:var(--fg2);font-size:12px}svg{width:100%;height:auto;display:block}.nota{font-size:14px;color:var(--fg2);margin:0 0 6px}
.veredicto{font-size:20px;font-weight:700;margin:0 0 6px}
</style></head><body><main>
<h1>A/B en el simulador: Sonnet contra Haiku de vendedor</h1>
<p class="sub">28-nov-2026 · configuración de producción desde el 27-nov (caché de 1 h, Guardián Haiku medium, clasificador Haiku) · 50 casos difíciles × 3 y 17 normales × 2 por brazo (las normales se cortaron a las 12:45) · juez: subagentes de Claude Code a ciegas</p>
<section class="card"><h2>Qué estás viendo</h2><p class="nota" style="margin:0">Los mismos clientes atendidos por <b>A (Sonnet 5.5 low, lo que hay hoy)</b> y por <b>D (Haiku 5.5 medium)</b>.
El primer gráfico es de control: cada punto es un caso, <b>la nota media de Haiku menos la de Sonnet</b> (promedio de sus repeticiones). La franja gris son los límites ±3σ:
adentro es ruido; un punto afuera u 8 seguidos del mismo lado de la media sería una diferencia real en ese tipo de caso (puntos rellenos).
El segundo muestra el intervalo de confianza del 95 % de la diferencia de nota contra la vara fijada antes de correr: <b>Haiku pasa si todo el intervalo queda a la derecha de −0,5</b>.</p></section>
<section class="card"><p class="veredicto">Veredicto: Haiku ${v.resultado}</p>
<p class="nota">1. Nota (cota baja del IC 95 % &gt; −0,5): ${ok(v.criterio_nota)} · ${f2(comp.todos.nota.media)} [${f2(comp.todos.nota.bajo)}; ${f2(comp.todos.nota.alto)}]<br>
2. Cotiza (no cae más de 5 puntos): ${ok(v.criterio_cotiza)} · ${f2(comp.todos.cotiza_pts.media)} puntos [${f2(comp.todos.cotiza_pts.bajo)}; ${f2(comp.todos.cotiza_pts.alto)}]<br>
3. Errores graves que ve el cliente (no suben): ${ok(v.criterio_visibles)} · ${f2(comp.todos.visibles_conv.media)} por conversación [${f2(comp.todos.visibles_conv.bajo)}; ${f2(comp.todos.visibles_conv.alto)}]</p>
${process.argv[3] ? readFileSync(process.argv[3], "utf8") : ""}</section>
<section class="card tabla"><table><thead><tr><th>Brazo</th><th>Conv.</th><th>Nota</th><th>Cotiza</th><th>Graves vistos / conv</th><th>Notas ≤ 4</th><th>$ / conv total</th><th>$ / conv Anthropic</th><th>$ por conv. que cotiza</th><th>Vendedor p50 / p90</th><th>Rescates gpt-5.5</th></tr></thead>
<tbody>${filaBrazo("A · Sonnet 5.5 low (producción)", { ...A })}${filaBrazo("D · Haiku 5.5 medium", { ...D })}${a.brazos["D'"] ? filaBrazo("D' · Haiku 5.5 high (difíciles ×1)", a.brazos["D'"].todos) : ""}</tbody></table></section>
<section class="card"><h2>Gráfico de control · nota de Haiku menos la de Sonnet, caso por caso</h2>
<p class="nota">${comp.todos.serie.length} casos · media ${f2(c.m)} · ${c.fuera.length ? `señales: ${c.fuera.map((p) => p.caso).join(", ")}` : "ningún caso fuera de límites ni rachas de 8: <b>es ruido</b>"}</p>${c.svg}</section>
<section class="card"><h2>Diferencia de nota contra la vara de −0,5</h2>${intervalos()}
<p class="nota">Casos que harían falta para decidir con potencia 80 % (con la σ vista): ${comp.todos.casos_necesarios_si_verdad_es_lo_visto ?? "—"} si la diferencia real es la que se vio; ${comp.todos.casos_necesarios_si_verdad_es_0} si es cero.</p></section>
</main></body></html>
`);
