/**
 * LA LISTA DE PEDIDO POR EL PANEL, CONTRA UN POSTGRES DE VERDAD (4-dic-2026).
 *
 * Una subida vale para Competimotor y Mundillantas: el panel que la recibe la
 * guarda, el bot la usa sin reinicio y se la reenvía a la marca hermana por el
 * puente (`MARCA_HERMANA_URL` + `MARCA_HERMANA_KEY`). La que llega de la
 * hermana (`?desdeHermana=1`) no se reenvía otra vez.
 */
import express from "express";
import ExcelJS from "exceljs";
import { readFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.NEGOCIO = "mundillantas";
delete process.env.IDENTIDAD;
process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.SELLER_PHONE ||= "593000000000";
process.env.GRAPH_BASE_URL ||= "http://127.0.0.1:9";
delete process.env.CONTIFICO_API_KEY;
delete process.env.CATALOG_SHEET_ID;
const ADMIN_KEY = "clave-de-prueba-lista-pedido";
process.env.ADMIN_KEY = ADMIN_KEY;
process.env.NODE_ENV = "test";

const BASE = `autoventa_lista_pedido_${process.pid}`;
process.env.DATABASE_URL = `postgresql://manue@localhost/${BASE}`;
const admin = postgres("postgresql://manue@localhost/postgres", { prepare: false, max: 1 });
await admin.unsafe(`drop database if exists ${BASE}`);
await admin.unsafe(`create database ${BASE}`);
await admin.end();

// La marca hermana de mentira: anota lo que le llega.
const recibidas: Array<{ metodo: string; url: string; clave: string | undefined; bytes: number }> = [];
const hermana = express();
hermana.use(express.raw({ type: "*/*", limit: "5mb" }));
hermana.all("/api/*", (req, res) => {
  recibidas.push({ metodo: req.method, url: req.url, clave: req.header("x-admin-key"), bytes: Buffer.isBuffer(req.body) ? req.body.length : 0 });
  res.json({ ok: true });
});
let servidorHermana: Server;
await new Promise<void>((r) => { servidorHermana = hermana.listen(0, "127.0.0.1", () => r()); });
process.env.MARCA_HERMANA_URL = `http://127.0.0.1:${(servidorHermana!.address() as AddressInfo).port}`;
process.env.MARCA_HERMANA_KEY = "clave-de-la-hermana";

const { sql } = await import("../src/db/client.js");
const { ensureSchema } = await import("../src/db/schema.js");
const { createAdminRouter } = await import("../src/server/admin.js");
const catalog = await import("../src/services/catalog.js");

const FENIX = readFileSync(fileURLToPath(new URL("./fixtures/inventario-fenix-reporte.xls", import.meta.url)));

/** Un Excel con la forma de la lista de Carlos. */
async function listaXlsx(filas: string[][]): Promise<Buffer> {
  const libro = new ExcelJS.Workbook();
  const hoja = libro.addWorksheet("Hoja1");
  hoja.addRow(["LISTA DE PRECIOS "]);
  hoja.addRow(["RIN", "RIN", "MEDIDA", "MARCA", "DESCRIPCION ", "EXISTENCIA", "", "", "PRECIO A", "PRECIO B", "PRECIO C", "PRECIO D"]);
  for (const f of filas) hoja.addRow(f.map((c, i) => (i >= 5 && c !== "" && !Number.isNaN(Number(c)) ? Number(c) : c)));
  return Buffer.from(await libro.xlsx.writeBuffer());
}

let server: Server;
let baseUrl: string;
const headers = { "x-admin-key": ADMIN_KEY };

beforeAll(async () => {
  await ensureSchema();
  const app = express();
  app.use(express.json());
  app.use("/api", createAdminRouter());
  await new Promise<void>((listo) => { server = app.listen(0, () => listo()); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const r = await fetch(`${baseUrl}/api/catalog/import?nombre=fenix.xls`, {
    method: "POST", headers: { ...headers, "content-type": "application/octet-stream" }, body: new Uint8Array(FENIX),
  });
  expect(r.ok).toBe(true);
});

afterAll(async () => {
  await new Promise((r) => server?.close(r));
  await new Promise((r) => servidorHermana?.close(r));
  await sql.end({ timeout: 5 });
  const a = postgres("postgresql://manue@localhost/postgres", { prepare: false, max: 1 });
  await a.unsafe(`drop database if exists ${BASE} with (force)`);
  await a.end();
});

describe("subir la lista de pedido en el panel", () => {
  it("se guarda, el bot la usa al momento y se reenvía a la marca hermana", async () => {
    const cuerpo = await listaXlsx([
      ["RIN", "16", "225/65", "TRIANGLE", "TR652", "79.5", "318", "", "111.3", "105.735", "99.375", "95.4"],
      ["RIN", "17", "205/50", "MAZZINI", "ECO607", "54", "216", "", "75.6", "71.82", "67.5", "64.8"],
      ["RIN", "22.5", "295/80", "FRONWAY", "HD919", "", "244", "", "", "", "", ""],
    ]);
    const r = await fetch(`${baseUrl}/api/catalog/pedido/import?nombre=${encodeURIComponent("LISTA MAYORISTA.xlsx")}`, {
      method: "POST", headers: { ...headers, "content-type": "application/octet-stream" }, body: new Uint8Array(cuerpo),
    });
    const dato = (await r.json()) as Record<string, unknown>;
    expect(r.status, JSON.stringify(dato)).toBe(200);
    expect(dato).toMatchObject({ ok: true, llantas: 2, mismoArchivo: false, hermana: { ok: true } });

    // El bot ya la ve (sin reinicio): 225/65R16 no está en el Fénix de muestra.
    const enLaMedida = catalog.searchBySize({ width: 225, aspect: 65, rim: 16 });
    expect(enLaMedida.map((i) => `${i.brand} ${i.design} ${i.minimumPriceWithTax}`)).toEqual(["TRIANGLE TR652 105.74"]);

    // La hermana recibió el mismo archivo, con su clave y marcado para no rebotar.
    expect(recibidas).toHaveLength(1);
    expect(recibidas[0]).toMatchObject({ metodo: "POST", clave: "clave-de-la-hermana", bytes: cuerpo.length });
    expect(recibidas[0].url).toMatch(/^\/api\/catalog\/pedido\/import\?desdeHermana=1&nombre=LISTA%20MAYORISTA\.xlsx$/);

    const estado = (await (await fetch(`${baseUrl}/api/catalog/pedido`, { headers })).json()) as Record<string, any>;
    expect(estado.habilitada).toBe(true);
    expect(estado.lista).toMatchObject({ nombreArchivo: "LISTA MAYORISTA.xlsx", llantas: 2 });
    expect(estado.lista.descartadas[0].motivo).toMatch(/sin Precio B o Precio C/);
  });

  it("la que llega de la hermana no se reenvía (no rebota entre las dos)", async () => {
    recibidas.length = 0;
    const cuerpo = await listaXlsx([["RIN", "16", "225/65", "TRIANGLE", "TR652", "79.5", "318", "", "111.3", "105.735", "99.375", "95.4"]]);
    const r = await fetch(`${baseUrl}/api/catalog/pedido/import?desdeHermana=1&nombre=x.xlsx`, {
      method: "POST", headers: { ...headers, "content-type": "application/octet-stream" }, body: new Uint8Array(cuerpo),
    });
    expect(((await r.json()) as Record<string, unknown>).hermana).toBeNull();
    expect(recibidas).toHaveLength(0);
  });

  it("un archivo que no es la lista se rechaza y la cargada sigue", async () => {
    const r = await fetch(`${baseUrl}/api/catalog/pedido/import?nombre=fenix.xls`, {
      method: "POST", headers: { ...headers, "content-type": "application/octet-stream" }, body: new Uint8Array(FENIX),
    });
    expect(r.status).toBe(400);
    expect(((await r.json()) as { error: string }).error).toMatch(/PRECIO B/);
    expect(catalog.searchBySize({ width: 225, aspect: 65, rim: 16 })).toHaveLength(1);
  });

  it("quitarla la quita en las dos marcas", async () => {
    recibidas.length = 0;
    const r = await fetch(`${baseUrl}/api/catalog/pedido`, { method: "DELETE", headers });
    expect(r.ok).toBe(true);
    expect(catalog.searchBySize({ width: 225, aspect: 65, rim: 16 })).toHaveLength(0);
    expect(recibidas).toEqual([expect.objectContaining({ metodo: "DELETE", url: "/api/catalog/pedido?desdeHermana=1" })]);
  });
});
