import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

test("メール未設定・管理者限定・配信受付とエラー件数", async () => {
  let handler,
    enabled = false,
    allowed = true,
    reserved = 0;
  const messages = [];
  const code = readFileSync(
    "supabase/functions/notify/index.ts",
    "utf8",
  ).replace(/^import .*$/m, "");
  const context = {
    Response,
    AbortSignal,
    Deno: {
      serve: (fn) => (handler = fn),
      env: {
        get: (key) =>
          key === "RESEND_API_KEY" && !enabled ? undefined : "test",
      },
    },
    createClient: () => ({
      auth: { getUser: async () => ({ data: { user: { id: "A" } } }) },
      rpc: async (name, args) => {
        if (name === "club_action")
          return { data: { admin: allowed ? "A" : "B" } };
        assert.equal(name, "reserve_notice_mail");
        assert.equal(args.actor, "A");
        assert.equal(args.nid, "N");
        reserved++;
        return {
          data: [1, 2, 3].map((mid) => ({
            mid,
            recipient: mid + "@example.invalid",
            details: {
              title: "正式開催決定",
              summary: "18:00 集合",
              event: "event-id",
            },
          })),
        };
      },
    }),
    setTimeout(fn) {
      fn();
    },
    fetch: async (url, options) => {
      messages.push(JSON.parse(options.body));
      if (messages.length === 3) throw Error("offline");
      return { ok: messages.length === 1 };
    },
  };
  vm.runInNewContext(stripTypeScriptTypes(code), context);
  async function run() {
    const res = await handler(
      new Request("https://example.invalid", {
        method: "POST",
        headers: { Authorization: "Bearer fixture" },
        body: JSON.stringify({ nid: "N" }),
      }),
    );
    return (await res.json()).message;
  }
  assert.match(await run(), /未設定/);
  enabled = true;
  allowed = false;
  assert.match(await run(), /管理者専用/);
  assert.equal(reserved, 0);
  allowed = true;
  assert.match(await run(), /1\/3.*未確認 2/);
  assert.equal(messages.length, 3);
  assert.match(messages[0].text, /正式開催決定.*18:00 集合.*event-id/s);
});
