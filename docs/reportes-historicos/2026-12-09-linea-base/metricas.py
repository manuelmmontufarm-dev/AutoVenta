import json, subprocess, sys, re, statistics as st
S='/private/tmp/claude-502/s/069967316470/scratchpad/aud'
INI='2026-11-28 05:00+00'; FIN='2026-12-09 23:54+00'
def q(n,sql):
    r=subprocess.run(["psql",open(f"{S}/.{n}.url").read().strip(),"-AtX","-c","begin read only;","-c",sql,"-c","commit;"],capture_output=True,text=True)
    if r.returncode: sys.exit(r.stderr)
    return json.loads("".join(l for l in r.stdout.split("\n") if l not in("BEGIN","COMMIT","")) or "null")
def norm(t): return re.sub(r'\W+',' ',re.sub(r'\d+([.,]\d+)?','#',(t or '').lower())).strip()
res={}
for n in ('depot','competi','mundi'):
    ms=q(n,f"""select json_agg(x) from (select m.id, m.conversation_id c, extract(epoch from m.created_at) t, m.direction d, m.author_kind ak, m.type ty, m.status s, m.content tx,
       m.metadata->>'piece' piece, (m.metadata ? 'followUpAttemptId' or m.metadata ? 'followUpJobId' or m.metadata ? 'plantilla' or m.metadata ? 'recordatorioVisita') seg,
       m.metadata->'oferta'->>'tipo' oferta
       from messages m join conversations cv on cv.id=m.conversation_id where m.created_at>='{INI}' and m.created_at<'{FIN}' and right(cv.phone,9)<>'993728763' order by m.conversation_id, m.created_at, m.id) x""")
    g=q(n,f"select json_object_agg(verdict,c) from (select verdict,count(*) c from guardian_reviews where created_at>='{INI}' and created_at<'{FIN}' group by 1) x")
    gcat=q(n,f"""select json_agg(x) from (select f->>'categoria' cat, count(*) c from guardian_reviews g, jsonb_array_elements(g.findings) f where g.created_at>='{INI}' and g.created_at<'{FIN}' and verdict<>'aprobar' group by 1 order by 2 desc limit 25) x""")
    convs={}
    for m in ms: convs.setdefault(m['c'],[]).append(m)
    lat=[];burst=[];lens=[];rep_convs=0;cot_rep=0;conf=0;failed=0;nbot=0;long=0;segs=0;multi_q=0
    confre=re.compile(r'no (le )?entiend|no entend|\?\?+|ya le dij|ya te dij|ya dije|como asi|cómo así|no me (est[aá]s?|est[aá]) entendiendo|le estoy (diciendo|preguntando)|eso no (es|fue) lo que|^\?+$',re.I)
    conf_ids=[];rep_ids=[];cotrep_ids=[]
    for c,l in convs.items():
        i=0;seen={};rep=False;ncot=0;cf=False
        while i<len(l):
            m=l[i]
            if m['d']=='inbound':
                if confre.search(m['tx'] or ''): cf=True
                j=i
                while j+1<len(l) and l[j+1]['d']=='inbound': j+=1
                k=j+1;b=0
                while k<len(l) and l[k]['d']=='outbound' and l[k]['ak']=='bot' and not l[k]['seg']: b+=1;k+=1
                if b:
                    lat.append(l[j+1]['t']-l[j]['t']); burst.append(b)
                i=k if b else j+1
            else: i+=1
        for m in l:
            if m['d']=='outbound' and m['ak']=='bot':
                nbot+=1
                if m['s']=='failed': failed+=1
                if m['seg']: segs+=1
                if m['ty']=='text' and not m['seg']:
                    L=len(m['tx'] or ''); lens.append(L)
                    if L>450: long+=1
                    k=norm(m['tx'])
                    if len(k)>25:
                        seen[k]=seen.get(k,0)+1
                    if m['oferta']=='oferta_de_cotizar' or re.search(r'¿le (la |las )?cotizo',(m['tx'] or '').lower()): ncot+=1
        if any(v>=2 for v in seen.values()): rep_convs+=1; rep_ids.append(c)
        if ncot>=3: cot_rep+=1; cotrep_ids.append(c)
        if cf: conf+=1; conf_ids.append(c)
    lat.sort()
    pct=lambda a,p: a[min(len(a)-1,int(len(a)*p))] if a else None
    tot=sum(g.values())
    res[n]=dict(convs=len(convs), turnos=len(lat), lat_p50=round(pct(lat,.5)), lat_p95=round(pct(lat,.95)), lat_max=round(lat[-1]), turnos_mas_2min=sum(1 for x in lat if x>120),
        msjs_por_turno_prom=round(st.mean(burst),2), turnos_con_3mas=round(100*sum(1 for b in burst if b>=3)/len(burst),1), turnos_con_4mas=round(100*sum(1 for b in burst if b>=4)/len(burst),1),
        largo_med=round(st.median(lens)), largo_prom=round(st.mean(lens)), pct_textos_largos=round(100*long/len(lens),1),
        convs_con_texto_repetido=f"{rep_convs} ({round(100*rep_convs/len(convs))}%)", convs_con_3mas_le_cotizo=f"{cot_rep} ({round(100*cot_rep/len(convs))}%)",
        convs_cliente_confundido=f"{conf} ({round(100*conf/len(convs),1)}%)", envios_fallidos=failed, bot_msgs=nbot, seguimientos=segs,
        guardian=g, guardian_pct_corrige=round(100*(tot-g.get('aprobar',0))/tot,1) if tot else None, guardian_cats=[(x['cat'],x['c']) for x in (gcat or [])][:14])
    json.dump(dict(conf=conf_ids,rep=rep_ids,cotrep=cotrep_ids),open(f"{S}/ids-{n}.json","w"))
for n,r in res.items():
    print("==",n)
    for k,v in r.items(): print(f"  {k}: {v}")
