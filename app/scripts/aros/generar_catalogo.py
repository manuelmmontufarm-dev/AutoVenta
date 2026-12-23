"""Arma `assets/mundillantas/aros.json` a partir de las fichas leídas del Excel de aros.

    python3 -I generar_catalogo.py fichas.json carpeta_fotos_limpias salida.json carpeta_fotos_publicas

`fichas.json` es el Excel pasado a fichas (una por aro, con su foto). Todo lo que el Excel no dice claro queda en `porConfirmar`
(lo ve el panel; al cliente el bot nunca le afirma ese dato).
"""
import json, os, re, shutil, sys, unicodedata

fichas, fotos, salida, publicas = json.load(open(sys.argv[1])), sys.argv[2], sys.argv[3], sys.argv[4]

ACABADOS = {
    "B/LP": ("Negro con labio pulido", ["negro", "pulido"]),
    "S/LP": ("Plateado con labio pulido", ["plateado", "pulido"]),
    "SL/LP": ("Plateado con labio pulido", ["plateado", "pulido"]),
    "SM/LP": ("Plateado maquinado con labio pulido", ["plateado", "pulido", "maquinado"]),
    "GM/LP": ("Gris grafito con labio pulido", ["gris", "pulido"]),
    "S/LP-RBT CH": ("Plateado con labio pulido y remaches cromados", ["plateado", "pulido", "cromado"]),
    "BM": ("Negro con caras maquinadas", ["negro", "maquinado"]),
    "BLACK MACHINE": ("Negro con caras maquinadas", ["negro", "maquinado"]),
    "BLACK MACHINED": ("Negro con caras maquinadas", ["negro", "maquinado"]),
    "BLACK/MACHINE BLACK": ("Negro con caras maquinadas oscuras", ["negro", "maquinado"]),
    "BM/UC-R": ("Negro maquinado con borde interior rojo", ["negro", "rojo", "maquinado"]),
    "BLACK MACHINE/UNDERCUT RED": ("Negro maquinado con borde interior rojo", ["negro", "rojo", "maquinado"]),
    "BM/UC-Y": ("Negro maquinado con borde interior amarillo", ["negro", "amarillo", "maquinado"]),
    "BM/UC-B": ("Negro maquinado con borde interior azul", ["negro", "azul", "maquinado"]),
    "BLACK MACHINE/UNDERCUT BLUE": ("Negro maquinado con borde interior azul", ["negro", "azul", "maquinado"]),
    "BM/UC MACH": ("Negro maquinado con detalle en el borde interior", ["negro", "maquinado"]),
    "BM/UC-M": ("Negro maquinado con detalle en el borde interior", ["negro", "maquinado"]),
    "BM/U-M": ("Negro maquinado con detalle en el borde interior", ["negro", "maquinado"]),
    "SM/UC-M": ("Plateado maquinado", ["plateado", "maquinado"]),
    "BM/L-B": ("Negro maquinado", ["negro", "maquinado"]),
    "BLACK/UNDERCUT": ("Negro con detalle en el borde interior", ["negro"]),
    "SP": ("Plateado pulido", ["plateado", "pulido"]),
    "S": ("Plateado", ["plateado"]),
    "B": ("Negro", ["negro"]),
    "BLACK": ("Negro", ["negro"]),
    "MTGM": ("Gris grafito mate", ["gris", "mate"]),
    "GUN METAL": ("Gris grafito", ["gris"]),
    "GUN METAL MACHINE": ("Gris grafito con caras maquinadas", ["gris", "maquinado"]),
    "GUN METAL MACHINED": ("Gris grafito con caras maquinadas", ["gris", "maquinado"]),
    "GUN METAL/LIP BLACK": ("Gris grafito con labio negro", ["gris", "negro"]),
    "GUN METAL MACHI/LIP POLISH/RIV": ("Gris grafito maquinado con labio pulido y remaches", ["gris", "pulido", "maquinado"]),
    "MCG-L": ("Gris con labio maquinado", ["gris", "maquinado"]),
    "XGR": ("Gris grafito", ["gris"]),
    "HYPER SILVER": ("Plateado brillante", ["plateado"]),
    "SILVER MACHINE": ("Plateado maquinado", ["plateado", "maquinado"]),
    "POLISH SILVER": ("Plateado pulido", ["plateado", "pulido"]),
    "HYPER BLACK /LIP POLISH": ("Negro metalizado con labio pulido", ["negro", "pulido"]),
    "HYPER BLACK/RING POLISH/RIVET": ("Negro metalizado maquinado con anillo pulido y remaches", ["negro", "pulido", "maquinado"]),
    "SMATTEB": ("Negro semimate", ["negro", "mate"]),
    "SMATTEBLACK": ("Negro semimate", ["negro", "mate"]),
    "SMATE BLACK": ("Negro semimate", ["negro", "mate"]),
    "SATIN BLACK": ("Negro satinado con centro cromado", ["negro", "mate", "cromado"]),
    "MATT BLACK": ("Negro mate", ["negro", "mate"]),
    "SMATTEGM": ("Gris grafito semimate", ["gris", "mate"]),
    "SMATTEBM": ("Negro semimate con caras maquinadas", ["negro", "mate", "maquinado"]),
    "SMATE BLACK MACHINE": ("Negro semimate con caras maquinadas", ["negro", "mate", "maquinado"]),
    "SMATE BLACK MACHINED": ("Negro semimate con caras maquinadas", ["negro", "mate", "maquinado"]),
    "SMATE BLACK/MACHINE": ("Negro semimate con caras maquinadas", ["negro", "mate", "maquinado"]),
    "SMATE BLACK/RIVET": ("Negro semimate con remaches", ["negro", "mate"]),
    "SMATE BLACK/ RIVET": ("Negro semimate con remaches", ["negro", "mate"]),
    "SMATE BLACK/MILLING": ("Negro semimate con detalles fresados", ["negro", "mate"]),
    "SMATTE BLACK/LIP POLISH": ("Negro semimate con labio pulido", ["negro", "mate", "pulido"]),
    "SMATE BLACK/RING SMATE POLISH": ("Negro semimate con anillo pulido", ["negro", "mate", "pulido"]),
    "BLACK/LIP POLISH": ("Negro con labio pulido", ["negro", "pulido"]),
    "BLACK MACHINE/ LIP POLISH": ("Negro maquinado con labio pulido", ["negro", "pulido", "maquinado"]),
    "BLACK RING/POLISHED": ("Negro con anillo pulido", ["negro", "pulido"]),
    "BLACK MACHINED/RIN BLACK": ("Negro maquinado con anillo negro", ["negro", "maquinado"]),
    "BLACK MACHINE/MILLED DOTS": ("Negro maquinado con puntos fresados", ["negro", "maquinado"]),
    "SMATE GUN METAL/ RING SMAT": ("Gris grafito semimate con anillo negro", ["gris", "negro", "mate"]),
    "OLIVIA GREEN /RING SMATE": ("Verde oliva con anillo negro", ["verde", "negro"]),
    "BM-RBT CHR": ("Negro maquinado con remaches cromados", ["negro", "maquinado", "cromado"]),
}
# El sello «OFERTA ESPECIAL» del Excel (imagen encima de la ficha), leído ficha por ficha.
OFERTA = set("""803.16220 A13.527 803.5331 803.164377 803.163674 803.163359 A14.1416 A15.1327 A15.1544 A15.1529 A15.1271
803.163655 A16.748 RGW8879 803.162948 DX681 DX681-SATIN 803.164282 A16.601 803.163521 803.8659 803.162313 803.163925
803.163926 803.163924 803.163200 803.11326 803.164254 803.8166 A17.680 803.164033 803.164237 803.163481 803.162450
A18.180 803.3775 A20.179 A20.191 A20.183 A20.178 803.16312""".split())
# Lo que se corrige mirando la foto o la sección, con lo que falta confirmar con el negocio.
CORRECCION = {
    "A16.770": dict(acabado="Negro brillante", colores=["negro"]),
    "A13.393": dict(acabado="Gris metálico con labio pulido", colores=["gris", "pulido"], porConfirmar=["El Excel dice negro (B/LP) y la foto es gris"]),
    "A16.798": dict(porConfirmar=["El Excel dice gris grafito semimate y la foto se ve negra con caras maquinadas"]),
    "803.164282": dict(perforacion=[(5, 100.0), (5, 114.3)], porConfirmar=["La descripción dice 100X4, pero está en la sección 5/10 huecos y la foto tiene 10 huecos"]),
    "803.163921": dict(medida=(16, 8.0), porConfirmar=["La descripción dice 6.5 pulgadas de ancho; la ficha y la web de RW dicen 8"]),
    "A17.529": dict(acabado="Plateado maquinado con anillo negro", colores=["plateado", "maquinado", "negro"], porConfirmar=["Falta el ET en el Excel"]),
    "A20.178": dict(medida=(20, 8.5), perforacion=[(5, 114.3)], acabado="Negro con filos maquinados", colores=["negro", "maquinado"], porConfirmar=["La descripción del Excel es una letra «Z»: faltan ET y centro"]),
    "803.163200": dict(nota=None, porConfirmar=["El Excel anota «MUNDI» junto al código"]),
    "61630": dict(nota="Tres tapacubos vienen pegados con silicona.", acabado="Negro mate", colores=["negro", "mate"]),
    "JAC-T8-R18": dict(medida=(18, None), perforacion=[(6, 139.7)], acabado="Negro con caras maquinadas", colores=["negro", "maquinado"], condicion="usado",
                       nota="Aros usados, originales de JAC T8/T6.", vehiculos=["JAC T8", "JAC T6"], porConfirmar=["Faltan ancho, ET y centro"]),
    "803.163944": dict(perforacion=[(5, 135.0), (5, 139.7)]),
    "A17.680": dict(perforacion=[(5, 100.0), (5, 114.3)], porConfirmar=["La descripción dice 114.3X10 y la ficha 100/114"]),
}
SIN_TILDE = lambda t: "".join(c for c in unicodedata.normalize("NFD", t) if unicodedata.category(c) != "Mn")
PCD = {"100": 100.0, "108": 108.0, "114": 114.3, "114.3": 114.3, "127": 127.0, "130": 130.0, "135": 135.0, "139": 139.7, "139.7": 139.7, "13973": 139.7}
TIPO = [("DMAX", "camioneta"), ("CAMIONETA", "camioneta"), ("VITARA", "todoterreno"), ("CHINOS", "suv"), ("SUV", "suv"), ("FORD", "auto"), ("AUTOS", "auto")]

def limpio(t): return re.sub(r"\s+", " ", (t or "").replace("\n", " ")).strip()

aros, vistos, problemas = [], {}, []
for f in fichas:
    desc, cod = limpio(f["desc"]), limpio(f["code"]).replace("CODIGO", "").strip()
    if f["p1"] is None: continue
    head = " | ".join(map(str, f["head"]))
    juegos = 2 if "2 JUEGOS" in cod else None
    suelto = "SOLO 1 ARO" in cod
    cod = re.sub(r"\s*(2 JUEGOS|\(SOLO 1 ARO\)|MUNDI|MATT BLACK.*)", "", cod).strip()
    if cod == "R18 JAC USADO": cod = "JAC-T8-R18"
    if cod == "DX681 SATIN": cod = "DX681-SATIN"
    sin_codigo = not cod
    if sin_codigo: cod = "R13-4X100"
    c = CORRECCION.get(cod, {})
    conf = list(c.get("porConfirmar", []))
    if sin_codigo: conf.append("El Excel no trae código para este aro")
    d = desc.upper().replace(",", ".")
    m = re.match(r"(\d{2})X(\d{1,2}(?:\.\d+)?)", d)
    dia, ancho = c.get("medida") or ((int(m[1]), float(m[2])) if m else (int(f["sheet"][1:]), None))
    if "perforacion" in c: perf = c["perforacion"]
    else:
        p = re.search(r"\s((?:\d{3,5}(?:\.\d)?)(?:/\d{3,5}(?:\.\d)?)?)X(\d{1,2})\b", d)
        pcds, n = [PCD[x] for x in p[1].split("/")], int(p[2])
        por = n // 2 if len(pcds) == 2 and n in (8, 10, 12) else n
        perf = [(por, x) for x in pcds]
    et = re.search(r"ET\s?(-?\d+)", d); cb = re.search(r"CB\s?(\d+(?:\.\d+)?)", d)
    ac = re.sub(r"^.*?CB\s?[\d.]+\s*", "", d) if cb else re.sub(r"^.*X\d{1,2}\s+(?:ET-?\d*\s*)?", "", d)
    ac = limpio(ac)
    if "acabado" in c: acabado, colores = c["acabado"], c["colores"]
    elif ac in ACABADOS: acabado, colores = ACABADOS[ac]
    else: acabado, colores = "", []; problemas.append((cod, ac))
    num = lambda v: float(v) if isinstance(v, (int, float)) else None
    a = {
        "id": SIN_TILDE(cod).lower().replace(".", "-").replace(" ", "-") + ("-emergencia" if suelto else ""),
        "codigo": cod, "marca": "RW" if cod.startswith("803.") else "BM" if re.match(r"A\d\d\.", cod) else None, "diametro": dia, "ancho": ancho,
        "perforaciones": [{"pernos": n, "pcd": x} for n, x in perf],
        "et": int(et[1]) if et else None, "cb": float(cb[1]) if cb else None,
        "acabado": acabado, "colores": colores,
        "tipo": next(t for k, t in TIPO + [("", "suv")] if k in head.upper()),
        "seccion": limpio(re.sub(r"\s*\|\s*", " · ", head)),
        "vehiculos": c.get("vehiculos", ["CHEVROLET D-MAX NUEVA"] if "DMAX" in head else []),
        "condicion": c.get("condicion", "nuevo"), "unidad": "aro" if suelto else "juego", "juegos": juegos,
        "precioSinServicio": num(f["p1"]), "precioConServicio": num(f["p2"]),
        "oferta": (cod in OFERTA), "nota": "Un solo aro, para emergencia." if suelto else c.get("nota"),
        "porConfirmar": conf, "foto": None, "fotoReferencial": False,
    }
    foto = [i for i in f["imgs"] if os.path.exists(os.path.join(fotos, re.sub(r"\.\w+$", ".jpg", i)))]
    if a["id"] in vistos:  # la misma ficha repetida en el Excel: una sola, con la foto y las unidades que tenga
        b = vistos[a["id"]]; b["juegos"] = b["juegos"] or a["juegos"]
        if foto and b["_f"] is None: b["_f"] = foto[-1]
        continue
    a["_f"] = foto[-1] if foto else None
    vistos[a["id"]] = a; aros.append(a)
# Sin foto en el Excel: la de un aro parecido, siempre rotulada «Foto referencial».
REFERENCIAL = {"r13-4x100": "803-162722", "803-163267": "a15-1838", "803-164017": "803-8659"}
for a in aros:
    f = a.pop("_f")
    if f:
        shutil.copy(os.path.join(fotos, re.sub(r"\.\w+$", ".jpg", f)), os.path.join(publicas, a["id"] + ".jpg"))
        a["foto"] = f"/assets/aros/{a['id']}.jpg"
for a in aros:
    if not a["foto"]:
        a["foto"], a["fotoReferencial"] = f"/assets/aros/{REFERENCIAL[a['id']]}.jpg", True
aros.sort(key=lambda a: (a["diametro"], a["perforaciones"][0]["pernos"], a["codigo"]))
json.dump({"fuente": "AROS2027.xlsx", "generado": "2026-12-22", "aros": aros}, open(salida, "w"), ensure_ascii=False, indent=1)
print(len(aros), "aros;", sum(a["oferta"] for a in aros), "en oferta;", sum(a["precioConServicio"] is None for a in aros), "sin precio;",
      "sin foto:", [a["id"] for a in aros if a["fotoReferencial"]], "; acabado sin traducir:", problemas, "; ofertas que no calzan:", OFERTA - {a["codigo"] for a in aros})
