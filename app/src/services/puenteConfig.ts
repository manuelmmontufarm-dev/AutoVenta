/**
 * Dónde está el servicio de la marca hermana y con qué clave se le habla.
 * Vive aparte del puente del panel (`server/marcaHermana.ts`) para que los
 * servicios que solo necesitan la dirección —los avisos por la app— no
 * arrastren el servidor entero al importarla.
 */
export interface ConfigDelPuente {
  /** Origen del otro servicio, sin barra final: `https://otra.up.railway.app`. */
  url: string;
  /** La `ADMIN_KEY` del otro servicio. */
  clave: string;
}

export function configDelPuente(env: NodeJS.ProcessEnv = process.env): ConfigDelPuente | null {
  const url = (env.MARCA_HERMANA_URL ?? "").trim().replace(/\/+$/, "");
  const clave = (env.MARCA_HERMANA_KEY ?? "").trim();
  if (!url || !clave) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return { url: u.origin, clave };
  } catch {
    return null;
  }
}
