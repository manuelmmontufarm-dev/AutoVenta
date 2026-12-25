import { useState } from "react";
import type { EstadoDeNeumo } from "../../data/neumo";

const W = 720, H = 230, IZQ = 40, DER = 84, ARR = 14, ABA = 26;
const pct = (x: number) => `${Math.round(x * 100)} %`;
const dia = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("es-EC", { day: "numeric", month: "short" });

/**
 * Gráfico de control (CLAUDE.md): los 20 días antes de Neumo fijan la línea y
 * los límites; lo que viene después se juzga contra ellos. Dentro es ruido.
 */
export function GraficoDeControl({ g }: { g: EstadoDeNeumo["grafico"] }) {
  const [sobre, setSobre] = useState<number | null>(null);
  const [tabla, setTabla] = useState(false);
  if (g.puntos.length < 2) return <p className="text-[13px] text-text2">Todavía no hay días suficientes para dibujar el gráfico.</p>;
  const tope = Math.max(0.1, ...g.puntos.map((p) => Math.max(p.tasa, p.superior ?? 0))) * 1.08;
  const x = (i: number) => IZQ + (i * (W - IZQ - DER)) / (g.puntos.length - 1);
  const y = (t: number) => ARR + (1 - t / tope) * (H - ARR - ABA);
  const linea = (f: (p: (typeof g.puntos)[number]) => number | null) =>
    g.puntos.map((p, i) => [x(i), f(p)] as const).filter((q) => q[1] !== null).map(([a, b], i) => `${i ? "L" : "M"}${a.toFixed(1)} ${y(b!).toFixed(1)}`).join(" ");
  const nace = g.puntos.findIndex((p) => p.dia >= g.nacio);
  const ultimo = g.puntos[g.puntos.length - 1], p = sobre === null ? null : g.puntos[sobre];
  return (
    <div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="De cada 100 clientes con cotización, cuántos dieron día de visita, por día"
          onMouseLeave={() => setSobre(null)}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const i = Math.round(((((e.clientX - r.left) / r.width) * W - IZQ) / (W - IZQ - DER)) * (g.puntos.length - 1));
            setSobre(Math.min(g.puntos.length - 1, Math.max(0, i)));
          }}>
          {[0, tope / 2, tope].map((t) => (
            <g key={t}><line x1={IZQ} x2={W - DER} y1={y(t)} y2={y(t)} stroke="rgba(28,27,25,.08)" /><text x={IZQ - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#6f6b64">{pct(t)}</text></g>
          ))}
          {g.centro !== null && (
            <>
              <path d={linea((q) => q.superior)} fill="none" stroke="#8b8780" strokeDasharray="4 4" />
              <path d={linea((q) => q.inferior)} fill="none" stroke="#8b8780" strokeDasharray="4 4" />
              <line x1={IZQ} x2={W - DER} y1={y(g.centro)} y2={y(g.centro)} stroke="#6f6b64" />
              <text x={W - DER + 8} y={y(g.centro) + 4} fontSize="11" fill="#6f6b64">normal {pct(g.centro)}</text>
              <text x={W - DER + 8} y={y(ultimo.superior!) + 4} fontSize="11" fill="#6f6b64">límite</text>
            </>
          )}
          {nace > 0 && (
            <g><line x1={(x(nace) + x(nace - 1)) / 2} x2={(x(nace) + x(nace - 1)) / 2} y1={ARR} y2={H - ABA} stroke="#1c1b19" strokeWidth="1.5" />
              <text x={(x(nace) + x(nace - 1)) / 2 - 5} y={ARR + 9} textAnchor="end" fontSize="11" fontWeight="600" fill="#1c1b19">nació Neumo</text></g>
          )}
          <path d={linea((q) => q.tasa)} fill="none" stroke="#2f6f9f" strokeWidth="2" strokeLinejoin="round" />
          {g.puntos.map((q, i) => (
            <circle key={q.dia} cx={x(i)} cy={y(q.tasa)} r={q.fuera ? 6 : sobre === i ? 5 : 4} fill={q.fuera ? "#b4453a" : "#2f6f9f"} stroke="#fff" strokeWidth="2" />
          ))}
          {sobre !== null && <line x1={x(sobre)} x2={x(sobre)} y1={ARR} y2={H - ABA} stroke="rgba(28,27,25,.25)" />}
          <text x={IZQ} y={H - 8} fontSize="11" fill="#6f6b64">{dia(g.puntos[0].dia)}</text>
          <text x={W - DER} y={H - 8} textAnchor="end" fontSize="11" fill="#6f6b64">{dia(ultimo.dia)}</text>
        </svg>
        {p && (
          <div className="pointer-events-none absolute top-0 rounded-[6px] border border-line bg-surface px-2.5 py-1.5 text-[12px] shadow-soft"
            style={{ left: `${(x(sobre!) / W) * 100}%`, transform: `translateX(${sobre! > g.puntos.length / 2 ? "-108%" : "8%"})` }}>
            <b className="tnum">{pct(p.tasa)}</b> · {dia(p.dia)}<br /><span className="text-text2">{p.exitos} de {p.n} con cotización</span>
          </div>
        )}
      </div>
      <button type="button" onClick={() => setTabla(!tabla)} className="mt-1 text-[12px] text-text2 underline underline-offset-2">{tabla ? "Ocultar la tabla" : "Ver como tabla"}</button>
      {tabla && (
        <div className="mt-2 max-h-56 overflow-y-auto">
          <table className="tnum w-full text-left text-[12px]">
            <thead><tr className="text-text2"><th className="py-1 font-medium">Día</th><th className="font-medium">Con cotización</th><th className="font-medium">Dieron día</th><th className="font-medium">%</th></tr></thead>
            <tbody>{g.puntos.map((q) => <tr key={q.dia} className="border-t border-line"><td className="py-1">{dia(q.dia)}</td><td>{q.n}</td><td>{q.exitos}</td><td>{pct(q.tasa)}{q.fuera && " · fuera de lo normal"}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
