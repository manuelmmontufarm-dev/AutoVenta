import { sql } from "../db/client.js";
import { isWithinBusinessHours } from "../domain/followUps.js";
import { sendApprovedTemplate } from "../wa/client.js";
import { pausaPorMeta } from "./avisosDeCuentaMeta.js";
import { relojDeGuayaquil } from "./avisoDeLaManana.js";
import { isBotActive } from "./botPower.js";
import { appendMessage } from "./conversations.js";
import { getFollowUpPolicy, porQueNoQuiereSeguimiento } from "./followUps.js";
import { emitLiveEvent } from "./liveEvents.js";
import { nombreParaSaludo, textoRenderizado } from "./recordatoriosDeVisita.js";
import { authorizeConversationOutbound } from "./whatsappPolicy.js";

/**
 * REACTIVACIÓN AUTOMÁTICA (checklist v3, R-27, 24-dic-2026).
 *
 * El bot le manda solo UNA plantilla (`reactivacion_cliente_v1`) a quien cotizó
 * y no compró. El último dígito del teléfono decide qué le toca, para poder
 * medir después si escribir sirve y qué espera trae más clientes de vuelta:
 *
 *   0-1 → grupo de control: NO se le escribe, solo se anota para comparar
 *   2-5 → a los 7 días · 6-9 → a los 14
 *
 * DE DÓNDE SALEN LOS DÍAS Y A QUIÉN (medido en Depot, ago–dic 2026, 69 ventas
 * comprobadas): el 58 % compra en la primera semana y el 75 % en dos; del día
 * 8 al 14 hay unas siete veces más ventas por día que después. Y de quienes
 * compraron tras una semana de silencio, 15 de 19 estaban en la etapa
 * «seguimiento de venta»; quien había dado día de visita compró 19 veces más
 * (4,2 % contra 0,2 %) y quien había elegido local, 6 veces más. Por eso solo
 * se le escribe a quien está en esa etapa, dio día o eligió local
 * (`leConviene`). Es una muestra chica: la medición por grupo dirá si aguanta.
 *
 * NACE APAGADO (`settings.reactivacion_automatica.activo = false`) y con tope
 * bajo: Meta bloqueó el número de Depot en diciembre por mensajes que parecían
 * spam, así que cada envío de acá pasa por todos estos portones, en orden:
 *
 *   1. el interruptor del panel prendido y el bot prendido;
 *   2. sin pausa por aviso de Meta (`settings.pausa_por_meta`);
 *   3. la plantilla aprobada (en la tabla y, si ya se consultó, en Meta);
 *   4. facturas al día: sin ellas no se sabe quién ya compró, y no se escribe;
 *   5. dentro del horario de seguimientos;
 *   6. menos envíos hoy que el tope diario, y menos de tres fallos hoy;
 *   7. por cliente: que le convenga (`leConviene`), sin baja ni molestia, sin compra, sin reactivación previa
 *      (ni esta ni la plantilla «retomar la venta» del asesor), sin mensajes
 *      en los últimos tres días, y que no haya dicho que ya no quiere nada.
 *
 * La fila en `reactivaciones_automaticas` se inserta ANTES de mandar: su clave
 * única (una por cliente, para siempre) es el candado contra el doble envío.
 *
 * Solo le toca a quien está DENTRO de su plazo (los días de su grupo y hasta
 * `MARGEN_DIAS` después). A quien cotizó hace más tiempo no se le escribe solo:
 * ensuciaría la medición y es justo el contacto frío que Meta castiga. Esos
 * quedan para la pestaña Reactivación, donde decide un asesor.
 */

export const PLANTILLA_DE_REACTIVACION = "reactivacion_cliente_v1";
const CLAVE = "reactivacion_automatica";

export const TOPE_POR_DEFECTO = 10;
/** Por más que alguien escriba otro número en la base, de acá no pasa. */
export const TOPE_MAXIMO = 30;
/** Hasta cuántos días después de su plazo todavía se le escribe. */
export const MARGEN_DIAS = 7;
/** La compra cuenta como éxito si la factura llega en estos días desde el envío. */
export const DIAS_PARA_MEDIR = 30;
/** Con un mensaje (de quien sea) en estos días, la conversación no está fría. */
export const DIAS_DE_SILENCIO = 3;
/** Cuántos salen por vuelta: el tope del día se reparte, no sale de golpe. */
export const POR_VUELTA = 2;
/** Cada cuánto mira el worker (su bucle pasa cada 5 s). */
const CADA_MS = 10 * 60_000;
/** Con estos fallos en el día se deja de intentar hasta mañana. */
const FALLOS_PARA_PARAR = 3;
const FACTURAS_VIEJAS_MS = 36 * 3_600_000;
const DIA_MS = 86_400_000;

export type GrupoDeReactivacion = "control" | "dias_7" | "dias_14";

/**
 * `envia: false` es el grupo de control: pasa por los mismos portones el mismo
 * día que le habría tocado, pero en vez de la plantilla se guarda una fila
 * `control`. Sin él no hay con qué comparar: el que vuelve solo se contaría
 * como recuperado.
 */
export const GRUPOS: ReadonlyArray<{ grupo: GrupoDeReactivacion; dias: number; digitos: readonly number[]; etiqueta: string; envia: boolean }> = [
  { grupo: "control", dias: 7, digitos: [0, 1], etiqueta: "0-1", envia: false },
  { grupo: "dias_7", dias: 7, digitos: [2, 3, 4, 5], etiqueta: "2-5", envia: true },
  { grupo: "dias_14", dias: 14, digitos: [6, 7, 8, 9], etiqueta: "6-9", envia: true },
];
const DIAS_MINIMOS = Math.min(...GRUPOS.map((g) => g.dias));
const DIAS_MAXIMOS = Math.max(...GRUPOS.map((g) => g.dias));

/** La etapa del tablero de la que salen casi todas las compras tardías. */
export const ETAPA_QUE_CONVIENE = "seguimiento_venta";

/**
 * ¿Vale la pena escribirle? Solo a quien dio una señal de que iba a comprar:
 * está en «seguimiento de venta», dijo qué día iba o eligió local. Al resto
 * (cotizó y nada más) casi nunca vuelve, y cada mensaje frío arriesga el número.
 */
export function leConviene(c: Pick<ClienteQueCotizo, "etapa" | "dioDia" | "eligioLocal">): boolean {
  return c.etapa === ETAPA_QUE_CONVIENE || c.dioDia || c.eligioLocal;
}

/** El grupo de un teléfono por su último dígito; null si no tiene dígitos. */
export function grupoDelTelefono(telefono: string | null | undefined): (typeof GRUPOS)[number] | null {
  const digitos = (telefono ?? "").replace(/\D/g, "");
  if (!digitos) return null;
  const ultimo = Number(digitos[digitos.length - 1]);
  return GRUPOS.find((g) => g.digitos.includes(ultimo)) ?? null;
}

export interface AjusteDeReactivacion { activo: boolean; topeDiario: number }

/** Lo guardado, saneado: cualquier cosa rara es «apagado, tope 10». */
export function ajusteSaneado(valor: unknown): AjusteDeReactivacion {
  const v = (valor && typeof valor === "object" ? valor : {}) as Record<string, unknown>;
  const tope = Math.round(Number(v.topeDiario));
  return {
    activo: v.activo === true,
    topeDiario: Number.isFinite(tope) && tope >= 1 ? Math.min(tope, TOPE_MAXIMO) : TOPE_POR_DEFECTO,
  };
}

export async function ajusteDeReactivacion(): Promise<AjusteDeReactivacion> {
  const [fila] = await sql<{ value: unknown }[]>`select value from settings where key = ${CLAVE}`;
  return ajusteSaneado(fila?.value);
}

export async function guardarAjusteDeReactivacion(cambio: Partial<AjusteDeReactivacion>): Promise<AjusteDeReactivacion> {
  const nuevo = ajusteSaneado({ ...(await ajusteDeReactivacion()), ...cambio });
  await sql`
    insert into settings (key, value) values (${CLAVE}, ${sql.json(nuevo as never)})
    on conflict (key) do update set value = excluded.value, updated_at = now()
  `;
  return nuevo;
}

/** Lo que se sabe de un cliente que cotizó, tal como sale de la base. */
export interface ClienteQueCotizo {
  id: number;
  phone: string;
  name: string | null;
  cycle: number;
  ultimaCotizacion: Date;
  medida: string | null;
  total: number | null;
  ultimoMensaje: Date | null;
  baja: boolean;
  molesto: boolean;
  /** Ganado en el pipeline, venta registrada a mano o «ya compré» por confirmar. */
  comproSegunElPanel: boolean;
  yaReactivado: boolean;
  /** Un asesor tiene el chat tomado ahora mismo (pausa del bot sin vencer). */
  asesorAtendiendo: boolean;
  /** Etapa del tablero hoy, y las dos señales de que pensaba comprar. */
  etapa: string;
  dioDia: boolean;
  eligioLocal: boolean;
}

export type MotivoDeOmision =
  | "telefono_invalido" | "baja" | "molesto" | "compro" | "ya_reactivado" | "asesor_atendiendo"
  | "sin_medida" | "no_conviene" | "aun_no_le_toca" | "fuera_de_plazo" | "mensaje_reciente" | "grupo_de_control"
  // Los dos que se miran al final, solo en los que ya pasaron todo lo demás:
  | "dijo_que_no" | "politica_de_whatsapp";

export interface Evaluacion {
  grupo: GrupoDeReactivacion | null;
  dias: number | null;
  diasDesdeCotizacion: number;
  /** null = le toca. */
  motivo: MotivoDeOmision | null;
}

/**
 * ¿Le toca a este cliente? Sin base ni red: todo lo que decide está en la fila.
 * `compraron` son los tickets con factura en el cruce posterior a la cotización.
 */
export function evaluarCliente(c: ClienteQueCotizo, ahora: Date, compraron: ReadonlySet<number>): Evaluacion {
  const g = grupoDelTelefono(c.phone);
  const diasDesdeCotizacion = Math.floor((ahora.getTime() - c.ultimaCotizacion.getTime()) / DIA_MS);
  const con = (motivo: MotivoDeOmision | null): Evaluacion => ({
    grupo: g?.grupo ?? null, dias: g?.dias ?? null, diasDesdeCotizacion, motivo,
  });
  if (!g) return con("telefono_invalido");
  if (c.baja) return con("baja");
  if (c.molesto) return con("molesto");
  if (c.comproSegunElPanel || compraron.has(c.id)) return con("compro");
  if (c.yaReactivado) return con("ya_reactivado");
  if (c.asesorAtendiendo) return con("asesor_atendiendo");
  if (!c.medida?.trim()) return con("sin_medida");
  if (!leConviene(c)) return con("no_conviene");
  if (diasDesdeCotizacion < g.dias) return con("aun_no_le_toca");
  if (diasDesdeCotizacion >= g.dias + MARGEN_DIAS) return con("fuera_de_plazo");
  if (c.ultimoMensaje && ahora.getTime() - c.ultimoMensaje.getTime() < DIAS_DE_SILENCIO * DIA_MS) return con("mensaje_reciente");
  return con(null);
}

/** Abiertos con cotización de hace entre el plazo más corto y el más largo (más el margen): de acá salen los candidatos. */
async function clientesQueCotizaron(ahora: Date): Promise<ClienteQueCotizo[]> {
  const desde = new Date(ahora.getTime() - (DIAS_MAXIMOS + MARGEN_DIAS) * DIA_MS);
  const hasta = new Date(ahora.getTime() - DIAS_MINIMOS * DIA_MS);
  const filas = await sql<{
    id: string; phone: string; name: string | null; cycle: number; ultima_cotizacion: Date;
    medida: string | null; total: string | null; ultimo_mensaje: Date | null;
    baja: boolean; molesto: boolean; compro: boolean; ya_reactivado: boolean; asesor_atendiendo: boolean;
    etapa: string; dio_dia: boolean; eligio_local: boolean;
  }[]>`
    select c.id, c.phone, c.name, c.current_cycle as cycle, q.created_at as ultima_cotizacion,
      coalesce(nullif(q.items->0->>'sizeLabel', ''), c.tire_size) as medida, q.total,
      greatest(c.last_customer_message_at, c.last_assistant_message_at) as ultimo_mensaje,
      c.stage as etapa, (c.visit_date is not null) as dio_dia, (nullif(c.nearest_store, '') is not null) as eligio_local,
      (c.opted_out_at is not null) as baja,
      (c.negative_sentiment_at is not null) as molesto,
      (
        c.stage = 'ganado'
        or c.compra_por_confirmar_cycle = c.current_cycle
        or exists (select 1 from sales_history s where s.conversation_id = c.id and s.outcome = 'ganado' and s.closed_at >= q.created_at)
        or exists (select 1 from ventas_registradas v where v.conversation_id = c.id
          and v.dia >= (q.created_at at time zone 'America/Guayaquil')::date)
      ) as compro,
      (
        exists (select 1 from reactivaciones_automaticas r where r.conversation_id = c.id)
        -- La plantilla «retomar la venta» que mandó un asesor después de la cotización también cuenta.
        or exists (select 1 from messages m where m.conversation_id = c.id and m.direction = 'outbound'
          and m.metadata->>'plantilla' = 'retomar_venta_v1' and m.created_at >= q.created_at)
        or exists (select 1 from follow_up_campaigns f where f.conversation_id = c.id and f.status = 'active')
      ) as ya_reactivado,
      (c.assigned_to = 'human' and c.bot_paused_until is not null and c.bot_paused_until > ${ahora}) as asesor_atendiendo
    from conversations c
    join lateral (
      select created_at, items, total from quotes
      where conversation_id = c.id order by created_at desc, id desc limit 1
    ) q on true
    where c.status = 'open' and q.created_at >= ${desde} and q.created_at <= ${hasta}
    -- Los que llevan más tiempo esperando, primero: son los que antes se salen del plazo.
    order by q.created_at asc, c.id asc
  `;
  return filas.map((f) => ({
    id: Number(f.id), phone: f.phone, name: f.name, cycle: f.cycle, ultimaCotizacion: f.ultima_cotizacion,
    medida: f.medida, total: f.total === null ? null : Number(f.total), ultimoMensaje: f.ultimo_mensaje,
    baja: f.baja, molesto: f.molesto, comproSegunElPanel: f.compro, yaReactivado: f.ya_reactivado,
    asesorAtendiendo: f.asesor_atendiendo, etapa: f.etapa, dioDia: f.dio_dia, eligioLocal: f.eligio_local,
  }));
}

/**
 * Quién tiene factura en el cruce, con el día de su compra. null si las
 * facturas no están al día: sin ellas no se puede saber quién compró.
 */
async function comprasConocidas(ahora: Date): Promise<Map<number, string> | null> {
  try {
    const { cruceVigente, ultimaSyncFacturas } = await import("./ventasConfirmadas.js");
    const sync = ultimaSyncFacturas();
    if (!sync || ahora.getTime() - sync.getTime() > FACTURAS_VIEJAS_MS) return null;
    const { ventas } = await cruceVigente();
    return new Map(ventas.map((v) => [v.ticketId, v.dia]));
  } catch {
    return null;
  }
}

export type Bloqueo =
  | "apagado" | "bot_apagado" | "pausa_por_meta" | "plantilla_no_aprobada" | "sin_facturas_al_dia"
  | "fuera_de_horario" | "tope_del_dia" | "muchos_fallos_hoy";

interface PlantillaLista { template_name: string; language: string; preview: string | null }

export interface EstadoDeLaPlantilla {
  nombre: string;
  /** Lo que guarda la tabla: not_configured | pending | approved | rejected. */
  estado: string;
  /** Lo último que contestó Meta (APPROVED, PENDING…), o null si no está en Meta o no se consultó. */
  enMeta: string | null;
  categoria: string | null;
  lista: boolean;
}

async function plantilla(): Promise<{ estado: EstadoDeLaPlantilla; lista: PlantillaLista | null; cuerpo: string | null }> {
  const [t] = await sql<{
    template_name: string | null; language: string; preview: string | null;
    approval_status: string; meta_status: string | null; meta_category: string | null; meta_synced_at: Date | null;
  }[]>`
    select template_name, language, preview, approval_status, meta_status, meta_category, meta_synced_at
    from follow_up_templates where template_key = ${PLANTILLA_DE_REACTIVACION}
  `;
  // Aprobada en la tabla y, si ya se le preguntó a Meta, aprobada allá también:
  // «aprobada» tecleada a mano no vale si Meta dijo que no existe.
  const lista = Boolean(t?.template_name && t.approval_status === "approved"
    && (t.meta_synced_at ? t.meta_status === "APPROVED" : true));
  return {
    estado: {
      nombre: t?.template_name ?? PLANTILLA_DE_REACTIVACION,
      estado: t?.approval_status ?? "not_configured",
      enMeta: t?.meta_status ?? null,
      categoria: t?.meta_category ?? null,
      lista,
    },
    lista: lista ? { template_name: t!.template_name!, language: t!.language, preview: t!.preview } : null,
    // El texto se muestra en la corrida en seco aunque Meta todavía no la apruebe.
    cuerpo: t?.preview ?? null,
  };
}

async function deHoy(ahora: Date): Promise<{ intentos: number; enviados: number; fallos: number }> {
  const [f] = await sql<{ intentos: number; enviados: number; fallos: number }[]>`
    select count(*)::int as intentos,
      count(*) filter (where estado = 'enviado')::int as enviados,
      count(*) filter (where estado = 'fallo')::int as fallos
    from reactivaciones_automaticas
    where estado <> 'control'
      and (created_at at time zone 'America/Guayaquil')::date = (${ahora}::timestamptz at time zone 'America/Guayaquil')::date
  `;
  return f ?? { intentos: 0, enviados: 0, fallos: 0 };
}

export interface Elegido {
  id: number;
  nombre: string | null;
  /** Solo los últimos cuatro dígitos: basta para reconocerlo en el panel. */
  telefono: string;
  grupo: GrupoDeReactivacion;
  dias: number;
  diasDesdeCotizacion: number;
  medida: string;
  total: number | null;
  texto: string;
}

export interface ResultadoDeReactivacion {
  enSeco: boolean;
  /** Por qué no sale nada ahora. Vacío = puede enviar. */
  bloqueos: Bloqueo[];
  /** En seco: a quién le escribiría. En real: a quién le escribió en esta vuelta. */
  elegidos: Elegido[];
  omitidos: Partial<Record<MotivoDeOmision, number>>;
  enviados: number;
  fallos: number;
  hoy: { enviados: number; tope: number };
}

/**
 * Una vuelta. `enSeco` no manda ni guarda nada: dice qué bloqueos hay y a quién
 * le escribiría (hasta lo que queda del tope de hoy) si no los hubiera.
 */
export async function barrerReactivacionAutomatica(
  ahora = new Date(),
  opciones: { enSeco?: boolean } = {},
): Promise<ResultadoDeReactivacion> {
  const enSeco = opciones.enSeco === true;
  const ajuste = await ajusteDeReactivacion();
  const resultado: ResultadoDeReactivacion = {
    enSeco, bloqueos: [], elegidos: [], omitidos: {}, enviados: 0, fallos: 0, hoy: { enviados: 0, tope: ajuste.topeDiario },
  };
  // Apagado no se pregunta nada más: esto corre desde el bucle del worker.
  if (!ajuste.activo) {
    resultado.bloqueos.push("apagado");
    if (!enSeco) return resultado;
  }
  if (!(await isBotActive())) resultado.bloqueos.push("bot_apagado");
  if (await pausaPorMeta(ahora)) resultado.bloqueos.push("pausa_por_meta");
  const { lista: tpl, cuerpo } = await plantilla();
  if (!tpl) resultado.bloqueos.push("plantilla_no_aprobada");
  const compras = await comprasConocidas(ahora);
  if (!compras) resultado.bloqueos.push("sin_facturas_al_dia");
  const politica = await getFollowUpPolicy();
  if (!isWithinBusinessHours(ahora, politica)) resultado.bloqueos.push("fuera_de_horario");
  const hoy = await deHoy(ahora);
  resultado.hoy.enviados = hoy.enviados;
  const quedan = ajuste.topeDiario - hoy.intentos;
  if (quedan <= 0) resultado.bloqueos.push("tope_del_dia");
  if (hoy.fallos >= FALLOS_PARA_PARAR) resultado.bloqueos.push("muchos_fallos_hoy");
  if (resultado.bloqueos.length && !enSeco) return resultado;

  const omitir = (motivo: MotivoDeOmision) => { resultado.omitidos[motivo] = (resultado.omitidos[motivo] ?? 0) + 1; };
  const cuantos = enSeco ? Math.max(0, quedan) : Math.min(POR_VUELTA, quedan);

  for (const c of await clientesQueCotizaron(ahora)) {
    if (resultado.elegidos.length >= cuantos) break;
    // Solo cuenta como compra la factura posterior a la cotización: quien compró
    // antes y volvió a cotizar es un cliente al que sí vale la pena escribirle.
    const diaDeCompra = compras?.get(c.id);
    const compro = Boolean(diaDeCompra && diaDeCompra >= relojDeGuayaquil(c.ultimaCotizacion).dia);
    const e = evaluarCliente(c, ahora, new Set(compro ? [c.id] : []));
    if (e.motivo) { omitir(e.motivo); continue; }
    // Lo que el cliente dijo al final («ya compré en otro lado», «no gracias»).
    if (await porQueNoQuiereSeguimiento(c.id, c.cycle)) { omitir("dijo_que_no"); continue; }
    // El dueño prendió esto en el panel. La política sigue frenando la baja, la
    // molestia y el ticket cerrado; el permiso marcado no se exige (ver el actor
    // `reactivacion` en domain/whatsappPolicy.ts).
    const permiso = await authorizeConversationOutbound({
      conversationId: c.id, contentType: "template", actor: "reactivacion", now: ahora,
    });
    if (!permiso.allowed) { omitir("politica_de_whatsapp"); continue; }

    // GRUPO DE CONTROL: pasó todos los portones, así que es igual a los que sí
    // reciben el mensaje. Se anota y no se le escribe nunca (su fila es el candado).
    if (!GRUPOS.find((g) => g.grupo === e.grupo)?.envia) {
      omitir("grupo_de_control");
      if (!enSeco) await anotarControl(c, e, ahora);
      continue;
    }

    const variables = [nombreParaSaludo(c.name), c.medida!.trim()];
    const elegido: Elegido = {
      id: c.id, nombre: c.name, telefono: `…${c.phone.replace(/\D/g, "").slice(-4)}`,
      grupo: e.grupo!, dias: e.dias!, diasDesdeCotizacion: e.diasDesdeCotizacion,
      medida: variables[1], total: c.total,
      texto: textoRenderizado(cuerpo, variables, tpl?.template_name ?? PLANTILLA_DE_REACTIVACION),
    };
    if (enSeco) { resultado.elegidos.push(elegido); continue; }

    // Meta puede haber avisado de algo entre un envío y el siguiente.
    if (await pausaPorMeta(ahora)) { resultado.bloqueos.push("pausa_por_meta"); break; }
    const filaId = await reservar(c, e, tpl!.template_name, ajuste.topeDiario, ahora);
    if (filaId === "tope") { resultado.bloqueos.push("tope_del_dia"); break; }
    if (filaId === null) continue; // otro proceso ya lo tomó
    try {
      const wamid = await sendApprovedTemplate({
        conversationId: c.id, to: c.phone, templateName: tpl!.template_name, language: tpl!.language,
        variables, callbackData: `reactivacion_automatica:${filaId}`, actor: "reactivacion",
      });
      await sql`update reactivaciones_automaticas set estado = 'enviado', provider_message_id = ${wamid ?? null} where id = ${filaId}`;
      await appendMessage(c.id, "assistant", elegido.texto, wamid, {
        authorKind: "bot",
        status: "sent",
        metadata: {
          plantilla: tpl!.template_name,
          reactivacionAutomatica: { grupo: e.grupo, dias: e.dias, diasDesdeCotizacion: e.diasDesdeCotizacion },
          botones: [{ id: "reactivar_si", titulo: "Sí, me interesa" }, { id: "reactivar_no", titulo: "Ya no las necesito" }],
        },
        occurredAt: ahora,
      });
      emitLiveEvent("message", c.id);
      resultado.elegidos.push(elegido);
      resultado.enviados += 1;
    } catch (error) {
      const texto = error instanceof Error ? error.message : String(error);
      await sql`update reactivaciones_automaticas set estado = 'fallo', error = ${texto.slice(0, 500)} where id = ${filaId}`;
      console.warn(`⚠️ Reactivación automática: falló el envío a la conv ${c.id}: ${texto}`);
      resultado.fallos += 1;
      // Un fallo corta la vuelta: si es de la cuenta, insistir lo empeora.
      break;
    }
  }
  resultado.hoy.enviados = hoy.enviados + resultado.enviados;
  return resultado;
}

/**
 * Aparta el envío: cuenta los de hoy y, si cabe, inserta la fila. Todo bajo un
 * candado de la base, para que el bot y el worker no pasen el tope entre los
 * dos. Devuelve el id, null si ese cliente ya tenía fila, o "tope".
 */
async function reservar(
  c: ClienteQueCotizo, e: Evaluacion, nombreDePlantilla: string, tope: number, ahora: Date,
): Promise<number | null | "tope"> {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('reactivacion_automatica'))`;
    const [hoy] = await tx<{ n: number }[]>`
      select count(*)::int as n from reactivaciones_automaticas
      where estado <> 'control'
        and (created_at at time zone 'America/Guayaquil')::date = (${ahora}::timestamptz at time zone 'America/Guayaquil')::date
    `;
    if ((hoy?.n ?? 0) >= tope) return "tope" as const;
    const [fila] = await tx<{ id: string }[]>`
      insert into reactivaciones_automaticas (
        conversation_id, cycle, grupo, dias_de_espera, dias_desde_cotizacion, total_cotizado, plantilla, created_at
      ) values (
        ${c.id}, ${c.cycle}, ${e.grupo}, ${e.dias}, ${e.diasDesdeCotizacion}, ${c.total}, ${nombreDePlantilla}, ${ahora}
      ) on conflict (conversation_id) do nothing
      returning id
    `;
    return fila ? Number(fila.id) : null;
  });
}

/** La fila del grupo de control: no cuenta para el tope ni manda nada. */
async function anotarControl(c: ClienteQueCotizo, e: Evaluacion, ahora: Date): Promise<void> {
  await sql`
    insert into reactivaciones_automaticas (
      conversation_id, cycle, grupo, dias_de_espera, dias_desde_cotizacion, total_cotizado, plantilla, estado, created_at
    ) values (
      ${c.id}, ${c.cycle}, ${e.grupo}, ${e.dias}, ${e.diasDesdeCotizacion}, ${c.total}, 'sin mensaje (control)', 'control', ${ahora}
    ) on conflict (conversation_id) do nothing
  `;
}

let ultimaVuelta = 0;

/**
 * El enganche del worker (`reconcileFollowUpAlerts`, que pasa cada pocos
 * segundos): mira a lo sumo cada diez minutos y nunca tumba al worker.
 */
export async function latidoDeReactivacionAutomatica(ahora = new Date()): Promise<void> {
  if (Date.now() - ultimaVuelta < CADA_MS) return;
  ultimaVuelta = Date.now();
  try {
    const r = await barrerReactivacionAutomatica(ahora);
    if (r.enviados || r.fallos) {
      console.log(`♻️ Reactivación automática: ${r.enviados} enviada(s), ${r.fallos} fallo(s); hoy ${r.hoy.enviados} de ${r.hoy.tope}.`);
    }
  } catch (error) {
    console.warn("⚠️ Reactivación automática falló:", error instanceof Error ? error.message : error);
  }
}

export interface MedicionDelGrupo {
  grupo: GrupoDeReactivacion;
  dias: number;
  digitos: string;
  /** Falso en el grupo de control: `enviados` son los anotados sin mensaje. */
  envia: boolean;
  enviados: number;
  /** Escribieron en los 30 días siguientes (en el control, por su cuenta). */
  respondieron: number;
  /** Con factura en los 30 días siguientes. */
  compraron: number;
}

export interface ResumenDeReactivacion {
  ajuste: AjusteDeReactivacion;
  topeMaximo: number;
  plantilla: EstadoDeLaPlantilla;
  bloqueos: Bloqueo[];
  hoy: { enviados: number; tope: number };
  grupos: MedicionDelGrupo[];
}

/** Lo que pinta Ajustes → Seguimientos: el interruptor, por qué no envía y cuánto lleva cada grupo. */
export async function resumenDeReactivacion(ahora = new Date()): Promise<ResumenDeReactivacion> {
  const ajuste = await ajusteDeReactivacion();
  const { estado } = await plantilla();
  const bloqueos: Bloqueo[] = [];
  if (!ajuste.activo) bloqueos.push("apagado");
  if (!(await isBotActive())) bloqueos.push("bot_apagado");
  if (await pausaPorMeta(ahora)) bloqueos.push("pausa_por_meta");
  if (!estado.lista) bloqueos.push("plantilla_no_aprobada");
  const compras = await comprasConocidas(ahora);
  if (!compras) bloqueos.push("sin_facturas_al_dia");
  const hoy = await deHoy(ahora);
  if (hoy.intentos >= ajuste.topeDiario) bloqueos.push("tope_del_dia");
  if (hoy.fallos >= FALLOS_PARA_PARAR) bloqueos.push("muchos_fallos_hoy");

  const filas = await sql<{ conversation_id: string; grupo: string; dia: string; hasta: string; respondio: boolean; gano: boolean }[]>`
    select r.conversation_id, r.grupo,
      to_char(r.created_at at time zone 'America/Guayaquil', 'YYYY-MM-DD') as dia,
      to_char((r.created_at + make_interval(days => ${DIAS_PARA_MEDIR})) at time zone 'America/Guayaquil', 'YYYY-MM-DD') as hasta,
      exists (select 1 from messages m where m.conversation_id = r.conversation_id
        and m.direction = 'inbound' and m.created_at > r.created_at
        and m.created_at <= r.created_at + make_interval(days => ${DIAS_PARA_MEDIR})) as respondio,
      exists (select 1 from sales_history s where s.conversation_id = r.conversation_id
        and s.outcome = 'ganado' and s.closed_at > r.created_at
        and s.closed_at <= r.created_at + make_interval(days => ${DIAS_PARA_MEDIR})) as gano
    from reactivaciones_automaticas r where r.estado in ('enviado', 'control')
  `;
  const grupos = GRUPOS.map((g) => {
    const suyas = filas.filter((f) => f.grupo === g.grupo);
    return {
      grupo: g.grupo, dias: g.dias, digitos: g.etiqueta, envia: g.envia,
      enviados: suyas.length,
      respondieron: suyas.filter((f) => f.respondio).length,
      compraron: suyas.filter((f) => {
        const compra = compras?.get(Number(f.conversation_id)) ?? "";
        return f.gano || (compra >= f.dia && compra <= f.hasta);
      }).length,
    };
  });
  return {
    ajuste, topeMaximo: TOPE_MAXIMO, plantilla: estado, bloqueos,
    hoy: { enviados: hoy.enviados, tope: ajuste.topeDiario }, grupos,
  };
}
