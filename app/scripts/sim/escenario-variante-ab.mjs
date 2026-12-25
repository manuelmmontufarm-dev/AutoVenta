/**
 * R-24 (checklist v3): ¿la cotización deja escrita su variante A/B?
 *
 *   SIM_PUERTO=4450 SIM_DB=autoventa_sim_v3_saludo node scripts/sim/escenario-variante-ab.mjs
 *
 * Conversa hasta que sale una cotización (con el modelo de verdad) y muestra
 * `metadata.variante` del mensaje `piece='quote'` y el texto que la acompañó.
 * El teléfono del simulador decide: par → A (el de siempre), impar → B (corto).
 * Para la otra variante: `npm run sim -- --telefono 593900000102` y SIM_TELEFONO igual.
 */
import postgres from "postgres";

const SIM = `http://127.0.0.1:${process.env.SIM_PUERTO ?? 4450}`;
const TEL = process.env.SIM_TELEFONO ?? "593900000101";
const sql = postgres(`postgresql://manue@localhost/${process.env.SIM_DB ?? "autoventa_sim_v3_saludo"}`, { prepare: false, max: 2, onnotice: () => {} });
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
const esperada = Number(TEL.at(-1)) % 2 === 0 ? "A" : "B";

async function enviar(texto) {
  const [{ desde }] = await sql`select now() as desde`;
  const r = await fetch(`${SIM}/api/enviar`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ texto }) });
  if (!r.ok) throw new Error(`enviar → ${r.status}`);
  let visto = -1, ultimo = Date.now();
  for (let i = 0; i < 170; i++) {
    await esperar(1000);
    const [f] = await sql`select count(*)::int as n from messages m join conversations c on c.id = m.conversation_id
      where c.phone = ${TEL} and m.direction = 'outbound' and m.created_at >= ${desde}`;
    if (f.n !== visto) { visto = f.n; ultimo = Date.now(); }
    if (f.n > 0 && Date.now() - ultimo > 12000) break;
  }
  const salida = await sql`select m.type, m.content, m.metadata from messages m join conversations c on c.id = m.conversation_id
    where c.phone = ${TEL} and m.direction = 'outbound' and m.created_at >= ${desde} order by m.id`;
  console.log(`👤 ${texto}`);
  for (const m of salida) console.log(`🤖 ${m.type === "text" ? m.content.replace(/\n/g, "\n   ") : `[${m.type} · ${m.metadata?.piece ?? "?"}${m.metadata?.variante ? ` · variante ${m.metadata.variante}` : ""}]`}`);
  return salida;
}
const cotizacion = async () => (await sql`select m.metadata from messages m join conversations c on c.id = m.conversation_id
  where c.phone = ${TEL} and m.metadata->>'piece' = 'quote' order by m.id desc limit 1`)[0];

await fetch(`${SIM}/api/reiniciar`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
const medida = process.env.V3_CON_STOCK ?? "225/70R16";
for (const texto of [`hola necesito ${medida}`, "es para un vitara. quiero las 4 mas baratas, hagame la cotizacion", "si, cotiza las 4 mas baratas por favor", "si"]) {
  await enviar(texto);
  if (await cotizacion()) break;
}
const q = await cotizacion();
await sql.end();
if (!q) { console.log("❌ no salió ninguna cotización"); process.exit(1); }
console.log(q.metadata?.variante === esperada
  ? `✅ cotización con metadata.variante = ${q.metadata.variante} (teléfono …${TEL.at(-1)} → ${esperada})`
  : `❌ metadata.variante = ${q.metadata?.variante} y se esperaba ${esperada}`);
process.exit(q.metadata?.variante === esperada ? 0 : 1);
