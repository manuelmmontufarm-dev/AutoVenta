/**
 * QUÉ ELIGIÓ EL CLIENTE — DUEÑO ÚNICO (auditoría 9-dic-2026, Sprint 2,
 * familia «Elige y sale otra cosa, o no sale»).
 *
 * Una sola decisión, pura, leída de HECHOS guardados al enviar: la lámina
 * (`codes`, `escalones`, `lista` en el orden en que se mostró), la posición
 * («la 2», el botón `opcion:N`), la marca o el modelo, el precio que se le
 * mostró, y la marca pedida que una elección posterior deja sin efecto.
 * Nunca se rearma con regex sobre lo que el bot escribió turnos atrás.
 *
 * La usan la ruta directa (`services/cotizarLoElegido.ts`) y el candado de
 * marca de `generar_cotizacion`. Los seguimientos (`services/followUps.ts`,
 * `laElegidaDespuesDeLaLamina` del Sprint 3) deberían leerla de acá.
 */
import { politica } from "../negocio/politica.js";
import { esDeLaMarcaPedida } from "./marcaPedida.js";
import { eleccionDeLaVitrina, type OpcionDeVitrina } from "./eleccionDeVitrina.js";
import {
  cantidadDelTexto, escalonContestado, esReferenciaPluralAlMenu, pideVariasOpciones, esLaListaNumerada,
} from "./salesIntent.js";
import { opcionPorPosicion, posicionElegida } from "./listaDeOpciones.js";
import { precioDeLaOpcionGuardada, type SegundaLlanta } from "./promocionDeTemporada.js";
import { preguntaCualLeCotizo, soloAcuseOCantidad } from "./ofertaAceptada.js";

/** Una opción de la lista guardada con la lámina (`metadata.lista`). */
export interface OpcionListada {
  codigo?: string | null;
  nombre?: string | null;
  precio_con_iva?: number | null;
  efectivo_con_iva?: number | null;
  segunda_llanta?: SegundaLlanta | null;
}

function opcionesDeLosEscalones(escalones: Escalones | null): OpcionListada[] {
  return [escalones?.economica, escalones?.equilibrada, escalones?.premium].filter((o): o is Escalon => Boolean(o?.codigo));
}

/**
 * EL PRECIO NOMBRADO ELIGE. Busca en el mensaje montos con centavos o con «$»
 * («110.40», «$136,85») y los compara con lo que la lista mostró: por llanta o
 * total, con tarjeta o en efectivo. Devuelve el código si el monto es de UNA
 * sola opción; si no calza o calza con varias, null (lo atiende el agente).
 */
export function opcionPorPrecio(
  texto: string,
  lista: readonly OpcionListada[],
  cantidad: number | null = null,
): string | null {
  const montos = [...(texto ?? "").matchAll(/(\$\s*)?(\d{2,4})(?:[.,](\d{1,2}))?(?!\d)/g)]
    .filter((m) => m[1] || m[3])
    .map((m) => Number(`${m[2]}.${m[3] ?? "0"}`))
    .filter((v) => v >= 20);
  if (!montos.length) return null;
  const veces = [1, cantidad ?? 4, 4].filter((v, i, a) => v > 0 && a.indexOf(v) === i);
  const calza = (o: OpcionListada) => [o.precio_con_iva, o.efectivo_con_iva]
    .filter((p): p is number => Number.isFinite(Number(p)) && Number(p) > 0)
    .some((p) => veces.some((c) => montos.some((v) => Math.abs(v - Math.round(Number(p) * c * 100) / 100) < 0.006)));
  const codigos = [...new Set(lista.filter((o) => o.codigo && calza(o)).map((o) => String(o.codigo)))];
  return codigos.length === 1 ? codigos[0] : null;
}

/**
 * LA MARCA PEDIDA DEJA DE MANDAR CUANDO EL CLIENTE ELIGIÓ OTRA DESPUÉS
 * (Mundillantas, chat 118, 9-dic-2026). Pidió «otra como Kenda», después tocó
 * la Falken y se le cotizó; al decir «No solo dos nomas» el candado de marca
 * pedida llevó la cotización de vuelta a la Kenda. La elección posterior (la
 * marca de la última cotización) gana; si es la misma marca, sigue.
 */
export function marcaPedidaQueSigueVigente(input: { marcaPedida: string | null; marcaElegidaDespues: string | null }): string | null {
  const { marcaPedida, marcaElegidaDespues } = input;
  if (!marcaPedida) return null;
  if (!marcaElegidaDespues) return marcaPedida;
  return esDeLaMarcaPedida(marcaElegidaDespues, marcaPedida) ? marcaPedida : null;
}

export interface Escalon { codigo?: string; nombre?: string; precio_con_iva?: number; segunda_llanta?: SegundaLlanta | null }
export type Escalones = Partial<Record<"economica" | "equilibrada" | "premium", Escalon | null>>;

function esPedidoDeAmbasOpcionesDe(texto: string, previousOutbound: string | null): boolean {
  return esReferenciaPluralAlMenu(texto, previousOutbound);
}

/** Cuántas llantas DISTINTAS trae la lámina (tres escalones con el mismo código son una). */
function opcionesDistintas(escalones: Escalones | null): number {
  return new Set([escalones?.economica, escalones?.equilibrada, escalones?.premium]
    .map((o) => o?.codigo).filter(Boolean)).size;
}

/** Puro: qué llanta señaló el cliente, o qué pregunta corresponde si señaló varias. */
export function loQueEligio(
  texto: string,
  previousOutbound: string | null,
  mensajeCitado: string | null | undefined,
  vitrina: readonly OpcionDeVitrina[],
  escalones: Escalones | null,
  /** Opciones del menú de cotizar que sigue sin contestar (`menuDeCotizarAbierto`); 0 si no hay. */
  menuAbierto = 0,
  /** La marca de la última cotización del ciclo, para «esa misma marca» (CM08). */
  marcaCotizada: string | null = null,
  /** La lista de la lámina tal como el cliente la vio (`metadata.lista`, `domain/listaMostrada.ts`). */
  lista: readonly OpcionListada[] | null = null,
): { codigo: string; etiqueta: string | null; posicion?: number } | { pregunta: string; menuSinElegir?: true; cantidad?: number } | { respuesta: string } | null {
  // «LAS DOS / LOS DOS VALORES» HABLA DE LA LÁMINA. Con el menú arriba basta
  // «las 2»; si nombra valores, precios u opciones vale aunque el menú haya
  // quedado atrás (12-sep, conv 3, 17:21: tras un reenvío, «Deme los dos
  // valores de la kenda» recotizó 2 llantas). Y si nombra una marca con dos
  // opciones en la lámina, son esas dos.
  if (escalones && (esReferenciaPluralAlMenu(texto, previousOutbound) || pideVariasOpciones(texto))) {
    const todas = [...new Map(
      [escalones.economica, escalones.equilibrada, escalones.premium]
        .filter((o): o is Escalon => Boolean(o?.codigo))
        .map((o) => [o.codigo, o]),
    ).values()];
    const minusculas = texto.toLowerCase();
    const marcas = [...new Set(vitrina.map((o) => o.marca.toUpperCase()).filter(Boolean))]
      .filter((marca) => new RegExp(`\\b${marca.toLowerCase()}\\b`).test(minusculas));
    const deLaMarca = marcas.length === 1
      ? todas.filter((o) => (o.nombre ?? "").toUpperCase().startsWith(marcas[0]))
      : todas;
    const linea = (o: Escalon) => {
      const precio = Number(o.precio_con_iva);
      // Con Black Friday guardado en la lámina, la cuenta; sin él, el «c/u».
      return `• *${o.nombre ?? "Opción"}*${Number.isFinite(precio)
        ? `: ${precioDeLaOpcionGuardada(politica.promocionDeTemporada, { precio_con_iva: precio, segunda_llanta: o.segunda_llanta }, { negrita: true })}`
        : ""}`;
    };
    const pideValores = pideVariasOpciones(texto);
    // Nombró una marca: van las de esa marca que hay en la lámina, sean dos o
    // una sola (simulador, 12-sep: con una sola Kenda en pantalla, «los dos
    // valores de la kenda» terminó en «¿se refiere a la opción 2?»).
    if (marcas.length === 1 && deLaMarca.length >= 1 && (pideValores || deLaMarca.length === 2)) {
      if (deLaMarca.length === 1) {
        return {
          respuesta: `De *${marcas[0]}* en las opciones que le envié hay una sola:\n${linea(deLaMarca[0])}\n¿Prefiere esa o alguna de las otras?`,
        };
      }
      return { respuesta: `Claro, estas son las de *${marcas[0]}*:\n${deLaMarca.map(linea).join("\n")}\n¿Cuál quiere que le cotice?` };
    }
    if (todas.length === 2 && (pideValores || esPedidoDeAmbasOpcionesDe(texto, previousOutbound))) {
      return { respuesta: `Claro, estas son las dos:\n${todas.map(linea).join("\n")}\n¿Cuál quiere que le cotice?` };
    }
    // Pidió los valores sin nombrar marca: los de toda la lámina.
    if (pideValores) {
      return { respuesta: `Claro, estos son los valores de las opciones:\n${todas.map(linea).join("\n")}\n¿Cuál quiere que le cotice?` };
    }
    return { pregunta: "¿Se refiere a la opción 2 o quiere que compare dos de las opciones?" };
  }
  // Con UNA sola llanta en la lámina no hubo menú: «Precio» pide el precio, no
  // elige el escalón «Costo» (auditoría 19-oct, chat 27992: así se firmó una
  // equivalente de otra medida sin que el cliente dijera que sí).
  const escalon = escalonContestado(texto, previousOutbound, mensajeCitado, { huboMenu: opcionesDistintas(escalones) >= 2 });
  if (escalon && escalones) {
    // Si lo último que dijimos fue la LISTA con precios, «2» es la posición 2 de
    // esa lista (`opcionPorPosicion`, dueño único), no un escalón: con dos
    // opciones no existe el del medio. Con el menú viejo sigue mandando el escalón.
    const n = posicionElegida(texto);
    const enLista = n !== null && esLaListaNumerada(mensajeCitado ?? previousOutbound);
    const porPosicion = enLista ? opcionPorPosicion({ escalones, ...(lista ? { lista } : {}) }, n) : null;
    // Con el menú viejo de dos opciones («1) Costo 2) Premium») el «2» pelado
    // también es la premium, no el escalón del medio que no existe.
    const dosDelMenuViejo = !porPosicion && escalon === "equilibrada" && n === 2 && !escalones.equilibrada?.codigo;
    const nivel = porPosicion?.escalon ?? (dosDelMenuViejo ? "premium" : escalon);
    const codigo = porPosicion?.codigo
      ?? escalones[nivel === "precio" ? "economica" : nivel]?.codigo;
    if (codigo && vitrina.some((o) => o.codigo === codigo)) {
      const etiqueta = nivel === "precio" ? "de costo" : nivel === "premium" ? "premium" : "de equilibrio";
      if (porPosicion && n !== null) return { codigo, etiqueta, posicion: n };
      return { codigo, etiqueta };
    }
  }
  // «SI ESA MISMA MARCA» (simulador Competimotor, 18-nov, CM08): cotizó la
  // FALKEN ZE310R en 225/65R17, el cliente corrigió a 235/65R17 y, con la
  // lámina nueva en pantalla (una sola Falken), dijo «si esa misma marca». La
  // marca es la de la cotización —un hecho de la base—, no una palabra de la
  // lámina: sin esto se le preguntaba «¿Cuál le cotizo, la 1, la 2 o la 3?».
  // Solo con UNA de esa marca en pantalla; con dos o ninguna, sigue lo de siempre.
  if (marcaCotizada && /\b(?:mism[ao]s?|igual)\s+marca\b|\bmarca\s+(?:mism[ao]|igual)\b/.test(
    texto.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""),
  )) {
    const deEsaMarca = vitrina.filter((o) => o.marca.trim().toUpperCase() === marcaCotizada.trim().toUpperCase());
    if (deEsaMarca.length === 1) return { codigo: deEsaMarca[0].codigo, etiqueta: null };
    return null;
  }
  const eleccion = eleccionDeLaVitrina(texto, vitrina);
  // «2 NECESITO DE 110.40» (Competimotor, chat 3225, 9-dic-2026): el cliente
  // eligió nombrando el precio que la lista le mostró. Sin esto el bot volvía a
  // preguntar «¿Se la cotizo?». Solo un precio exacto de UNA opción.
  if (!eleccion) {
    const porPrecio = opcionPorPrecio(texto, lista ?? opcionesDeLosEscalones(escalones), cantidadDelTexto(texto, previousOutbound, mensajeCitado));
    if (porPrecio && vitrina.some((o) => o.codigo === porPrecio)) return { codigo: porPrecio, etiqueta: null };
  }
  // UN ACUSE O UNA CANTIDAD A UN MENÚ NO ELIGEN (auditoría 19-oct, familia 2):
  // «Ok gracias» a «¿Le cotizo la 1, la 2 o la 3?» cotizó la más cara (29367);
  // «4 llantas / Quiero», la Winrun (28606). Se pregunta cuál, y la cantidad
  // que haya dicho se guarda.
  if (!eleccion && menuAbierto >= 2 && soloAcuseOCantidad(texto)) {
    const cantidad = cantidadDelTexto(texto, previousOutbound, mensajeCitado);
    return cantidad
      ? { pregunta: preguntaCualLeCotizo(menuAbierto, cantidad), menuSinElegir: true, cantidad }
      : { pregunta: preguntaCualLeCotizo(menuAbierto), menuSinElegir: true };
  }
  if (!eleccion) return null;
  if (eleccion.tipo === "una") return { codigo: eleccion.opcion.codigo, etiqueta: null };
  const nombre = `${eleccion.opciones[0].marca} ${eleccion.opciones[0].diseno}`;
  const medidas = eleccion.opciones.map((o) => `*${o.medida ?? "?"}*`);
  return {
    pregunta: `La *${nombre}* la tengo en ${medidas.length} medidas: ${medidas.join(" y ")}. ¿Cuál es la suya? Con eso se la cotizo al toque.`,
  };
}

