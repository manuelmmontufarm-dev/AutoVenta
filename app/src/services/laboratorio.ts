/**
 * LABORATORIO · lo que lee la tarea programada en la nube (24-dic-2026).
 *
 * La tarea corre fuera de la Mac de Manuel y no puede tener la clave de la base:
 * con ella escribiría en producción y vería a todos los clientes con nombre y
 * teléfono. Acá sale solo lo que necesita: conteos, y chats sin datos
 * personales. Lo único que cambia algo es `frenarPrueba`, que vuelve a contar
 * y se niega si no hay daño: ni quien llama ni un prompt equivocado pueden
 * apagar una prueba sana.
 */
import { sql } from "../db/client.js";
import { config } from "../config.js";
import { negocio } from "../negocio/index.js";
import { ponerFrenoDelAB } from "../agent/canary.js";
import { ponerFrenoDelCierreCorto } from "../domain/varianteAB.js";
import {
  chatsPorBrazo, comparar, graficoP, hayQueFrenar, sinDatosPersonales, veredicto, type Conteo,
} from "../domain/laboratorio.js";
import { PRUEBAS, pruebaCorriendo, type Prueba } from "../laboratorio/pruebas.js";
import { costoEnUsd } from "./billing.js";
import { paraElLaboratorio } from "./neumo.js";
import { cruceVigente, ultimaSyncFacturas } from "./ventasConfirmadas.js";

const TZ = "America/Guayaquil";
/** Clientes atendidos por Claude desde el 25-nov: antes el bot era otro y no se compara. */
const BASE_DEL_GRAFICO = "2026-11-25";
/** Una cotización llega hasta 48 h después: los dos últimos días y hoy no se juzgan. */
const DIAS_INMADUROS = 2;
/** Un día con menos chats está cerrado o con WhatsApp caído (11 al 21-dic): no es un punto. */
const CHATS_MINIMOS_DEL_DIA = 10;
const LLAVE_FRENO = "laboratorio_freno";
export const TOPE_DE_CHATS = 60;

/** Cada freno, con lo que apaga. El que no es de la prueba que corre queda suelto. */
const FRENOS = { ab_vendedor: ponerFrenoDelAB, cierre_corto: ponerFrenoDelCierreCorto };
function aplicarFreno(prueba: Prueba | null, frenada: boolean): void {
  for (const [cual, poner] of Object.entries(FRENOS)) poner(frenada && prueba?.freno === cual);
}

const redondear = (n: number, d = 4) => Math.round(n * 10 ** d) / 10 ** d;

/** `n` y `exitos` son los del número que decide (`prueba.mide`); `chats` son todos los que escribieron. */
export interface Brazo extends Conteo { chats: number; cotizaron: number; visitas: number; usd: number; turnosVendedor: number; turnosDeRespaldo: number; errores: number; ventas: number }

/** Los dos brazos de una prueba, con la misma definición desde el 29-nov: chats donde el cliente escribió. */
export async function brazosDe(prueba: Prueba): Promise<{ nuevo: Brazo; control: Brazo }> {
  const enNuevo = sql`right(regexp_replace(c.phone, '\\D', '', 'g'), 1) in ${sql(prueba.digitosNuevo)}`;
  const cotizo = sql`exists (select 1 from quotes q where q.conversation_id = c.id and q.created_at >= ${prueba.desde})`;
  const chats = await sql<{ nuevo: boolean; n: number; cotizaron: number; visitas: number; cotizados_con_visita: number }[]>`
    select ${enNuevo} as nuevo, count(*)::int as n,
      count(*) filter (where ${cotizo})::int as cotizaron,
      count(*) filter (where ${cotizo} and c.visit_date >= ${prueba.desde})::int as cotizados_con_visita,
      count(*) filter (where c.visit_date is not null and c.updated_at >= ${prueba.desde})::int as visitas
    from conversations c
    where exists (select 1 from messages m where m.conversation_id = c.id and m.direction = 'inbound' and m.created_at >= ${prueba.desde})
    group by 1`;
  const corridas = await sql<{ nuevo: boolean; model: string; call_type: string; n: number; errores: number; entrada: number; cache: number; escrito: number; escrito1h: number; salida: number }[]>`
    select ${enNuevo} as nuevo, r.model, r.call_type, count(*)::int as n, count(*) filter (where r.error is not null)::int as errores,
      coalesce(sum(r.input_tokens), 0)::float8 as entrada, coalesce(sum(r.cached_input_tokens), 0)::float8 as cache,
      coalesce(sum(r.cache_write_tokens), 0)::float8 as escrito, coalesce(sum(r.cache_write_1h_tokens), 0)::float8 as escrito1h,
      coalesce(sum(r.output_tokens), 0)::float8 as salida
    from ai_runs r join conversations c on c.id = r.conversation_id
    where r.created_at >= ${prueba.desde}
      and exists (select 1 from messages m where m.conversation_id = c.id and m.direction = 'inbound' and m.created_at >= ${prueba.desde})
    group by 1, 2, 3`;
  const { ventas } = await cruceVigente();
  const dia = new Date(prueba.desde).toLocaleDateString("en-CA", { timeZone: TZ });
  const esNuevo = (telefono: string) => prueba.digitosNuevo.includes(telefono.replace(/\D/g, "").slice(-1));

  const armar = (nuevo: boolean): Brazo => {
    const c = chats.find((x) => x.nuevo === nuevo);
    const rs = corridas.filter((x) => x.nuevo === nuevo);
    const vendedor = rs.filter((r) => r.call_type === "chat");
    const suma = (xs: typeof rs, f: (r: (typeof rs)[number]) => number) => xs.reduce((a, r) => a + f(r), 0);
    const decide = prueba.mide === "cotiza"
      ? { n: c?.n ?? 0, exitos: c?.cotizaron ?? 0 }
      : { n: c?.cotizaron ?? 0, exitos: c?.cotizados_con_visita ?? 0 };
    return {
      ...decide, chats: c?.n ?? 0, cotizaron: c?.cotizaron ?? 0, visitas: c?.visitas ?? 0,
      usd: redondear(suma(rs, (r) => costoEnUsd(r.model, { input: r.entrada, cached: r.cache, cacheWrite: r.escrito, cacheWrite1h: r.escrito1h, output: r.salida })), 2),
      turnosVendedor: suma(vendedor, (r) => r.n),
      turnosDeRespaldo: suma(vendedor.filter((r) => r.model === config.openai.model), (r) => r.n),
      errores: suma(rs, (r) => r.errores),
      ventas: ventas.filter((v) => v.dia >= dia && esNuevo(v.telefono) === nuevo).length,
    };
  };
  return { nuevo: armar(true), control: armar(false) };
}

async function frenoGuardado(): Promise<{ prueba: string; cuando: string } | null> {
  const [f] = await sql<{ value: { prueba: string; cuando: string } }[]>`select value from settings where key = ${LLAVE_FRENO}`;
  return f?.value ?? null;
}

/** Al arrancar: un deploy no puede volver a prender una prueba que se frenó por daño. */
export async function recuperarFrenoDelLaboratorio(): Promise<void> {
  try {
    const freno = await frenoGuardado();
    const prueba = pruebaCorriendo(negocio.id);
    const activa = Boolean(freno && freno.prueba === prueba?.id);
    aplicarFreno(prueba, activa);
    if (activa) console.log(`🛑 Laboratorio: la prueba ${freno!.prueba} sigue frenada desde ${freno!.cuando}`);
  } catch (error) {
    console.error("⚠️  Laboratorio: no se pudo leer el freno:", error instanceof Error ? error.message : error);
  }
}

/** Apaga la prueba SOLO si los datos de ahora mismo muestran daño (z ≤ −3). */
export async function frenarPrueba(): Promise<{ frenada: boolean; motivo: string }> {
  const prueba = pruebaCorriendo(negocio.id);
  if (!prueba) return { frenada: false, motivo: "No hay ninguna prueba corriendo" };
  if (!prueba.freno) return { frenada: false, motivo: "Esta prueba no tiene freno automático" };
  if ((await frenoGuardado())?.prueba === prueba.id) {
    aplicarFreno(prueba, true);
    return { frenada: true, motivo: "Ya estaba frenada" };
  }
  const { nuevo, control } = await brazosDe(prueba);
  const { z } = comparar(nuevo, control);
  if (!hayQueFrenar(nuevo, control)) return { frenada: false, motivo: `Sin daño que lo justifique (z = ${redondear(z, 2)}; corta en −3)` };
  const valor = { prueba: prueba.id, cuando: new Date().toISOString(), z: redondear(z, 2) };
  await sql.begin(async (tx) => {
    await tx`insert into settings (key, value) values (${LLAVE_FRENO}, ${tx.json(valor)})
      on conflict (key) do update set value = excluded.value, updated_at = now()`;
    await tx`insert into audit_events (actor, action, entity_type, entity_id, after_value)
      values ('laboratorio', 'prueba_frenada', 'laboratorio', ${prueba.id}, ${tx.json(valor)})`;
  });
  aplicarFreno(prueba, true);
  console.error(`🛑 Laboratorio: prueba ${prueba.id} FRENADA (z = ${valor.z}). Todos vuelven al control.`);
  return { frenada: true, motivo: `Lo nuevo rendía menos que el control (z = ${valor.z})` };
}

export async function resumenDelLaboratorio(ahora = new Date()) {
  const prueba = pruebaCorriendo(negocio.id);
  const freno = await frenoGuardado();
  const dias = await sql<{ dia: string; n: number; exitos: number }[]>`
    select (c.created_at at time zone ${TZ})::date::text as dia, count(*)::int as n,
      count(*) filter (where exists (select 1 from quotes q where q.conversation_id = c.id))::int as exitos
    from conversations c
    where (c.created_at at time zone ${TZ})::date >= ${BASE_DEL_GRAFICO}::date
      and (c.created_at at time zone ${TZ})::date < (${ahora}::timestamptz at time zone ${TZ})::date - ${DIAS_INMADUROS}::int
    group by 1 having count(*) >= ${CHATS_MINIMOS_DEL_DIA} order by 1`;
  const [guardian] = await sql<{ revisados: number; corregidos: number }[]>`
    select count(*)::int as revisados, count(*) filter (where verdict = 'corregir')::int as corregidos
    from guardian_reviews where created_at >= ${ahora}::timestamptz - interval '7 days' and verdict in ('aprobar', 'corregir')`;
  const hallazgos = await sql<{ categoria: string; veces: number }[]>`
    select coalesce(h->>'categoria', h->>'category', h->>'tipo', 'sin categoría') as categoria, count(*)::int as veces
    from guardian_reviews g cross join lateral jsonb_array_elements(case when jsonb_typeof(g.findings) = 'array' then g.findings else '[]'::jsonb end) h
    where g.created_at >= ${ahora}::timestamptz - interval '7 days' group by 1 order by 2 desc limit 15`;

  let actual = null;
  if (prueba) {
    const { nuevo, control } = await brazosDe(prueba);
    const c = comparar(nuevo, control);
    const diasCorridos = Math.max(1, (ahora.getTime() - Date.parse(prueba.desde)) / 86_400_000);
    actual = {
      ...prueba, nuevo, control,
      diferencia: redondear(c.diferencia), intervalo95: [redondear(c.desde), redondear(c.hasta)], z: redondear(c.z, 2),
      veredicto: veredicto(prueba, nuevo, control),
      frenar: hayQueFrenar(nuevo, control), frenada: freno?.prueba === prueba.id, vencida: ahora.toISOString().slice(0, 10) > prueba.hasta,
      chatsPorDiaPorBrazo: redondear(Math.min(nuevo.n, control.n) / diasCorridos, 1),
    };
  }
  const base = dias.reduce((a, d) => ({ n: a.n + d.n, exitos: a.exitos + d.exitos }), { n: 0, exitos: 0 });
  const p = base.n ? base.exitos / base.n : 0.3;
  return {
    negocio: negocio.id, generado: ahora.toISOString(), facturasAl: ultimaSyncFacturas()?.toISOString() ?? null,
    prueba: actual, neumo: await paraElLaboratorio(), cerradas: PRUEBAS.filter((x) => x.negocio === negocio.id && x.estado === "cerrada"),
    cotiza: graficoP(dias), guardian7d: { ...guardian, hallazgos },
    /** Para planear la próxima prueba con la tasa de hoy. */
    chatsPorBrazoParaNotar: { "+5 puntos": chatsPorBrazo(p, 0.05), "+10 puntos": chatsPorBrazo(p, 0.1) },
  };
}

/** Una muestra al azar pero repetible de chats de la ventana, sin datos personales. */
export async function chatsDelLaboratorio(o: { dias: number; limite: number; cotizo?: boolean }) {
  const filas = await sql<{ id: number; phone: string; name: string | null; stage: string; tire_size: string | null; visita: boolean; cotizo: boolean }[]>`
    select * from (
      select c.id::int as id, c.phone, c.name, c.stage, c.tire_size, (c.visit_date is not null) as visita,
        exists (select 1 from quotes q where q.conversation_id = c.id) as cotizo
      from conversations c
      where (select count(*) from messages m where m.conversation_id = c.id and m.direction = 'inbound'
             and m.created_at >= now() - make_interval(days => ${o.dias})) >= 2) x
    ${o.cotizo === undefined ? sql`` : sql`where x.cotizo = ${o.cotizo}`}
    order by md5(x.id::text || to_char(now(), 'IYYYIW')) limit ${Math.min(o.limite, TOPE_DE_CHATS)}`;
  if (!filas.length) return [];
  const mensajes = await sql<{ conversation_id: number; direction: string; author_kind: string | null; type: string; content: string; created_at: Date }[]>`
    select conversation_id::int as conversation_id, direction, author_kind, type, content, created_at from (
      select m.*, row_number() over (partition by m.conversation_id order by m.created_at desc, m.id desc) as rn
      from messages m where m.conversation_id in ${sql(filas.map((f) => f.id))} and m.type <> 'note' and m.role <> 'system') u
    where rn <= 50 order by conversation_id, created_at, id`;
  const prueba = pruebaCorriendo(negocio.id);
  return filas.map(({ phone, name, ...f }) => ({
    ...f,
    brazo: prueba ? (prueba.digitosNuevo.includes(phone.replace(/\D/g, "").slice(-1)) ? "nuevo" : "control") : null,
    mensajes: mensajes.filter((m) => m.conversation_id === f.id).map((m) => ({
      de: m.direction === "inbound" ? "cliente" : m.author_kind === "bot" ? "bot" : "asesor",
      tipo: m.type, cuando: m.created_at.toISOString(),
      texto: m.type === "location" || m.type === "contacts" ? `[${m.type}]` : sinDatosPersonales(m.content, name).slice(0, 800),
    })),
  }));
}
