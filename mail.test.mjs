import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { randomUUID } from "node:crypto";

test("Brevo の認証・予約・通知本文・配信結果と重複防止", async () => {
  const code = readFileSync(
    "supabase/functions/notify/index.ts",
    "utf8",
  ).replace(/^import .*$/m, "");
  const env = {
    MAIL_FROM: "幹事 <info@example.org>",
    APP_URL: "https://example.org/",
  };
  const notices = [
    "正式開催決定",
    "参加予定書の発行",
    "参加宣誓書の発行",
    "開催日時・場所の変更",
    "開催中止",
    "参加予定書の回答リマインド",
    "参加宣誓書の署名リマインド",
  ].map((title) => ({ title, id: randomUUID() }));
  const messages = [],
    records = [],
    reserved = new Set();
  let handler,
    user = null,
    admin = "B";
  const context = {
    Response,
    AbortSignal,
    URL,
    Deno: { serve: (f) => (handler = f), env: { get: (k) => env[k] } },
    createClient: () => ({
      auth: { getUser: async () => ({ data: { user } }) },
      rpc: async (name, args) => {
        if (name === "club_action")
          return {
            data: {
              admin,
              notices: notices.slice(0, 5),
              reminderIds: notices.slice(5).map((n) => n.id),
            },
          };
        if (name === "record_brevo_result") {
          records.push(args);
          return { data: true };
        }
        assert.equal(name, "reserve_notice_mail");
        assert.equal(args.actor, "A");
        if (reserved.has(args.nid)) return { data: [] };
        reserved.add(args.nid);
        return {
          data: [1, 2, 3].map((mid) => ({
            mid,
            recipient: mid + "@example.org",
            details: {
              title: notices.find((n) => n.id === args.nid).title,
              summary: "18:00 集合",
              event: "event-id",
            },
          })),
        };
      },
    }),
    fetch: async (url, options) => {
      const body = JSON.parse(options.body);
      messages.push({ url, options, body });
      if (messages.length % 3 === 0) throw Error("timeout");
      if (messages.length % 3 === 2)
        return Response.json({ code: "invalid_parameter" }, { status: 400 });
      return Response.json({ messageId: "provider-message" }, { status: 201 });
    },
  };
  vm.runInNewContext(stripTypeScriptTypes(code), context);
  async function run(nid = notices[0].id) {
    const r = await handler(
      new Request("https://example.org", {
        method: "POST",
        headers: { Authorization: "Bearer test" },
        body: JSON.stringify({ nid }),
      }),
    );
    return (await r.json()).message;
  }
  assert.match(await run(), /認証エラー/);
  user = { id: "A" };
  assert.match(await run(), /管理者専用/);
  admin = "A";
  assert.match(await run(), /未設定/);
  env.BREVO_API_KEY = randomUUID();
  assert.match(await run("not-ours"), /対象の通知/);
  assert.equal(reserved.size, 0);
  for (const n of notices) {
    const message = await run(n.id);
    assert.match(message, /受付 1\/3 件・失敗 1 件・結果未確認 1 件/);
    assert(!message.includes(env.BREVO_API_KEY));
    assert.match(await run(n.id), /送信対象はありません/);
    const { url, options, body } = messages.at(-3);
    assert.equal(url, "https://api.brevo.com/v3/smtp/email");
    assert.equal(options.headers["api-key"], env.BREVO_API_KEY);
    assert.equal(body.headers.IdempotencyKey, n.id + "-1");
    assert.deepEqual(body.sender, { email: "info@example.org", name: "幹事" });
    assert.deepEqual(body.to, [{ email: "1@example.org" }]);
    assert(body.subject.includes(n.title));
    assert.match(
      body.textContent,
      /18:00 集合.*https:\/\/example.org\/\?event=event-id/s,
    );
    assert.deepEqual(
      records.slice(-3).map((r) => r.outcome),
      ["accepted", "failed", "unknown"],
    );
  }
  assert.equal(messages.length, notices.length * 3);
});
