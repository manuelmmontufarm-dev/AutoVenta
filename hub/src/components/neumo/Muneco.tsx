import { useId } from "react";
import type { Animo } from "../../data/neumo";

/**
 * NEUMO: una llanta viva. Respira siempre (es lo que significa su nombre) y la
 * cara cambia con su ánimo. Es un dibujo y no una imagen para que respire,
 * parpadee y mire sin cargar nada.
 */
export type Cara = Animo | "pensando";

const BOCA: Record<Cara, string> = {
  feliz: "M84 116 Q100 138 116 116 Q100 124 84 116 Z",
  tranquilo: "M88 118 Q100 128 112 118",
  curioso: "M92 120 Q100 126 110 117",
  preocupado: "M88 125 Q100 114 112 125",
  aburrido: "M89 121 H111",
  dormido: "M94 121 Q100 125 106 121",
  pensando: "M93 121 Q97 117 101 121 T109 121",
};
const CEJAS: Partial<Record<Cara, [string, string]>> = {
  preocupado: ["M72 80 L88 74", "M128 80 L112 74"],
  curioso: ["M72 76 Q80 70 88 74", "M112 68 Q120 62 128 68"],
  pensando: ["M72 76 Q80 71 88 74", "M112 70 Q120 65 128 70"],
};
const DICE: Record<Cara, string> = {
  feliz: "contento", tranquilo: "tranquilo", curioso: "curioso", preocupado: "preocupado", aburrido: "aburrido", dormido: "dormido", pensando: "pensando",
};

export function Muneco({ cara, size = 200 }: { cara: Cara; size?: number }) {
  const id = useId();
  const dormido = cara === "dormido";
  const mirada = cara === "pensando" ? [4, -5] : cara === "curioso" ? [3, -2] : cara === "aburrido" ? [0, 4] : [0, 0];
  return (
    <svg viewBox="0 0 200 212" width={size} height={size * 1.06} role="img" aria-label={`Neumo está ${DICE[cara]}`} className={`neumo neumo-${cara}`}>
      <defs>
        <radialGradient id={`${id}g`} cx="38%" cy="30%" r="80%">
          <stop offset="0%" stopColor="#4a4742" /><stop offset="60%" stopColor="#2a2825" /><stop offset="100%" stopColor="#171614" />
        </radialGradient>
        <radialGradient id={`${id}r`} cx="40%" cy="32%" r="80%">
          <stop offset="0%" stopColor="#ffffff" /><stop offset="100%" stopColor="#e4dfd5" />
        </radialGradient>
      </defs>
      <ellipse className="neumo-sombra" cx="100" cy="203" rx="58" ry="6" fill="#1c1b19" opacity=".12" />
      <g className="neumo-cuerpo">
        {/* La banda de rodadura: tacos alrededor */}
        <g className="neumo-rueda">
          {Array.from({ length: 28 }, (_, i) => (
            <rect key={i} x="94.5" y="8" width="11" height="15" rx="3" fill="#1f1e1b" transform={`rotate(${(i * 360) / 28} 100 100)`} />
          ))}
        </g>
        <circle cx="100" cy="100" r="85" fill={`url(#${id}g)`} />
        <circle cx="100" cy="100" r="73" fill="none" stroke="#ffffff" strokeOpacity=".16" strokeWidth="2" />
        <path d="M46 62 A66 66 0 0 1 78 38" fill="none" stroke="#fff" strokeOpacity=".28" strokeWidth="6" strokeLinecap="round" />
        {/* El aro es la cara */}
        <circle cx="100" cy="100" r="55" fill={`url(#${id}r)`} />
        <circle cx="100" cy="100" r="55" fill="none" stroke="#b9b2a5" strokeWidth="2.5" />
        {[0, 72, 144, 216, 288].map((a) => <circle key={a} cx="100" cy="52" r="2.4" fill="#b9b2a5" transform={`rotate(${a} 100 100)`} />)}
        <ellipse cx="70" cy="111" rx="7.5" ry="4.5" fill="#b4453a" opacity={cara === "feliz" ? 0.42 : 0.2} />
        <ellipse cx="130" cy="111" rx="7.5" ry="4.5" fill="#b4453a" opacity={cara === "feliz" ? 0.42 : 0.2} />
        {dormido ? (
          <g fill="none" stroke="#1c1b19" strokeWidth="4" strokeLinecap="round"><path d="M72 95 Q80 102 88 95" /><path d="M112 95 Q120 102 128 95" /></g>
        ) : (
          <g className="neumo-ojos">
            {[80, 120].map((x) => (
              <g key={x}>
                <ellipse cx={x} cy="93" rx="10" ry="12.5" fill="#1c1b19" />
                <circle cx={x + 3 + mirada[0]} cy={88.5 + mirada[1]} r="3.8" fill="#fff" />
                {cara === "aburrido" && <rect x={x - 12} y="79" width="24" height="12" fill="#f1eee7" />}
              </g>
            ))}
          </g>
        )}
        {CEJAS[cara]?.map((d) => <path key={d} d={d} fill="none" stroke="#1c1b19" strokeWidth="4" strokeLinecap="round" />)}
        <path d={BOCA[cara]} fill={cara === "feliz" ? "#1c1b19" : "none"} stroke="#1c1b19" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      {dormido && <g className="neumo-zzz" fill="#6f6b64" fontWeight="700"><text x="158" y="42" fontSize="20">z</text><text x="174" y="24" fontSize="14">z</text></g>}
      {cara === "pensando" && <g className="neumo-puntos" fill="#6f6b64">{[0, 1, 2].map((i) => <circle key={i} cx={160 + i * 11} cy={30 - i * 5} r={3 + i} />)}</g>}
    </svg>
  );
}

/** La misma llanta, chiquita: corre por la pista de cada prueba. */
export function LlantaChica({ color, size = 30 }: { color: string; size?: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden>
      <circle cx="16" cy="16" r="14" fill="#2a2825" stroke="#171614" strokeWidth="2" strokeDasharray="3 2" />
      <circle cx="16" cy="16" r="8.5" fill={color} />
      <circle cx="13" cy="15" r="1.6" fill="#fff" /><circle cx="19" cy="15" r="1.6" fill="#fff" />
      <path d="M13 18.5 Q16 21 19 18.5" stroke="#fff" strokeWidth="1.5" fill="none" strokeLinecap="round" />
    </svg>
  );
}
