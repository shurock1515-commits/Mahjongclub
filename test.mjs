import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";
import {
  conflicts,
  merge,
  rank,
  late,
  today,
  plus,
  stamp,
} from "./src/core.ts";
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
  assert.deepEqual(await act(3, "read"), {
    ...beforeMigration,
    notices: [],
    createdNotice: null,
  });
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
  const solo = await act(0, "draft", {
    date: today(),
    start: "01:00",
    end: "02:00",
    place: "solo",
  });
  assert.equal(solo.events[0].stage, "draft");
  assert.equal(solo.notices.length, 0);
  const published = await act(0, "plan", solo.events[0]);
  assert.equal(published.notices.length, 1);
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
  booking.facility = "雀荘";
  await assert.rejects(act(0, "confirm", booking));
  await assert.rejects(act(1, "reserve", booking));
  assert.equal((await act(0, "reserve", booking)).events[0].stage, "reserved");
  await assert.rejects(act(0, "issue", booking));
  await assert.rejects(act(0, "confirm", { ...booking, meeting: "11:00" }));
  const confirmed = await act(0, "confirm", booking);
  assert.equal(confirmed.events[0].stage, "confirmed");
  const key = confirmed.events[0].id;
  await assert.rejects(act(1, "sign", { id: key, name, checked: true }));
  await assert.rejects(act(1, "issue", { id: key }));
  const issued = await act(0, "issue", { id: key });
  const booked = issued.events[0];
  await assert.rejects(act(0, "issue", { id: key }));
  const inbox = (await act(1, "read")).notices;
  assert.deepEqual(
    inbox.map((n) => n.title),
    ["参加宣誓書の発行", "正式開催決定", "参加予定書の発行"],
  );
  await act(1, "seen", { id: inbox[0].id, member: ids[0] });
  assert((await act(1, "read")).notices[0].read);
  assert(!(await act(0, "read")).notices[0].read);
  assert.equal((await act(3, "read")).notices.length, 0);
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
        await db.query("select * from public.reserve_notice_mail($1,$2)", [
          ids[user],
          issued.createdNotice,
        ])
      ).rows.length,
      count,
    );
  const record = async (i, outcome) =>
    (
      await db.query("select public.record_brevo_result($1,$2,$3,null) ok", [
        issued.createdNotice,
        ids[i],
        outcome,
      ])
    ).rows[0].ok;
  assert.equal(await record(0, "accepted"), true);
  assert.equal(await record(0, "failed"), false);
  assert.equal(await record(1, "failed"), true);
  const results = async () =>
    (await db.query("select * from public.notice_mail_results()")).rows;
  await act(1, "read");
  await assert.rejects(record(1, "accepted"));
  assert.deepEqual(await results(), []);
  await act(3, "read");
  assert.deepEqual(await results(), []);
  await act(0, "read");
  const [report] = await results();
  assert.deepEqual(
    [report.total, report.accepted, report.failed, report.uncertain],
    [2, 1, 1, 0],
  );
  assert.equal(report.notice_id, issued.createdNotice);
  await assert.rejects(record(1, "accepted"));
  assert.deepEqual(
    (await act(0, "change", { ...booking, id, place: "B" })).events[0].replies,
    {},
  );
  await assert.rejects(act(1, "sign", { id, name, checked: true }));
  const revised = (await act(1, "read")).events[0];
  assert.deepEqual(revised.plan, booked.plan);
  assert.equal((await act(1, "read")).notices[0].title, "開催日時・場所の変更");
  await act(0, "issue", { id: revised.id });
  await act(1, "sign", { id: revised.id, name, checked: true });
  await assert.rejects(act(1, "cancel", { id: revised.id }));
  await act(0, "cancel", { id: revised.id });
  assert.equal((await act(1, "read")).notices[0].title, "開催中止");
  await assert.rejects(act(1, "arrive", { id: revised.id }));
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
test("直接指定の時間外・未回答・対局重複の区別", () => {
  const date = today();
  const members = [
    { id: "1", name: "東", days: { [date]: [["09:00", "10:00"]] } },
    { id: "2", name: "南", days: {} },
  ];
  const other = {
    id: "x",
    date,
    start: "12:00",
    end: "14:00",
    place: "別卓",
    replies: { 1: { name: "東" } },
  };
  const proposal = { date, start: "10:00", end: "13:00" };
  assert.deepEqual(conflicts(members, [other], proposal), [
    "未回答　南",
    "参加可能時間外　東",
    "重複する対局　別卓",
    "参加予定が重複　東",
  ]);
  assert.equal(
    conflicts(members, [other], { ...proposal, end: "12:00" }).length,
    2,
  );
  assert.equal(
    conflicts(members, [{ ...other, stage: "cancelled" }], proposal).length,
    2,
  );
});
