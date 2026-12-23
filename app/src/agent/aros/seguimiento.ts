/**
 * Los seguimientos de quien se quedó mirando AROS: texto fijo, sin modelo. Los
 * de llantas hablan de medidas y pares, y sus candados corregirían «aros» a
 * algo que el cliente no pidió.
 */
import { dolares, medidaDelAro, precioDesde, todosLosArosDeVenta, type AroDeVenta } from "../../domain/arosDeVenta.js";
import { politica } from "../../negocio/politica.js";
import { yaPasoElDiaDeLaVisita } from "../../domain/fechaDeVisita.js";
import { leerEstadoDeAros, type EstadoDeAros } from "./estado.js";

/** «Juan Carlos» → «Juan»; un perfil sin letras («🔥») no saluda por el nombre. */
const primerNombre = (nombre: string | null | undefined): string | null => /^\p{L}{2,}/u.exec((nombre ?? "").trim())?.[0] ?? null;

export interface DatosDelSeguimiento { nombre: string | null; segundo: boolean; visita: string | null; aDistancia?: boolean }

export function textoDeSeguimientoDeAros(e: EstadoDeAros, d: DatosDelSeguimiento, lista: readonly AroDeVenta[] = todosLosArosDeVenta()): string {
  const hola = d.nombre ? `Hola ${d.nombre}` : "Hola";
  const visibles = lista.filter((a) => !a.oculto && a.juegos !== 0);
  const cotizado = e.cotizado ? visibles.find((a) => a.id === e.cotizado) ?? null : null;
  if (d.visita) return `${hola}, le esperamos ${d.visita} para sus aros 🛞 ¿Sigue en pie su visita?`;
  if (cotizado) {
    const aro = `los aros ${cotizado.codigo} (${medidaDelAro(cotizado)}, ${cotizado.acabado.toLowerCase()})`;
    return d.segundo
      ? `${hola}, si ${aro} no eran lo que buscaba, le muestro otros modelos o colores para su vehículo. ¿Le mando más opciones?`
      : d.aDistancia
        ? `${hola}, le quedó lista la cotización de ${aro}. Se los enviamos a su ciudad; el envío lo paga el cliente. ¿Quiere que un asesor le confirme el costo del envío? 🛞`
      : `${hola}, le quedó lista la cotización de ${aro}. En el local comprobamos que calcen en su vehículo antes de instalarlos. ¿Qué día le queda bien venir? 🛞`;
  }
  const vistos = e.mostrados.map((id) => visibles.find((a) => a.id === id)).filter((a): a is AroDeVenta => Boolean(a));
  const desde = Math.min(...vistos.map((a) => precioDesde(a) ?? Infinity));
  if (d.segundo) return `${hola}, tenemos más modelos de aros en otros colores y diseños${e.vehiculo ? ` para su ${e.vehiculo}` : ""}. ¿Le mando más opciones? 🛞`;
  if (!vistos.length) return `${hola}, ¿para qué vehículo busca los aros? Con la marca, el modelo y el año le mando opciones con foto y precio 🛞`;
  return e.vehiculo
    ? `${hola}, ¿le gustó alguno de los aros que le mostré${Number.isFinite(desde) ? `, desde ${dolares(desde)} el juego de 4` : ""}? Dígame cuál y le preparo la cotización 🛞`
    : `${hola}, para confirmarle cuáles aros van con los huecos de su vehículo, ¿me dice la marca, el modelo y el año? 🛞`;
}

/** El texto del seguimiento si el chat quedó en aros; null = el de llantas de siempre. */
export async function seguimientoDeAros(
  c: { id: number; current_cycle: number; name?: string | null; visit_date?: Date | string | null }, segundo: boolean,
): Promise<{ texto: string; estado: EstadoDeAros } | null> {
  if (!politica.vendeAros) return null;
  const estado = await leerEstadoDeAros(c.id);
  if (!estado) return null;
  const visita = c.visit_date ? new Date(c.visit_date) : null;
  const enTexto = visita && !yaPasoElDiaDeLaVisita(visita, new Date())
    ? `el ${visita.toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Guayaquil" }).replace(",", "")}` : null;
  const { porQueNoPasaPorElLocal } = await import("../../services/dondeEstaElCliente.js");
  const aDistancia = Boolean(await porQueNoPasaPorElLocal(c.id, c.current_cycle, null));
  const nombre = c.name?.trim() ? primerNombre(c.name) : null;
  return { texto: textoDeSeguimientoDeAros(estado, { nombre, segundo, visita: enTexto, aDistancia }), estado };
}
