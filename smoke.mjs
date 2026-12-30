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
  VITE_MAIL: "true",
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
      if (req.url().includes("functions/v1/notify"))
        return route.fulfill({
          json: { message: "Brevo 受付 1/2 件・失敗 1 件・結果未確認 0 件" },
        });
      if (req.url().includes("notice_mail_results"))
        return route.fulfill({
          json: [
            {
              notice_id: "sample",
              title: "配信試験",
              created_at: new Date().toISOString(),
              total: 2,
              accepted: 1,
              failed: 1,
              uncertain: 0,
            },
          ],
        });
      if (!req.url().includes("club_action")) return route.abort();
      const { op, p: args } = req.postDataJSON();
      const pending = queue.then(() => act(i, op, args));
      queue = pending.catch(() => {});
      try {
        const result = await pending;
        if (result?.serverNow)
          result.serverNow = new Date(
            new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10) +
              "T12:00:00+09:00",
          ).toISOString();
        await route.fulfill({ json: result });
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
  await a.setViewportSize({ width: 375, height: 812 });
  await click(a, "日時を直接指定する");
  await a
    .locator(".warnings")
    .getByText(/未回答|参加可能時間外/)
    .waitFor();
  await click(a, "閉じる");
  await click(a, "日程候補");
  await click(a, "日時を直接指定する");
  await a.fill(".overlay input[type=text]", "施設");
  await a.locator(".overlay summary").click();
  await a
    .locator(".overlay input[type=datetime-local]")
    .nth(2)
    .fill("2020-01-01T12:00");
  await a.click(".overlay .gold");
  await a.getByText(/登録しました。Brevo 受付 1/).waitFor();
  await click(a, "履歴");
  await click(a, "メール配信履歴");
  await a
    .locator("section.historyItem")
    .filter({ hasText: "配信試験" })
    .getByText(/受付 1.*失敗 1/)
    .waitFor();
  assert.equal(await m.getByText("メール配信履歴").count(), 0);
  await a.getByText("メール配信履歴").scrollIntoViewIfNeeded();
  await a.screenshot({ path: "/tmp/mail-history.png" });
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
  a.once("dialog", (d) => d.accept());
  await click(a, "施設予約完了を登録");
  await click(a, "正式開催決定へ");
  await a.locator(".overlay input[type=time]").last().fill("17:45");
  await a.getByLabel("集合場所").fill("東口");
  await a.getByLabel("補足事項").fill("受付前で集合");
  assert(await a.evaluate(() => document.body.scrollWidth <= innerWidth));
  await click(a, "開催を確定して全員に通知");
  await m.getByText("集合時刻　17:45").first().waitFor();
  assert.equal(await m.locator("[type=checkbox]").count(), 0);
  await click(a, "参加宣誓書を発行");
  await click(m, "通知センター 未読3件");
  await m.screenshot({ path: "/tmp/center.png" });
  await click(m, "すべて既読にする");
  const second = await open(1);
  await click(second, "通知センター 未読0件");
  await second.close();
  await click(m, "対局を開く");
  await m.check("[type=checkbox]");
  await m.fill("[name=name]", "参加者");
  await click(m, "署名して参加する");
  await click(m, "出欠・署名");
  await click(m, "参加取消を申請");
  await m.getByLabel(/取消理由/).fill("試験のため");
  await click(m, "管理者へ申請する");
  await m.getByText(/取消申請中です/).waitFor();
  await click(a, "履歴");
  await click(a, "参加取消履歴");
  await click(a, "却下");
  await click(m, "ホーム");
  await click(m, "到着を報告");
  await m.locator(".person").filter({ hasText: "到着" }).waitFor();
  await a.locator(".person").filter({ hasText: "到着" }).waitFor();
  assert(await m.evaluate(() => document.body.scrollWidth <= innerWidth));
  await m.waitForSelector(".countdown");
  await m.screenshot({ path: "/tmp/home.png" });
  queue = queue.then(async () => {
    const id = (await act(0, "read")).events[0].id;
    for (const i of [0, 2, 4, 5, 6, 7, 8, 9]) {
      if (i)
        await act(i, "join", {
          name: "会員" + i,
          token: new URL(invite).searchParams.get("invite"),
        });
      await act(i, "sign", { id, name: "会員" + i, checked: true });
    }
  });
  await queue;
  await m.locator(".allSeats h3").nth(2).waitFor();
  assert.equal(await m.locator(".allSeats .seat").count(), 9);
  await m.locator(".badge").click();
  await m.locator(".badge").filter({ hasText: "第 2 卓" }).waitFor();
  await m.locator(".allSeats").screenshot({ path: "/tmp/tables.png" });
  await m.getByText("全卓の着席状況").scrollIntoViewIfNeeded();
  await m.screenshot({ path: "/tmp/seats.png" });
  await click(a, "開催を中止");
  await a.getByLabel("中止理由").fill("施設休館");
  await click(a, "中止を確定して全員に通知");
  await m.locator(".hero").waitFor({ state: "detached" });
  assert.equal(await m.getByText(/施設休館/).count(), 0);
  await click(m, "履歴");
  await click(m, "中止履歴");
  await m
    .getByText(/施設休館/)
    .first()
    .waitFor();
  assert.equal(await m.getByRole("button", { name: "削除" }).count(), 0);
  assert.equal(
    await m.getByRole("button", { name: "メール配信履歴" }).count(),
    0,
  );
  await click(a, "履歴");
  await click(a, "中止履歴");
  await a.screenshot({ path: "/tmp/archive.png" });
  await click(a, "すべて選択");
  await click(a, "選択した1件を削除");
  await click(a, "削除を確定");
  await a.getByText("表示する履歴はありません。").waitFor();
  await click(a, "メンバー");
  await click(a, "強制退出");
  await a.screenshot({ path: "/tmp/expel.png" });
  await click(a, "戻る");
  await click(a, "強制退出");
  await click(a, "強制退出を実行");
  await m.locator("nav").waitFor({ state: "detached" });
  await click(a, "解除");
  await click(a, "強制退出を解除");
  await a.getByText(/さんの強制退出を解除しました/).waitFor();
  await m.goto(invite);
  await m.fill("[name=name]", "参加者");
  await click(m, "決定");
  await m.waitForSelector("nav");
  assert.equal(await m.locator(".hero").count(), 0);
  await click(m, "カレンダー");
  await m.waitForSelector(".calendar");
  await m.screenshot({ path: "/tmp/calendar.png" });
  assert(await m.evaluate(() => document.body.scrollWidth <= innerWidth));
  console.log("管理者・参加者の画面同期と到着を確認");
} finally {
  await browser.close();
  await server.close();
  await db.close();
}
