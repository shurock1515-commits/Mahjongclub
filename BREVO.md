# 卓集合！ Brevo 本番反映手順

対象は既存の管理者・サークル・予約データがある Supabase プロジェクトです。変更するのは対局の通知メールです。ログイン用の Auth メールは従来どおりです。

## 1. 送信元と Secrets を準備する

Brevo で送信ドメインと送信元を認証し、Transactional Email を利用可能にします。API キーを作成し、[Supabase Edge Functions の Secrets](https://supabase.com/dashboard/project/vcanfqvluryieniougwr/functions/secrets) に以下の3件を登録します。

| 名前 | 値 |
| --- | --- |
| BREVO_API_KEY | Brevo の API キー。SMTP パスワードとは異なります |
| MAIL_FROM | Brevo で確認済みの送信元アドレス。表示名付きの「卓集合！ <info@example.org>」形式にも対応 |
| APP_URL | https://takushugo-mahjongclub.earnedcrystal8.chatgpt.site/ |

秘密値はチャット、リポジトリ、フロント用の環境変数、コマンド履歴に残さないでください。関数は Supabase が提供する SUPABASE_URL、SUPABASE_ANON_KEY、SUPABASE_SERVICE_ROLE_KEY も使用します。これらの自動設定を確認してください。

## 2. 既存DBを更新する

バックアップと対象プロジェクトを確認し、利用の少ない時間帯に関数とサイトも続けて更新します。初期SQLと bootstrap は再実行しません。DB のリセットや管理者の再登録は不要です。

[SQL Editor](https://supabase.com/dashboard/project/vcanfqvluryieniougwr/sql/new) で次の確認をします。

```sql
select to_regclass('club.event_archive') as reservations,
       to_regclass('club.notices') as notifications,
       to_regprocedure('public.reserve_notice_mail(uuid,uuid)') as mail_reservation,
       to_regprocedure('public.notice_mail_results()') as mail_history;
```

- reservations だけが存在する場合は、納品物の notification-brevo-upgrade.sql を全体で一度実行します。2本の追加SQLを1トランザクションで適用します。リポジトリから作業する場合は代わりに supabase/migrations/20260603000000_notifications.sql、20260604000000_brevo_results.sql の順で実行します。両方式を併用しないでください。
- 最初の3列が存在し mail_history だけが null の場合は 20260604000000_brevo_results.sql だけを実行します。
- すべて存在する場合は適用履歴と定義を確認し、適用済みのSQLを省略します。想定外の組み合わせなら移行を止めて履歴を確認します。

再度同じ確認SQLを実行し、4列すべてが存在することを確認します。過去の通知を自動送信する処理はありません。既存の送信予約は保持されます。

## 3. Edge Function をデプロイする

Supabase CLI でログインし、リポジトリ直下で以下を実行します。

```sh
supabase login
supabase functions deploy notify --project-ref vcanfqvluryieniougwr --no-verify-jwt
```

ゲートウェイの旧式 JWT 検証を無効にし、関数内で Auth の getUser により利用者の Bearer トークンを検証します。サークル管理者であることを関数と送信予約 RPC の両方で確認します。通知IDから宛先と本文を取得し、[Brevo Transactional Email API](https://developers.brevo.com/reference/send-transac-email) を各受信者に個別に呼び出します。

## 4. 同じURLに再公開する

納品物の takushugo-brevo-dist.zip は既存プロジェクトの公開用接続情報とメール有効設定でビルド済みです。再ビルドする場合は .env.local に VITE_SUPABASE_URL と VITE_SUPABASE_ANON_KEY（公開用キー）のみを設定し、Node.js 24 で以下を実行します。

```sh
npm ci
npm test
VITE_MAIL=true npm run build
```

ChatGPT Sites の既存の「卓集合！」を更新します。現在の .openai/hosting.json の project_id と static.directory を維持し、dist に index.html と assets を配置します。新バージョンを保存し、現在の公開範囲で同じURLにデプロイします。GitHub への push だけでは公開版は切り替わりません。ログインの戻り先を維持し、公開後は各端末で再読み込みします。

## 5. 受入確認と障害時の対応

- 検証用サークルで参加予定書の発行、正式開催決定、参加宣誓書の発行、変更、中止の順に確認します。実際のサークルで発行すると不参加者を含む全員に送信されます。
- 管理画面に直後の結果と直近20件の送信予約の集計が表示されます。一般メンバーに履歴は表示されません。HTTP 201 と messageId を受け取ると受付、明確なリクエスト拒否は失敗、通信中断や応答不明の場合は結果未確認とします。Brevo の Transactional ログで最終的な配達、バウンスを確認します。
- 自動送信はアプリ内通知を確定した後に管理画面から呼び出します。画面を閉じると中断される場合があります。Secrets 未設定では送信を予約せず、アプリ内通知と共有文を利用できます。設定後は対象対局の「共有」から最新通知の送信を試せます。
- 送信前に通知IDとメンバーIDの組を一意に予約し、Brevo にも同じ組の IdempotencyKey を渡します。結果未確認や失敗でも予約を保持し自動再送しません。Brevo のログと照合し、必要なら共有文で補います。予約を削除しないでください。
- メールを停止する場合は VITE_MAIL=false で再ビルド・再公開し、必要に応じて Brevo のキーを無効化します。管理者・サークル・通知のテーブルは残してください。
