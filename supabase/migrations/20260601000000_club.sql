create schema if not exists club;
create table club.rooms(id uuid primary key, data jsonb not null, token text unique);
create table club.users(id uuid primary key references auth.users, room uuid references club.rooms);
create table club.mail(event uuid, member uuid, primary key(event,member));
alter table club.rooms enable row level security;
alter table club.users enable row level security;
alter table club.mail enable row level security;
revoke all on schema club from public, anon, authenticated;
create function public.club_action(op text,p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); r uuid; d jsonb; a boolean; i text; j text; e jsonb; t text;
 n text:=trim(p->>'name'); day date:=(p->>'date')::date;
 nowj date:=(now() at time zone 'Asia/Tokyo')::date;
 m text:=p->>'member'; x jsonb; prev text:='00:00'; arrival timestamptz;
begin
 if u is null then raise exception 'ログインしてください'; end if;
 select room into r from club.users where id=u;
 if op in ('create','join') then
  if r is not null or not coalesce(length(n) between 1 and 24,false) then raise exception '参加済み、または名前が無効です'; end if;
  if op='create' then
   r:=gen_random_uuid();
   if not coalesce(length(trim(p->>'room')) between 1 and 40,false) then raise exception 'サークル名を入力してください'; end if;
   insert into club.rooms values(r,jsonb_build_object('id',r,'name',trim(p->>'room'),'admin',u,'members','[]'::jsonb,'events','[]'::jsonb),null);
  else
   select id into r from club.rooms where token=encode(sha256(convert_to(p->>'token','UTF8')),'hex') for update;
   if r is null then raise exception '招待が無効です'; end if;
  end if;
  insert into club.users values(u,r);
  update club.rooms set data=jsonb_set(data,'{members}',(data->'members')||jsonb_build_object('id',u,'name',n,'days','{}'::jsonb)) where id=r;
 end if;
 if r is null then return null; end if;
 if op='read' then return (select data from club.rooms where id=r);end if;
 select data into d from club.rooms where id=r for update;
 a:=d->>'admin'=u::text;
 if op in ('invite','revoke','event','fix') and not a then raise exception '管理者専用です';end if;
 if op in ('invite','revoke') then
  if op='invite' then t:=gen_random_uuid()::text||gen_random_uuid()::text;end if;
  update club.rooms set token=encode(sha256(convert_to(t,'UTF8')),'hex') where id=r;
  return to_jsonb(t);
 elsif op='days' then
  select (ord-1)::text into i from jsonb_array_elements(d->'members') with ordinality s(v,ord) where v->>'id'=u::text;
  if day is null or day not between date '1900-01-01' and date '2200-01-01' then raise exception '日付が無効です';end if;
  if p->'slots'='null'::jsonb then d:=d#-array['members',i,'days',day::text];
  else
   if jsonb_array_length(p->'slots')>48 then raise exception '時間帯が多すぎます';end if;
   for x in select value from jsonb_array_elements(p->'slots') loop
    if not coalesce(jsonb_array_length(x)=2 and x->>0 >= prev and x->>0 < x->>1 and x->>0 ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and x->>1 ~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$',false) then raise exception '時間帯が無効です'; end if;
    prev:=x->>1;
   end loop;
   d:=jsonb_set(d,array['members',i,'days',day::text],p->'slots');
  end if;
 elsif op in ('event','sign','no','arrive','fix') then
  select (ord-1)::text,v into j,e from jsonb_array_elements(d->'events') with ordinality s(v,ord) where v->>'id'=p->>'id';
  if (op<>'event' or p->>'id' is not null) and e is null then raise exception '対局が変更されました。再読み込みしてください';end if;
  if op='event' then
   if not coalesce(day>=nowj and day<=date '2200-01-01' and p->>'start' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and p->>'end' ~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$' and p->>'start'<p->>'end' and length(trim(p->>'place')) between 1 and 100,false) then raise exception '日時と場所を確認してください';end if;
   if j is not null then d:=d#-array['events',j];end if;
   e:=jsonb_build_object('id',gen_random_uuid(),'date',day,'start',p->>'start','end',p->>'end','place',trim(p->>'place'),'history',coalesce(e->'history','[]'::jsonb),'replies','{}'::jsonb);
   d:=jsonb_set(d,'{events}',jsonb_build_array(e)||(d->'events'));
  else
   if op in ('sign','no') then
    if e#>>array['replies',u::text,'arrival'] is not null then raise exception '到着済みです';end if;
    if op='sign' and not coalesce(length(n) between 1 and 50 and p->>'checked'='true',false) then raise exception '確認と署名が必要です';end if;
    e:=jsonb_set(e,array['replies',u::text],case when op='sign' then jsonb_build_object('name',n,'time',now()) else '{"no":true}' end);
   else
    if op='arrive' then
     m:=u::text;
     if nowj<>(e->>'date')::date or e#>>array['replies',m,'arrival'] is not null then raise exception '当日一度だけ報告できます';end if;
     arrival:=now();
    else
     arrival:=(p->>'arrival')::timestamptz;
     if arrival is null or (arrival at time zone 'Asia/Tokyo')::date<>(e->>'date')::date or arrival>now() then raise exception '到着日時が無効です';end if;
     e:=jsonb_set(e,'{history}',(e->'history')||jsonb_build_array(format('%s 管理者 %s / %s / %s → %s',now(),u,m,coalesce(e#>>array['replies',m,'arrival'],'未報告'),arrival)));
    end if;
    if e#>>array['replies',m,'name'] is null then raise exception '署名が必要です';end if;
    e:=jsonb_set(e,array['replies',m,'arrival'],to_jsonb(arrival));
   end if;
   d:=jsonb_set(d,array['events',j],e);
  end if;
 end if;
 update club.rooms set data=d where id=r;
 return d;
end $$;
revoke all on function public.club_action from public,anon;
grant execute on function public.club_action to authenticated;

create function public.reserve_mail(actor uuid, eid uuid) returns table(recipient text,mid uuid,details jsonb)
language sql security definer set search_path='' as $$
 with event_data as (
 select r.id room,v from club.rooms r cross join lateral jsonb_array_elements(data->'events') v
 where data->>'admin'=actor::text and v->>'id'=eid::text
 ), reserved as (
 insert into club.mail select eid,u.id from club.users u join event_data e on e.room=u.room
 where not coalesce((e.v#>>array['replies',u.id::text,'no'])::boolean,false)
 on conflict do nothing returning member)
 select a.email::text,member,v from reserved join auth.users a on a.id=member cross join event_data;
$$;
revoke all on function public.reserve_mail from public,anon,authenticated;
grant execute on function public.reserve_mail to service_role;
