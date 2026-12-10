begin read only;
with qq as (select q.id, q.conversation_id c, q.created_at t, q.quote_number, q.items->0->>'brand' brand, q.items->0->>'design' design, q.items->0->>'code' code, q.items->0->>'sizeLabel' med, q.total
  from quotes q join conversations cv on cv.id=q.conversation_id where q.created_at>=:'ini' and q.created_at<:'fin' and right(cv.phone,9)<>'993728763'),
o as (select qq.*, 
   (select row_to_json(x) from (select m.content, m.metadata->'oferta' oferta, m.created_at from messages m where m.conversation_id=qq.c and m.direction='outbound' and m.created_at<qq.t and m.metadata->'oferta' is not null and m.metadata->'oferta'<>'null'::jsonb order by m.created_at desc limit 1) x) ult,
   (select string_agg(m.content,' / ' order by m.created_at) from messages m where m.conversation_id=qq.c and m.direction='inbound' and m.created_at<qq.t and m.created_at>qq.t-interval '3 minutes') dijo
  from qq)
select c, quote_number, brand||' '||design||' '||med cotizado, ult->'oferta' oferta, left(ult->>'content',110) pregunta, left(dijo,60) cliente
from o where ult->'oferta'->>'clase'='una' and (ult->'oferta'->>'codigo' is null or ult->'oferta'->>'codigo' <> code)
  and position(lower(split_part(design,' ',1)) in lower(coalesce(ult->>'content',''))) = 0 order by c;

commit;
