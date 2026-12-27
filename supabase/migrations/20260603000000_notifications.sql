-- Apply after 20260602000000. Existing room documents are not rewritten.
create table club.notices(
 id uuid primary key default gen_random_uuid(),
 room uuid not null references club.rooms,
 event_id uuid not null,
 title text not null,
 summary text not null,
 created_at timestamptz not null default clock_timestamp()
);
create table club.inbox(
 notice uuid references club.notices,
 member uuid references club.users,
 seen_at timestamptz,
 primary key(member,notice)
);
alter table club.notices enable row level security;
alter table club.inbox enable row level security;
revoke all on club.notices,club.inbox from public,anon,authenticated;

-- Keep the previous validation and version archive behind a single public RPC.
alter function public.club_action(text,jsonb) rename to reservations_v2;
alter function public.reservations_v2(text,jsonb) set schema club;
revoke all on function club.reservations_v2(text,jsonb) from public,anon,authenticated;

create function public.club_action(op text,p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); rid uuid; d jsonb; e jsonb; pos text; phase text;
 title_text text; nid uuid; inbox_data jsonb;
begin
 if op is null or jsonb_typeof(p) is distinct from 'object' then raise exception '無効な操作です';end if;
 if op in ('eligible','invite','revoke') then return club.reservations_v2(op,p); end if;
 if op in ('read','join','create','days') then
  d:=club.reservations_v2(op,p);
  if d is null then return null;end if;
  rid:=(d->>'id')::uuid;
 else
  select room into rid from club.users where id=u;
  if rid is null or not exists(select from auth.users where id=u and email_confirmed_at is not null)
   then raise exception '所属と認証を確認してください';end if;
  if op='seen' then
   update club.inbox i set seen_at=now() from club.notices n
    where n.room=rid and i.notice=n.id and i.member=u and i.seen_at is null
      and (p->>'id'=n.id::text or p->>'id'='all');
   d:=club.reservations_v2('read','{}');
  else
   select data into d from club.rooms where id=rid for update;
   select (ord-1)::text,v into pos,e from jsonb_array_elements(d->'events') with ordinality s(v,ord)
    where v->>'id'=p->>'id';
   phase:=coalesce(e->>'stage','booked');
   if e is null and (op not in ('draft','plan') or p->>'id' is not null)
    then raise exception '対局が更新されました。選択し直してください'; end if;
   if op in ('respond','sign','no','arrive','fix') then
    if (op='respond' and phase<>'plan') or (op<>'respond' and phase not in ('issued','booked'))
     then raise exception '現在はこの操作を受け付けていません';end if;
    d:=club.reservations_v2(op,p);
   else
    if d->>'admin' is distinct from u::text then raise exception '管理者専用です';end if;
    if op in ('draft','plan') and (e is null or phase in ('draft','plan')) then
     if phase='plan' and op='draft' then raise exception '発行済みです';end if;
     if phase='draft' then
      update club.rooms set data=jsonb_set(d,array['events',pos,'stage'],'"plan"') where id=rid;
     end if;
     d:=club.reservations_v2('plan',p);
     pos:='0'; e:=jsonb_set(d#>'{events,0}','{stage}','"draft"');
     if op='plan' then
      e:=jsonb_set(e,'{stage}','"plan"');
      title_text:=case when phase='plan' then '仮日時・施設の変更（参加予定書再発行）' else '参加予定書の発行' end;
     end if;
    elsif op='reserve' and phase='plan' then
     e:=e||jsonb_build_object('stage','reserved','bookedAt',now(),'bookedBy',u);
    elsif (op='confirm' and phase='reserved') or (op='change' and phase in ('confirmed','issued','booked')) then
     if not coalesce(length(trim(p->>'facility')) between 1 and 100,false)
        or length(coalesce(p->>'notes',''))>1000 then raise exception '施設名と補足事項を確認してください';end if;
     d:=club.reservations_v2('revise',p);
     pos:='0';
     e:=(d#>'{events,0}')||jsonb_build_object('stage','confirmed','facility',trim(p->>'facility'),
       'notes',coalesce(p->>'notes',''),'confirmedAt',now(),'bookedAt',e->'bookedAt','bookedBy',e->'bookedBy');
     title_text:=case when op='confirm' then '正式開催決定' else '開催日時・場所の変更' end;
    elsif op='issue' and phase='confirmed' then
     e:=e||jsonb_build_object('stage','issued','issuedAt',now());
     title_text:='参加宣誓書の発行';
    elsif op='cancel' and phase<>'cancelled' then
     e:=e||jsonb_build_object('stage','cancelled','cancelledAt',now());
     title_text:='開催中止';
    else raise exception '開催ステータスを確認してください';end if;
    d:=jsonb_set(d,array['events',pos],e);
    update club.rooms set data=d where id=rid;
    if title_text is not null then
     insert into club.notices(room,event_id,title,summary)
     values(rid,(e->>'id')::uuid,title_text,concat_ws(E'\n',
      concat(e->>'date',' ',e->>'start','〜',e->>'end',' JST'),
      case when e->>'meeting' is not null then '集合 '||(e->>'meeting') end,
      e->>'facility',e->>'place',nullif(e->>'notes','')))
     returning id into nid;
     insert into club.inbox(member,notice) select id,nid from club.users where room=rid;
    end if;
   end if;
  end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'event',n.event_id,'title',n.title,
 'summary',n.summary,'time',n.created_at,'read',i.seen_at) order by n.created_at desc),'[]')
 into inbox_data from club.inbox i join club.notices n on n.id=i.notice where i.member=u and n.room=rid;
 return d||jsonb_build_object('notices',inbox_data,'createdNotice',nid);
end $$;
revoke all on function public.club_action(text,jsonb) from public,anon;
grant execute on function public.club_action(text,jsonb) to authenticated;

-- A notification, not the event, is the idempotency key. Include all original recipients.
create function public.reserve_notice_mail(actor uuid,nid uuid)
returns table(recipient text,mid uuid,details jsonb)
language sql security definer set search_path='' as $$
 with target as (
  select n.* from club.notices n join club.rooms r on r.id=n.room
   where n.id=nid and r.data->>'admin'=actor::text
   and exists(select from auth.users a where a.id=actor and a.email_confirmed_at is not null)
 ), reserved as (
  insert into club.mail(event,member)
   select t.id,i.member from target t join club.inbox i on i.notice=t.id
   on conflict do nothing returning member
 )
 select a.email::text,s.member,jsonb_build_object('title',t.title,'summary',t.summary,'event',t.event_id)
 from reserved s join auth.users a on a.id=s.member cross join target t;
$$;
revoke all on function public.reserve_notice_mail from public,anon,authenticated;
grant execute on function public.reserve_notice_mail to service_role;
