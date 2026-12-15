/**
 * EL ANUNCIO DEL SALUDO (Manuel, 13-dic-2026, Competimotor / Mundillantas).
 *
 * El negocio cargó en su panel un beneficio de diciembre («CUPÓN PARA SORTEO
 * NAVIDEÑO…», «1 BOLETO PARA SORTEO NAVIDEÑO…»). Manuel pidió que, detrás de
 * la presentación, salga un segundo mensaje que felicite al cliente por
 * escribir por WhatsApp y le diga que en el local avise que viene de «ventas
 * digitales»: así el vendedor no depende de acordarse de preguntar y la venta
 * queda atribuida al canal.
 *
 * CUÁNDO SALE: solo mientras haya un beneficio VIGENTE del panel cuyo texto
 * nombre la palabra de `beneficioQueLoPrende`. El día que el negocio lo apaga
 * o se vence (hoy, 19-dic), el anuncio deja de salir solo: el bot no promete
 * un sorteo que ya no existe y nadie tiene que acordarse de desplegar.
 *
 * Puro: recibe los beneficios vigentes y la configuración de la política.
 */
export interface AnuncioDelSaludo {
  /** Palabra que tiene que aparecer en un beneficio vigente del panel («sorteo»). */
  beneficioQueLoPrende: string;
  /**
   * El mensaje, palabra por palabra, de CADA marca (id de identidad). Las
   * condiciones no son las mismas (Manuel, 15-dic-2026): en Competimotor cada
   * $100 de compra da un cupón; en Mundillantas la compra de 2 llantas da un
   * boleto. Una marca sin texto no anuncia nada.
   */
  textoPorIdentidad: Readonly<Record<string, string>>;
}

const normalizar = (valor: string) =>
  valor.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function anuncioDelSaludo(
  beneficiosVigentes: readonly { text: string }[],
  config: AnuncioDelSaludo | null | undefined,
  identidadDelServicio?: string | null,
): string | null {
  const texto = config?.textoPorIdentidad[identidadDelServicio ?? ""]?.trim();
  if (!config || !texto) return null;
  const palabra = normalizar(config.beneficioQueLoPrende).trim();
  if (!palabra) return null;
  return beneficiosVigentes.some((b) => normalizar(b.text ?? "").includes(palabra))
    ? texto
    : null;
}
