/**
 * El puente a la marca hermana (`/marca-hermana/api/*`).
 *
 * Con él Jenny y Manuel miran Competimotor y Mundillantas desde un solo panel.
 * Lo que se prueba acá es lo que se puede romper feo:
 *
 *  · que NO pase nadie sin el permiso (lo da soporte, usuario por usuario);
 *  · que la sesión del navegador nunca viaje al otro servicio, y que la clave
 *    del otro servicio nunca vuelva al navegador;
 *  · que no se pueda usar el puente para salir de `/api/` (el webhook, /venta);
 *  · que lo que es de cada panel (login, usuarios, notificaciones) no cruce;
 *  · que al otro lado llegue QUIÉN es, con su nivel, y que ese dato solo valga
 *    junto a la clave del servicio;
 *  · que el cuerpo (un Excel subido) y los eventos en vivo pasen tal cual.
 *
 * Se levanta el router de verdad con el `exigirCredencial` de verdad, contra un
 * «otro servicio» de mentira que anota lo que le llega. Sin Postgres.
 */
import express from "express";
import http, { type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// admin.ts y auth.ts congelan la clave al importarse: va ANTES del import dinámico.
const ADMIN_KEY = "clave-de-prueba-de-este-panel";
const CLAVE_HERMANA = "clave-del-otro-servicio";
process.env.ADMIN_KEY = ADMIN_KEY;
process.env.NODE_ENV = "test";
process.env.OPENAI_API_KEY ||= "test";
process.env.WHATSAPP_TOKEN ||= "test";
process.env.WHATSAPP_APP_SECRET ||= "test";
process.env.WHATSAPP_VERIFY_TOKEN ||= "test";
process.env.WHATSAPP_PHONE_ID ||= "test";
process.env.DATABASE_URL ||= "postgresql://localhost/autoventa_no_se_conecta";

const { exigirCredencial } = await import("../src/server/admin.js");
const { crearToken } = await import("../src/server/auth.js");
const { inyectarUsuariosHub, PERMISOS_COMPLETOS } = await import("../src/services/hubUsers.js");
const {
  CABECERA_PUENTE, CABECERA_USUARIO, codificarUsuario, configDelPuente, createPuenteRouter,
  destinoDelPuente, leerUsuarioDelPuente, marcasParaElPanel, olvidarNombreDeLaHermana, veredictoDeRuta,
} = await import("../src/server/marcaHermana.js");

interface Llegada { method: string; url: string; headers: http.IncomingHttpHeaders; body: Buffer }

const llegadas: Llegada[] = [];
let hermana: Server;
let panel: Server;
let urlHermana = "";
let urlPanel = "";
/** `null` = este panel no tiene otra marca conectada. */
let config: { url: string; clave: string } | null = null;

const leer = (req: IncomingMessage): Promise<Buffer> =>
  new Promise((resolve) => {
    const trozos: Buffer[] = [];
    req.on("data", (t: Buffer) => trozos.push(t));
    req.on("end", () => resolve(Buffer.concat(trozos)));
  });

const BASE = { email: null, claveCompartida: true, pinHash: null };

beforeAll(async () => {
  // El «otro servicio»: anota lo que llega y contesta según la ruta.
  hermana = http.createServer(async (req, res) => {
    const body = await leer(req);
    llegadas.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers, body });
    if (req.url === "/api/negocio") {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: "mundillantas", nombre: "Mundillantas" }));
      return;
    }
    if (req.url === "/api/hub/events") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      res.write("data: uno\n\n");
      // El segundo evento sale después: si el puente esperara al final, la
      // prueba recibiría los dos juntos o ninguno.
      setTimeout(() => res.end("data: dos\n\n"), 150);
      return;
    }
    if (req.url === "/api/hub/events-largo") {
      // Como el de verdad: no termina nunca por su cuenta.
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("data: abierto\n\n");
      return;
    }
    res.writeHead(req.url === "/api/no-existe" ? 404 : 200, {
      "content-type": "application/json",
      "set-cookie": "sesion=secreta",
      "access-control-allow-origin": "https://otro-panel.example",
    }).end(JSON.stringify({ ok: true, de: "hermana", recibido: body.length }));
  });
  await new Promise<void>((r) => hermana.listen(0, "127.0.0.1", r));
  urlHermana = `http://127.0.0.1:${(hermana.address() as AddressInfo).port}`;

  const app = express();
  // 40 ms en vez de 30 s: para probar que el permiso se vuelve a mirar.
  app.use("/marca-hermana/api", createPuenteRouter(exigirCredencial, () => config, 40));
  panel = app.listen(0, "127.0.0.1");
  await new Promise<void>((r) => panel.once("listening", r));
  urlPanel = `http://127.0.0.1:${(panel.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((r) => panel.close(r));
  await new Promise((r) => hermana.close(r));
});

beforeEach(() => {
  llegadas.length = 0;
  config = { url: urlHermana, clave: CLAVE_HERMANA };
  olvidarNombreDeLaHermana();
  inyectarUsuariosHub([
    { id: "manuel", nombre: "Manuel Montufar", rol: "admin", ...BASE, permisos: { ...PERMISOS_COMPLETOS } },
    { id: "jenny", nombre: "Jenny Paz", rol: "admin", ...BASE, permisos: { ...PERMISOS_COMPLETOS, verOtraMarca: true } },
    { id: "carlos", nombre: "Carlos", rol: "asesor", ...BASE, permisos: { ...PERMISOS_COMPLETOS } },
    { id: "maría.jose".normalize("NFD").replace(/[^a-z.]/g, ""), nombre: "María José", rol: "asesor", ...BASE, permisos: { ...PERMISOS_COMPLETOS, verOtraMarca: true } },
  ]);
});

const como = (id: string): Record<string, string> => ({ Authorization: `Bearer ${crearToken(id)}` });

describe("quién pasa por el puente", () => {
  it("sin otra marca conectada el puente no existe (Depot): 404, y nada sale", async () => {
    config = null;
    const r = await fetch(`${urlPanel}/marca-hermana/api/hub/tickets`, { headers: como("jenny") });
    expect(r.status).toBe(404);
    expect(r.headers.get(CABECERA_PUENTE)).toBe("cerrado");
    expect(llegadas).toHaveLength(0);
  });

  it("sin credencial: 401, y nada sale", async () => {
    const r = await fetch(`${urlPanel}/marca-hermana/api/hub/tickets`);
    expect(r.status).toBe(401);
    expect(llegadas).toHaveLength(0);
  });

  it("un usuario sin el permiso: 403 marcado como del puente, y nada sale", async () => {
    const r = await fetch(`${urlPanel}/marca-hermana/api/hub/tickets`, { headers: como("carlos") });
    expect(r.status).toBe(403);
    expect(r.headers.get(CABECERA_PUENTE)).toBe("cerrado");
    expect(((await r.json()) as { puente?: string }).puente).toBe("cerrado");
    expect(llegadas).toHaveLength(0);
  });

  it("el permiso nace apagado: «todo permitido» no incluye la otra marca", () => {
    expect(PERMISOS_COMPLETOS.verOtraMarca).toBe(false);
  });

  it("con el permiso pasa; soporte pasa siempre; la clave cruda también", async () => {
    for (const headers of [como("jenny"), como("manuel"), { "x-admin-key": ADMIN_KEY }]) {
      const r = await fetch(`${urlPanel}/marca-hermana/api/hub/tickets?mes=2026-12`, { headers });
      expect(r.status).toBe(200);
      expect(r.headers.get(CABECERA_PUENTE)).toBe("abierto");
    }
    expect(llegadas.map((l) => l.url)).toEqual(Array(3).fill("/api/hub/tickets?mes=2026-12"));
  });
});

describe("qué cruza y qué no", () => {
  it("al otro lado llega SU clave y quién pide; la sesión del navegador no viaja", async () => {
    await fetch(`${urlPanel}/marca-hermana/api/hub/metrics`, { headers: { ...como("jenny"), cookie: "a=b" } });
    const [l] = llegadas;
    expect(l.headers["x-admin-key"]).toBe(CLAVE_HERMANA);
    expect(l.headers.authorization).toBeUndefined();
    expect(l.headers.cookie).toBeUndefined();
    expect(leerUsuarioDelPuente(String(l.headers[CABECERA_USUARIO]))).toEqual({ id: "jenny", nombre: "Jenny Paz", rol: "admin" });
  });

  it("con la clave cruda no se inventa un usuario", async () => {
    await fetch(`${urlPanel}/marca-hermana/api/hub/metrics`, { headers: { "x-admin-key": ADMIN_KEY } });
    expect(llegadas[0].headers["x-admin-key"]).toBe(CLAVE_HERMANA);
    expect(llegadas[0].headers[CABECERA_USUARIO]).toBeUndefined();
  });

  it("de vuelta no llegan cookies ni el CORS del otro servicio; el estado sí", async () => {
    const r = await fetch(`${urlPanel}/marca-hermana/api/no-existe`, { headers: como("jenny") });
    expect(r.status).toBe(404);
    // Un 404 del OTRO servicio no es un «puente cerrado»: el panel no debe
    // devolver al usuario a su marca por eso.
    expect(r.headers.get(CABECERA_PUENTE)).toBe("abierto");
    expect(r.headers.get("set-cookie")).toBeNull();
    expect(r.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("el cuerpo pasa tal cual: un archivo subido llega byte por byte", async () => {
    const archivo = Buffer.from(Array.from({ length: 70_000 }, (_, i) => i % 251));
    const r = await fetch(`${urlPanel}/marca-hermana/api/catalog/import?nombre=stock.xls`, {
      method: "POST",
      headers: { ...como("jenny"), "content-type": "application/octet-stream" },
      body: archivo,
    });
    expect(((await r.json()) as { recibido: number }).recibido).toBe(archivo.length);
    expect(llegadas[0].method).toBe("POST");
    expect(llegadas[0].headers["content-type"]).toBe("application/octet-stream");
    expect(llegadas[0].body.equals(archivo)).toBe(true);
  });

  it("los eventos en vivo salen de a uno, no todos al final", async () => {
    const r = await fetch(`${urlPanel}/marca-hermana/api/hub/events`, { headers: como("jenny") });
    expect(r.headers.get("content-type")).toContain("text/event-stream");
    const lector = r.body!.getReader();
    const primero = new TextDecoder().decode((await lector.read()).value);
    expect(primero).toBe("data: uno\n\n");
    const segundo = new TextDecoder().decode((await lector.read()).value);
    expect(segundo).toBe("data: dos\n\n");
  });

  it("si le quitan el permiso con los eventos en vivo abiertos, se le cortan", async () => {
    const r = await fetch(`${urlPanel}/marca-hermana/api/hub/events-largo`, { headers: como("jenny") });
    const lector = r.body!.getReader();
    expect(new TextDecoder().decode((await lector.read()).value)).toBe("data: abierto\n\n");
    // Sigue abierto mientras tenga el permiso…
    const sigue = await Promise.race([lector.read().then(() => "cerrado"), new Promise((ok) => setTimeout(() => ok("abierto"), 150))]);
    expect(sigue).toBe("abierto");
  });

  it("…y con el permiso quitado, el siguiente vistazo lo cierra", async () => {
    const r = await fetch(`${urlPanel}/marca-hermana/api/hub/events-largo`, { headers: como("jenny") });
    const lector = r.body!.getReader();
    await lector.read();
    inyectarUsuariosHub([
      { id: "manuel", nombre: "Manuel Montufar", rol: "admin", ...BASE, permisos: { ...PERMISOS_COMPLETOS } },
      { id: "jenny", nombre: "Jenny Paz", rol: "admin", ...BASE, permisos: { ...PERMISOS_COMPLETOS, verOtraMarca: false } },
    ]);
    const fin = await Promise.race([
      lector.read().then((x) => (x.done ? "cerrado" : "dato"), () => "cerrado"),
      new Promise((ok) => setTimeout(() => ok("sigue abierto"), 1500)),
    ]);
    expect(fin).toBe("cerrado");
  });

  it.each([
    ["/auth/login", "POST"],
    ["/auth/users", "GET"],
    ["/hub-users", "GET"],
    ["/hub-users/jenny", "PATCH"],
    ["/HUB-USERS/jenny", "DELETE"],
    ["/hub/push/suscribir", "POST"],
    ["/marcas", "GET"],
  ])("lo que es de cada panel no cruza: %s", async (ruta, method) => {
    const r = await fetch(`${urlPanel}/marca-hermana/api${ruta}`, { method, headers: como("manuel") });
    expect(r.status).toBe(403);
    expect(llegadas).toHaveLength(0);
  });

  it("las credenciales de WhatsApp de la otra marca: solo soporte", async () => {
    expect((await fetch(`${urlPanel}/marca-hermana/api/channel`, { headers: como("jenny") })).status).toBe(403);
    expect(llegadas).toHaveLength(0);
    expect((await fetch(`${urlPanel}/marca-hermana/api/channel`, { headers: como("manuel") })).status).toBe(200);
    expect(llegadas).toHaveLength(1);
  });

  it("no sirve para salir de /api/: ni con `..` ni codificado", () => {
    const c = { url: "https://otra.example", clave: "x" };
    for (const mala of ["/../webhook", "/%2e%2e/webhook", "/hub/../../venta", "//evil.example/api/x", "/\\evil.example", "sin-barra"]) {
      expect(destinoDelPuente(c, mala), mala).toBeNull();
    }
    expect(destinoDelPuente(c, "/hub/tickets?mes=2026-12")?.href).toBe("https://otra.example/api/hub/tickets?mes=2026-12");
    // Un `..` que se queda dentro de /api/ se resuelve y se juzga YA resuelto.
    expect(destinoDelPuente(c, "/hub/../hub-users")?.pathname).toBe("/api/hub-users");
    expect(veredictoDeRuta("/hub-users")).toBe("de_cada_panel");
  });

  it("un `..` hacia el webhook del otro servicio se rechaza por HTTP y nada sale", async () => {
    // fetch() normaliza la URL antes de mandarla: se pide a mano.
    const estado = await new Promise<number>((resolve, reject) => {
      const { hostname, port } = new URL(urlPanel);
      // `path` crudo: con una URL, Node también la normaliza antes de mandarla.
      const req = http.request({ hostname, port, path: "/marca-hermana/api/%2e%2e/webhook", headers: como("jenny") }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on("error", reject);
      req.end();
    });
    expect(estado).toBe(400);
    expect(llegadas).toHaveLength(0);
  });

  it("si el otro servicio está caído: 502 «caido», no «cerrado» (el panel no pierde la selección)", async () => {
    config = { url: "http://127.0.0.1:9", clave: "x" };
    const r = await fetch(`${urlPanel}/marca-hermana/api/hub/tickets`, { headers: como("jenny") });
    expect(r.status).toBe(502);
    expect(r.headers.get(CABECERA_PUENTE)).toBe("caido");
  });
});

describe("del otro lado: quién es el que llega por el puente", () => {
  let otro: Server;
  let urlOtro = "";
  beforeAll(async () => {
    const app = express();
    app.get("/api/quien", exigirCredencial, (req, res) => res.json({ usuario: req.usuario ?? null }));
    otro = app.listen(0, "127.0.0.1");
    await new Promise<void>((r) => otro.once("listening", r));
    urlOtro = `http://127.0.0.1:${(otro.address() as AddressInfo).port}`;
  });
  afterAll(async () => { await new Promise((r) => otro.close(r)); });

  const quien = async (headers: Record<string, string>) => {
    const r = await fetch(`${urlOtro}/api/quien`, { headers });
    return { estado: r.status, usuario: r.ok ? ((await r.json()) as { usuario: unknown }).usuario : null };
  };
  const asesora = { id: "lucia", nombre: "Lucía Ñáñez", rol: "asesor" as const };

  it("con la clave del servicio, vale su nivel y su nombre (tildes incluidas)", async () => {
    expect(await quien({ "x-admin-key": ADMIN_KEY, [CABECERA_USUARIO]: codificarUsuario(asesora) }))
      .toEqual({ estado: 200, usuario: asesora });
  });

  it("SIN la clave, decir quién eres no abre nada", async () => {
    expect((await quien({ [CABECERA_USUARIO]: codificarUsuario({ ...asesora, rol: "admin" }) })).estado).toBe(401);
    expect((await quien({ "x-admin-key": "otra", [CABECERA_USUARIO]: codificarUsuario(asesora) })).estado).toBe(401);
  });

  it("un dato torcido se ignora: entra como clave cruda, sin usuario", async () => {
    for (const torcido of ["no-es-base64-json", Buffer.from(JSON.stringify({ id: "x", nombre: "X", rol: "dueño" })).toString("base64url"), Buffer.from("null").toString("base64url"), "a".repeat(700)]) {
      expect(await quien({ "x-admin-key": ADMIN_KEY, [CABECERA_USUARIO]: torcido })).toEqual({ estado: 200, usuario: null });
    }
  });
});

describe("lo que ve el selector del panel", () => {
  it("la configuración sale de las dos variables; falta una y no hay puente", () => {
    expect(configDelPuente({ MARCA_HERMANA_URL: "https://otra.up.railway.app/", MARCA_HERMANA_KEY: " k " })).toEqual({ url: "https://otra.up.railway.app", clave: "k" });
    expect(configDelPuente({ MARCA_HERMANA_URL: "https://otra.up.railway.app" })).toBeNull();
    expect(configDelPuente({ MARCA_HERMANA_KEY: "k" })).toBeNull();
    expect(configDelPuente({ MARCA_HERMANA_URL: "ftp://otra", MARCA_HERMANA_KEY: "k" })).toBeNull();
    expect(configDelPuente({ MARCA_HERMANA_URL: "no es una url", MARCA_HERMANA_KEY: "k" })).toBeNull();
  });

  const env = () => ({ MARCA_HERMANA_URL: urlHermana, MARCA_HERMANA_KEY: CLAVE_HERMANA });

  it("a quien tiene el permiso le dice el nombre de la otra marca (se lo pregunta a ella)", async () => {
    const m = await marcasParaElPanel({ id: "jenny", nombre: "Jenny Paz", rol: "admin" }, env());
    expect(m.hermana).toEqual({ nombre: "Mundillantas" });
    expect(m.configurada).toBe(true);
    expect(m.daElPermiso).toBe(false);
    expect(llegadas[0].headers["x-admin-key"]).toBe(CLAVE_HERMANA);
  });

  it("a quien NO lo tiene no le dice ni el nombre, y no le pregunta nada al otro servicio", async () => {
    const m = await marcasParaElPanel({ id: "carlos", nombre: "Carlos", rol: "asesor" }, env());
    expect(m.hermana).toBeNull();
    expect(llegadas).toHaveLength(0);
  });

  it("solo soporte (o la clave cruda) da el permiso", async () => {
    expect((await marcasParaElPanel({ id: "manuel", nombre: "Manuel Montufar", rol: "admin" }, env())).daElPermiso).toBe(true);
    expect((await marcasParaElPanel(undefined, env())).daElPermiso).toBe(true);
  });

  it("sin otra marca conectada: no hay selector", async () => {
    const m = await marcasParaElPanel({ id: "manuel", nombre: "Manuel Montufar", rol: "admin" }, {});
    expect(m).toMatchObject({ hermana: null, configurada: false });
  });
});
