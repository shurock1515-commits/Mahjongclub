-- After notifications and Brevo. No rewrite of existing events.
create table club.withdrawals (
 id uuid primary key default gen_random_uuid(),
 room uuid not null references club.rooms,
 event_id uuid not null,
 member uuid not null references club.users,
 event_date date not null,
 reason text not null,
 status text not null check(status in ('pending','withdrawn','approved','rejected','closed')),
 requested_at timestamptz not null default clock_timestamp(),
 resolved_at timestamptz,
 resolved_by uuid,
 prior_reply jsonb
);
alter table club.withdrawals enable row level security;
revoke all on club.withdrawals from public,anon,authenticated;
create unique index one_open_request on club.withdrawals(event_id,member) where status='pending';
create index withdrawal_history on club.withdrawals(room,requested_at desc);

-- Deadlines are minute-precision Japanese local wall times, independent of the session TZ.
create function club.jst_limit(value text) returns timestamptz language plpgsql
stable strict set search_path='' as $$
begin
 if value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]$'
 then raise exception '締切日時が無効です'; end if;
 return value::timestamp at time zone 'Asia/Tokyo';
end $$;
revoke all on function club.jst_limit from public,anon,authenticated;

create or replace function public.club_action(op text,p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); rid uuid; d jsonb; e jsonb; pos text; phase text;
 admin_id uuid; who uuid; limits jsonb; current_time_jst timestamptz; deadline text;
 subject_line text; target uuid[]; record_id uuid; reason text:=trim(coalesce(p->>'reason',''));
 result_status text; joined boolean; pending boolean; histories jsonb;
 title_text text; nid uuid; inbox_data jsonb;
begin
 if op is null or jsonb_typeof(p) is distinct from 'object' then raise exception '無効な操作です';end if;
 if op in ('eligible','invite','revoke') then return club.reservations_v2(op,p); end if;
 if op in ('read','join','create','days') then
  d:=club.reservations_v2(op,p);
  if d is null then return null;end if;
  rid:=(d->>'id')::uuid;
  -- An explicit unanswered day must not fall back to a weekday default.
  if op='days' and p->'slots'='null'::jsonb then
   select (ord-1)::text into pos from jsonb_array_elements(d->'members') with ordinality m(v,ord) where v->>'id'=u::text;
   d:=jsonb_set(d,array['members',pos,'days',((p->>'date')::date)::text],'null'::jsonb);
   update club.rooms set data=d where id=rid;
  end if;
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
   admin_id:=(d->>'admin')::uuid;
   current_time_jst:=clock_timestamp();
   if phase='cancelled' then raise exception '中止済みの対局です';end if;
   limits:=coalesce(e->'limits','{}'::jsonb);
   if op='limits' or (op in ('draft','plan','confirm','change') and p ? 'limits') then
    if u<>admin_id or jsonb_typeof(p->'limits') is distinct from 'object' then raise exception '締切設定が無効です';end if;
    limits:='{}'::jsonb;
    foreach deadline in array array['answer','sign','cancel'] loop
      if nullif(p->'limits'->>deadline,'') is not null then
       perform club.jst_limit(p->'limits'->>deadline);
       limits:=limits||jsonb_build_object(deadline,p->'limits'->>deadline);
      end if;
    end loop;
   end if;
   who:=case when op='fix' then (p->>'member')::uuid else u end;
   pending:=exists(select from club.withdrawals w where w.event_id=(e->>'id')::uuid and w.status='pending' and w.member=who);
   joined:=coalesce(e#>>array['plan','answers',u::text,'answer']='参加予定',false)
       or e#>>array['replies',u::text,'name'] is not null;
   if op in ('plan','confirm','change') and exists(select from club.withdrawals w where w.event_id=(e->>'id')::uuid and w.status='pending')
    then raise exception '先に取消申請を処理してください';end if;
   if op in ('respond','sign','no','arrive','fix') then
    if pending then raise exception '取消申請を処理中です';end if;
    if joined and (op='no' or (op='respond' and p->>'answer'<>'参加予定'))
      then raise exception '参加取消の手続きをしてください';end if;
    if op in ('respond','sign','no') and u<>admin_id and current_time_jst>=club.jst_limit(
      limits->>(case when op='respond' then 'answer' else 'sign' end))
      then raise exception '期限を過ぎています。管理者にご相談ください';end if;
    if (op='respond' and phase<>'plan') or (op<>'respond' and phase not in ('issued','booked'))
     then raise exception '現在はこの操作を受け付けていません';end if;
    d:=club.reservations_v2(op,p);
    if op='respond' and e#>>array['replies',u::text,'no']='true' then
      d:=d#-array['events',pos,'replies',u::text];
      update club.rooms set data=d where id=rid;
    end if;
   elsif op in ('withdraw','approve','reject') then
    if op='withdraw' then
     if pending or not joined or phase='draft' or e#>>array['replies',u::text,'arrival'] is not null then
      raise exception 'この参加は取り消せません';end if;
     result_status:=case when u<>admin_id and current_time_jst>=club.jst_limit(limits->>'cancel') then 'pending' else 'withdrawn' end;
     if length(reason)>500 or (result_status='pending' and reason !~ '[^[:space:]　]') then raise exception '取消理由を入力してください（500字以内）';end if;
     insert into club.withdrawals(room,event_id,member,event_date,reason,status,prior_reply)
      values(rid,(e->>'id')::uuid,u,(e->>'date')::date,reason,result_status,e#>array['replies',u::text]) returning id into record_id;
     title_text:=case when result_status='pending' then '参加取消申請' else '参加取消完了' end;
    else
     if u<>admin_id then raise exception '管理者専用です';end if;
     select w.member,w.id into who,record_id from club.withdrawals w
      where w.room=rid and w.event_id=(e->>'id')::uuid and w.id=(p->>'request')::uuid and w.status='pending' for update;
     if not found then raise exception '申請は処理済みか無効です';end if;
     result_status:=case when op='approve' then 'approved' else 'rejected' end;
     title_text:=case when op='approve' then '参加取消を承認' else '参加取消を却下' end;
    end if;
    if result_status<>'pending' then
     update club.withdrawals set status=result_status,resolved_at=clock_timestamp(),resolved_by=u where id=record_id;
    end if;
    if result_status in ('approved','withdrawn') then
     e:=jsonb_set(e,array['replies',who::text],jsonb_build_object('no',true,'cancelledAt',clock_timestamp()));
     if e#>'{plan,answers}' is not null then
      e:=jsonb_set(e,array['plan','answers',who::text],jsonb_build_object('answer','不参加','time',clock_timestamp()));
     end if;
     d:=jsonb_set(d,array['events',pos],e);
     update club.rooms set data=d where id=rid;
    end if;
    target:=array[admin_id,who];
   else
    if d->>'admin' is distinct from u::text then raise exception '管理者専用です';end if;
    if op='limits' then
     e:=e||jsonb_build_object('limits',limits);
    elsif op='remind' and phase in ('plan','issued','booked') then
     deadline:=case when phase='plan' then 'answer' else 'sign' end;
     select array_agg(m.id) into target from club.users m where m.room=rid and
       case when phase='plan' then e#>array['plan','answers',m.id::text] is null
       else e#>array['replies',m.id::text] is null and coalesce(e#>>array['plan','answers',m.id::text,'answer'],'')<>'不参加' end;
     if target is null then raise exception '対象者はいません';end if;
     if current_time_jst>=club.jst_limit(limits->>deadline) then raise exception '先に締切を延長してください';end if;
     title_text:=case when phase='plan' then '参加予定書の回答リマインド' else '参加宣誓書の署名リマインド' end;
     subject_line:='期限　'||coalesce(replace(limits->>deadline,'T',' ')||' JST','設定なし');
    elsif op in ('draft','plan') and (e is null or phase in ('draft','plan')) then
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
     if length(reason)>500 or reason !~ '[^[:space:]　]' then raise exception '中止理由を入力してください（500字以内）';end if;
     e:=e||jsonb_build_object('stage','cancelled','cancelledAt',clock_timestamp(),'cancelReason',reason);
     update club.withdrawals set status='closed',resolved_at=clock_timestamp(),resolved_by=u where event_id=(e->>'id')::uuid and status='pending';
     if phase<>'draft' then title_text:='開催中止'; subject_line:='中止理由　'||reason;end if;
    else raise exception '開催ステータスを確認してください';end if;
    e:=e||jsonb_build_object('limits',limits);
    d:=jsonb_set(d,array['events',pos],e);
    update club.rooms set data=d where id=rid;
   end if;
    if title_text is not null then
     insert into club.notices(room,event_id,title,summary)
     values(rid,(e->>'id')::uuid,title_text,concat_ws(E'\n',
      concat(e->>'date',' ',e->>'start','〜',e->>'end',' JST'),
      case when e->>'meeting' is not null then '集合 '||(e->>'meeting') end,
      e->>'facility',e->>'place',nullif(e->>'notes',''),subject_line))
     returning id into nid;
     insert into club.inbox(member,notice) select id,nid from club.users where room=rid and (target is null or id=any(target));
    end if;
  end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'event',n.event_id,'title',n.title,
 'summary',n.summary,'time',n.created_at,'read',i.seen_at) order by n.created_at desc),'[]')
 into inbox_data from club.inbox i join club.notices n on n.id=i.notice where i.member=u and n.room=rid;
 select coalesce(jsonb_agg(jsonb_build_object('id',w.id,'member',w.member,'event',w.event_id,'date',w.event_date,
  'reason',w.reason,'status',w.status,'requested',w.requested_at,'resolved',w.resolved_at,'by',w.resolved_by)
  order by w.requested_at desc),'[]') into histories from club.withdrawals w
  where w.room=rid and (w.member=u or d->>'admin'=u::text);
 return d||jsonb_build_object('notices',inbox_data,'createdNotice',nid,'withdrawals',histories,
 'reminderIds',case when d->>'admin'=u::text then
  (select coalesce(jsonb_agg(n.id),'[]') from club.notices n where n.room=rid and n.title like '%リマインド') else '[]'::jsonb end,
 'serverNow',clock_timestamp(),'recipientCount',coalesce(cardinality(target),0));
end $$;
revoke all on function public.club_action(text,jsonb) from public,anon;
grant execute on function public.club_action(text,jsonb) to authenticated;
