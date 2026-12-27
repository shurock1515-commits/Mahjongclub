import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";
import { merge, rank, late, today, plus, stamp } from "./src/core.ts";
test("共通時間と人数順", () => {
  const d = today(),
    t = plus(d, 1);
  const members = Array.from({ length: 6 }, (_, i) => ({
    days:
      i === 5
        ? {}
        : {
            [d]:
              i === 0
                ? []
                : [
                    ["09:00", "10:00"],
                    ["17:00", "21:00"],
                  ],
            [t]: [[i ? "12:00" : "13:00", "18:00"]],
          },
  }));
  assert.deepEqual(
    rank(members, d, t, 240).map((r) => [r.start, r.count]),
    [
      ["13:00", 5],
      ["17:00", 4],
      ["12:00", 4],
    ],
  );
  assert.deepEqual(
    merge([
      ["14:00", "16:00"],
      ["10:00", "14:00"],
    ]),
    [["10:00", "16:00"]],
  );
  assert.equal(late({ date: d, start: "12:00" }, stamp(d, "12:12")), 12);
  assert.equal(late({ date: d, start: "12:00" }, stamp(d, "11:12")), 0);
});
test("ルーム分離・招待失効・署名更新・メール重複排除", async () => {
  const { db, ids, act, beforeMigration } = await fixture();
  assert.deepEqual(await act(3, "read"), beforeMigration);
  await assert.rejects(
    act(1, "sign", {
      id: beforeMigration.events[0].id,
      checked: true,
      name: "test",
    }),
  );
  await assert.rejects(db.query("select club.club_action('read','{}')"));
  const name = "テスト";
  await assert.rejects(
    act(1, "create", { name, room: "fake", email: ids[0] + "@example.org" }),
  );
  await db.exec("reset role;update auth.users set email_confirmed_at=null");
  await assert.rejects(act(0, "create", { name, room: "A" }));
  await db.exec("reset role;update auth.users set email_confirmed_at=now()");
  assert.equal(await act(0, "eligible"), true);
  await act(0, "create", { room: "A", name });
  const token = await act(0, "invite");
  await act(1, "join", { token, name });
  await act(0, "revoke");
  await assert.rejects(act(2, "join", { token, name }));
  await assert.rejects(act(2, "create", { room: "B", name }));
  await assert.rejects(act(1, "invite"));
  await assert.rejects(db.query("select * from club.rooms"));
  const date = today(),
    event = { date, start: "10:00", end: "14:00", place: "A" };
  await assert.rejects(act(1, "event", event));
  await assert.rejects(act(1, "plan", event));
  const plan = (await act(0, "plan", event)).events[0];
  await assert.rejects(act(1, "sign", { id: plan.id, name, checked: true }));
  await assert.rejects(act(1, "arrive", { id: plan.id }));
  await assert.rejects(
    act(0, "fix", {
      id: plan.id,
      member: ids[1],
      arrival: stamp(date, "00:00"),
    }),
  );
  for (const answer of ["保留", "不参加", "参加予定"]) {
    await act(1, "respond", { id: plan.id, answer, member: ids[0] });
    const answers = (await act(0, "read")).events[0].plan.answers;
    assert.equal(answers[ids[1]].answer, answer);
    assert(!answers[ids[0]]);
  }
  const booking = { ...event, id: plan.id, meeting: "09:45", place: "正面" };
  await assert.rejects(act(1, "book", booking));
  await assert.rejects(act(0, "book", { ...booking, meeting: "11:00" }));
  const booked = (await act(0, "book", booking)).events[0];
  assert.deepEqual(booked.replies, {});
  assert.equal(booked.plan.place, "A");
  assert.equal(booked.plan.answers[ids[1]].answer, "参加予定");
  const id = booked.id;
  await assert.rejects(act(1, "respond", { id, answer: "保留" }));
  await assert.rejects(act(1, "sign", { id, name, checked: false }));
  await assert.rejects(act(1, "sign", { id, name: "　 ", checked: true }));
  await assert.rejects(act(1, "arrive", { id }));
  assert.equal(late(booked, stamp(date, "09:53")), 8);
  await assert.rejects(act(2, "sign", { id, name, checked: true }));
  await act(1, "days", { date, slots: [["10:00", "14:00"]], member: ids[0] });
  assert.deepEqual((await act(0, "read")).members[0].days, {});
  await act(1, "sign", { id, name, checked: true, member: ids[0] });
  const r = (await act(1, "arrive", { id })).events[0];
  assert(r.replies[ids[1]].time && r.replies[ids[1]].arrival);
  await assert.rejects(
    act(1, "fix", { id, member: ids[1], arrival: stamp(date, "00:00") }),
  );
  await assert.rejects(act(1, "arrive", { id }));
  await act(0, "fix", { id, member: ids[1], arrival: stamp(date, "00:00") });
  assert.equal((await act(1, "read")).events[0].history.length, 1);
  await db.exec("reset role; set role service_role");
  for (const [user, count] of [
    [1, 0],
    [0, 2],
    [0, 0],
  ])
    assert.equal(
      (
        await db.query("select * from public.reserve_mail($1,$2)", [
          ids[user],
          id,
        ])
      ).rows.length,
      count,
    );
  assert.deepEqual(
    (await act(0, "revise", { ...booking, id, place: "B" })).events[0].replies,
    {},
  );
  await assert.rejects(act(1, "sign", { id, name, checked: true }));
  const revised = (await act(1, "read")).events[0];
  assert.deepEqual(revised.plan, booked.plan);
  await act(1, "sign", { id: revised.id, name, checked: true });
  await db.exec("reset role");
  assert.equal(
    (
      await db.query(
        "select snapshot from club.event_archive where event_id=$1",
        [id],
      )
    ).rows[0].snapshot.replies[ids[1]].name,
    name,
  );
  await db.close();
});
