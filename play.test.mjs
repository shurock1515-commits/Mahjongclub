import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fixture } from "./fixture.mjs";
import { auto, defaults as r, simple, pay } from "./src/score.ts";
import {
  round,
  game,
  stats,
  transfer,
  balance,
  path,
  result,
} from "./src/games.ts";
const hand = (str, w, opts = {}, calls = []) =>
  auto({ ...r, ...opts }, str.match(/../g), w, calls);
test("支払い・本場・三麻ツモ損・数え", () => {
  assert.equal(simple(r, 3, 40).total, 5200);
  assert.equal(simple({ ...r, seat: 0 }, 4, 30).total, 11600);
  assert.equal(
    simple({ ...r, tsumo: true, pot: 1, honba: 2 }, 3, 30).gain,
    5600,
  );
  assert.equal(simple({ ...r, n: 3, tsumo: true }, 5, 30).total, 6000);
  assert.equal(
    simple({ ...r, n: 3, tsumo: true, loss: false }, 5, 30).total,
    8000,
  );
  assert.equal(
    simple({ ...r, n: 3, seat: 0, tsumo: true, loss: false }, 5, 30).total,
    12000,
  );
  assert.equal(pay({ ...r, counted: false }, 13, 30).total, 24000);
  assert.throws(() => simple(r, 1, 20));
});
test("最高点の二盃口・平和ツモ・七対子・国士・ドラだけは不可", () => {
  const a = hand("m1m1m2m2m3m3p1p1p2p2p3p3s5", "s5");
  assert(a.yaku.includes("二盃口"));
  assert.equal(a.f, 40);
  const p = hand("m1m2m3m4m5m6p3p4p5s2s2s6s7", "s8", {
    tsumo: true,
    ready: 1,
    ippatsu: true,
    red: 1,
    ura: 1,
  });
  assert.equal(p.f, 20);
  assert.equal(p.h, 6);
  assert.equal(hand("m1m1m4m4m7m7p1p1p2p2s3s3z5", "z5").f, 25);
  const orphans = "m1m9p1p9s1s9z1z2z3z4z5z6z7";
  assert.equal(hand(orphans, "m1").total, 64000);
  assert.equal(hand(orphans, "m1", { double: false }).total, 32000);
  assert.throws(
    () => hand("m1m2m3m4m5m6p3p4p5s2s2s6s8", "s7", { dora: 3 }),
    /役がありません/,
  );
  assert.throws(() => hand("m1m2m3m4m5m6p3p4p5s2s2s6s8", "z1"));
});
test("チー・ポン・槓・三麻抜き北", () => {
  assert.equal(hand("p2p3p4s3s4s5p6p7p8s5", "s5", {}, ["m2-34"]).h, 1);
  assert.equal(hand("p2p3p4s3s4s5p6p7p8s5", "s5", {}, ["z555+"]).f, 30);
  assert.equal(
    hand("p2p3p4s3s4s5p6p7p8s5", "s5", { n: 3, kita: 2 }, ["z5555+"]).h,
    3,
  );
  assert.equal(hand("p2p3p4s3s4s5p6p7p8s5", "s5", {}, ["z5555"]).f, 70);
});
test("移動・精算・簡易記録と空欄は詳細分母から除外", () => {
  const b = game(4, "2026-01-01");
  b.players = ["a", "b", "c", "d"];
  b.done = true;
  const q = round(4);
  q.winner = 1;
  q.ready[1] = "3";
  q.calls[1] = "0";
  b.rounds = [transfer(q, simple({ ...r, tsumo: true, pot: 1 }, 5, 30))];
  assert(!balance(b)[0].error);
  b.final = path(b)[1];
  assert.deepEqual(b.final, [21000, 33000, 23000, 23000]);
  assert.equal(result(b, 1), 43);
  const s = stats([b, { ...b, rounds: [] }], "b");
  assert.deepEqual(s.wins, [1]);
  assert.equal(s.places.length, 2);
  assert.deepEqual(s.open, [0]);
  assert.equal(s.turn.length, 0);
  b.rounds[0].move[0] = "1";
  assert(balance(b)[0].error);
});
test("一括予定の競合と権限・他室・退出者・更新競合", async () => {
  const { act, ids, db } = await fixture();
  try {
    await db.exec(
      readFileSync("supabase/migrations/20260607000000_play.sql", "utf8"),
    );
    await act(0, "create", { room: "A", name: "管理" });
    const token = await act(0, "invite");
    for (const i of [1, 2]) await act(i, "join", { name: "会員" + i, token });
    async function rpc(i, op, p = {}) {
      await db.exec("set role authenticated; set app.uid='" + ids[i] + "'");
      return (
        await db.query("select public.play_action($1,$2) d", [
          op,
          JSON.stringify(p),
        ])
      ).rows[0].d;
    }
    const changes = {
      "2027-01-05": null,
      "2027-01-06": [["00:00", "24:00"]],
      "2027-01-07": [],
    };
    const saved = await rpc(1, "batch", { changes, before: {} });
    assert.deepEqual(saved.members[1].days, changes);
    assert.deepEqual(saved.members[0].days, {});
    await assert.rejects(rpc(1, "batch", { changes, before: {} }));
    const body = game(3, "2027-01-05");
    body.players = ids.slice(0, 3);
    await assert.rejects(
      rpc(1, "save", { body: { ...body, players: [ids[0], ids[1], ids[3]] } }),
    );
    const event = (
      await act(0, "plan", {
        date: "2199-01-02",
        place: "卓",
        start: "10:00",
        end: "14:00",
      })
    ).events[0];
    const linked = {
      ...body,
      event: event.id,
      date: event.date,
      rounds: [round(3)],
    };
    await assert.rejects(rpc(1, "save", { body: linked }));
    for (const i of [0, 1, 2])
      await act(i, "respond", { id: event.id, answer: "参加予定" });
    const match = await rpc(1, "save", { body: linked });
    await rpc(1, "delete", match);
    const row = await rpc(1, "save", { body, author: ids[2] });
    assert.equal(row.author, ids[1]);
    assert.deepEqual(await rpc(3, "list"), []);
    for (const i of [2, 3])
      for (const op of ["save", "delete"])
        await assert.rejects(rpc(i, op, row));
    await assert.rejects(db.exec("select * from club.games"));
    row.body.done = true;
    row.body.final = [35000, 35000, 35000];
    const v = await rpc(1, "save", row);
    await assert.rejects(rpc(0, "save", row));
    await act(0, "kick", { member: ids[1] });
    await assert.rejects(rpc(1, "list"));
    assert.equal((await rpc(2, "list"))[0].body.names[ids[1]], "会員1");
    const updated = await rpc(0, "save", v);
    await rpc(0, "delete", updated);
    assert.deepEqual(await rpc(2, "list"), []);
  } finally {
    await db.close();
  }
});
