begin;
create table club.games(
 id uuid primary key default gen_random_uuid(),
 room uuid not null references club.rooms,
 author uuid not null references club.users,
 created_at timestamptz not null default now(),
 rev integer not null default 1,
 body jsonb not null
);
create index games_room on club.games(room);
alter table club.games enable row level security;
revoke all on club.games from public,anon,authenticated;

create function public.play_action(op text,p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); r uuid; d jsonb; m jsonb; k text; v jsonb; changes jsonb:='{}'; idx text;
 g club.games; b jsonb:=p->'body'; n int; names jsonb:='{}'; ev jsonb; x text;
begin
 select room into r from club.users where id=u;
 if r is null then raise exception '所属がありません'; end if;
 select data into d from club.rooms where id=r for update;
 if not exists(select from club.users where id=u and room=r) then raise exception 'アクセスできません'; end if;
 if op='batch' then
  select value,(ordinality-1)::text into m,idx from jsonb_array_elements(d->'members') with ordinality where value->>'id'=u::text;
  if m is null or jsonb_typeof(p->'changes') is distinct from 'object' then raise exception '予定が無効です'; end if;
  for k,v in select * from jsonb_each(p->'changes') loop
   if k !~ '^\d{4}-\d{2}-\d{2}$' or k::date not between date '1900-01-01' and date '2200-01-01'
     or v not in ('[]'::jsonb,'null'::jsonb,'[["00:00","24:00"]]'::jsonb) then raise exception '予定が無効です'; end if;
   if (m->'days'->k) is distinct from (p->'before'->k) then raise exception '別の端末で変更されました。取り消して再入力してください'; end if;
   changes:=changes||jsonb_build_object(k,v);
  end loop;
  update club.rooms set data=jsonb_set(d,array['members',idx,'days'],(m->'days')||changes) where id=r;
  return public.club_action('read','{}');
 end if;
 if op='list' then
  return (select coalesce(jsonb_agg(to_jsonb(t) order by body->>'date' desc,created_at,id),'[]') from club.games t where room=r);
 end if;
 if p->>'id' is not null then
  select * into g from club.games where room=r and id=(p->>'id')::uuid for update;
  if not found or (g.author<>u and d->>'admin' is distinct from u::text)
   or g.rev is distinct from (p->>'rev')::int then raise exception '権限がないか、更新済みです。一覧を再取得してください'; end if;
  if op='delete' then delete from club.games where id=g.id;return 'true';end if;
 end if;
 if op is distinct from 'save' or not coalesce(jsonb_typeof(b->'players')='array' and jsonb_array_length(b->'players') in (3,4)
  and jsonb_typeof(b->'rounds')='array' and jsonb_typeof(b->'done')='boolean' and (b->>'date')::date is not null
  and (b->>'start')::int>0 and (b->>'back')::int>0,false) then raise exception '対局データが無効です';end if;
 n:=jsonb_array_length(b->'players');
 -- Validate the shared record shape before another member can render it.
 if not coalesce(jsonb_typeof(b->'date')='string' and jsonb_typeof(b->'table')='string'
  and jsonb_typeof(b->'start')='number' and jsonb_typeof(b->'back')='number'
  and jsonb_array_length(b->'final') in (0,n) and jsonb_array_length(b->'uma')=n
  and (select abs(sum(value::text::numeric))<0.00001 from jsonb_array_elements(b->'uma'))
  and not exists(select from jsonb_array_elements((b->'uma')||(b->'final')) where jsonb_typeof(value)<>'number'),false)
 then raise exception '点数設定を確認してください';end if;
 for v in select value from jsonb_array_elements(b->'rounds') loop
  foreach k in array array['move','ready','calls','tenpai'] loop
   if jsonb_array_length(v->k) is distinct from n or exists(select from jsonb_array_elements(v->k) where jsonb_typeof(value)<>'string')
    then raise exception '局の人数を確認してください';end if;
  end loop;
  foreach k in array array['kind','label','yaku','points','turn','memo','han','fu','dora','hand'] loop
   if jsonb_typeof(v->k) is distinct from 'string' then raise exception '局の記録形式が無効です';end if;
  end loop;
  foreach k in array array['dealer','winner','loser','pot','honba'] loop
   if jsonb_typeof(v->k) is distinct from 'number' or (v->>k)::int < (case when k in ('winner','loser') then -1 else 0 end)
    or (k in ('dealer','winner','loser') and (v->>k)::int>=n) then raise exception '局の入力を確認してください';end if;
  end loop;
 end loop;
 if nullif(b->>'event','') is not null then
  select value into ev from jsonb_array_elements(d->'events') where value->>'id'=b->>'event';
  if ev is null or (ev->>'stage'='cancelled' and g.id is null) or ev->>'date'<>b->>'date' and g.body->>'date' is distinct from b->>'date' then raise exception '開催日を確認してください';end if;
 end if;
 for x in select jsonb_array_elements_text(b->'players') loop
  select value into m from jsonb_array_elements(d->'members') where value->>'id'=x;
  if m is null or names ? x then raise exception 'メンバーを確認してください';end if;
  if not coalesce(g.body->'players' ? x and g.body->>'event' is not distinct from b->>'event',false) then
   if not exists(select from club.users where id=x::uuid and room=r)
    or (ev is not null and not coalesce(ev->'replies'->x->>'name' is not null or ev->'plan'->'answers'->x->>'answer'='参加予定',false))
    then raise exception '参加者を確認してください';end if;
  end if;
  names:=names||jsonb_build_object(x,m->>'name');
 end loop;
 if (b->>'done')::boolean and (select count(*)<>n or sum(t::int)<>n*(b->>'start')::int or count(t)<>n from jsonb_array_elements_text(coalesce(b->'final','[]')) t) then raise exception '持ち点合計を確認してください';end if;
 b:=b||jsonb_build_object('names',names);
 if g.id is null then insert into club.games(room,author,body) values(r,u,b) returning * into g;
 else update club.games set body=b,rev=rev+1 where id=g.id returning * into g;end if;
 return to_jsonb(g);
end $$;
revoke all on function public.play_action(text,jsonb) from public,anon;
grant execute on function public.play_action(text,jsonb) to authenticated;
commit;
