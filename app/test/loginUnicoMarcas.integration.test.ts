/**
 * Un solo login para Competimotor y Mundillantas (7-dic-2026).
 *
 * Carlos abrió el panel de Mundillantas y en el desplegable solo estaba Manuel:
 * cada servicio tenía su lista. Ahora el servicio con `USUARIOS_EN_LA_HERMANA=1`
 * lee y escribe la lista del otro. Aquí la «hermana» es un servidor falso con
 * la lista en memoria, y el router de verdad hace de Mundillantas.
 */
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.GRAPH_BASE_URL ||= "http://127.0.0.1:9";
process.env.DATABASE_URL ||= "postgresql://manue@localhost/postgres";
const ADMIN_KEY = "clave-de-mundillantas";
const CLAVE_HERMANA = "clave-de-competimotor";
process.env.ADMIN_KEY = ADMIN_KEY;
process.env.NODE_ENV = "test";

const { PERMISOS_COMPLETOS, crearHashDeClave, cargarUsuariosHub, duenaDeLosUsuarios, usuariosHub, listaCompartida } =
  await import("../src/services/hubUsers.js");

// ── La hermana falsa (Competimotor) ─────────────────────────────────────────
const base = { permisos: { ...PERMISOS_COMPLETOS }, claveCompartida: false, invitacionHash: null };
let listaDeLaHermana: Record<string, unknown>[] = [
  { id: "manuel", nombre: "Manuel Montufar", rol: "admin", ...base, email: null, claveCompartida: true, pinHash: null },
  { id: "carlos.romero", nombre: "Carlos Romero", rol: "asesor", ...base, email: "c@x.com", pinHash: crearHashDeClave("carlos-1234") },
  { id: "jenny", nombre: "Jenny Paz Alvarez", rol: "asesor", ...base, email: null, pinHash: null },
];
const pedidos: { metodo: string; clave?: string }[] = [];

let hermana: Server;
let mundi: Server;
let urlMundi: string;

beforeAll(async () => {
  const appHermana = express();
  appHermana.use(express.json());
  appHermana.all("/api/hub-users/compartidos", (req, res) => {
    pedidos.push({ metodo: req.method, clave: req.header("x-admin-key") });
    if (req.header("x-admin-key") !== CLAVE_HERMANA) return void res.status(401).json({ ok: false, error: "clave" });
    if (req.method === "PUT") listaDeLaHermana = (req.body as { usuarios: Record<string, unknown>[] }).usuarios;
    res.json({ ok: true, usuarios: listaDeLaHermana });
  });
  hermana = await new Promise<Server>((ok) => {
    const s = appHermana.listen(0, "127.0.0.1", () => ok(s));
  });
  process.env.MARCA_HERMANA_URL = `http://127.0.0.1:${(hermana.address() as AddressInfo).port}`;
  process.env.MARCA_HERMANA_KEY = CLAVE_HERMANA;
  process.env.USUARIOS_EN_LA_HERMANA = "1";

  const { createAdminRouter } = await import("../src/server/admin.js");
  const app = express();
  app.use("/api", createAdminRouter());
  mundi = await new Promise<Server>((ok) => {
    const s = app.listen(0, "127.0.0.1", () => ok(s));
  });
  urlMundi = `http://127.0.0.1:${(mundi.address() as AddressInfo).port}`;
  await cargarUsuariosHub();
});

afterAll(async () => {
  delete process.env.USUARIOS_EN_LA_HERMANA;
  delete process.env.MARCA_HERMANA_URL;
  delete process.env.MARCA_HERMANA_KEY;
  await new Promise((ok) => mundi?.close(ok));
  await new Promise((ok) => hermana?.close(ok));
});

async function post(ruta: string, cuerpo: unknown) {
  const r = await fetch(`${urlMundi}/api${ruta}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
}

describe("Mundillantas usa los usuarios de Competimotor", () => {
  it("solo con la bandera Y el puente configurado", () => {
    expect(duenaDeLosUsuarios({ MARCA_HERMANA_URL: "https://x.up.railway.app", MARCA_HERMANA_KEY: "k" })).toBeNull();
    expect(duenaDeLosUsuarios({ USUARIOS_EN_LA_HERMANA: "1" })).toBeNull();
    expect(duenaDeLosUsuarios({ USUARIOS_EN_LA_HERMANA: "1", MARCA_HERMANA_URL: "https://x.up.railway.app", MARCA_HERMANA_KEY: "k" }))
      .toEqual({ url: "https://x.up.railway.app", clave: "k" });
  });

  it("el desplegable del login muestra a los de Competimotor", async () => {
    const r = await fetch(`${urlMundi}/api/auth/users`);
    const body = (await r.json()) as { users: { id: string; pendiente: boolean }[] };
    expect(body.users.map((u) => u.id)).toEqual(["manuel", "carlos.romero", "jenny"]);
    expect(body.users.find((u) => u.id === "jenny")?.pendiente).toBe(true);
    // Se le pidió a la hermana con SU clave, no con la de este servicio.
    expect(pedidos.every((p) => p.clave === CLAVE_HERMANA)).toBe(true);
  });

  it("Carlos entra a Mundillantas con su clave de Competimotor", async () => {
    const bien = await post("/auth/login", { userId: "carlos.romero", pin: "carlos-1234" });
    expect(bien.status).toBe(200);
    expect(bien.body.token).toBeTruthy();
    const mal = await post("/auth/login", { userId: "carlos.romero", pin: "otra-cosa" });
    expect(mal.status).toBe(401);
  });

  it("activar una cuenta desde Mundillantas guarda la clave en Competimotor", async () => {
    const r = await post("/auth/activate", { userId: "jenny", email: "jenny@x.com", pin: "jenny-5678" });
    expect(r.status).toBe(200);
    const jenny = listaDeLaHermana.find((u) => u.id === "jenny");
    expect(jenny?.email).toBe("jenny@x.com");
    expect(typeof jenny?.pinHash).toBe("string");
    expect(pedidos.some((p) => p.metodo === "PUT")).toBe(true);
    // Y entra con esa clave.
    expect((await post("/auth/login", { userId: "jenny", pin: "jenny-5678" })).status).toBe(200);
  });

  it("si Competimotor no contesta, el login sigue con lo último que se supo", async () => {
    const antes = usuariosHub().map((u) => u.id);
    process.env.MARCA_HERMANA_URL = "http://127.0.0.1:9";
    await cargarUsuariosHub();
    expect(usuariosHub().map((u) => u.id)).toEqual(antes);
    process.env.MARCA_HERMANA_URL = `http://127.0.0.1:${(hermana.address() as AddressInfo).port}`;
  });

  it("un servicio que no es dueño no sirve su lista (evita el ida y vuelta infinito)", async () => {
    await expect(listaCompartida()).rejects.toThrow(/no es el dueño/);
  });

  it("la ruta compartida no se abre con sesión de usuario ni sin clave", async () => {
    const login = await post("/auth/login", { userId: "carlos.romero", pin: "carlos-1234" });
    const conSesion = await fetch(`${urlMundi}/api/hub-users/compartidos`, {
      headers: { authorization: `Bearer ${String(login.body.token)}` },
    });
    expect(conSesion.status).toBe(403);
    const sinNada = await fetch(`${urlMundi}/api/hub-users/compartidos`);
    expect(sinNada.status).toBe(401);
  });
});
