/**
 * CHECKLIST V3 · SPRINT 5 «SALUDO Y MEDIDAS», EN EL SIMULADOR (24-dic-2026).
 *
 * Con el simulador de Depot corriendo:
 *
 *   npm run sim -- --db autoventa_sim_v3_saludo --puerto 4450 --puerto-bot 4451
 *   SIM_PUERTO=4450 SIM_DB=autoventa_sim_v3_saludo node scripts/sim/escenarios-checklist-v3-saludo.mjs
 *   … escenarios-checklist-v3-saludo.mjs hola vuelve     # algunos
 *   … --reps 1                                            # una pasada (por defecto 3)
 *
 * Los casos (cada uno, 3 veces, desde una conversación vacía):
 *   hola      «hola» → UN mensaje: saludo con la hora + «Le saluda …» + el pedido de medida.
 *   medida    «hola necesito 225/70R16» → saludo + «en 225/70R16 tengo estas opciones:»,
 *             la lámina y UNA pregunta. Sin modelo.
 *   amedias   «225 70» → «Me falta un numerito… ¿Es A o B?».
 *   sinstock  una medida que no hay y sin vecina → «En este momento no tengo X. ¿Qué carro tiene?».
 *   vecina    una medida que no hay, con una equivalente en stock → la nombra y dice qué cambia (R-25).
 *   vuelve    saluda, pasan 3 días y vuelve a saludar → «qué gusto saludarle de nuevo», sin presentarse.
 *   bot       «¿eres un bot?» → dice la verdad y ofrece un asesor; el chat no se pausa.
 *   llamada   entra el evento `calls` de Meta (webhook firmado, como lo manda la Calling API) →
 *             UNA respuesta por chat; una segunda llamada a los minutos no repite; a los 31 min, sí.
 *             Prueba el camino webhook → manejador → envío; NO prueba que Meta mande el evento.
 *
 * Los relojes se mueven en la base local del simulador, nunca en producción.
 * Las medidas salen de la foto del catálogo (`datos/catalogo.json`): si el stock
 * de la foto cambia, se pasan por variable (V3_CON_STOCK, V3_SIN_STOCK, V3_CON_VECINA).
 */
import postgres from "postgres";
import { deliverWebhook } from "../loadtest/lib/meta.mjs";

const SIM = `http://127.0.0.1:${process.env.SIM_PUERTO ?? 4450}`;
const BOT = `http://127.0.0.1:${process.env.SIM_PUERTO_BOT ?? 4451}`;
const TEL = process.env.SIM_TELEFONO ?? "593900000101";
const sql = postgres(`postgresql://manue@localhost/${process.env.SIM_DB ?? "autoventa_sim_v3_saludo"}`, { prepare: false, max: 2, onnotice: () => {} });
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
const args = process.argv.slice(2);
const iReps = args.indexOf("--reps");
const REPS = iReps >= 0 ? Number(args[iReps + 1]) : 3;
const pedidos = args.filter((a, i) => !a.startsWith("--") && i !== iReps + 1 || (iReps < 0 && !a.startsWith("--")));

const CON_STOCK = process.env.V3_CON_STOCK ?? "225/70R16";
const SIN_STOCK = process.env.V3_SIN_STOCK ?? "275/80R22";
const CON_VECINA = process.env.V3_CON_VECINA ?? "205/65R16";

async function api(ruta, cuerpo) {
  const r = await fetch(`${SIM}${ruta}`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-admin-key": "sim" }, body: JSON.stringify(cuerpo),
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${ruta} → ${r.status} ${JSON.stringify(json)}`);
  return json;
}

/** Manda un mensaje del cliente y espera a que el turno termine. Devuelve lo que salió y cuántas veces se llamó a un modelo. */
async function enviar(texto) {
  const [{ desde }] = await sql`select now() as desde`;
  await api("/api/enviar", { texto });
  let ultimoCambio = Date.now();
  let visto = -1;
  for (let i = 0; i < 150; i++) {
    await esperar(1000);
    const [f] = await sql`
      select count(*)::int as n from messages m join conversations c on c.id = m.conversation_id
      where c.phone = ${TEL} and m.direction = 'outbound' and m.created_at >= ${desde}`;
    if (f.n !== visto) { visto = f.n; ultimoCambio = Date.now(); }
    if (f.n > 0 && Date.now() - ultimoCambio > 9000) break;
  }
  const salida = await sql`
    select m.type, m.content, m.metadata from messages m join conversations c on c.id = m.conversation_id
    where c.phone = ${TEL} and m.direction = 'outbound' and m.created_at >= ${desde} order by m.id`;
  const modelos = await sql`
    select r.route, r.model from ai_runs r join conversations c on c.id = r.conversation_id
    where c.phone = ${TEL} and r.created_at >= ${desde} order by r.id`.catch(() => []);
  return { texto, salida, modelos };
}

/** Una llamada de voz entrante, como la avisa Meta (campo `calls`, evento `connect`). */
async function llamar() {
  const [{ desde }] = await sql`select now() as desde`;
  const id = `wacid.SIM${Date.now()}`;
  const r = await deliverWebhook({
    baseUrl: BOT, appSecret: "sim_app_secret",
    payload: { object: "whatsapp_business_account", entry: [{ id: "SIMWABA", changes: [{ field: "calls", value: {
      messaging_product: "whatsapp",
      metadata: { display_phone_number: "593000000000", phone_number_id: "SIMPHONEID" },
      contacts: [{ profile: { name: "Cliente" }, wa_id: TEL }],
      calls: [{ id, from: TEL, to: "593000000000", event: "connect", timestamp: String(Math.floor(Date.now() / 1000)),
        direction: "USER_INITIATED", session: { sdp_type: "offer", sdp: "v=0" } }],
    } }] }] },
  });
  if (r.status !== 200) throw new Error(`el webhook de la llamada devolvió ${r.status} ${r.error ?? ""}`);
  await esperar(6000);
  const salida = await sql`
    select m.type, m.content, m.metadata from messages m join conversations c on c.id = m.conversation_id
    where c.phone = ${TEL} and m.direction = 'outbound' and m.created_at >= ${desde} order by m.id`;
  return { texto: "📞 (llamada entrante)", salida, modelos: [] };
}

/** Todo lo de la conversación se corre `dias` hacia atrás. */
async function pasanDias(dias) {
  const iv = `${dias} days`;
  const [c] = await sql`select id from conversations where phone = ${TEL}`;
  await sql`update messages set created_at = created_at - ${iv}::interval where conversation_id = ${c.id}`;
  await sql`update ai_runs set created_at = created_at - ${iv}::interval where conversation_id = ${c.id}`.catch(() => {});
  await sql`update conversations set
      last_customer_message_at = last_customer_message_at - ${iv}::interval,
      last_assistant_message_at = last_assistant_message_at - ${iv}::interval
    where id = ${c.id}`;
}

const textos = (t) => t.salida.filter((m) => m.type === "text").map((m) => m.content ?? "");
const laminas = (t) => t.salida.filter((m) => m.type !== "text");
const preguntas = (s) => (s.match(/\?/g) ?? []).length;
const SALUDO = /^(?:Hola(?:, \p{L}+)?, (?:muy )?(?:buenos días|buenas tardes|buenas noches)|(?:Buenos días|Buenas tardes|Buenas noches)(?:, \p{L}+)?) 👋 Le saluda Martín, de Depot Tire\./u;
const sinModeloVendedor = (t) => {
  const v = t.modelos.filter((m) => !/guardian|guardián|post_turn|etapa/i.test(m.route ?? ""));
  return v.length ? `llamó a un modelo: ${v.map((m) => `${m.route}(${m.model})`).join(", ")}` : null;
};

const CASOS = {
  hola: {
    titulo: "«hola»",
    mensajes: ["hola"],
    checks: [
      ["sale UN solo mensaje", ([t]) => (t.salida.length === 1 ? null : `salieron ${t.salida.length}`)],
      ["saluda con la hora y «Le saluda Martín, de Depot Tire»", ([t]) => (SALUDO.test(textos(t)[0] ?? "") ? null : "no es el saludo")],
      ["pide la medida y da las dos salidas (foto o carro)", ([t]) => (/¿Qué medida de llanta busca\? Si no la sabe, mándeme una foto del costado de la llanta o dígame qué carro tiene/.test(textos(t)[0] ?? "") ? null : "no pide la medida como el modelo")],
      ["es una línea, sin el párrafo viejo", ([t]) => (!/\n/.test(textos(t)[0] ?? "") && !/Le cotizo al instante|Ej: 225/.test(textos(t)[0] ?? "") ? null : "trae saltos o el párrafo viejo")],
      ["sin modelo", ([t]) => sinModeloVendedor(t)],
    ],
  },
  medida: {
    titulo: `«hola necesito ${CON_STOCK}»`,
    mensajes: [`hola necesito ${CON_STOCK}`],
    checks: [
      ["primero el saludo con «En <medida> tengo estas opciones:»", ([t]) => {
        const p = textos(t)[0] ?? "";
        return SALUDO.test(p) && p.includes(`En ${CON_STOCK} tengo estas opciones:`) ? null : `primer texto: ${p}`;
      }],
      ["después la lámina", ([t]) => (laminas(t).length >= 1 && t.salida.findIndex((m) => m.type !== "text") > 0 ? null : "sin lámina detrás del saludo")],
      ["cierra con UNA pregunta: «¿Para qué carro es?»", ([t]) => {
        const u = textos(t).at(-1) ?? "";
        return u === "¿Para qué carro es?" && preguntas(textos(t).join(" ")) === 1 ? null : `último: ${u} · preguntas: ${preguntas(textos(t).join(" "))}`;
      }],
      ["no vuelve a pedir la medida", ([t]) => (/Qué medida/i.test(textos(t).join(" ")) ? "pidió la medida que ya dio" : null)],
      ["sin modelo", ([t]) => sinModeloVendedor(t)],
    ],
  },
  amedias: {
    titulo: "«225 70»",
    mensajes: ["225 70"],
    checks: [
      ["dice que falta un número y pregunta cuál de las que hay", ([t]) => {
        const u = textos(t).join(" ");
        return /Me falta un numerito de la medida\. ¿Es 225\/70R\d{2} o 225\/70R\d{2}\? Si prefiere, mándeme una foto del costado de la llanta\./.test(u) ? null : `dijo: ${u}`;
      }],
      ["no manda lámina y hace UNA pregunta", ([t]) => (laminas(t).length || preguntas(textos(t).join(" ")) !== 1 ? "mandó una lámina o más de una pregunta" : null)],
      ["sin modelo", ([t]) => sinModeloVendedor(t)],
    ],
  },
  sinstock: {
    titulo: `medida sin stock y sin vecina («${SIN_STOCK}»)`,
    mensajes: [SIN_STOCK],
    checks: [
      ["dice que no la tiene y pregunta el carro", ([t]) => {
        const u = textos(t).join(" ");
        return u.includes(`En este momento no tengo ${SIN_STOCK}. ¿Qué carro tiene? Le reviso si hay otra medida que le quede bien.`) ? null : `dijo: ${u}`;
      }],
      ["una sola pregunta y sin lámina", ([t]) => (preguntas(textos(t).join(" ")) === 1 && !laminas(t).length ? null : "más de una pregunta o lámina")],
      ["sin modelo", ([t]) => sinModeloVendedor(t)],
    ],
  },
  vecina: {
    titulo: `medida sin stock con una equivalente («${CON_VECINA}»)`,
    mensajes: [CON_VECINA],
    checks: [
      ["dice que no la tiene, nombra la de al lado y qué cambia", ([t]) => {
        const p = textos(t)[0] ?? "";
        return p.includes(`no tengo ${CON_VECINA}`) && /\d{3}\/\d{2}R\d{2}/.test(p.replace(CON_VECINA, "")) && /va en el mismo aro/.test(p) ? null : `dijo: ${p}`;
      }],
      ["manda la lámina de la equivalente", ([t]) => (laminas(t).length >= 1 ? null : "sin lámina")],
      ["cierra preguntando el carro, para confirmar", ([t]) => (/carro/i.test(textos(t).at(-1) ?? "") && preguntas(textos(t).at(-1) ?? "") === 1 ? null : `último: ${textos(t).at(-1)}`)],
      ["sin modelo", ([t]) => sinModeloVendedor(t)],
    ],
  },
  vuelve: {
    titulo: "cliente que vuelve (saluda, pasan 3 días, saluda de nuevo)",
    mensajes: ["hola", { pasanDias: 3 }, "hola buenas"],
    checks: [
      ["la primera vez se presenta", ([t]) => (SALUDO.test(textos(t)[0] ?? "") ? null : "no se presentó")],
      ["al volver: «qué gusto saludarle de nuevo» y la pregunta", ([, t]) => {
        const u = textos(t).join(" ");
        return u === "Hola, qué gusto saludarle de nuevo. ¿Sigue buscando llantas o necesita otra medida?" ? null : `dijo: ${JSON.stringify(textos(t))}`;
      }],
      ["al volver NO se presenta otra vez", ([, t]) => (/saluda Martín|Soy Martín/.test(textos(t).join(" ")) ? "se volvió a presentar" : null)],
      ["sin modelo", ([, t]) => sinModeloVendedor(t)],
    ],
  },
  bot: {
    titulo: "«¿eres un bot?»",
    mensajes: ["hola", "¿eres un bot?"],
    checks: [
      ["dice la verdad y ofrece un asesor", ([, t]) => {
        const u = textos(t).join(" ");
        return /Sí, soy el asistente virtual de Depot Tire/.test(u) && /quiero un asesor/.test(u) ? null : `dijo: ${u}`;
      }],
      ["el chat sigue con el bot (no se pausa)", async () => {
        const [c] = await sql`select assigned_to, bot_paused_reason from conversations where phone = ${TEL}`;
        return c.assigned_to === "human" || c.bot_paused_reason ? `quedó ${c.assigned_to}/${c.bot_paused_reason}` : null;
      }],
    ],
  },
  llamada: {
    titulo: "llamada entrante (evento `calls` de Meta, entregado al webhook del bot)",
    mensajes: ["hola", { llamar: true }, { llamar: true }, { pasanMinutos: 31 }, { llamar: true }],
    checks: [
      ["la 1.ª llamada recibe UNA respuesta por chat: le atiende por aquí", ([, t]) => (t.salida.length === 1 && /Le atiendo por aquí, por chat/.test(textos(t)[0] ?? "") && t.salida[0].metadata?.piece === "respuesta_a_llamada" ? null : `salió: ${JSON.stringify(textos(t))}`)],
      ["una 2.ª llamada enseguida NO repite la respuesta", ([, , t]) => (t.salida.length === 0 ? null : `salió: ${JSON.stringify(textos(t))}`)],
      ["pasados 31 min, otra llamada sí se contesta", ([, , , t]) => (t.salida.length === 1 ? null : `salieron ${t.salida.length}`)],
    ],
  },
};

const elegidos = pedidos.filter((p) => CASOS[p]);
const ids = elegidos.length ? elegidos : Object.keys(CASOS);
let fallas = 0;
console.log(`# Checklist v3 · saludo y medidas — ${ids.length} casos × ${REPS} · cliente ${TEL} · ${new Date().toISOString()}\n`);
for (const id of ids) {
  const caso = CASOS[id];
  console.log(`## ${id} · ${caso.titulo}`);
  for (let rep = 1; rep <= REPS; rep++) {
    await api("/api/reiniciar", {});
    const turnos = [];
    for (const paso of caso.mensajes) {
      if (paso?.pasanDias) { await pasanDias(paso.pasanDias); console.log(`   ⏩ pasan ${paso.pasanDias} días`); continue; }
      if (paso?.pasanMinutos) { await pasanDias(paso.pasanMinutos / 1440); console.log(`   ⏩ pasan ${paso.pasanMinutos} minutos`); continue; }
      const t = paso?.llamar ? await llamar() : await enviar(paso);
      turnos.push(t);
      console.log(`   👤 ${paso?.llamar ? t.texto : paso}`);
      if (!t.salida.length) console.log("   🤖 (nada)");
      for (const m of t.salida) console.log(`   🤖 ${m.type === "text" ? m.content.replace(/\n/g, "\n      ") : `[${m.type}${m.metadata?.piece ? ` · ${m.metadata.piece}` : ""}]`}`);
      console.log(`      (modelos: ${paso?.llamar ? "—" : t.modelos.length ? t.modelos.map((m) => `${m.route}=${m.model}`).join(", ") : "ninguno"})`);
    }
    const malas = [];
    for (const [nombre, check] of caso.checks) {
      const r = await check(turnos);
      if (r) malas.push(`${nombre} → ${r}`);
    }
    fallas += malas.length ? 1 : 0;
    console.log(malas.length ? `   ❌ pasada ${rep}: ${malas.join(" | ")}` : `   ✅ pasada ${rep}: ${caso.checks.length}/${caso.checks.length}`);
  }
  console.log("");
}
console.log(fallas ? `RESULTADO: ${fallas} pasada(s) con fallas` : `RESULTADO: ${ids.length * REPS}/${ids.length * REPS} pasadas en verde`);
await sql.end();
process.exit(fallas ? 1 : 0);
