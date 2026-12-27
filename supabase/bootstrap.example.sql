-- 新規サークル専用。下記のアドレスを初期管理者のものに置き換える。
-- 登録済みの行は上書きしない。
insert into club.bootstrap(email)
values (lower(trim('admin@example.invalid')))
on conflict (singleton) do nothing;
select email, claimed_at from club.bootstrap;
