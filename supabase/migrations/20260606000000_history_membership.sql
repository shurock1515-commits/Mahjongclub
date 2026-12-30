-- Additive upgrade after deadlines. No existing membership, token or reservation is rewritten.
create table club.exclusions(
 member uuid primary key references club.users,
 room uuid not null references club.rooms,
 kicked_at timestamptz not null default clock_timestamp(),
 released_at timestamptz
);
create table club.history_hidden(
 room uuid not null references club.rooms,
 kind text not null check(kind in ('finished','cancelled','withdrawals','mail')),
 item uuid not null,
 actor uuid not null,
 hidden_at timestamptz not null default clock_timestamp(),
 primary key(room,kind,item)
);
alter table club.exclusions enable row level security;
alter table club.history_hidden enable row level security;
revoke all on club.exclusions,club.history_hidden from public,anon,authenticated;

create function club.history_kind(e jsonb) returns text language sql stable set search_path='' as $$
 select case when e->>'stage'='cancelled' then 'cancelled'
  when e->>'stage'='finished' or
   ((e->>'date')::date+(e->>'end')::time) <= (statement_timestamp() at time zone 'Asia/Tokyo')
  then 'finished' end;
$$;
revoke all on function club.history_kind from public,anon,authenticated;

alter function public.club_action(text,jsonb) rename to deadlines_v5;
alter function public.deadlines_v5(text,jsonb) set schema club;
revoke all on function club.deadlines_v5(text,jsonb) from public,anon,authenticated;

create function public.club_action(op text,p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); rid uuid; target uuid; doc jsonb; result jsonb;
 removed club.exclusions%rowtype; category text; item_id uuid; valid boolean;
 excluded text[]; names jsonb; blocked jsonb;
begin
 if u is null or not exists(select from auth.users where id=u and email_confirmed_at is not null)
  then raise exception 'メール認証が必要です';end if;
 if op is null or jsonb_typeof(p) is distinct from 'object' then raise exception '無効な操作です'; end if;

 select room into rid from club.users where id=u;
 if rid is null then
  select * into removed from club.exclusions where member=u;
  if found then
   if op='read' then return null;end if;
   if op='eligible' then return 'false'::jsonb;end if;
   if op<>'join' or removed.released_at is null then raise exception 'このサークルには参加できません';end if;
   -- Release authorizes a new invitation check, never an automatic login.
   rid:=removed.room;
   perform 1 from club.rooms where id=rid and token=encode(sha256(convert_to(p->>'token','UTF8')),'hex') for update;
   if not found then raise exception '招待が無効です';end if;
   delete from club.exclusions where member=u and room=rid and released_at is not null;
   if not found then raise exception '再参加の許可がありません';end if;
   update club.users set room=rid where id=u and room is null;
   op:='read';
  end if;
 end if;
 if rid is not null then
  -- Serialize mutations with removal, then check membership again after waiting.
  if op not in ('read','eligible') then
   select data into doc from club.rooms where id=rid for update;
   if not exists(select from club.users where id=u and room=rid) then raise exception '所属していません';end if;
  end if;
 end if;

 if op in ('kick','release','hide_history') then
  if rid is null or doc->>'admin' is distinct from u::text then raise exception '管理者専用です';end if;
  if op in ('kick','release') then
   target:=(p->>'member')::uuid;
   if target=u or target is null then raise exception '管理者自身は退出できません';end if;
   if op='kick' then
    update club.users set room=null where id=target and room=rid;
    if not found then raise exception '所属メンバーではありません';end if;
    insert into club.exclusions(member,room) values(target,rid);
    update club.withdrawals set status='closed',resolved_at=clock_timestamp(),resolved_by=u
      where room=rid and member=target and status='pending';
   else
    update club.exclusions set released_at=clock_timestamp() where room=rid and member=target and released_at is null;
    if not found then raise exception '強制退出の対象ではありません';end if;
   end if;
  else
   category:=p->>'kind';
   if jsonb_typeof(p->'ids') is distinct from 'array' or jsonb_array_length(p->'ids')=0
    then raise exception '履歴を選択してください';end if;
   -- Only the IDs explicitly confirmed by the administrator, never newly arrived rows.
   for item_id in select distinct value::uuid from jsonb_array_elements_text(p->'ids') loop
    valid:=case
      when category in ('finished','cancelled') then exists(
       select from jsonb_array_elements(doc->'events') ev
       where ev->>'id'=item_id::text and club.history_kind(ev)=category)
      when category='withdrawals' then exists(
       select from club.withdrawals w where w.room=rid and w.id=item_id and w.status<>'pending')
      when category='mail' then exists(
       select from club.notices n join club.mail m on m.event=n.id where n.room=rid and n.id=item_id)
      else false end;
    if not valid then raise exception '削除対象に無効な履歴があります';end if;
    insert into club.history_hidden(room,kind,item,actor) values(rid,category,item_id,u) on conflict do nothing;
   end loop;
  end if;
  op:='read';
 end if;

 if op='fix' and not exists(select from club.users where room=rid and id=(p->>'member')::uuid)
  then raise exception '所属メンバーではありません';end if;
 if op not in ('read','seen','approve','reject') and exists(
    select from club.history_hidden where room=rid and item::text=p->>'id' and kind in ('finished','cancelled'))
  then raise exception '整理済みの対局です';end if;
 result:=club.deadlines_v5(op,p);
 if result is null or op in ('eligible','invite','revoke') then return result;end if;
 rid:=(result->>'id')::uuid;
 if not exists(select from club.users where id=u and room=rid) then return null;end if;

 select coalesce(array_agg(x.member::text),'{}'),
        coalesce(jsonb_object_agg(x.member::text,m->>'name'),'{}'),
        coalesce(jsonb_agg(jsonb_build_object('id',x.member,'name',m->>'name','time',x.kicked_at))
            filter(where x.released_at is null),'[]')
 into excluded,names,blocked
 from club.exclusions x join jsonb_array_elements(result->'members') m on m->>'id'=x.member::text where x.room=rid;
 result:=jsonb_set(result,'{members}',coalesce((
  select jsonb_agg(m order by ord) from jsonb_array_elements(result->'members') with ordinality s(m,ord)
   where not (m->>'id'=any(excluded))),'[]'));
 -- Project active rosters without altering stored days, answers, signatures or arrivals.
 result:=jsonb_set(result,'{events}',coalesce((
  select jsonb_agg(case when club.history_kind(ev) is not null or cardinality(excluded)=0 then ev
    when ev#>'{plan,answers}' is null then jsonb_set(ev,'{replies}',(ev->'replies')-excluded)
    else jsonb_set(jsonb_set(ev,'{replies}',(ev->'replies')-excluded),'{plan,answers}',(ev#>'{plan,answers}')-excluded)
    end order by ord)
  from jsonb_array_elements(result->'events') with ordinality s(ev,ord)
  where not exists(select from club.history_hidden h where h.room=rid and h.item::text=ev->>'id' and h.kind in ('finished','cancelled'))),'[]'));
 result:=jsonb_set(result,'{withdrawals}',coalesce((
  select jsonb_agg(w order by ord) from jsonb_array_elements(result->'withdrawals') with ordinality s(w,ord)
   where not exists(select from club.history_hidden h where h.room=rid and h.item::text=w->>'id' and h.kind='withdrawals')),'[]'));
 if cardinality(excluded)>0 then
  result:=result||jsonb_build_object('formerNames',names);
  if result->>'admin'=u::text then result:=result||jsonb_build_object('blocked',blocked);end if;
 end if;
 return result;
end $$;
revoke all on function public.club_action(text,jsonb) from public,anon;
grant execute on function public.club_action(text,jsonb) to authenticated;

create or replace function public.reserve_notice_mail(actor uuid,nid uuid)
returns table(recipient text,mid uuid,details jsonb)
language sql security definer set search_path='' as $$
 with target as (
  select n.* from club.notices n join club.rooms r on r.id=n.room
   where n.id=nid and not exists(select from club.history_hidden h where h.room=n.room and h.kind='mail' and h.item=n.id) and r.data->>'admin'=actor::text
   and exists(select from auth.users a where a.id=actor and a.email_confirmed_at is not null)
 ), reserved as (
  insert into club.mail(event,member)
   select t.id,i.member from target t join club.inbox i on i.notice=t.id
   join club.users active on active.id=i.member and active.room=t.room
   on conflict do nothing returning member
 )
 select a.email::text,s.member,jsonb_build_object('title',t.title,'summary',t.summary,'event',t.event_id)
 from reserved s join auth.users a on a.id=s.member cross join target t;
$$;
revoke all on function public.reserve_notice_mail from public,anon,authenticated;
grant execute on function public.reserve_notice_mail to service_role;

create or replace function public.notice_mail_results()
returns table(notice_id uuid, title text, created_at timestamptz,
              total bigint, accepted bigint, failed bigint, uncertain bigint)
language sql stable security definer set search_path='' as $$
  select n.id,n.title,n.created_at,count(*),
    count(*) filter(where m.brevo_result='accepted'),
    count(*) filter(where m.brevo_result='failed'),
    count(*) filter(where m.brevo_result is null or m.brevo_result='unknown')
  from club.notices n
  join club.rooms r on r.id=n.room
  join club.mail m on m.event=n.id
  join club.users u on u.room=n.room and u.id=auth.uid()
  join auth.users a on a.id=u.id and a.email_confirmed_at is not null
  where r.data->>'admin'=u.id::text
  and not exists(select from club.history_hidden h where h.room=n.room and h.kind='mail' and h.item=n.id)
  group by n.id,n.title,n.created_at order by n.created_at desc;
$$;
revoke all on function public.notice_mail_results from public,anon;
grant execute on function public.notice_mail_results to authenticated;
