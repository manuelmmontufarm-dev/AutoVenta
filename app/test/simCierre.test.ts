import { spawn } from "node:child_process";
import { once } from "node:events";
import { describe, expect, it } from "vitest";
import { cerrarProceso } from "../scripts/sim/lib/cerrar-proceso.mjs";

/**
 * 24-dic-2026: dos humos seguidos del perfil ejemplo chocaban («database is being
 * accessed by other users»). El simulador mandaba SIGTERM y seguía de largo; el bot
 * solo corta sus tareas con esa señal, el servidor HTTP lo dejaba vivo y se quedaba
 * con la base y el puerto de la corrida siguiente.
 */
const hijo = async (codigo: string) => {
  const p = spawn(process.execPath, ["-e", `${codigo}; setInterval(() => {}, 1000); console.log("listo")`], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  await once(p.stdout!, "data");
  return p;
};
const vive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

describe("simulador · al cerrar, el bot queda muerto", () => {
  it("mata al que no se muere con SIGTERM, y no vuelve antes de que haya muerto", async () => {
    const p = await hijo('process.on("SIGTERM", () => {})');
    await cerrarProceso(p, 200);
    expect(p.signalCode).toBe("SIGKILL");
    expect(vive(p.pid!)).toBe(false);
  });

  it("al que sí obedece no lo fuerza", async () => {
    const p = await hijo("");
    await cerrarProceso(p, 5000);
    expect(p.signalCode).toBe("SIGTERM");
  });

  it("sin proceso, o ya muerto, no hace nada", async () => {
    await cerrarProceso(undefined);
    const p = await hijo("");
    p.kill("SIGKILL");
    await once(p, "exit");
    await cerrarProceso(p);
    expect(p.signalCode).toBe("SIGKILL");
  });
});
