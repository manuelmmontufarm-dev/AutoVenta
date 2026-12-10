#!/usr/bin/env python3
"""Exporta conversaciones (solo lectura) a fichas de texto para leerlas completas.
uso: export.py <negocio> <ini_utc> <fin_utc> [limite_muestra]
"""
import json, subprocess, sys, os, random

S = os.path.dirname(os.path.abspath(__file__))
neg, ini, fin = sys.argv[1], sys.argv[2], sys.argv[3]
muestra = int(sys.argv[4]) if len(sys.argv) > 4 else 0
url = open(f"{S}/.{neg}.url").read().strip()
out = f"{S}/conv/{neg}"
os.makedirs(out, exist_ok=True)


def q(sql):
    r = subprocess.run(["psql", url, "-AtX", "-c", "begin read only;", "-c", sql, "-c", "commit;"],
                       capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(r.stderr)
    lines = [l for l in r.stdout.split("\n") if l and l not in ("BEGIN", "COMMIT")]
    return json.loads("".join(lines) or "null")


ids = q(f"""select json_agg(id order by id) from (
  select distinct m.conversation_id id from messages m
  where m.created_at >= '{ini}' and m.created_at < '{fin}') t""") or []
if muestra and len(ids) > muestra:
    # muestra: solo conversaciones NUEVAS en la ventana, al azar con semilla fija
    nuevas = q(f"""select json_agg(id order by id) from conversations c
      where (select min(created_at) from messages m where m.conversation_id=c.id and m.direction='inbound') >= '{ini}'
        and (select count(*) from messages m where m.conversation_id=c.id and m.direction='inbound') >= 3""") or []
    random.seed(20261209)
    ids = sorted(random.sample(nuevas, min(muestra, len(nuevas))))
print(neg, "conversaciones:", len(ids))
idl = ",".join(map(str, ids))
TZ = "America/Guayaquil"
ts = lambda c: f"to_char({c} at time zone '{TZ}','MM-DD HH24:MI:SS')"

convs = q(f"select json_agg(row_to_json(c)) from conversations c where id in ({idl})")
msgs = q(f"""select json_agg(t) from (select id, conversation_id cid, created_at ca, {ts('created_at')} h, direction d, author_kind ak,
  type ty, status st, content, metadata md, cycle cy, created_at < '{ini}' antes from messages where conversation_id in ({idl}) order by created_at, id) t""") or []
runs = q(f"""select json_agg(t) from (select conversation_id cid, created_at ca, {ts('created_at')} h, route, model, stage, latency_ms lat, error, tools, iterations it
  from ai_runs where conversation_id in ({idl}) order by created_at) t""") or []
gr = q(f"""select json_agg(t) from (select conversation_id cid, created_at ca, {ts('created_at')} h, verdict, findings, original_text o, corrected_text c, latency_ms lat
  from guardian_reviews where conversation_id in ({idl}) order by created_at) t""") or []
al = q(f"""select json_agg(t) from (select conversation_id cid, created_at ca, {ts('created_at')} h, type, summary, exact_reason er
  from bot_alerts where conversation_id in ({idl}) order by created_at) t""") or []
qs = q(f"""select json_agg(t) from (select conversation_id cid, created_at ca, {ts('created_at')} h, quote_number qn, items, total, cycle
  from quotes where conversation_id in ({idl}) order by created_at) t""") or []
st = q(f"""select json_agg(x) from (select conversation_id cid, created_at ca, {ts('created_at')} h, from_stage f, to_stage ts, actor, reason
  from stage_transitions where conversation_id in ({idl}) order by created_at) x""") or []

by = {}
def add(rows, kind):
    for r in rows:
        by.setdefault(r["cid"], []).append((r["ca"], kind, r))
for rows, k in ((msgs, "0m"), (runs, "1r"), (gr, "2g"), (al, "3a"), (qs, "4q"), (st, "5s")):
    add(rows, k)

RUIDO = {"advisor_follow_up", "recommend_close_lost", "two_follow_ups_no_reply", "quote_created"}
SKIP_ROUTE = ("guardian", "post_turn_stage")

def cut(s, n):
    s = (s or "").strip()
    return s if len(s) <= n else s[:n] + "…"

index = []
for c in convs:
    cid = c["id"]
    L = []
    hechos = {k: c[k] for k in ("stage", "status", "assigned_to", "tire_size", "vehicle", "vehicle_year", "selected_product_code",
                                "selected_quantity", "visit_date", "visit_time_label", "customer_commitment", "nearest_store",
                                "cobertura_estado", "cobertura_ciudad", "closed_reason", "bot_paused_until", "bot_paused_reason",
                                "current_cycle") if c.get(k) not in (None, "")}
    L.append(f"# CONV {cid} [{neg}] cliente={cut(c.get('name') or '', 20)} ···{(c.get('phone') or '')[-4:]}")
    L.append("HECHOS (lo que el bot cree saber): " + json.dumps(hechos, ensure_ascii=False))
    L.append("")
    nin = nout = 0
    aprob = 0
    for ca, kind, r in sorted(by.get(cid, []), key=lambda x: (x[0], x[1])):
        if kind == "0m":
            md = r["md"] or {}
            tag = []
            if r["antes"]: tag.append("ANTES-DE-VENTANA")
            if md.get("anuncio"): tag.append("vino-de-anuncio")
            if md.get("boton"): tag.append("botón:" + json.dumps(md["boton"], ensure_ascii=False)[:80])
            if md.get("followUpAttemptId") or md.get("followUpJobId"): tag.append("SEGUIMIENTO-AUTOMÁTICO")
            if md.get("plantilla"): tag.append("plantilla:" + str(md["plantilla"])[:60])
            if md.get("automatica"): tag.append("automática")
            if md.get("recordatorioVisita"): tag.append("recordatorio-visita")
            if md.get("resumedAfterHuman"): tag.append("retomó-tras-humano")
            if md.get("botones"): tag.append("botones=" + "/".join(b.get("titulo", "") for b in md["botones"]))
            if md.get("oferta"): tag.append("oferta=" + json.dumps(md["oferta"], ensure_ascii=False))
            if md.get("medida_escrita"): tag.append("medida_detectada=" + ",".join(md["medida_escrita"]))
            if r["st"] == "failed": tag.append("FALLÓ-ENVÍO:" + cut(json.dumps(md.get("error"), ensure_ascii=False), 120))
            if r["d"] == "inbound":
                quien = "CLIENTE"; nin += 0 if r["antes"] else 1
            else:
                quien = "BOT" if r["ak"] == "bot" else f"ASESOR-HUMANO({r['ak']})"
                nout += 0 if r["antes"] else 1
            txt = cut(r["content"], 1400)
            if r["ty"] != "text": txt = f"[{r['ty']}] " + txt
            if md.get("piece"):
                esc = md.get("escalones") or {}
                det = "; ".join(f"{k}: {v['nombre']} tarjeta ${v.get('precio_con_iva')} efectivo ${v.get('efectivo_con_iva')}"
                                for k, v in esc.items() if v)
                txt += f"  {{pieza={md['piece']} medida={md.get('sizeLabel')} cantidad={md.get('cantidad')} recomendado={md.get('recomendado')} {det} motivo={cut(md.get('motivo'),120)} precios={md.get('preciosMostrados')}}}"
            L.append(f"[{r['h']}] m{r['id']} {quien}{' ('+'; '.join(tag)+')' if tag else ''}: {txt}")
        elif kind == "1r":
            if r["route"].startswith(SKIP_ROUTE) and not r["error"]:
                continue
            L.append(f"    · IA {r['route']} {r['model']} etapa={r['stage']} {r['lat']}ms herramientas={json.dumps(r['tools'], ensure_ascii=False)}"
                     + (f" ERROR={cut(r['error'],200)}" if r["error"] else ""))
        elif kind == "2g":
            if r["verdict"] == "aprobar":
                aprob += 1; continue
            f = "; ".join(f"[{x.get('categoria')}/{x.get('severidad')}] {cut(x.get('detalle'),260)}" for x in (r["findings"] or []))
            L.append(f"    · GUARDIÁN {r['verdict']} ({r['lat']}ms): {f}")
            if r["o"]: L.append(f"        BORRADOR-DEL-VENDEDOR (no enviado tal cual): {cut(r['o'],450)}")
        elif kind == "3a":
            if r["type"] in RUIDO: continue
            L.append(f"    · ALERTA {r['type']}: {cut(r['summary'],160)} | {cut(r['er'],200)}")
        elif kind == "4q":
            it = "; ".join(f"{i.get('quantity')}× {i.get('brand')} {i.get('design')} {i.get('sizeLabel')} ({i.get('code')}) a ${i.get('salePriceWithTax')}" for i in (r["items"] or []))
            L.append(f"    · COTIZACIÓN-REGISTRADA {r['qn']} ciclo={r['cycle']}: {it} TOTAL ${r['total']}")
        elif kind == "5s":
            L.append(f"    · ETAPA {r['f']}→{r['ts']} ({r['actor']}: {cut(r['reason'],90)})")
    L.append(f"\n(revisiones del Guardián aprobadas sin cambio: {aprob})")
    txt = "\n".join(L)
    open(f"{out}/conv-{cid}.txt", "w").write(txt)
    index.append({"id": cid, "chars": len(txt), "in": nin, "out": nout})
json.dump(index, open(f"{out}/index.json", "w"))
print("chars total:", sum(i["chars"] for i in index), "| con ≥1 mensaje del cliente en ventana:", sum(1 for i in index if i["in"]))
