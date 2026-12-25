import { useEffect, useState } from "react";

export type Route =
  | { vista: "inbox" }
  | { vista: "pipeline" }
  | { vista: "para-cerrar" }
  | { vista: "reactivacion" }
  | { vista: "dashboard" }
  | { vista: "neumo" }
  | { vista: "cotizador" }
  | { vista: "inventario" }
  | { vista: "promociones" }
  | { vista: "validar" }
  | { vista: "avisos" }
  | { vista: "ajustes" }
  | { vista: "settings" }
  // El resumen de las dos marcas (Competimotor + Mundillantas): `data/marca.ts`.
  | { vista: "las-dos"; sub?: string }
  | { vista: "ticket"; id: number };

function parse(): Route {
  const hash = window.location.hash.replace(/^#\/?/, "");
  const [seg, id] = hash.split("/");
  if (seg === "ticket" && id && !Number.isNaN(Number(id))) return { vista: "ticket", id: Number(id) };
  if (seg === "pipeline") return { vista: "pipeline" };
  if (seg === "para-cerrar") return { vista: "para-cerrar" };
  if (seg === "reactivacion") return { vista: "reactivacion" };
  if (seg === "neumo") return { vista: "neumo" };
  if (seg === "dashboard") return { vista: "dashboard" };
  if (seg === "cotizador") return { vista: "cotizador" };
  if (seg === "inventario") return { vista: "inventario" };
  if (seg === "promociones") return { vista: "promociones" };
  if (seg === "validar") return { vista: "validar" };
  if (seg === "avisos") return { vista: "avisos" };
  if (seg === "ajustes") return { vista: "ajustes" };
  if (seg === "settings") return { vista: "settings" };
  if (seg === "las-dos") return { vista: "las-dos", sub: id || undefined };
  return { vista: "inbox" };
}

export function navigate(to: string): void {
  window.location.hash = to.startsWith("#") ? to : `#/${to.replace(/^\//, "")}`;
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(parse);
  useEffect(() => {
    const onHash = () => setRoute(parse());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return route;
}
