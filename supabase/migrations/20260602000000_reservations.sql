-- No rewrites of existing rooms. Events without a stage are legacy bookings.
create table club.bootstrap (
 singleton boolean primary key default true check(singleton),
 email text not null check(email=lower(trim(email)) and position('@' in email)>1),
 claimed_by uuid unique references auth.users,
 claimed_at timestamptz
);
create table club.event_archive (
 room uuid not null references club.rooms,
 event_id uuid primary key,
 snapshot jsonb not null,
 changed_by uuid not null,
 changed_at timestamptz not null default now()
);
alter table club.bootstrap enable row level security;
alter table club.event_archive enable row level security;
revoke all on club.bootstrap,club.event_archive from public,anon,authenticated;

-- Keep the original membership, validation, arrival and audit implementation private.
alter function public.club_action(text,jsonb) set schema club;
revoke all on function club.club_action(text,jsonb) from public,anon,authenticated;
create function public.club_action(op text,p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); email_verified text; rid uuid; d jsonb;
 old_event jsonb; new_event jsonb; pos text; planning boolean;
begin
 select lower(trim(email)) into email_verified from auth.users
 where id=u and email_confirmed_at is not null;
 if email_verified is null then raise exception 'メール認証が必要です'; end if;
 if op is null or p is null or jsonb_typeof(p)<>'object' then raise exception '無効な操作です';end if;

 if op='eligible' then
  return to_jsonb(exists(select from club.bootstrap where email=email_verified and claimed_by is null));
 elsif op='create' then
  update club.bootstrap set claimed_by=u,claimed_at=now()
   where email=email_verified and claimed_by is null;
  if not found then raise exception '初期管理者に指定されていません';end if;
  return club.club_action(op,p);
 elsif op in ('read','join','days','invite','revoke') then
  return club.club_action(op,p);
 end if;

 select room into rid from club.users where id=u;
 select data into d from club.rooms where id=rid for update;
 if d is null then raise exception '所属していません'; end if;
 if op in ('plan','book','revise','fix') and d->>'admin' is distinct from u::text
 then raise exception '管理者専用です';end if;
 select (ord-1)::text,v into pos,old_event from jsonb_array_elements(d->'events')
 with ordinality s(v,ord) where v->>'id'=p->>'id';
 if old_event is null and (op<>'plan' or p->>'id' is not null)
 then raise exception '対局が更新されました。再度選択してください'; end if;
 planning:=coalesce(old_event->>'stage','booked')='plan';

 if op='respond' then
  if not planning or not coalesce(p->>'answer' in ('参加予定','不参加','保留'),false)
  then raise exception '予定の回答を受け付けていません'; end if;
  d:=jsonb_set(d,array['events',pos,'plan','answers',u::text],
    jsonb_build_object('answer',p->>'answer','time',now()));
 elsif op in ('plan','book','revise') then
  if (op='book' and not planning) or (op='revise' and planning)
     or (op='plan' and old_event is not null and not planning)
  then raise exception '予約状態が変更されています'; end if;
  if op<>'plan' and not coalesce(p->>'meeting' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     and p->>'meeting'<=p->>'start',false)
  then raise exception '集合時刻は当日の開始時刻以前にしてください';end if;
  if old_event is not null then
   insert into club.event_archive(room,event_id,snapshot,changed_by)
    values(rid,(old_event->>'id')::uuid,old_event,u);
  end if;
  d:=club.club_action('event',p);
  new_event:=d#>'{events,0}';
  if op='plan' then
   new_event:=new_event||jsonb_build_object('stage','plan','plan',
    (new_event-'history'-'replies')||jsonb_build_object('answers','{}'::jsonb));
  else
   new_event:=new_event||jsonb_build_object('stage','booked','plan',old_event->'plan',
    'meeting',p->>'meeting','bookedAt',now(),'bookedBy',u);
  end if;
  d:=jsonb_set(d,'{events,0}',new_event);
 elsif op in ('sign','no','arrive','fix') then
  if planning then raise exception '施設予約前です';end if;
  if op='sign' and (p->'checked' is distinct from 'true'::jsonb
    or jsonb_typeof(p->'name') is distinct from 'string' or p->>'name' !~ '[^[:space:]　]')
  then raise exception '確認と署名が必要です';end if;
  return club.club_action(op,p);
 else raise exception '無効な操作です';
 end if;
 update club.rooms set data=d where id=rid;
 return d;
end $$;
revoke all on function public.club_action(text,jsonb) from public,anon;
grant execute on function public.club_action(text,jsonb) to authenticated;

-- Only booked events may trigger signature request emails.
alter function public.reserve_mail(uuid,uuid) set schema club;
revoke all on function club.reserve_mail(uuid,uuid) from public,anon,authenticated,service_role;
create function public.reserve_mail(actor uuid,eid uuid)
returns table(recipient text,mid uuid,details jsonb)
language plpgsql security definer set search_path='' as $$
begin
 if exists(select from club.rooms r cross join lateral jsonb_array_elements(data->'events') v
   join auth.users a on a.id=actor and a.email_confirmed_at is not null
   where data->>'admin'=actor::text and v->>'id'=eid::text and coalesce(v->>'stage','booked')='booked')
 then return query select * from club.reserve_mail(actor,eid);end if;
end $$;
revoke all on function public.reserve_mail(uuid,uuid) from public,anon,authenticated;
grant execute on function public.reserve_mail(uuid,uuid) to service_role;
