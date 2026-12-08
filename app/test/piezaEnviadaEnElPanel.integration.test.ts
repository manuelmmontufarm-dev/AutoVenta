/**
 * EL PANEL MUESTRA LA PIEZA QUE SALIÓ (Competimotor, conv 3600, 8-dic-2026).
 *
 * A las 08:42 el cliente recibió la lámina con la Tourador y la Kenda KR601. A
 * las 10:23 subieron el Excel de Fénix sin la KR601 y el panel, que redibujaba
 * la pieza con el catálogo de ese momento, mostraba «UNA OPCIÓN PARA SU
 * MEDIDA». Manuel: «aquí le mando dos opciones pero en las opciones enviadas
 * solo le paso una foto». Ahora la pieza enviada se guarda y el panel sirve esa.
 * Se levanta el router de verdad contra Postgres de verdad.
 */
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import postgres from "postgres";
import { Resvg } from "@resvg/resvg-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.GRAPH_BASE_URL ||= "http://127.0.0.1:9";
const ADMIN_KEY = "clave-de-prueba-pieza";
process.env.ADMIN_KEY = ADMIN_KEY;
process.env.NODE_ENV = "test";

const BASE = `autoventa_piezaenviada_${process.pid}`;
const ADMIN_URL = `postgresql://${process.env.USER}@localhost/postgres`;
process.env.DATABASE_URL = `postgresql://${process.env.USER}@localhost/${BASE}`;

const admin = postgres(ADMIN_URL, { prepare: false, max: 1 });
await admin.unsafe(`drop database if exists ${BASE}`);
await admin.unsafe(`create database ${BASE}`);
await admin.end();

const { sql } = await import("../src/db/client.js");
const { ensureSchema } = await import("../src/db/schema.js");
const { createAdminRouter } = await import("../src/server/admin.js");
const { fijarCatalogoParaPruebas } = await import("../src/services/catalog.js");
const { normalizeContificoProduct } = await import("../src/domain/catalog.js");
const { guardarMedio } = await import("../src/services/mediosDelChat.js");
const { medidasDelPng, olvidarPiezas, piezaParaGuardar, ANCHO_PIEZA_GUARDADA } = await import("../src/services/piezasDelChat.js");

let server: Server;
let baseUrl: string;
let conversacion = 0;

const pngDe = (ancho: number, alto: number, color: string): Buffer =>
  Buffer.from(new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${ancho}" height="${alto}"><rect width="100%" height="100%" fill="${color}"/></svg>`).render().asPng());

const pedirPieza = async (id: number, chica = false): Promise<Buffer> => {
  const r = await fetch(`${baseUrl}/api/hub/messages/${id}/pieza.png${chica ? "?chica=1" : ""}`, { headers: { "x-admin-key": ADMIN_KEY } });
  expect(r.status).toBe(200);
  return Buffer.from(await r.arrayBuffer());
};

const laminaDeOpciones = async (wamid: string) => {
  const [m] = await sql<{ id: number }[]>`
    insert into messages (conversation_id, cycle, direction, role, content, wa_message_id, type, author_kind, status, metadata)
    values (${conversacion}, 1, 'outbound', 'assistant', 'Opciones enviadas: KENDA KR601 · TOURADOR X FORCE A/T II BZ', ${wamid}, 'image', 'bot', 'sent',
      ${sql.json({ piece: "options", codes: ["A0273", "TOU-015"], sizeLabel: "235/75R15" })})
    returning id
  `;
  return Number(m.id);
};

beforeAll(async () => {
  await ensureSchema();
  // El catálogo de DESPUÉS de la subida de las 10:23: la KR601 ya no está.
  fijarCatalogoParaPruebas([
    normalizeContificoProduct({
      id: "TOU-015", codigo: "TOU-015", nombre: "TOURADOR 235/75R15 X FORCE A/T II 109T XL/BZ", marca_nombre: "TOURADOR",
      estado: "A", tipo: "P", pvp1: 94.77, porcentaje_iva: 15, cantidad_stock: 50,
    }, "pvp1")!,
  ]);
  const [c] = await sql<{ id: number }[]>`
    insert into conversations (phone, name, status, stage, current_cycle, tire_size)
    values ('593990003600', 'CarKleer', 'open', 'nuevo', 1, '235/75R15') returning id
  `;
  conversacion = Number(c.id);
  const servidor = express();
  servidor.use(express.json());
  servidor.use("/api", createAdminRouter());
  server = await new Promise<Server>((listo) => {
    const s = servidor.listen(0, () => listo(s));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 60_000);

afterAll(async () => {
  await new Promise<void>((listo) => server.close(() => listo()));
  await sql.end();
  const cierre = postgres(ADMIN_URL, { prepare: false, max: 1 });
  await cierre.unsafe(`drop database if exists ${BASE}`);
  await cierre.end();
});

describe("la lámina del panel es la que recibió el cliente (conv 3600)", () => {
  it("con la pieza guardada, el panel sirve ESA aunque una llanta ya no esté en el catálogo", async () => {
    olvidarPiezas();
    const id = await laminaDeOpciones("wamid.CONV3600");
    // Lo que salió: una «lámina» reconocible (1456 px de ancho, como la diaNoche a escala 2).
    const enviada = pngDe(1456, 1800, "#123456");
    await guardarMedio({ waMessageId: "wamid.CONV3600", conversationId: conversacion, kind: "image", mime: "image/png", bytes: piezaParaGuardar(enviada) });

    const grande = await pedirPieza(id);
    expect(medidasDelPng(grande)).toEqual({ ancho: ANCHO_PIEZA_GUARDADA, alto: Math.round(1800 * ANCHO_PIEZA_GUARDADA / 1456) });
    const chica = await pedirPieza(id, true);
    expect(medidasDelPng(chica)?.ancho).toBe(560);
  }, 60_000);

  it("una pieza vieja, sin guardar, se sigue redibujando como antes", async () => {
    olvidarPiezas();
    const id = await laminaDeOpciones("wamid.VIEJA");
    const png = await pedirPieza(id);
    expect(medidasDelPng(png)?.ancho).not.toBe(ANCHO_PIEZA_GUARDADA);
  }, 60_000);

  it("guardar achica la pieza a 900 px (un tercio del peso) y no agranda una chica", () => {
    expect(medidasDelPng(piezaParaGuardar(pngDe(1456, 1800, "#c8102e")))?.ancho).toBe(900);
    const chica = pngDe(600, 400, "#c8102e");
    expect(piezaParaGuardar(chica)).toBe(chica);
  });
});
