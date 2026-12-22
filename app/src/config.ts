/**
 * Configuración central del bot.
 *
 * Lo específico del negocio —nombre, locales, zonas de la ciudad, horarios,
 * garantías, pies de las piezas— vive en `negocio/`, un perfil por cliente que
 * se elige con la variable `NEGOCIO`. Acá queda `business`, la vista en inglés
 * de ese perfil que ya usan veinte archivos. El resto de este archivo son
 * credenciales y parámetros de infraestructura, que van por entorno.
 */
import { negocio } from "./negocio/index.js";
import { HORAS_DEL_TURNO_HUMANO } from "./domain/turnoDelHumano.js";

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
}

function envOr(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

function envBoolean(name: string, fallback: boolean): boolean {
  const value = process.env[name];
  if (value == null) return fallback;
  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

function catalogConfigured(): boolean {
  return Boolean(
    process.env.CATALOG_SHEET_ID &&
      process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
      process.env.GOOGLE_PRIVATE_KEY,
  );
}

export type EsfuerzoClaude = "low" | "medium" | "high";

/** Un valor mal escrito no tumba al bot con 400 en cada mensaje: cae a `low`. */
function esfuerzoClaude(name: string): EsfuerzoClaude {
  const valor = (process.env[name] ?? "low").trim().toLowerCase();
  return valor === "medium" || valor === "high" ? valor : "low";
}

function modeloDeRespaldoDeClaude(): string | null {
  const valor = (process.env.AI_CLAUDE_RESPALDO_MODEL ?? "gpt-5.5").trim();
  if (!valor || valor.toLowerCase() === "off" || valor.startsWith("claude-")) return null;
  return valor;
}

function contificoConfigured(): boolean {
  return Boolean(process.env.CONTIFICO_API_KEY);
}

function contificoPriceTier(): "pvp1" | "pvp2" | "pvp3" | "pvp4" {
  const value = envOr("CONTIFICO_CUSTOMER_PVP", "pvp1").toLowerCase();
  if (value === "pvp1" || value === "pvp2" || value === "pvp3" || value === "pvp4") {
    return value;
  }
  throw new Error("CONTIFICO_CUSTOMER_PVP debe ser pvp1, pvp2, pvp3 o pvp4");
}

export interface Store {
  name: string;
  address: string;
  lat: number;
  lng: number;
  mapsUrl?: string;
  /** Dónde queda en pocas palabras (perfil: `referencia`); solo si el nombre no lo dice. */
  referencia?: string;
}

export interface BusinessConfig {
  name: string;
  phone: string;
  schedule: string;
  /** Horario de atención por día (0=domingo…6=sábado), formato HH:mm, o null si cerrado. */
  hours: Record<number, { open: string; close: string } | null>;
  brands: string[];
  promo?: string;
  stores: Store[];
  /** IVA Ecuador (15% desde abr-2024). Los precios del catálogo se asumen SIN IVA. */
  taxRate: number;
  currency: string;
  /**
   * Garantías por marca para las piezas de cotización (clave = marca tal como
   * viene en el catálogo; "default" aplica a las demás).
   */
  warranties: Record<string, { golpesMeses: number; fabricaAnios: number }>;
}

/**
 * Los datos del negocio que atiende esta instancia.
 *
 * Ya no se escriben acá: salen de `negocio/` (el perfil que elige `NEGOCIO`, y
 * sin esa variable, Depot). Esta constante queda como la VISTA en inglés que
 * ya usan veinte archivos —`business.stores[].name`, `business.taxRate`— para
 * no tener que tocarlos todos de una; el código nuevo lee `negocio` directo,
 * que además trae lo que esta vista no puede representar: el slug de cada
 * local, su clave de horario y los sectores de la ciudad.
 */
export const business: BusinessConfig = {
  name: negocio.nombre,
  phone: negocio.telefono,
  schedule: negocio.horarioEnPalabras,
  hours: negocio.horasPorDia,
  brands: negocio.marcas,
  ...(negocio.promo ? { promo: negocio.promo } : {}),
  stores: negocio.locales.map((local) => ({
    name: local.nombre,
    address: local.direccion,
    lat: local.lat,
    lng: local.lng,
    ...(local.mapsUrl ? { mapsUrl: local.mapsUrl } : {}),
    ...(local.referencia ? { referencia: local.referencia } : {}),
  })),
  taxRate: negocio.iva,
  currency: negocio.moneda,
  warranties: negocio.garantias,
};

export const config = {
  port: Number(envOr("PORT", "3000")),

  // Credenciales de WhatsApp opcionales en el entorno: el dueño puede pegarlas
  // desde el panel (Ajustes → Canal), que se guarda en DB y gana sobre el
  // entorno (ver services/channel.ts). El bot arranca sin ellas y levanta el
  // webhook; solo no responde por WhatsApp hasta que el canal esté configurado.
  whatsapp: {
    token: envOr("WHATSAPP_TOKEN", ""),
    appSecret: envOr("WHATSAPP_APP_SECRET", ""),
    verifyToken: envOr("WHATSAPP_VERIFY_TOKEN", ""),
    phoneId: envOr("WHATSAPP_PHONE_ID", ""),
    /** Número del vendedor que recibe las alertas (formato internacional sin +).
     * Opcional: cada cliente lo pone desde el panel (Canal de WhatsApp). */
    sellerPhone: envOr("SELLER_PHONE", ""),
    /** Nombre visible del asesor principal de staging. */
    sellerName: envOr("SELLER_NAME", "Manuel Montúfar"),
    /**
     * Host de la Graph API. Solo se cambia para pruebas de carga, donde se
     * apunta a un stub local y así ningún mensaje sintético sale a Meta.
     * En producción NUNCA se define: el default es el host real.
     */
    graphBaseUrl: envOr("GRAPH_BASE_URL", "https://graph.facebook.com/v21.0")
      .replace(/\/$/, ""),
    /**
     * NUESTRA app de Meta (Tech Provider) para el enlace «Conectar WhatsApp»
     * (services/altaWhatsapp.ts). Sin las tres, el enlace no se puede crear.
     */
    alta: {
      appId: envOr("META_ALTA_APP_ID", ""),
      configId: envOr("META_ALTA_CONFIG_ID", ""),
      appSecret: envOr("META_ALTA_APP_SECRET", ""),
    },
  },

  hub: {
    /**
     * Base de los links que el bot le manda al asesor por WhatsApp.
     *
     * El default NO puede ser una URL fija: cada cliente corre su propio deploy
     * y un default de staging manda al asesor de Depot a un panel que no es el
     * suyo — el ticket existe, pero en otra base de datos, así que el link
     * abre en vacío. Railway expone el dominio del propio servicio en
     * RAILWAY_PUBLIC_DOMAIN, así que cada deploy se apunta a sí mismo sin que
     * nadie tenga que acordarse de configurar nada. Solo se usa el literal de
     * staging cuando no hay ninguna de las dos (correr local).
     */
    publicUrl: envOr(
      "HUB_PUBLIC_URL",
      process.env.RAILWAY_PUBLIC_DOMAIN
        ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}/admin`
        : "https://autoventa-staging.up.railway.app/admin",
    ).replace(/\/$/, ""),
  },

  openai: {
    // Arquitectura de modelos (7-ago): el loop conversacional usa `model`; los
    // ANÁLISIS (visión, investigación, escalación) pueden usar modelos superiores
    // sin encarecer el turno común — son pocas llamadas donde la capacidad rinde.
    // Los defaults NO cambian el comportamiento actual: la potencia se activa
    // poniendo las variables en Railway, previa validación contra /v1/models
    // (un ID mal escrito tumbaría al bot con 400 en cada mensaje).
    model: envOr("OPENAI_MODEL", "gpt-4o-mini"),
    /**
     * Modelo de primera ronda para tareas rutinarias post-cotización. En
     * producción empieza igual al principal: permite bajar por etapa después
     * de validar la tasa de éxito, sin volver a desplegar código.
     */
    routineModel: envOr("OPENAI_ROUTINE_MODEL", envOr("OPENAI_MODEL", "gpt-4o-mini")),
    /**
     * Modelo barato para los turnos que terminan en respuesta EXACTA de
     * herramienta (`exact_tool_reply`, el 45 % de las corridas): ahí el texto
     * que ve el cliente lo compone la HERRAMIENTA, no el modelo — el modelo
     * solo elige cuál llamar y con qué argumentos. Sin la variable no cambia
     * absolutamente nada. La red de seguridad vive en agent.ts: si el barato
     * intenta escribir texto libre o llamar una herramienta con efectos
     * (cotizar, notificar), la ronda se repite con el principal sin ejecutar
     * nada de lo que el barato pidió.
     */
    exactToolModel: process.env.OPENAI_EXACT_TOOL_MODEL || null,
    /**
     * Rollout por conversación (0–100) del modelo de arriba, estable por id:
     * la misma conversación siempre cae del mismo lado. 10 → canary chico,
     * 100 → todas. Solo aplica si OPENAI_EXACT_TOOL_MODEL está definido.
     */
    exactToolRollout: Math.min(100, Math.max(0, Number(envOr("AI_EXACT_TOOL_ROLLOUT", "100")) || 0)),
    /**
     * Canary de modelo barato por CLIENTE (ver agent/canary.ts): los teléfonos
     * terminados en `canaryDigits` atienden con `canaryModel` en las piezas de
     * `canaryScope`. Sin OPENAI_CANARY_MODEL no cambia absolutamente nada.
     */
    canaryModel: process.env.OPENAI_CANARY_MODEL || null,
    /** Modelo por pieza, si difiere del general (p. ej. vendedor gpt-5.4 y guardián gpt-5.4-mini). */
    canaryModelVendedor: process.env.OPENAI_CANARY_MODEL_VENDEDOR || null,
    canaryModelGuardian: process.env.OPENAI_CANARY_MODEL_GUARDIAN || null,
    canaryDigits: new Set(envOr("AI_CANARY_DIGITS", "1,2,3").split(/[,\s]+/).map((d) => d.trim()).filter((d) => /^\d$/.test(d))),
    canaryScope: new Set(
      envOr("AI_CANARY_SCOPE", "vendedor,guardian").split(/[,\s]+/).map((s) => s.trim()).filter((s) => s === "vendedor" || s === "guardian"),
    ) as Set<"vendedor" | "guardian">,
    /**
     * A/B DEL VENDEDOR (28-nov-2026, ver agent/canary.ts): los teléfonos que
     * terminan en `abVendedorDigits` atienden el VENDEDOR con `abVendedorModel`;
     * el resto sigue igual. Solo el vendedor: Guardián, rutina, rescate, visión
     * y clasificador no cambian. Sin AI_AB_VENDEDOR_MODEL no cambia nada.
     */
    abVendedorModel: process.env.AI_AB_VENDEDOR_MODEL?.trim() || null,
    abVendedorDigits: new Set((process.env.AI_AB_VENDEDOR_DIGITS ?? "").split(/[,\s]+/).map((d) => d.trim()).filter((d) => /^\d$/.test(d))),
    classifierModel: envOr("OPENAI_CLASSIFIER_MODEL", "gpt-4o-mini"),
    researchModel: envOr("OPENAI_RESEARCH_MODEL", envOr("OPENAI_MODEL", "gpt-4o-mini")),
    /** Lee fotos del cliente (medida en el costado, etiqueta de la puerta). */
    visionModel: envOr("OPENAI_VISION_MODEL", envOr("OPENAI_MODEL", "gpt-4o-mini")),
    /** Transcribe los audios de WhatsApp. */
    transcribeModel: envOr("OPENAI_TRANSCRIBE_MODEL", "whisper-1"),
    /**
     * Modelo de rescate: entra cuando el principal se atascó (iteraciones
     * tardías del loop y la llamada de rescate). Hoy el rescate usa el MISMO
     * modelo que ya falló 8 veces — con esta variable, escala a uno superior.
     */
    escalationModel: envOr("OPENAI_ESCALATION_MODEL", envOr("OPENAI_MODEL", "gpt-4o-mini")),
    /**
     * El Ángel Guardián: revisa cada respuesta antes de enviarla (precios,
     * medidas, re-preguntas, contradicciones). Por defecto usa el MISMO modelo
     * que el vendedor: un revisor más débil que el redactor no ve los errores
     * que el redactor no vio. Se prende/apaga desde Ajustes, no por entorno.
     */
    guardianModel: envOr("OPENAI_GUARDIAN_MODEL", envOr("OPENAI_MODEL", "gpt-4o-mini")),
    apiKey: env("OPENAI_API_KEY"),
    /**
     * Clave de ADMINISTRADOR de la organización (sk-admin-…), opcional. Solo se
     * usa para LEER cuánto se gastó (`/v1/organization/costs`) y avisar a
     * soporte cuando el saldo baja: la clave del bot no puede leerlo (403). Sin
     * ella el saldo se estima con lo que registró este bot. Ver services/saldoDeIA.ts.
     */
    adminKey: process.env.OPENAI_ADMIN_KEY?.trim() || null,
    // Se envía como `max_completion_tokens` (NO `max_tokens`): la familia GPT-5
    // rechaza el parámetro viejo con 400 «Unsupported parameter», y el nuevo lo
    // aceptan tanto GPT-5 como GPT-4o. Lo cazó el replay del 7-ago: 461/461
    // turnos fallaron al probar gpt-5.4 antes de tocar producción.
    maxTokens: 2048,
    /** Límite del loop normal; siempre queda una llamada final de rescate. */
    maxToolIterations: Math.max(1, Number(envOr("AI_MAX_TOOL_ITERATIONS", "8"))),
    historyLimit: Math.max(4, Number(envOr("AI_HISTORY_LIMIT", "30"))),
    compactPromptEnabled: envBoolean("AI_COMPACT_PROMPT_ENABLED", false),
    directSalesRoutesEnabled: envBoolean("DIRECT_SALES_ROUTES_ENABLED", false),
  },

  /**
   * Claude (Anthropic) como proveedor alterno (22-nov-2026, agent/chatClaude.ts).
   *
   * No hay variable de «proveedor»: lo decide el NOMBRE del modelo. Cualquier
   * variable de modelo de arriba (OPENAI_MODEL, OPENAI_GUARDIAN_MODEL,
   * OPENAI_CANARY_MODEL_VENDEDOR…) que empiece con `claude-` se atiende por
   * acá; el resto sigue en OpenAI. Así la prueba A/B es el canary de siempre
   * con otro nombre de modelo, y volver atrás es cambiar una variable.
   *
   * Sin ANTHROPIC_API_KEY no cambia absolutamente nada: el canary se apaga
   * solo al arrancar si le toca un modelo `claude-` y no hay clave.
   *
   * El esfuerzo es cuánto razona el modelo antes de contestar (Claude razona
   * siempre; no se puede apagar). `low` es lo comparable al `reasoning_effort:
   * none` con que corre gpt-5.5 y lo que cabe en el tiempo de un chat.
   */
  anthropic: {
    // Recortada: pegada por terminal (`railway variable set --stdin`) la clave
    // llega con un salto de línea al final y la cabecera HTTP la rechaza; el bot
    // caería al respaldo de OpenAI en cada corrida sin que nadie lo note.
    apiKey: (process.env.ANTHROPIC_API_KEY ?? "").trim() || null,
    effortVendedor: esfuerzoClaude("AI_CLAUDE_EFFORT_VENDEDOR"),
    effortGuardian: esfuerzoClaude("AI_CLAUDE_EFFORT_GUARDIAN"),
    /** Esfuerzo del vendedor del A/B (`AI_AB_VENDEDOR_MODEL`); sin él, el de siempre. */
    effortVendedorAB: process.env.AI_AB_VENDEDOR_EFFORT ? esfuerzoClaude("AI_AB_VENDEDOR_EFFORT") : null,
    /**
     * Si una llamada a Claude falla (Anthropic caído, límite de la cuenta,
     * créditos agotados, clave vencida, rechazo), la MISMA petición se repite
     * en este modelo de OpenAI para que el cliente no se quede sin respuesta.
     * `AI_CLAUDE_RESPALDO_MODEL=off` lo apaga. Ver `agent/chat.ts`.
     */
    respaldoOpenAI: modeloDeRespaldoDeClaude(),
  },

  vehicleFitment: {
    wheelSizeApiKey: process.env.WHEELSIZE_API_KEY ?? null,
  },

  // Interbot: la fuente del PRECIO DE VENTA real (el que ve el vendedor).
  // Contífico solo trae el costo; los precios del Interbot se ponen producto
  // por producto y no siguen ninguna fórmula (ver services/interbotPrices.ts).
  // Sin credenciales, el bot usa el snapshot de assets/depot/precios-interbot.json
  // (es dato comercial de Depot: otro negocio sin su propio snapshot no usa Interbot).
  interbot:
    process.env.INTERBOT_USERNAME && process.env.INTERBOT_PASSWORD
      ? {
          baseUrl: envOr(
            "INTERBOT_BASE_URL",
            "https://interbot-production.up.railway.app",
          ).replace(/\/$/, ""),
          username: env("INTERBOT_USERNAME"),
          password: env("INTERBOT_PASSWORD"),
          // Un barrido POR SEMANA: miércoles a las 15:00 de Ecuador. El barrido
          // son ~156 requests; cada 15 minutos eran ~15.000 consultas diarias al
          // servidor del Interbot, que es lo que reclamaron el 12-ago (10.099 en
          // 16 horas). Los precios cambian rara vez y Depot avisa cuando pasa,
          // así que la vitrina se refresca semanalmente y quien necesite el dato
          // al día aprieta el botón de Ajustes. El precio que firma una
          // cotización no depende de esto: se pregunta por medida al cotizar.
          syncDay: Math.min(6, Math.max(0, Number(envOr("INTERBOT_SYNC_DAY", "3")))), // 0=dom, 3=mié
          syncHour: Math.min(23, Math.max(0, Number(envOr("INTERBOT_SYNC_HOUR", "15")))),
        }
      : null,

  databaseUrl: env("DATABASE_URL"),
  // Railway Postgres (red interna) no usa SSL; Supabase/proxy público sí → PGSSL=require
  pgSsl: process.env.PGSSL === "require",

  // Contífico es la fuente primaria del cotizador. La API Key solo se usa en
  // servidor; nunca se expone al Hub ni se incluye en respuestas.
  contifico: contificoConfigured()
    ? {
        apiKey: env("CONTIFICO_API_KEY"),
        // Las facturas pueden necesitar otra llave que el catálogo: la del
        // catálogo en producción veía solo una parte de los documentos
        // (27-sep: «última factura 25/9» y 0 ventas, con la otra llave 13).
        facturasApiKey: process.env.CONTIFICO_FACTURAS_API_KEY || null,
        baseUrl: envOr(
          "CONTIFICO_BASE_URL",
          "https://api.contifico.com/sistema/api/v2",
        ).replace(/\/$/, ""),
        customerPriceTier: contificoPriceTier(),
        // Interbot observado: distribuidor = base + IVA; mínimo = distribuidor
        // / 0.75; PVP cliente = distribuidor / 0.5625. Ajustable sin tocar código.
        customerPriceDivisor: Number(
          envOr("CONTIFICO_CUSTOMER_PRICE_DIVISOR", "0.5625"),
        ),
        minimumPriceDivisor: Number(
          envOr("CONTIFICO_MINIMUM_PRICE_DIVISOR", "0.75"),
        ),
        syncIntervalMs: Number(
          envOr("CONTIFICO_CATALOG_SYNC_INTERVAL_MS", String(5 * 60_000)),
        ),
      }
    : null,

  // Catálogo opcional: el bot puede desplegarse y levantar el webhook aunque el
  // catálogo aún no esté conectado (bloqueo #1). Si faltan las credenciales de
  // Sheets, el sync se salta y el agente responde sin precios hasta que se conecte.
  catalog: catalogConfigured()
    ? {
        sheetId: env("CATALOG_SHEET_ID"),
        serviceAccountEmail: env("GOOGLE_SERVICE_ACCOUNT_EMAIL"),
        // Railway guarda los saltos de línea como \n literales
        privateKey: env("GOOGLE_PRIVATE_KEY").replace(/\\n/g, "\n"),
        syncIntervalMs: Number(envOr("CATALOG_SYNC_INTERVAL_MS", String(5 * 60_000))),
      }
    : null,

  pipeline: {
    /**
     * Espera tras el último mensaje antes de responder (la gente escribe en
     * ráfagas). Eran 5 s hasta el 1-sep-2026: dos chats reales («Mándeme las
     * dos» y «Yo estoy en el valle» con 5 s exactos de diferencia; «Busco una
     * llanta» / «Que se adiera» / «Al pavimento») se partieron en la frontera y
     * el bot contestó dos y tres veces lo mismo. Con 12 s el ritmo normal de
     * escribir de a pedacitos entra en un solo turno.
     */
    debounceMs: Number(envOr("DEBOUNCE_MS", "12000")),
    /** Cuánto se silencia el bot en un chat cuando el dueño responde a mano. */
    botPauseHours: Number(envOr("BOT_PAUSE_HOURS", "6")),
    /**
     * El reloj del chat olvidado: cuántas horas puede quedarse un mensaje de
     * cliente sin respuesta en un chat asignado a un humano antes de que el
     * bot lo retome y conteste. Decisión de Manuel, 29-ago-2026 (12 h), tras
     * la conv 10201: 26 mensajes sin responder en 3 días, con cotización y
     * visita acordadas — el rescate de entonces solo corría cuando el cliente
     * volvía a escribir.
     */
    humanRescueHours: Number(envOr("HUMAN_RESCUE_HOURS", "12")),
    /**
     * Cuánto dura «la última palabra la dijo una persona» (auditoría del
     * 19-oct, familia 4). Pasado este plazo, si el cliente vuelve a escribir
     * contesta el bot y el asesor recibe la alerta: un mensaje del asesor del
     * 31-ago no deja mudo al cliente del 15-oct. Ver `domain/turnoDelHumano.ts`.
     */
    // El valor por defecto vive en el dominio (una sola fuente): acá solo se
    // permite pisarlo por entorno.
    humanTurnHours: Number(envOr("HUMAN_TURN_HOURS", String(HORAS_DEL_TURNO_HUMANO))),
    /**
     * Tope global de handlers en vuelo. El FIFO por usuario no limita nada
     * cuando escriben N clientes a la vez: N llamadas simultáneas al LLM →
     * rate limit de OpenAI → el cliente ve el mensaje de error. Con el tope,
     * los excedentes esperan en cola (responden un poco más tarde) en vez de
     * fallar.
     */
    maxConcurrent: Number(envOr("PIPELINE_MAX_CONCURRENT", "6")),
  },
} as const;
