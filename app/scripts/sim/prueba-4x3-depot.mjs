#!/usr/bin/env node
/**
 * EL 4x3 LLANTA POR LLANTA en el simulador de Depot (9-dic-2026, chat de Daniel).
 *
 *   node scripts/sim/prueba-4x3-depot.mjs --reps 2
 *
 * Levanta un simulador de Depot (configuración copiada de producción) con el
 * modo de promoción forzado a «3x4», pide una cotización de 4 llantas y luego
 * pregunta lo que preguntó Daniel. Juzga: el total cotizado es 3 × el precio
 * normal (sin el centavo de más) y la explicación nombra la 4.ª gratis, sin
 * cifras de ahorro por llanta.
 */
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { Carril, pausa } from "./lib/corredor-competimotor.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ_APP = resolve(AQUI, "..", "..");
const argv = process.argv.slice(2);
const REPS = Number(argv[argv.indexOf("--reps") + 1] ?? 2) || 2;
const BASE = 3700;
const DB = `autoventa_sim_4x3_${process.pid}`;
const DB_URL = `postgresql://${process.env.USER}@localhost/${DB}`;
const LOG = join(process.env.TMPDIR ?? "/tmp", `sim-4x3-${process.pid}.log`);

const CONVERSACIONES = [
  ["Hola buenas", "precio de 4 llantas 185/65R14", "la kenda, cotíceme las 4", "Entonces el valor real es $88.24?"],
  ["Buenas tardes", "185/65R14 tiene?", "cotíceme 4 kenda", "Entonces cuánto sale cada llanta?"],
  // 10-dic-2026: con 2 llantas el 4x3 no aplica y sigue el 25 % (no se suman).
  { dos: true, mensajes: ["Hola", "necesito 2 llantas 185/65R14", "cotíceme 2 kenda"] },
];

const proc = spawn("node", [join(AQUI, "sim.mjs"), "--sin-build", "--verboso", "--debounce", "1500", "--db", DB,
  "--puerto", String(BASE + 10), "--puerto-bot", String(BASE + 5), "--puerto-graph", String(BASE + 11),
  "--puerto-contifico", String(BASE + 12), "--puerto-stub", String(BASE + 13)], { cwd: RAIZ_APP, env: process.env, detached: true });
const salida = createWriteStream(LOG);
proc.stdout.pipe(salida); proc.stderr.pipe(salida);
const cerrar = async () => {
  try { process.kill(-proc.pid, "SIGKILL"); } catch { /* ya murió */ }
  await new Promise((r) => { const p = spawn("psql", ["-q", "-c", `drop database if exists ${DB} with (force)`, "postgres"]); p.on("exit", r); p.on("error", r); });
};

const carril = new Carril({ id: 0, modo: "rapido", gapMs: 400, debounceMs: 1500, ui: `http://127.0.0.1:${BASE + 10}`, app: `http://127.0.0.1:${BASE + 5}`, db: DB_URL });
let fallas = 0;
try {
  const tope = Date.now() + 240_000;
  for (;;) {
    if (proc.exitCode !== null) throw new Error(`el simulador se murió; log en ${LOG}`);
    if (Date.now() > tope) throw new Error(`el simulador no arrancó en 4 min; log en ${LOG}`);
    const ok = await fetch(`http://127.0.0.1:${BASE + 5}/health`).then((r) => r.ok).catch(() => false);
    if (ok) break;
    await pausa(2000);
  }
  const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
  const [fila] = await sql`select value from settings where key = 'pieces_config'`;
  const modoProd = fila?.value?.promocion?.modo ?? "(por defecto)";
  const promos = await sql`select nombre, tipo, activa, parametros, origen from promociones order by id`;
  console.log("promociones en la base:", promos.map((x) => `${x.nombre} [${x.tipo}${x.parametros?.todas ? ", todas" : ""}, ${x.activa ? "prendida" : "apagada"}, ${x.origen}]`).join(" · "));
  await sql`insert into settings (key, value) values ('pieces_config', ${sql.json({ ...(fila?.value ?? {}), promocion: { ...(fila?.value?.promocion ?? {}), modo: "3x4" } })})
            on conflict (key) do update set value = excluded.value`;
  await sql.end();
  console.log(`modo de promoción en la copia de producción: ${modoProd} → forzado a 3x4`);
  await pausa(32_000); // la configuración de piezas se cachea 30 s

  for (let rep = 1; rep <= REPS; rep++) {
    for (const [i, conv] of CONVERSACIONES.entries()) {
      const mensajes = Array.isArray(conv) ? conv : conv.mensajes;
      const dos = !Array.isArray(conv) && conv.dos;
      await carril.reiniciar();
      const turnos = await carril.correrTurnos(mensajes);
      const estado = await carril.estadoFinal();
      const q = estado?.cotizaciones?.at(-1);
      const item = q?.items?.[0];
      const lista = Number(item?.listPriceWithTax ?? 0);
      const cant = Number(item?.quantity ?? 0);
      const ultimo = turnos.at(-1)?.bot?.map((b) => b.texto).join("\n") ?? "";
      const problemas = [];
      if (!q) problemas.push("no hubo cotización");
      else if (!dos && cant % 4 === 0 && Math.abs(Number(q.total) - Math.round(cant / 4 * 3 * lista * 100) / 100) > 0.001) problemas.push(`total ${q.total} ≠ ${cant / 4 * 3} × ${lista}`);
      if (dos) {
        const venta = Number(item?.salePriceWithTax ?? 0);
        if (q && cant !== 2) problemas.push(`cotizó ${cant}, no 2`);
        if (q && Math.abs(Number(q.total) - Math.round(2 * venta * 100) / 100) > 0.011) problemas.push(`total ${q.total} ≠ 2 × ${venta}`);
        if (q && Math.abs(venta - Math.round(lista * 75) / 100) > 0.011) problemas.push(`con 2 no salió el 25 %: ${venta} de ${lista}`);
        if (/gratis/i.test(ultimo)) problemas.push("con 2 llantas dijo «gratis»");
      } else if (!/gratis/i.test(ultimo)) problemas.push("la explicación no dice que la 4.ª va gratis");
      if (lista && /\$\s?(?:22[.,]0\d)/.test(ultimo)) problemas.push("nombra el ahorro por llanta como precio");
      if (problemas.length) fallas++;
      console.log(`\n${problemas.length ? "✗" : "✓"} conv ${i + 1} · rep ${rep}${q ? ` · ${q.numero} ${cant} × $${lista} = $${q.total}` : ""}${problemas.length ? `  — ${problemas.join(" · ")}` : ""}`);
      console.log(`  cliente: ${mensajes.at(-1)}\n  bot: ${ultimo.replace(/\n/g, "\n       ")}`);
    }
  }
} catch (err) {
  console.error(`💥 ${err.message}`);
  fallas++;
} finally {
  await carril.cerrar();
  await cerrar();
}
console.log(`\n${fallas ? `${fallas} con problemas` : "todas bien"}`);
process.exit(fallas ? 1 : 0);
