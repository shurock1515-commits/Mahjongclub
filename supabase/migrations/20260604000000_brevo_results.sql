-- Requires 20260603000000_notifications.sql. Retain all existing reservations.
alter table club.mail
  add column brevo_result text check (brevo_result in ('accepted','failed','unknown')),
  add column brevo_message_id text,
  add column reported_at timestamptz;

create function public.record_brevo_result(nid uuid, mid uuid, outcome text, provider_id text)
returns boolean language sql security definer set search_path='' as $$
  with recorded as (
    update club.mail m
       set brevo_result=outcome, brevo_message_id=left(provider_id,512), reported_at=now()
      where m.event=nid and m.member=mid and m.reported_at is null
        and outcome in ('accepted','failed','unknown')
        and exists(select from club.inbox i where i.notice=nid and i.member=mid)
    returning 1
  ) select exists(select from recorded);
$$;
revoke all on function public.record_brevo_result from public,anon,authenticated;
grant execute on function public.record_brevo_result to service_role;

-- No addresses, provider IDs or individual recipient details leave the server.
create function public.notice_mail_results()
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
  group by n.id,n.title,n.created_at order by n.created_at desc limit 20;
$$;
revoke all on function public.notice_mail_results from public,anon;
grant execute on function public.notice_mail_results to authenticated;
