begin read only;
with o as (
  select distinct on (m.conversation_id) m.conversation_id c, m.created_at t, jsonb_array_length(m.metadata->'codes') nop,
    (select min((x)::numeric) from jsonb_array_elements_text(m.metadata->'preciosMostrados') x) pmin
  from messages m join conversations cv on cv.id=m.conversation_id
  where m.metadata->>'piece'='options' and m.created_at>=:'ini' and m.created_at<:'fin' and right(cv.phone,9)<>'993728763'
  order by m.conversation_id, m.created_at),
t as (select o.*,
   (select min(created_at) from messages i where i.conversation_id=o.c and i.direction='inbound' and i.created_at>o.t) sig,
   exists(select 1 from quotes q where q.conversation_id=o.c and q.created_at>o.t) cot
  from o),
u as (select t.*, 
   (select count(*) from messages b where b.conversation_id=t.c and b.direction='outbound' and b.author_kind='bot' and b.created_at>=t.t and b.created_at < coalesce(t.sig, t.t+interval '3 minutes') and b.created_at < t.t+interval '3 minutes') nmsg,
   (select sum(length(content)) from messages b where b.conversation_id=t.c and b.direction='outbound' and b.type='text' and b.author_kind='bot' and b.created_at>=t.t and b.created_at < coalesce(t.sig, t.t+interval '3 minutes') and b.created_at < t.t+interval '3 minutes') chars
  from t)
select 'por_n_opciones' k, nop::text g, count(*) n, round(100.0*count(sig)/count(*)) pct_responde, round(100.0*count(*) filter (where cot)/count(*)) pct_cotiza, round(avg(nmsg),1) msgs, round(avg(chars)) chars, round(percentile_cont(0.5) within group (order by pmin)::numeric,0) precio_min_med from u group by 2
union all select 'total','', count(*), round(100.0*count(sig)/count(*)), round(100.0*count(*) filter (where cot)/count(*)), round(avg(nmsg),1), round(avg(chars)), round(percentile_cont(0.5) within group (order by pmin)::numeric,0) from u
union all select 'por_largo', case when chars>700 then '>700' when chars>350 then '350-700' else '<350' end, count(*), round(100.0*count(sig)/count(*)), round(100.0*count(*) filter (where cot)/count(*)), round(avg(nmsg),1), round(avg(chars)), round(percentile_cont(0.5) within group (order by pmin)::numeric,0) from u group by 2
order by 1,2;
select 'alertas', type, count(*), count(distinct conversation_id) from bot_alerts where created_at>=:'ini' and created_at<:'fin' and type in ('pedido_sin_stock','stock_insuficiente','equivalencia_falsa','guardian_sin_revision','calco_reciente','guard_saludo_repetido','caso_sin_resolver','cliente_sin_respuesta','envio_fuera_de_cobertura','human_requested','guardian_hecho_nuevo_bloqueado') group by 2 order by 3 desc;
commit;
