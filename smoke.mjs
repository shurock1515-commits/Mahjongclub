import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const b = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const p = await b.newPage();
  p.setDefaultTimeout(3500);
  p.on("pageerror", console.error);
  await p.goto("http://localhost:5173");
  const click = (t) => p.getByText(t, { exact: true }).first().click();
  await p.waitForSelector(".scene");
  for (const width of [1250, 375]) {
    await p.setViewportSize({ width, height: 900 });
    await p.waitForTimeout(200);
    await p.screenshot({ path: "/tmp/" + width + ".png" });
    assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  }
  await click("参加確約書に署名");
  await p.check("[type=checkbox]");
  await p.fill("[name=name]", "あおい");
  await click("署名して参加する");
  await click("到着を報告");
  await p.reload();
  await p.waitForSelector('.person:has-text("到着")');
  await click("カレンダー");
  await click("△ 時間指定");
  await click("＋ 時間帯を追加");
  await click("予定を保存");
  await click("日程候補");
  await click("この候補で設定");
  await p.fill("input[type=text]", "卓A");
  await p.locator(".overlay .gold").click();
  await click("閉じる");
  await p.waitForSelector('.info:has-text("卓A")');
  console.log("OK");
} finally {
  await b.close();
}
