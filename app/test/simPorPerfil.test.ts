import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PERFILES_SIM, perfilDeSimulacion, sinCatalogoAjeno } from "../scripts/sim/lib/entorno-prod.mjs";

/**
 * R-36 — el simulador puede correr como OTRO cliente (`--perfil <id>`).
 *
 * La tabla de perfiles vive en `lib/entorno-prod.mjs` y estas pruebas la fijan:
 * Depot sigue siendo EXACTAMENTE lo de hoy (su entorno de Railway y el catálogo
 * de Contífico), los perfiles sin servicio corren con semilla y catálogo por
 * archivo, y un `--perfil` desconocido no arranca. Las partes que necesitan
 * procesos vivos se cubren con `npm run sim -- --perfil ejemplo --humo`; acá se
 * fija, estático como en `simuladorFidelidad`, que `sim.mjs` consulta la tabla
 * y no exporta Contífico cuando el catálogo es por archivo.
 */
describe("simulador · perfiles (R-36)", () => {
  it("depot es lo de hoy: Railway Depot_Tire/AutoVenta y catálogo de Contífico", () => {
    expect(perfilDeSimulacion("depot")).toEqual({
      entorno: "Depot_Tire",
      servicio: "AutoVenta",
      catalogo: "contifico",
    });
  });

  it("ejemplo corre sin servicio y con catálogo por archivo", () => {
    const perfil = perfilDeSimulacion("ejemplo");
    expect(perfil.servicio).toBeNull();
    expect(perfil.catalogo).toBe("archivo");
  });

  it("mundillantas copia su servicio de Railway (creado el 5-nov, renombrado «Competimotors» el 17-nov) y su catálogo es por archivo", () => {
    expect(perfilDeSimulacion("mundillantas")).toEqual({
      entorno: "Depot_Tire",
      servicio: "Competimotors",
      catalogo: "archivo",
    });
  });

  it("un --perfil desconocido no arranca, y el error lista los que existen", () => {
    expect(() => perfilDeSimulacion("depo")).toThrowError(/no existe/);
    expect(() => perfilDeSimulacion("depo")).toThrowError(/depot/);
  });

  it("todo perfil de la tabla declara catálogo contifico o archivo", () => {
    for (const [id, perfil] of Object.entries(PERFILES_SIM)) {
      expect(["contifico", "archivo"], id).toContain(perfil.catalogo);
    }
  });
});

/**
 * 24-dic-2026: el humo del perfil ejemplo estaba en rojo con `--env-file app/.env`.
 * No exportar las `CONTIFICO_*` no alcanzaba: la clave REAL de Depot llegaba igual
 * dentro del `.env`, el bot de otro negocio bajaba el inventario de Depot (~27 s) y
 * el humo se cansaba de esperar antes de que contestara el agente.
 */
describe("simulador · un perfil con catálogo por archivo no hereda el inventario de nadie", () => {
  it("quita del .env toda fuente de catálogo y deja lo demás como estaba", () => {
    const env = {
      CONTIFICO_API_KEY: "real", CONTIFICO_TOKEN: "real", CONTIFICO_FACTURAS_API_KEY: "real",
      CONTIFICO_BASE_URL: "https://api.contifico.com/sistema/api/v2",
      CATALOG_SHEET_ID: "hoja", GOOGLE_SERVICE_ACCOUNT_EMAIL: "a@b", GOOGLE_PRIVATE_KEY: "real",
      DATABASE_URL: "postgresql://x", OPENAI_MODEL: "gpt-5.5",
    };
    expect(sinCatalogoAjeno(env)).toEqual({ DATABASE_URL: "postgresql://x", OPENAI_MODEL: "gpt-5.5" });
    // No toca el original: Depot sigue leyendo su clave del mismo objeto.
    expect(env.CONTIFICO_API_KEY).toBe("real");
  });

  it("sim.mjs lo aplica al armar el entorno, antes de migrar, sembrar o arrancar el bot", () => {
    const sim = readFileSync(resolve(__dirname, "../scripts/sim/sim.mjs"), "utf8");
    expect(sim).toContain("const env = CATALOGO_POR_ARCHIVO ? sinCatalogoAjeno(envLeido) : envLeido;");
  });
});

describe("simulador · sim.mjs usa la tabla (fijaciones estáticas)", () => {
  const sim = readFileSync(resolve(__dirname, "../scripts/sim/sim.mjs"), "utf8");

  it("resuelve --perfil con perfilDeSimulacion (un id desconocido lanza)", () => {
    expect(sim).toContain('valor("perfil", null)');
    expect(sim).toContain("perfilDeSimulacion(PERFIL)");
  });

  it("con catálogo por archivo no exporta CONTIFICO_* ni levanta el doble", () => {
    // El bloque de variables de Contífico del spawn está detrás de la bandera.
    expect(sim).toContain("...(CATALOGO_POR_ARCHIVO ? {} : {");
    // Y el doble de Contífico solo se levanta en el camino sin archivo.
    expect(sim).toMatch(/if \(CATALOGO_POR_ARCHIVO\) \{[\s\S]*?\} else \{[\s\S]*?levantarContificoSim/);
  });

  it("NEGOCIO del perfil se pone después de las variables copiadas", () => {
    // Desde el 3-dic-2026 `NEGOCIO` viaja junto con la marca (`--identidad`)
    // en `ENTORNO_DEL_PERFIL`, que se arma una sola vez.
    expect(sim).toContain("const ENTORNO_DEL_PERFIL = { ...(PERFIL ? { NEGOCIO: PERFIL } : {}), ...(IDENTIDAD ? { IDENTIDAD } : {}) };");
    // `lastIndexOf`: la misma expresión aparece antes en el paso de migración.
    const copiadas = sim.indexOf("...modelosAlineados");
    const negocioDelPerfil = sim.lastIndexOf("...ENTORNO_DEL_PERFIL");
    expect(copiadas).toBeGreaterThan(-1);
    expect(negocioDelPerfil).toBeGreaterThan(copiadas);
  });

  it("--identidad elige la marca del perfil y pisa la IDENTIDAD copiada del servicio", () => {
    expect(sim).toContain('valor("identidad", null)');
    // Sin perfil no hay marca que elegir.
    expect(sim).toContain("if (IDENTIDAD && !PERFIL) throw new Error(");
    // Migración, semilla y bot reciben el mismo entorno del perfil.
    expect(sim.split("...ENTORNO_DEL_PERFIL").length - 1).toBe(3);
    // Cada marca en su base: no se pisa la de la otra.
    expect(sim).toContain("`autoventa_sim_${PERFIL}${IDENTIDAD ? `_${IDENTIDAD}` : \"\"}`");
  });

  it("un perfil sin servicio corre la semilla; sin --perfil, el camino de hoy no cambia", () => {
    expect(sim).toContain("src/db/seed-negocio.ts");
    // El camino clásico sigue intacto: copia de producción y verificación.
    expect(sim).toContain("copiarConfiguracionDeProduccion(env.DATABASE_URL)");
    expect(sim).toContain("await verificarLaCopia()");
  });
});
