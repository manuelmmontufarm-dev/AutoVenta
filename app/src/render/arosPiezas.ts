/**
 * Las dos piezas de AROS: la lámina de opciones y la cotización. Mismo idioma
 * visual que las de llantas («día y noche»: tokens, letras, logo y tema salen
 * de `diaNoche.ts`), pero con la foto en grande: un aro se compra por cómo se ve.
 *
 * El precio que se dibuja es SIEMPRE el del juego de 4 y dice qué incluye; el
 * calce nunca se promete («se comprueba en el local»).
 */
import type { CatalogItem } from "../domain/catalog.js";
import {
  dolares, medidaDelAro, perforacionEnTexto, precioDesde, servicioIncluido, type AroDeVenta,
} from "../domain/arosDeVenta.js";
import { parDeColores, recolorear } from "../domain/coloresDePieza.js";
import { cintaDelTema } from "../domain/temaDePieza.js";
import { pieDeLocales } from "../negocio/index.js";
import { politica } from "../negocio/politica.js";
import { catalogPhoto, loadFontsDiaNoche, productPhoto, sniffImageMime } from "./assets.js";
import { cintaDeTema } from "./cintaDeTema.js";
import { el, img, text, type SatoriNode } from "./depotDesign.js";
import {
  ANCHO, ARCHIVO, BARLOW, cabeceraSeccion, cajaIcono, CHAKRA, cuerpoQueCabe, DIA_NOCHE_ANCHO, DIA_NOCHE_ESCALA, icono, logoDepot, ORO_GRAD,
  perfilDeLaIdentidad, resolverModo, ROJO, sombra, TINTA_ORO, tokens, type Icono, type Tokens,
} from "./diaNoche.js";
import { renderPng, type PieceTheme } from "./quoteImage.js";

const FONDO_FOTO = "#eeeff1";
const CUOTAS = politica.cuotasSinIntereses ? "Hasta 6 meses sin intereses con tarjeta" : null;

/** La foto del aro como data URI. Las que subió el negocio viven en la base (`/aros/foto/…`). */
export async function fotoDelAro(foto: string | null): Promise<string | null> {
  if (!foto) return null;
  if (foto.startsWith("/aros/foto/")) {
    const { leerFotoDeAro } = await import("../services/arosDeVenta.js");
    const f = await leerFotoDeAro(foto.slice("/aros/foto/".length)).catch(() => null);
    const mime = f && sniffImageMime(f.bytes);
    return f && mime ? `data:${mime};base64,${f.bytes.toString("base64")}` : null;
  }
  return (await catalogPhoto(foto))?.dataUri ?? null;
}

const chip = (texto: string, t: Tokens, cuerpo = 12.5): SatoriNode => text({
  ...BARLOW(600), fontSize: cuerpo, lineHeight: 1, color: t.chipTxt, backgroundColor: t.chipBg, border: `1px solid ${t.chipBorde}`,
  borderRadius: 999, padding: "6px 11px", whiteSpace: "nowrap",
}, texto);

const selloOferta = (cuerpo: number): SatoriNode => text({
  ...ANCHO(900), fontSize: cuerpo, lineHeight: 1, letterSpacing: 0.6, color: TINTA_ORO, backgroundImage: ORO_GRAD, borderRadius: 7, padding: "6px 10px",
}, "OFERTA");

function foto(uri: string | null, a: AroDeVenta, lado: number, t: Tokens, encima: SatoriNode | null): SatoriNode {
  return el({ width: lado, height: lado, flexShrink: 0, position: "relative", borderRadius: 14, overflow: "hidden", backgroundColor: FONDO_FOTO, alignItems: "center", justifyContent: "center" },
    uri ? img(uri, { width: lado, height: lado, objectFit: "cover" }) : icono("rueda", Math.round(lado * 0.6), "#9a9aa2"),
    a.fotoReferencial
      ? text({ ...BARLOW(700), fontSize: 11, position: "absolute", bottom: 8, right: 8, color: "#ffffff", backgroundColor: "rgba(20,20,24,0.78)", borderRadius: 999, padding: "4px 10px" }, "Foto referencial")
      : null,
    encima,
  );
}

const etLegible = (a: AroDeVenta) => [
  a.et !== null ? `ET ${a.et}` : null, a.cb !== null ? `Centro ${a.cb}` : null,
].filter(Boolean).join(" · ");

function marco(t: Tokens, ancho: number, hijos: Array<SatoriNode | null>): SatoriNode {
  return el({
    flexDirection: "column", width: ancho, padding: "28px 28px 22px", backgroundColor: t.bg, color: t.txt, fontFamily: "DN Barlow",
    backgroundImage: `radial-gradient(420px 260px at 38% 0%, ${t.glow1}, transparent 70%), radial-gradient(260px 220px at 100% 6%, ${t.glow2}, transparent 70%)`,
  }, ...hijos);
}

const tituloQueCabe = (texto: string, base: number, ancho: number) => Math.min(base, Math.floor(ancho / (texto.length * 0.6)));

export interface OpcionesDeAros {
  aros: AroDeVenta[];
  fecha: string;
  identidad?: string;
  piezas: PieceTheme;
  /** «PARA SU AVEO FAMILY». Sin él, la lámina no nombra ningún vehículo. */
  titulo?: string | null;
}

export async function renderOpcionesDeAros(d: OpcionesDeAros): Promise<Buffer> {
  const t = tokens(resolverModo(d.piezas.modo, d.piezas.ahora));
  const fotos = await Promise.all(d.aros.map((a) => fotoDelAro(a.foto)));
  const diametros = [...new Set(d.aros.map((a) => a.diametro))];
  const titulo = d.titulo ?? (diametros.length === 1 ? `AROS RIN ${diametros[0]}` : "AROS PARA SU VEHÍCULO");
  const tarjeta = (a: AroDeVenta, i: number): SatoriNode => {
    const desde = precioDesde(a);
    const monto = desde === null ? null : dolares(desde);
    return el({
      alignItems: "stretch", gap: 18, borderRadius: 18, padding: 14, border: `${t.bordeAncho}px solid ${a.oferta ? t.recoBorde : t.borde}`,
      backgroundImage: a.oferta ? t.reco : t.card, ...sombra(a.oferta ? t.recoSombra : t.sombra),
    },
      foto(fotos[i], a, 226, t, d.aros.length > 1
        ? el({ position: "absolute", top: 9, left: 9, width: 38, height: 38, borderRadius: 999, backgroundColor: ROJO, alignItems: "center", justifyContent: "center" },
            text({ ...ANCHO(900), fontSize: 21, lineHeight: 1, color: "#ffffff" }, String(i + 1)))
        : null),
      el({ flex: 1, minWidth: 0, flexDirection: "column", justifyContent: "space-between", padding: "4px 4px 2px 0" },
        el({ flexDirection: "column" },
          el({ alignItems: "center", gap: 9 },
            text({ ...CHAKRA(700), fontSize: 13, letterSpacing: 1.1, color: t.sub, whiteSpace: "nowrap" }, a.codigo),
            a.oferta ? selloOferta(12.5) : null,
            a.condicion === "usado" ? chip("Usado", t, 11.5) : null,
          ),
          text({ ...ANCHO(800), fontSize: a.acabado.length > 34 ? 18.5 : 21.5, lineHeight: 1.12, marginTop: 8, color: t.txt }, a.acabado),
          el({ gap: 7, marginTop: 11, flexWrap: "wrap" },
            chip(a.ancho ? `Rin ${a.diametro} × ${a.ancho}"` : `Rin ${a.diametro}`, t),
            chip(`Huecos ${perforacionEnTexto(a)}`, t),
            etLegible(a) ? chip(etLegible(a), t) : null,
          ),
        ),
        el({ alignItems: "flex-end", justifyContent: "space-between", gap: 12, marginTop: 12, paddingTop: 11, borderTop: `1px solid ${t.line}` },
          monto
            ? el({ flexDirection: "column" },
                text({ ...CHAKRA(700), fontSize: 11, letterSpacing: 1.1, color: t.sub, whiteSpace: "nowrap" }, a.unidad === "aro" ? "1 SOLO ARO" : "JUEGO DE 4"),
                text({ ...ANCHO(900), fontSize: cuerpoQueCabe(monto, 44, 170), lineHeight: 1, marginTop: 4, letterSpacing: -0.5, color: t.txt }, monto),
              )
            : text({ ...ANCHO(800), fontSize: 19, lineHeight: 1.15, color: t.txt, maxWidth: 210 }, "Precio con su asesor"),
          monto && a.unidad === "juego" && a.precioConServicio !== null
            ? servicioIncluido(a) || a.precioSinServicio === null
              ? el({ alignItems: "center", gap: 6, borderRadius: 10, padding: "8px 11px", backgroundColor: t.verdeBg, border: `1px solid ${t.verdeBorde}` },
                  text({ ...BARLOW(700), fontSize: 13, lineHeight: 1.2, color: t.verde, maxWidth: 150 }, "Balanceo y alineación incluidos"))
              : el({ flexDirection: "column", alignItems: "flex-end" },
                  text({ ...BARLOW(600), fontSize: 12.5, color: t.sub, whiteSpace: "nowrap" }, "con balanceo y alineación"),
                  text({ ...ANCHO(800), fontSize: 23, lineHeight: 1.1, marginTop: 2, color: t.txt }, dolares(a.precioConServicio)))
            : null,
        ),
      ),
    );
  };
  const nodo = marco(t, DIA_NOCHE_ANCHO.opciones, [
    el({ justifyContent: "space-between", alignItems: "center", height: 40 },
      logoDepot(t, 36, d.identidad), text({ ...BARLOW(500), fontSize: 12, color: t.sub }, d.fecha)),
    cintaDeTema(cintaDelTema(d.piezas.tema, { hayFranjaDeTemporada: false }), { escala: 1.1, fuenteTitulo: ANCHO(900), fuenteBajada: BARLOW(600), marginTop: 18 }),
    text({ ...ARCHIVO, fontSize: tituloQueCabe(titulo, 34, 660), lineHeight: 1, letterSpacing: -0.2, marginTop: 20, color: t.txt, whiteSpace: "nowrap" }, titulo),
    text({ ...BARLOW(500), fontSize: 15, lineHeight: 1.3, marginTop: 7, color: t.sub }, "Precio por los 4 aros, con válvulas, tuercas y enllantaje. Las llantas van aparte."),
    el({ flexDirection: "column", gap: 13, marginTop: 17 }, ...d.aros.map(tarjeta)),
    el({ alignItems: "center", gap: 11, marginTop: 15, padding: "12px 15px", borderRadius: 13, backgroundImage: t.panel, border: `${t.bordeAncho}px solid ${t.borde}` },
      cajaIcono("revision", 32, 17, t),
      text({ ...BARLOW(500), fontSize: 14, lineHeight: 1.35, color: t.incP, flex: 1 },
        d.titulo ? "Son de la medida de huecos de su vehículo. Antes de instalarlos comprobamos en el local que calcen bien."
          : "Díganos su vehículo y año: comprobamos la medida de los huecos y, en el local, que calcen bien antes de instalarlos.")),
    el({ justifyContent: "space-between", marginTop: 15, gap: 14 },
      text({ ...BARLOW(500), fontSize: 11, color: t.sub }, CUOTAS ?? ""), text({ ...BARLOW(500), fontSize: 11, color: t.sub }, pieDeLocales(perfilDeLaIdentidad(d.identidad)))),
  ]);
  return renderPng(recolorear(nodo, parDeColores(d.piezas.colores)), DIA_NOCHE_ANCHO.opciones, undefined, { escala: DIA_NOCHE_ESCALA, fonts: loadFontsDiaNoche() });
}

export interface CotizacionDeAros {
  aro: AroDeVenta;
  juegos: number;
  numero: string;
  fecha: string;
  /** El total firmado (aros + llantas). */
  total: number;
  precioAros: number;
  /** Lo que trae el precio elegido: «4 válvulas», «tuercas»… */
  incluye: string[];
  llanta: { item: Pick<CatalogItem, "brand" | "design" | "sizeLabel" | "imageUrl">; cantidad: number; total: number } | null;
  identidad?: string;
  piezas: PieceTheme;
  vehiculo?: string | null;
}

const ICONO_DE: Array<[RegExp, Icono]> = [[/v[aá]lvula/i, "escudoOk"], [/tuerca/i, "medalla"], [/enllanta/i, "rueda"], [/balanceo/i, "ciclo"], [/alinea/i, "revision"]];

export async function renderCotizacionDeAros(d: CotizacionDeAros): Promise<Buffer> {
  const a = d.aro;
  const t = tokens(resolverModo(d.piezas.modo, d.piezas.ahora));
  const uri = await fotoDelAro(a.foto);
  const llantaUri = d.llanta ? (await productPhoto(d.llanta.item.brand, d.llanta.item.design, d.llanta.item.imageUrl))?.dataUri ?? null : null;
  const total = dolares(d.total);
  const dato = (rotulo: string, valor: string): SatoriNode => el({ justifyContent: "space-between", alignItems: "baseline", gap: 10, padding: "8px 0", borderBottom: `1px solid ${t.line}` },
    text({ ...BARLOW(500), fontSize: 14, color: t.sub }, rotulo), text({ ...ANCHO(800), fontSize: 15.5, color: t.txt, textAlign: "right" }, valor));
  const renglon = (que: string, detalle: string, monto: string): SatoriNode => el({ justifyContent: "space-between", alignItems: "center", gap: 14, padding: "9px 0" },
    el({ flexDirection: "column", flex: 1, minWidth: 0 },
      text({ ...ANCHO(800), fontSize: 16, lineHeight: 1.2, color: t.txt }, que), text({ ...BARLOW(500), fontSize: 13, lineHeight: 1.3, marginTop: 2, color: t.sub }, detalle)),
    text({ ...ANCHO(800), fontSize: 18, color: t.txt, whiteSpace: "nowrap" }, monto));
  const cuantos = a.unidad === "aro" ? "1 ARO" : d.juegos > 1 ? `${d.juegos} JUEGOS DE 4` : "JUEGO DE 4 AROS";
  const nodo = marco(t, DIA_NOCHE_ANCHO.cotizacion, [
    el({ justifyContent: "space-between", alignItems: "center", height: 44 },
      logoDepot(t, 38, d.identidad),
      el({ flexDirection: "column", alignItems: "flex-end", gap: 3 },
        text({ ...CHAKRA(700), fontSize: 13, letterSpacing: 0.8, color: t.cotTxt, border: `1px solid ${t.cotBorde}`, borderRadius: 999, padding: "4px 11px" }, d.numero),
        text({ ...BARLOW(500), fontSize: 11.5, color: t.sub }, d.fecha))),
    cintaDeTema(cintaDelTema(d.piezas.tema, { hayFranjaDeTemporada: false }), { escala: 1.05, fuenteTitulo: ANCHO(900), fuenteBajada: BARLOW(600), marginTop: 16 }),
    el({ gap: 20, marginTop: 18, borderRadius: 18, padding: 15, border: `${t.bordeAncho}px solid ${t.borde}`, backgroundImage: t.hero, ...sombra(t.sombra) },
      foto(uri, a, 270, t, a.oferta ? el({ position: "absolute", top: 10, left: 10 }, selloOferta(14)) : null),
      el({ flex: 1, minWidth: 0, flexDirection: "column", justifyContent: "center" },
        text({ ...CHAKRA(700), fontSize: 13, letterSpacing: 1.1, color: t.sub }, `${cuantos}${a.condicion === "usado" ? " · USADOS" : ""}`),
        text({ ...ANCHO(900), fontSize: a.codigo.length > 10 ? 25 : 30, lineHeight: 1.05, marginTop: 5, color: t.txt }, a.codigo),
        text({ ...BARLOW(600), fontSize: 15.5, lineHeight: 1.25, marginTop: 5, marginBottom: 7, color: t.incP }, a.acabado),
        dato("Medida", a.ancho ? `Rin ${a.diametro} × ${a.ancho}"` : `Rin ${a.diametro}`),
        dato("Huecos", perforacionEnTexto(a)),
        etLegible(a) ? dato("Técnico", etLegible(a)) : null,
      )),
    d.llanta
      ? el({ alignItems: "center", gap: 14, marginTop: 13, borderRadius: 16, padding: "10px 15px", border: `${t.bordeAncho}px solid ${t.borde}`, backgroundImage: t.card, ...sombra(t.sombra) },
          llantaUri
            ? el({ width: 78, height: 84, flexShrink: 0, borderRadius: 11, backgroundColor: "#ffffff", alignItems: "center", justifyContent: "center" }, img(llantaUri, { width: 66, height: 76, objectFit: "contain" }))
            : null,
          el({ flexDirection: "column", flex: 1 },
            text({ ...CHAKRA(700), fontSize: 12, letterSpacing: 1.1, color: t.sub }, `CON ${d.llanta.cantidad} LLANTAS`),
            text({ ...ANCHO(800), fontSize: 20, lineHeight: 1.15, marginTop: 3, color: t.txt }, `${d.llanta.item.brand} ${d.llanta.item.design}`),
            text({ ...BARLOW(600), fontSize: 14, marginTop: 2, color: t.incP }, d.llanta.item.sizeLabel ?? "")))
      : null,
    el({ flexDirection: "column", marginTop: 13, borderRadius: 18, padding: "12px 20px 18px", border: `${t.bordeAncho}px solid ${t.recoBorde}`, backgroundImage: t.reco, ...sombra(t.recoSombra) },
      d.llanta ? renglon(a.unidad === "aro" ? "1 aro" : "4 aros", a.codigo, dolares(d.precioAros)) : null,
      d.llanta ? renglon(`${d.llanta.cantidad} llantas`, `${d.llanta.item.brand} ${d.llanta.item.sizeLabel ?? ""}`, dolares(d.llanta.total)) : null,
      el({ justifyContent: "space-between", alignItems: "center", ...(d.llanta ? { borderTop: `1px solid ${t.line}`, paddingTop: 12, marginTop: 4 } : { paddingTop: 6 }) },
        el({ flexDirection: "column" },
          text({ ...ANCHO(900), fontSize: 21, color: t.txt }, "TOTAL"),
          CUOTAS ? text({ ...BARLOW(600), fontSize: 13.5, color: t.sub, marginTop: 3 }, CUOTAS) : null),
        text({ ...ANCHO(900), fontSize: cuerpoQueCabe(total, 60, 300), lineHeight: 1, letterSpacing: -1, color: t.txt }, total))),
    d.incluye.length
      ? el({ flexDirection: "column", marginTop: 13, borderRadius: 16, padding: "15px 18px 17px", border: `${t.bordeAncho}px solid ${t.borde}`, backgroundImage: t.panel, ...sombra(t.sombra) },
          cabeceraSeccion("ESTE PRECIO INCLUYE", 17, t, false),
          el({ flexWrap: "wrap", marginTop: 6 }, ...d.incluye.map((x) => el({ width: "33.3%", alignItems: "center", gap: 9, marginTop: 10 },
            cajaIcono(ICONO_DE.find(([re]) => re.test(x))?.[1] ?? "regalo", 32, 17, t),
            text({ ...BARLOW(700), fontSize: 14.5, lineHeight: 1.15, color: t.txt, maxWidth: 135 }, x.charAt(0).toUpperCase() + x.slice(1))))))
      : null,
    el({ alignItems: "center", gap: 11, marginTop: 13 },
      cajaIcono("revision", 30, 16, t),
      text({ ...BARLOW(500), fontSize: 13.5, lineHeight: 1.35, color: t.incP, flex: 1 },
        `${d.vehiculo ? `Para ${d.vehiculo}. ` : ""}Antes de instalarlos comprobamos en el local que calcen en su vehículo.${d.llanta ? "" : " No incluye llantas."}`)),
    el({ justifyContent: "flex-end", marginTop: 13 }, text({ ...BARLOW(500), fontSize: 11, color: t.sub }, pieDeLocales(perfilDeLaIdentidad(d.identidad)))),
  ]);
  return renderPng(recolorear(nodo, parDeColores(d.piezas.colores)), DIA_NOCHE_ANCHO.cotizacion, undefined, { escala: DIA_NOCHE_ESCALA, fonts: loadFontsDiaNoche() });
}
