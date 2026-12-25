/**
 * Las variables REALES del servicio de Depot, leídas de Railway.
 *
 * Los modelos y los interruptores de comportamiento del bot no viven en el
 * repo ni en `app/.env`: viven en las variables del servicio. Y se separan sin
 * que nadie se entere — medido el 26-ago-2026: el `.env` del portátil decía
 * `gpt-5.4` mientras Depot llevaba días en `gpt-5.5`, y `AI_COMPACT_PROMPT_ENABLED`
 * (que cambia el prompt ENTERO del vendedor) estaba prendido allá y apagado
 * acá. Un simulador con otro prompt y otro modelo no simula nada.
 *
 * Así que se leen del origen. Con dos candados:
 *
 *  1. LISTA BLANCA. Solo cruzan variables de COMPORTAMIENTO (modelos,
 *     interruptores, divisores de precio). Ni una credencial: las claves, los
 *     tokens de Meta y la DATABASE_URL de producción no tienen nada que hacer
 *     en un simulador, que además las reemplaza por las suyas.
 *
 *  2. AVISO DE DERIVA. Toda variable de producción que no esté ni en la lista
 *     blanca ni en la de ignoradas se reporta. Es el detector de que alguien
 *     agregó un interruptor nuevo allá y el simulador dejó de ser fiel — que
 *     es exactamente la forma en que una herramienta así se pudre en silencio.
 */
import { execFileSync } from "node:child_process";

/** Comportamiento del bot: esto SÍ cruza. */
export const LISTA_BLANCA = [
  // Los modelos, uno por uno y no `^OPENAI_`: ese prefijo también cubre las
  // claves, y una lista blanca que puede tragarse una credencial no es una
  // lista blanca.
  /^OPENAI_(MODEL|ROUTINE_MODEL|CLASSIFIER_MODEL|RESEARCH_MODEL|VISION_MODEL|ESCALATION_MODEL|TRANSCRIBE_MODEL|EVAL_MODEL|GUARDIAN_MODEL|EXACT_TOOL_MODEL|CANARY_MODEL|CANARY_MODEL_VENDEDOR|CANARY_MODEL_GUARDIAN)$/,
  // Los interruptores del agente: prompt compacto, historia que ve, vueltas de
  // herramientas, porcentaje del canary.
  /^AI_[A-Z_]+$/,
  // Cómo se calcula el precio que se le firma al cliente.
  /^CONTIFICO_(CUSTOMER_PVP|CUSTOMER_PRICE_DIVISOR|MINIMUM_PRICE_DIVISOR)$/,
  // Cuánto se calla el bot tras un asesor, si nace prendido, a quién le
  // contesta aun apagado, cómo se llama el vendedor y las rutas de venta directa.
  /^(DIRECT_SALES_ROUTES_ENABLED|PHASES_DEFAULT|DEBOUNCE_MS|BOT_PAUSE_HOURS|HUMAN_RESCUE_HOURS|HUMAN_TURN_HOURS|BOT_POWER_DEFAULT|BOT_POWER_CACHE_MS|BOT_APAGADO_EXCEPTO|SELLER_NAME|PIPELINE_MAX_CONCURRENT)$/,
  // QUÉ NEGOCIO ATIENDE: el perfil de `src/negocio/` con sus locales, sus
  // zonas, su IVA y sus garantías. Es lo más determinante de todo lo que el bot
  // dice, así que el simulador tiene que correr con el mismo que producción: si
  // no, se prueban conversaciones de otra llantera. `IDENTIDAD` elige la marca
  // en un negocio de una marca por servicio (Competimotor / Mundillantas).
  /^(NEGOCIO|IDENTIDAD)$/,
  // El worker de seguimientos: cada cuánto despierta y cuántos toma.
  /^FOLLOW_UP_(BATCH_SIZE|LEASE_MINUTES|POLL_MS)$/,
  // Los números que el hub muestra como facturación.
  /^BILLING_[A-Z_]+$/,
];

/** Credenciales e infraestructura: esto NUNCA cruza, y no es deriva. */
export const IGNORADAS = [
  /KEY$/, /TOKEN$/, /SECRET$/, /PASSWORD$/, /_URL$/, /^DATABASE_URL$/,
  // El PIN compartido del panel de cada cliente (R-33): es un secreto, no se
  // copia al simulador ni se escribe en el log — el panel del simulador entra
  // con el respaldo «1234» de siempre.
  /^HUB_PIN$/,
  /^WHATSAPP_/, /^RAILWAY_/, /^PORT$/, /^SELLER_PHONE$/, /^OWNER_KEY$/,
  /^INTERBOT_(USERNAME|PASSWORD|SYNC_[A-Z_]+)$/, /^NODE_ENV$/, /^PGSSL$/,
  // Nuestra app de Meta para el enlace «Conectar WhatsApp»: el simulador no da altas.
  /^META_ALTA_/,
  // Infraestructura del despliegue y del hub: no cambian lo que el bot dice.
  /^ADMIN_PANEL_ORIGIN$/, /^GIT_SHA$/, /^VITEST$/,
];

const calza = (lista, clave) => lista.some((re) => re.test(clave));

/**
 * @returns {{ ok: boolean, variables: object, deriva: string[], motivo?: string }}
 */
export function variablesDeProduccion({ entorno = "Depot_Tire", servicio = "AutoVenta" } = {}) {
  let crudo;
  try {
    crudo = execFileSync(
      "railway",
      ["variables", "--environment", entorno, "--service", servicio, "--json"],
      // Con la máquina cargada tarda ~25 s; si vence, el simulador prueba con OTRO
      // modelo que el que atiende (22-dic-2026, dos vueltas perdidas así).
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 90_000 },
    );
  } catch (error) {
    return { ok: false, variables: {}, deriva: [], motivo: mensajeDeFallo(error) };
  }

  let todas;
  try {
    todas = JSON.parse(crudo);
  } catch {
    return { ok: false, variables: {}, deriva: [], motivo: "railway no devolvió JSON" };
  }

  const variables = {};
  const deriva = [];
  for (const [clave, valor] of Object.entries(todas)) {
    if (calza(LISTA_BLANCA, clave)) variables[clave] = String(valor);
    else if (!calza(IGNORADAS, clave)) deriva.push(clave);
  }
  return { ok: true, variables, deriva };
}

function mensajeDeFallo(error) {
  const texto = `${error?.stderr ?? ""}${error?.message ?? ""}`;
  if (/not found|ENOENT/i.test(texto)) return "el CLI de Railway no está instalado";
  if (/Unauthorized|login/i.test(texto)) return "el CLI de Railway no tiene sesión (railway login)";
  if (/not linked|No linked project/i.test(texto)) return "esta carpeta no está enlazada a un proyecto (railway link)";
  return (texto.trim().split("\n")[0] || "error desconocido").slice(0, 160);
}

/**
 * Variables que el simulador DEFINE ÉL MISMO, porque son justo las que lo
 * hacen un simulador: la base desechable, la Graph de mentira, la foto del
 * catálogo. No se copian de producción ni son deriva.
 */
/**
 * Con qué corre el simulador CADA PERFIL (R-36, `npm run sim -- --perfil <id>`).
 *
 *  · `entorno`/`servicio`: de qué servicio de Railway se copian configuración y
 *    variables. `null` = el cliente todavía no tiene servicio: la base se
 *    siembra con `seed-negocio.ts` y solo los MODELOS (`OPENAI_*`) se toman del
 *    servicio de Depot, porque de algo hay que cobrar los tokens de prueba.
 *  · `catalogo`: de dónde sale el inventario. `contifico` es lo de hoy (la foto
 *    del catálogo); `archivo` es el camino de Fénix: no se levanta el Contífico
 *    de mentira ni se exportan `CONTIFICO_*`, y el Excel/CSV se sube con
 *    `--catalogo-archivo` por `POST /api/catalog/import`.
 */
export const PERFILES_SIM = {
  depot: { entorno: "Depot_Tire", servicio: "AutoVenta", catalogo: "contifico" },
  ejemplo: { entorno: null, servicio: null, catalogo: "archivo" },
  // Servicio creado el 5-nov-2026 (R-41). Su base se lee de app/.env.sim.mundillantas.
  // El servicio se renombró a «Competimotors» el 17-nov-2026; con el nombre viejo el simulador no alineaba los AI_*.
  mundillantas: { entorno: "Depot_Tire", servicio: "Competimotors", catalogo: "archivo" },
};

/** El perfil pedido con `--perfil`. Uno desconocido NO arranca, a propósito. */
export function perfilDeSimulacion(id) {
  const perfil = PERFILES_SIM[id];
  if (!perfil) {
    throw new Error(
      `--perfil "${id}" no existe. Perfiles del simulador: ${Object.keys(PERFILES_SIM).join(", ")}.`,
    );
  }
  return perfil;
}

/** Todo lo que conecta al bot con un inventario: Contífico y la hoja de Google. */
const FUENTES_DE_CATALOGO = [
  /^CONTIFICO_/, /^CATALOG_SHEET_ID$/, /^GOOGLE_(SERVICE_ACCOUNT_EMAIL|PRIVATE_KEY)$/,
];

/**
 * El entorno sin las fuentes de catálogo que traiga el `.env` o la terminal.
 *
 * Para un perfil con catálogo por archivo no basta con no exportarlas: con
 * `--env-file app/.env` (lo normal en un worktree) la clave real de Depot viajaba
 * adentro, y el bot de OTRO negocio bajaba y ofrecía el inventario de Depot. El
 * humo del perfil ejemplo falló por eso el 24-dic-2026: la descarga tardaba ~27 s
 * y dejaba de esperar antes de que contestara el agente.
 */
export function sinCatalogoAjeno(entorno) {
  return Object.fromEntries(Object.entries(entorno).filter(([clave]) => !calza(FUENTES_DE_CATALOGO, clave)));
}

export const DEFINIDAS_POR_EL_SIM = [
  "DATABASE_URL", "PGSSL", "PGUSER", "PORT",
  "OPENAI_API_KEY", "OPENAI_API_KEY_SIM", "OPENAI_BASE_URL", "OPENAI_ADMIN_KEY",
  // Claude: la clave de pruebas sale de app/.env.sim, nunca del servicio.
  "ANTHROPIC_API_KEY", "ANTHROPIC_API_KEY_SIM",
  "GRAPH_BASE_URL", "CONTIFICO_BASE_URL", "CONTIFICO_API_KEY", "CONTIFICO_TOKEN", "CONTIFICO_FACTURAS_API_KEY",
  // El catálogo lo sirve el simulador desde su foto, y lo resincroniza rápido
  // para que el stock que se fuerza en pantalla entre en segundos. El respaldo
  // por Google Sheets queda apagado a propósito: la foto es la única fuente.
  "CONTIFICO_CATALOG_SYNC_INTERVAL_MS", "CATALOG_SYNC_INTERVAL_MS",
  "CATALOG_SHEET_ID", "GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_PRIVATE_KEY",
  "WHATSAPP_TOKEN", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_PHONE_ID",
  "SELLER_PHONE", "ADMIN_KEY", "OWNER_KEY",
  "INTERBOT_USERNAME", "INTERBOT_PASSWORD",
  "NODE_ENV", "SEED_WIPE",
];
