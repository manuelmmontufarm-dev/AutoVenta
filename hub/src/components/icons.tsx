import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };

function base({ size = 18, ...props }: P, children: React.ReactNode) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...props}
    >
      {children}
    </svg>
  );
}

export const IconInbox = (p: P) =>
  base(p, <><path d="M3 13h4l2 3h6l2-3h4" /><path d="M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" /></>);

export const IconKanban = (p: P) =>
  base(p, <><rect x="3" y="4" width="5" height="16" rx="1.5" /><rect x="10" y="4" width="5" height="10" rx="1.5" /><rect x="17" y="4" width="4" height="13" rx="1.5" /></>);

export const IconChart = (p: P) =>
  base(p, <><path d="M4 20V10" /><path d="M10 20V4" /><path d="M16 20v-7" /><path d="M21 20H3" /></>);

/** Engranaje: Ajustes. */
export const IconAjustes = (p: P) =>
  base(p, <><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" /></>);

/** Perillas — el tab de Ajustes del negocio. */
export const IconSliders = (p: P) =>
  base(p, <><path d="M4 8h10" /><path d="M18 8h2" /><circle cx="16" cy="8" r="2" /><path d="M4 16h4" /><path d="M12 16h8" /><circle cx="10" cy="16" r="2" /></>);

export const IconPlay = (p: P) => base(p, <path d="M7 5.5v13l11-6.5L7 5.5Z" fill="currentColor" stroke="none" />);

export const IconStop = (p: P) => base(p, <rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none" />);

export const IconSearch = (p: P) => base(p, <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.2-3.2" /></>);

export const IconBack = (p: P) => base(p, <><path d="M15 6l-6 6 6 6" /></>);

export const IconSend = (p: P) => base(p, <path d="M4 12 20 4l-4 16-4.5-6.5L4 12Z" />);

export const IconCheck = (p: P) => base(p, <path d="m5 12.5 4.5 4.5L19 7.5" />);

export const IconDoubleCheck = (p: P) =>
  base(p, <><path d="m2.5 12.7 4 4L14 9" /><path d="m11 15.5 1.6 1.7L21.5 9" /></>);

/** No salió. `IconCheck` (un check) e `IconClock` (en cola) ya existen arriba. */
export const IconAlert = (p: P) =>
  base(p, <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5v5" /><path d="M12 16.2v.4" /></>);

export const IconPin = (p: P) =>
  base(p, <><path d="M12 21s-7-5.3-7-11a7 7 0 0 1 14 0c0 5.7-7 11-7 11Z" /><circle cx="12" cy="10" r="2.6" /></>);

export const IconDoc = (p: P) =>
  base(p, <><path d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" /><path d="M14 3v5h5" /><path d="M9.5 13h5" /><path d="M9.5 16.5h5" /></>);

export const IconBot = (p: P) =>
  base(p, <><rect x="5" y="8" width="14" height="11" rx="3" /><path d="M12 8V4.5" /><circle cx="12" cy="3.8" r="1" fill="currentColor" stroke="none" /><circle cx="9.3" cy="13" r="1.1" fill="currentColor" stroke="none" /><circle cx="14.7" cy="13" r="1.1" fill="currentColor" stroke="none" /><path d="M9.5 16.3h5" /></>);

export const IconUser = (p: P) =>
  base(p, <><circle cx="12" cy="8" r="3.6" /><path d="M5 20c1.2-3.4 3.9-5 7-5s5.8 1.6 7 5" /></>);

/** Audífonos con micrófono: una persona del negocio está atendiendo el chat. */
export const IconAsesor = (p: P) =>
  base(p, <><path d="M4.5 13.5v-1.8a7.5 7.5 0 0 1 15 0v1.8" /><rect x="3.5" y="12.5" width="3.6" height="5.8" rx="1.4" /><rect x="16.9" y="12.5" width="3.6" height="5.8" rx="1.4" /><path d="M18.7 18.3v.4a2.6 2.6 0 0 1-2.6 2.6H13" /></>);

export const IconClock = (p: P) => base(p, <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>);

export const IconX = (p: P) => base(p, <><path d="m6 6 12 12" /><path d="M18 6 6 18" /></>);

export const IconNote = (p: P) =>
  base(p, <><path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17v3Z" /><path d="m13.5 6.5 3 3" /></>);

export const IconPhone = (p: P) =>
  base(p, <path d="M5 4h4l1.5 4.5L8 10a12 12 0 0 0 6 6l1.5-2.5L20 15v4a1.5 1.5 0 0 1-1.6 1.5C10.4 20 4 13.6 3.5 5.6A1.5 1.5 0 0 1 5 4Z" />);

export const IconChevronR = (p: P) => base(p, <path d="m9 6 6 6-6 6" />);

export const IconRefresh = (p: P) =>
  base(p, <><path d="M20 11a8 8 0 1 0-2.3 6.3" /><path d="M20 5v6h-6" /></>);

/** @deprecated La chispita es el tell de IA por excelencia. Sólo la usa
 *  Cotizador hasta que se reescriba (tanda 3); después se borra. */
export const IconSparkle = (p: P) =>
  base(p, <path d="M12 3.5 13.8 9l5.7 1.8-5.7 1.8L12 18.4l-1.8-5.8L4.5 10.8 10.2 9 12 3.5Z" />);

/** Diana: Para cerrar, los clientes a punto de comprar. */
export const IconDiana = (p: P) =>
  base(p, <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1" fill="currentColor" /></>);

export const IconTire = (p: P) =>
  base(p, <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="3.4" /><path d="M12 3.5v3" /><path d="M12 17.5v3" /><path d="M3.5 12h3" /><path d="M17.5 12h3" /><path d="m6 6 2.1 2.1" /><path d="m15.9 15.9 2.1 2.1" /><path d="m18 6-2.1 2.1" /><path d="m8.1 15.9-2.1 2.1" /></>);

/** El aro solo, con cinco rayos: distinto de la llanta. */
export const IconAro = (p: P) =>
  base(p, <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="1.8" /><path d="M12 3.5v6.7" /><path d="m20.1 9.4-6.4 2.1" /><path d="m17 18.9-3.9-5.4" /><path d="m7 18.9 3.9-5.4" /><path d="m3.9 9.4 6.4 2.1" /></>);

/** Puerta con flecha saliendo: el «salir» de toda la vida. */
export const IconSalir = (p: P) =>
  base(p, <><path d="M15 4.5h3a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5h-3" /><path d="M10 8.5 13.5 12 10 15.5" /><path d="M13.5 12h-9" /></>);

export const IconCandado = (p: P) =>
  base(p, <><rect x="5" y="10.5" width="14" height="9" rx="2" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>);

export const IconCalendario = (p: P) =>
  base(p, <><rect x="4" y="5.5" width="16" height="14.5" rx="2" /><path d="M4 10h16" /><path d="M8.5 3.5v3.5" /><path d="M15.5 3.5v3.5" /></>);

export const IconAuto = (p: P) =>
  base(p, <><path d="M4 15.5V13c0-.9.6-1.7 1.5-1.9l2-2.6c.5-.7 1.3-1 2.1-1h4.2c.8 0 1.6.4 2.1 1l1.9 2.6c.9.2 1.7 1 1.7 1.9v2.5" /><path d="M4 15.5h16" /><circle cx="8" cy="16.8" r="1.8" /><circle cx="16" cy="16.8" r="1.8" /></>);

/** Bandera a cuadros: el cierre de la carrera. */
export const IconBandera = (p: P) =>
  base(p, <><path d="M6 21V4" /><path d="M6 5h12l-1.8 3.5L18 12H6" /><path d="M9 5v7" /><path d="M12 5v7" /><path d="M15 5v7" /><path d="M6 8.5h12" /></>);

/** Dos columnas lado a lado: comparar. */
export const IconComparar = (p: P) =>
  base(p, <><rect x="3.5" y="6" width="7" height="12" rx="1.5" /><rect x="13.5" y="6" width="7" height="12" rx="1.5" /></>);

export const IconEtiqueta = (p: P) =>
  base(p, <><path d="M4 4h7l9 9-7 7-9-9V4Z" /><circle cx="8.5" cy="8.5" r="1.4" /></>);

export const IconSonido = (p: P) =>
  base(p, <><path d="M4 9.5h3.2L12 5.4v13.2L7.2 14.5H4Z" /><path d="M15.6 9.4a3.7 3.7 0 0 1 0 5.2" /><path d="M18.2 6.8a7.3 7.3 0 0 1 0 10.4" /></>);

export const IconSilencio = (p: P) =>
  base(p, <><path d="M4 9.5h3.2L12 5.4v13.2L7.2 14.5H4Z" /><path d="m16 9.8 5 4.4" /><path d="M21 9.8l-5 4.4" /></>);

export const IconImagen = (p: P) =>
  base(p, <><rect x="3.5" y="5" width="17" height="14" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="m3.5 16.5 4.5-4 3.5 3 3.5-3.5 5.5 5" /></>);

export const IconPlus = (p: P) => base(p, <path d="M12 5v14M5 12h14" />);

export const IconCamara = (p: P) =>
  base(p, <><path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" /><circle cx="12" cy="13" r="3.5" /></>);

export const IconCompartir = (p: P) =>
  base(p, <><path d="M12 15V4" /><path d="m8 8 4-4 4 4" /><path d="M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></>);

export const IconCampana = (p: P) =>
  base(p, <><path d="M6 9a6 6 0 1 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7Z" /><path d="M10 19a2 2 0 0 0 4 0" /></>);
