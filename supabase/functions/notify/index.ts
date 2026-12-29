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
    const key = env("BREVO_API_KEY")?.trim();
    const from = env("MAIL_FROM")?.trim();
    const app = env("APP_URL")?.trim();
    if (!key || !from || !app)
      return reply("Brevo メール未設定・送信なし。共有文をご利用ください。");
    const sender = /^(?:(.+?)\s*<([^<>]+)>|([^<>]+))$/.exec(from);
    const email = (sender?.[2] ?? sender?.[3] ?? "").trim();
    const base = URL.parse(app);
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !base ||
      base.protocol !== "https:" ||
      base.username ||
      base.password ||
      base.search ||
      base.hash
    )
      return reply("MAIL_FROM または APP_URL の設定エラー・送信なし");
    const { nid } = await req.json();
    if (
      typeof nid !== "string" ||
      (!room.notices?.some((n: { id: string }) => n.id === nid) &&
        !room.reminderIds?.includes(nid))
    )
      return reply("対象の通知を確認できません");
    const { data, error } = await db.rpc("reserve_notice_mail", {
      actor: user.id,
      nid,
    });
    if (error)
      return reply("送信予約に失敗しました。DBの設定を確認してください。");
    if (!data.length)
      return reply("新しい送信対象はありません。配信履歴をご確認ください。");
    const counts = { accepted: 0, failed: 0, unknown: 0 };
    let recordErrors = 0;
    for (const { recipient, mid, details } of data) {
      let outcome: keyof typeof counts = "unknown";
      let providerId: string | null = null;
      const url = new URL(base);
      url.searchParams.set("event", details.event);
      try {
        const res = await fetch("https://api.brevo.com/v3/smtp/email", {
          method: "POST",
          redirect: "error",
          headers: {
            "api-key": key,
            "Content-Type": "application/json",
            accept: "application/json",
          },
          body: JSON.stringify({
            sender: { name: sender?.[1]?.trim() || "卓集合！", email },
            to: [{ email: recipient }],
            subject: "卓集合！ " + details.title,
            textContent: [
              details.title,
              details.summary,
              "",
              "対局の詳細を開く",
              url.href,
            ].join("\n"),
            headers: { IdempotencyKey: nid + "-" + mid },
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (res.status === 201) {
          const body = await res.json();
          if (typeof body.messageId === "string" && body.messageId) {
            outcome = "accepted";
            providerId = body.messageId;
          }
        } else if (res.status >= 400 && res.status < 500) {
          const body = await res.json().catch(() => null);
          if (body?.code !== "duplicate_request" && res.status !== 408)
            outcome = "failed";
        }
      } catch {
        // A timeout does not prove rejection. Preserve the reservation.
      }
      counts[outcome]++;
      try {
        const result = await db.rpc("record_brevo_result", {
          nid,
          mid,
          outcome,
          provider_id: providerId,
        });
        if (result.error || result.data !== true) recordErrors++;
      } catch {
        recordErrors++;
      }
    }
    return reply(
      `Brevo 受付 ${counts.accepted}/${data.length} 件・失敗 ${counts.failed} 件・結果未確認 ${counts.unknown} 件` +
        (recordErrors ? `（履歴保存失敗 ${recordErrors} 件）` : ""),
    );
  } catch {
    return reply("メール送信結果を確認できません。配信履歴をご確認ください。");
  }
});
