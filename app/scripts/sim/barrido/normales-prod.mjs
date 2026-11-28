// Producción, SOLO LECTURA: arma un lote de conversaciones NORMALES de Depot
// (no elegidas por difíciles) para repetirlas en el simulador.
// Toma los mensajes del cliente dentro de la ventana, de conversaciones con
// 2–8 mensajes de texto, sin audios ni fotos, y las baraja con semilla fija.
// uso: node normales-prod.mjs <desde> <hasta> <n> [semilla] > datos/normales-30.json
import postgres from "postgres";
import { readFileSync } from "node:fs";

const [desde = "2026-11-20", hasta = "2026-11-28", n = "30", semilla = "28"] = process.argv.slice(2);
const url = readFileSync("/Users/manue/AutoVenta/app/.env", "utf8").split("\n")
  .find((l) => l.startsWith("DATABASE_URL=")).slice("DATABASE_URL=".length).trim();
const sql = postgres(url, { max: 1, ssl: "prefer", prepare: false, connection: { options: "-c default_transaction_read_only=on" } });

const difíciles = new Set(JSON.parse(readFileSync(new URL("../datos/dificiles-50.json", import.meta.url), "utf8")).map((c) => c.conv));
const filas = await sql`
  select m.conversation_id as conv, array_agg(m.content order by m.created_at) as mensajes
  from messages m
  where m.role = 'user' and m.created_at >= ${desde}::date and m.created_at < ${hasta}::date
  group by 1
  having count(*) between 2 and 8`;
await sql.end();

// Medios y avisos internos: el simulador repite texto, no fotos ni audios.
const raro = (t) => /^\s*\[|\b(audio|imagen|image|sticker|video|documento|ubicaci[oó]n)\b.*\]|^<|^\{/i.test(t) || !t.trim();
const aptas = filas.filter((f) => !difíciles.has(Number(f.conv)) && !f.mensajes.some(raro));
let s = Number(semilla);
const azar = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const barajadas = aptas.map((f) => [azar(), f]).sort((a, b) => a[0] - b[0]).map(([, f]) => f);
const lote = barajadas.slice(0, Number(n)).map((f) => ({
  conv: Number(f.conv), familia: "normal",
  titulo: "Conversación normal de la semana (no elegida por difícil)",
  mensajes: f.mensajes,
}));
process.stderr.write(`ventana ${desde}..${hasta}: ${filas.length} con 2–8 mensajes, ${aptas.length} aptas, ${lote.length} elegidas\n`);
process.stdout.write(JSON.stringify(lote, null, 1) + "\n");
