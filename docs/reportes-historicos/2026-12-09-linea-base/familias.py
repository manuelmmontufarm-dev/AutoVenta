import json,glob,re,collections as C,sys
S='/private/tmp/claude-502/s/069967316470/scratchpad/aud'
FAM=[
 ('F01 elige y sale otra cosa / no sale', r'se cotiza (u ofrece |o reenv[ií]a )?otra|cotiza otr|vuelve a (preguntar|pedir permiso)|no sale la cotizaci|cotizaci[oó]n queda bloqueada|cantidad cotizada distinta|cambia el producto aceptado|texto confirma un producto|dos botones|dice que cotiz[oó] y no|no lo reconoce|se neg[oó] a cotizar|al elegir no cotiza|bloquea la cotizaci|nunca se cambia|reofrece lo rechazado|m[aá]s cara|opci[oó]n m[aá]s cara'),
 ('F02 foto del cliente mal entendida', r'foto'),
 ('F03 sin medida completa: lámina mezclada y pide medida en bucle', r'medidas mezcladas|solo (da )?(el )?(aro|rin)|medida incompleta|pide la medida|pedir la medida|pide el dato|medida que el cliente (nunca|no) dio|igual pide la medida|plantilla de medida|insiste en la medida|medidas distintas|no sabe leer la medida|no logra dar la medida'),
 ('F04 seguimiento automático que no lee el chat', r'seguimiento|recordatorio'),
 ('F05 no hay lo que pidió: «un asesor ya lo revisa» / equivalentes confusos', r'sin stock|asesor ya|un asesor l[eo]|no existe en su medida|que no hay|sin cat[aá]logo|equivalente|no se la ofrezco|[uú]nica que tengo|una sola opci[oó]n|marca que no|no la maneja|la describe en vez'),
 ('F06 cliente de otra ciudad: mapa y cita', r'otra ciudad|queda lejos|env[ií]o'),
 ('F07 pide aros (rines) y recibe llantas', r'aros?\b.*(rines|rin)|rines'),
 ('F08 muro de números / lista repetida / explicación larga', r'demasiados n[uú]meros|dos precios|4 opciones|repite la lista|repite la cotizaci|misma lista|bloque largo|respuesta larga|demasiado larga|tabla de precios|jerga|tecnicismos|repite el precio|incluye'),
 ('F09 mensajes seguidos → respuestas que se pisan', r'mensajes? (del cliente )?seguidos|se pisan|contesta dos veces|dos l[aá]minas|r[aá]faga|cruzados|uno por uno|dos respuestas'),
 ('F10 palabra suelta, modismo o falta de ortografía mal entendida', r'palabra suelta|modismo|treadwear|mal escrit|faltas de ortograf|otro orden|ambigu|de qu[eé] ciudad|de contado|sin separadores|pulgadas|tipeo|n[uú]mero m[aá]s|m[aá]s alta|lonas|procedencia|con «x»'),
 ('F11 Guardián: sale sin revisar o la corrección rompe el mensaje', r'guardi[aá]n|sin revis|hu[eé]rfano|recorte|recortado|mocha|coja|colgad|remendad|mensaje roto|bloque vac[ií]o|nota interna'),
 ('F12 promo / anuncio: precio distinto o promesa sin promo', r'promo|anuncio|afiche|competencia'),
 ('F13 visita o dato inventado a partir de un número o fecha suelta', r'registra(da)? como visita|fecha de visita|tomad[oa] como (fecha|cantidad|precio|compromiso)|n[uú]meros? sueltos?|visita inventada|se toma como compromiso|visita pendiente'),
 ('F14 local / dirección (Mundillantas)', r'\blocal(es)?\b|direcci'),
 ('F15 reinicio por inactividad / re-saludo', r'reinicio|re-saludo|saludo'),
 ('F16 pregunta de permiso o de elección repetida', r'pregunta .*repetid|repetid[ao] tras|misma pregunta|men[uú] .*repetid|insiste tras|calca'),
]
def fam(h):
    t=((h.get('familia_sugerida') or '')+' | ').lower()
    for n,rx in FAM:
        if re.search(rx,t): return n
    t=(h.get('resumen') or '').lower()
    for n,rx in FAM:
        if re.search(rx,t): return n
    return 'F99 otras'
out={}
for neg,pats in (('competi+mundi',('competi','mundi')),('competi',('competi',)),('mundi',('mundi',)),('depot',('depot',))):
    hall=[];convs=[]
    for p in pats:
        for f in glob.glob(f'{S}/hallazgos/{p}-*.json'):
            d=json.load(open(f)); 
            for h in d['hallazgos']: h['neg']=p
            hall+=d['hallazgos']; convs+=d['conversaciones']
    env=[h for h in hall if h.get('llego_al_cliente')]
    cnt=C.defaultdict(lambda:[0,0,set(),0])
    for h in hall:
        k=fam(h); h['fam']=k
        if h.get('llego_al_cliente'):
            cnt[k][0]+=1; cnt[k][1]+= h['severidad']=='alta'; cnt[k][2].add((h['neg'],h['id']))
        else: cnt[k][3]+=1
    print(f'\n== {neg}: {len(convs)} convs, {len(env)} enviados')
    for k,v in sorted(cnt.items(), key=lambda x:-x[1][0]):
        print(f"  {k:75s} enviados {v[0]:3d} (altos {v[1]:2d}) convs {len(v[2]):3d} ({100*len(v[2])/len(convs):.0f}%) contenidos {v[3]}")
    out[neg]=hall
json.dump(out,open(f'{S}/hall-fam.json','w'),ensure_ascii=False)
