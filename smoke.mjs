import { chromium } from "@playwright/test";
import { createServer } from "vite";
import { fixture } from "./fixture.mjs";
import assert from "node:assert/strict";
const { db, act, ids } = await fixture();
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
Object.assign(process.env, {
  VITE_SUPABASE_URL: "https://fixture.invalid",
  VITE_SUPABASE_ANON_KEY: "sb_publishable_test",
});
const server = await createServer({
  envDir: false,
  server: { host: "127.0.0.1", port: 5281 },
});
try {
  await server.listen();
  const url = server.resolvedUrls.local[0];
  let queue = Promise.resolve();
  async function open(i, path = "") {
    const p = await browser.newPage({
      viewport: { width: i ? 375 : 1200, height: 850 },
    });
    p.setDefaultTimeout(30000);
    p.on("pageerror", console.error);
    await p.addInitScript(
      (id) =>
        localStorage.setItem(
          "sb-fixture-auth-token",
          JSON.stringify({
            user: { id },
            access_token: "mock",
            refresh_token: "mock",
            expires_at: Math.floor(Date.now() / 1000) + 3600,
          }),
        ),
      ids[i],
    );
    await p.route("https://fixture.invalid/**", async (route) => {
      const req = route.request();
      if (!req.url().includes("club_action")) return route.abort();
      const { op, p: args } = req.postDataJSON();
      const pending = queue.then(() => act(i, op, args));
      queue = pending.catch(() => {});
      try {
        await route.fulfill({ json: await pending });
      } catch (e) {
        console.error(e.message);
        await route.fulfill({ status: 400, json: { message: e.message } });
      }
    });
    await p.goto(url + path);
    return p;
  }
  const click = (p, name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const a = await open(0);
  await a.fill("[name=room]", "試験室");
  await a.fill("[name=name]", "幹事");
  await click(a, "決定");
  await click(a, "管理");
  await click(a, "発行");
  const invite = await a.locator("textarea").inputValue();
  const m = await open(1, new URL(invite).search);
  await m.fill("[name=name]", "参加者");
  await click(m, "決定");
  await m.waitForSelector("nav");
  assert.equal(
    await m.getByRole("button", { name: "管理", exact: true }).count(),
    0,
  );
  await click(a, "日程候補");
  await click(a, "日時を直接指定");
  await a.fill(".overlay input[type=text]", "施設");
  await a.click(".overlay .gold");
  await click(a, "閉じる");
  await click(m, "参加予定書に回答");
  await click(m, "保留");
  await m.getByText("参加者 保留").waitFor();
  await click(m, "参加予定");
  await click(a, "管理");
  await a
    .locator(".person")
    .filter({ hasText: "参加者" })
    .filter({ hasText: "参加予定" })
    .waitFor();
  await click(a, "施設予約完了を登録");
  await a.locator(".overlay input[type=time]").last().fill("17:45");
  await a.check(".overlay input[type=checkbox]");
  await a.click(".overlay .gold");
  await click(a, "閉じる");
  await m.getByText("集合時刻　17:45").first().waitFor();
  await m.check("[type=checkbox]");
  await m.fill("[name=name]", "参加者");
  await click(m, "署名して参加する");
  await click(m, "到着を報告");
  await m.locator(".person").filter({ hasText: "到着" }).waitFor();
  await a.locator(".person").filter({ hasText: "到着" }).waitFor();
  assert(await m.evaluate(() => document.body.scrollWidth <= innerWidth));
  console.log("管理者・参加者の画面同期と到着を確認");
} finally {
  await browser.close();
  await server.close();
  await db.close();
}
