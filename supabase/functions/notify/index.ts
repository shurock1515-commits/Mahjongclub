import { createClient } from "npm:@supabase/supabase-js@2";
const env = (k: string) => Deno.env.get(k);
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info",
};
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  const reply = (message: string) => Response.json({ message }, { headers });
  try {
    const db = createClient(
      env("SUPABASE_URL")!,
      env("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const {
      data: { user },
    } = await db.auth.getUser(
      req.headers.get("Authorization")?.replace(/^Bearer /, "") || "",
    );
    if (!user) return reply("認証エラー");
    const caller = createClient(
      env("SUPABASE_URL")!,
      env("SUPABASE_ANON_KEY")!,
      {
        global: {
          headers: { Authorization: req.headers.get("Authorization")! },
        },
      },
    );
    const { data: room, error: accessError } = await caller.rpc("club_action", {
      op: "read",
      p: {},
    });
    if (accessError || room?.admin !== user.id) return reply("管理者専用です");
    if (!env("RESEND_API_KEY") || !env("MAIL_FROM") || !env("APP_URL"))
      return reply("メール未設定。共有文をご利用ください");
    const { nid } = await req.json();
    const { data, error } = await db.rpc("reserve_notice_mail", {
      actor: user.id,
      nid,
    });
    if (error) throw error;
    if (!data.length)
      return reply("送信対象なし（処理済み、変更済み、または権限なし）");
    let count = 0;
    for (const { recipient, mid, details: e } of data) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + env("RESEND_API_KEY"),
          "Content-Type": "application/json",
          "Idempotency-Key": nid + "-" + mid,
        },
        body: JSON.stringify({
          from: env("MAIL_FROM"),
          to: recipient,
          subject: "卓集合！ " + e.title,
          text: [e.title, e.summary, env("APP_URL") + "?event=" + e.event].join(
            "\n",
          ),
        }),
        signal: AbortSignal.timeout(8000),
      }).catch(() => null);
      if (res?.ok) count++;
      await new Promise((r) => setTimeout(r, 600));
    }
    return reply(
      "メール受付 " +
        count +
        "/" +
        data.length +
        " 件。失敗・未確認 " +
        (data.length - count) +
        " 件",
    );
  } catch {
    return reply("送信結果を確認できません。共有文をご利用ください");
  }
});
