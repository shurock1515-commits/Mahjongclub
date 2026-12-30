import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";
import {
  conflicts,
  historyKind,
  schedule,
  remaining,
  seatGroups,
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
  const { serverNow, withdrawals, recipientCount, reminderIds, ...migrated } =
    await act(3, "read");
  assert.deepEqual(migrated, {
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
  await act(0, "cancel", { id: revised.id, reason: "施設休業" });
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
  const date = "2026-05-03";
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

test("曜日、祝日、振替休日、個別入力と時差", () => {
  const m = { days: {} };
  assert.deepEqual(schedule(m, "2026-05-07"), []);
  for (const date of [
    "2026-05-02",
    "2026-05-03",
    "2026-05-04",
    "2026-05-06",
    "2026-09-22",
  ])
    assert.equal(schedule(m, date), null);
  m.days["2026-05-07"] = null;
  assert.equal(schedule(m, "2026-05-07"), null);
  m.days["2026-05-06"] = [["10:00", "15:00"]];
  assert.equal(
    rank([m, { days: {} }], "2026-05-06", "2026-05-07", 120)[0].count,
    1,
  );
  assert.equal(
    remaining("2026-05-01T09:00", Date.parse("2026-05-01T00:00:00Z")),
    0,
  );
});
test("締切・対象限定・取消承認・全段階中止・複数卓", async () => {
  const { act, ids, db } = await fixture();
  const event = {
    date: today(),
    start: "17:00",
    end: "19:00",
    place: "試験会場",
  };
  const past = "2020-01-01T01:00",
    future = "2199-01-01T01:00";
  try {
    await act(0, "create", { room: "試験", name: "幹事" });
    const token = await act(0, "invite");
    const players = [0, 1, 2, 4, 5, 6, 7, 8, 9];
    for (const i of players.slice(1))
      await act(i, "join", { name: "会員" + i, token });
    const days = await act(1, "days", { date: "2026-05-07", slots: null });
    assert.equal(days.members[1].days["2026-05-07"], null);
    const draft = (await act(0, "draft", event)).events[0];
    const stopped = await act(0, "cancel", { id: draft.id, reason: "再調整" });
    assert.equal(stopped.createdNotice, null);
    assert.equal(stopped.events[0].cancelReason, "再調整");
    assert(stopped.events[0].cancelledAt);
    await assert.rejects(act(0, "plan", draft));
    for (const phase of ["plan", "reserved", "confirmed", "issued"]) {
      let id = (await act(0, "plan", event)).events[0].id;
      if (phase !== "plan") await act(0, "reserve", { id });
      if (["confirmed", "issued"].includes(phase))
        id = (
          await act(0, "confirm", {
            ...event,
            id,
            facility: "会場",
            meeting: "16:50",
          })
        ).events[0].id;
      if (phase === "issued") await act(0, "issue", { id });
      await assert.rejects(act(0, "cancel", { id, reason: " " }));
      const stop = await act(0, "cancel", { id, reason: "休業" });
      assert.equal((await act(9, "read")).notices[0].id, stop.createdNotice);
      await assert.rejects(act(1, "respond", { id, answer: "保留" }));
      await assert.rejects(act(1, "sign", { id, name: "一", checked: true }));
    }
    const limits = { answer: past, sign: past, cancel: future };
    let id = (await act(0, "plan", { ...event, limits })).events[0].id;
    await assert.rejects(act(1, "limits", { id, limits: {} }));
    await assert.rejects(act(1, "respond", { id, answer: "参加予定" }));
    await act(0, "respond", { id, answer: "参加予定" });
    await act(0, "limits", { id, limits: { ...limits, answer: future } });
    const reminder = await act(0, "remind", { id });
    assert.equal(reminder.recipientCount, 8);
    assert(!reminder.notices.some((n) => n.id === reminder.createdNotice));
    assert.equal((await act(1, "read")).notices[0].id, reminder.createdNotice);
    await act(1, "respond", { id, answer: "参加予定" });
    const immediate = await act(1, "withdraw", { id });
    assert.equal(immediate.withdrawals[0].status, "withdrawn");
    assert(immediate.withdrawals[0].resolved);
    await act(1, "respond", { id, answer: "参加予定" });
    await act(0, "reserve", { id });
    let confirmed = (
      await act(0, "confirm", {
        ...event,
        id,
        facility: "会場",
        meeting: "16:50",
      })
    ).events[0];
    id = confirmed.id;
    assert.equal(confirmed.limits.sign, past);
    await act(0, "issue", { id });
    await assert.rejects(act(1, "sign", { id, name: "一", checked: true }));
    await act(0, "limits", { id, limits: { sign: future, cancel: past } });
    for (const i of players)
      await act(i, "sign", { id, name: "会員" + i, checked: true });
    let state = await act(1, "read");
    assert.deepEqual(
      seatGroups(state.members, state.events[0]).map((g) => g.length),
      [4, 4, 1],
    );
    await assert.rejects(act(1, "no", { id }));
    await assert.rejects(act(1, "withdraw", { id, reason: " " }));
    let request = (await act(1, "withdraw", { id, reason: "病気" }))
      .withdrawals[0].id;
    await assert.rejects(act(1, "withdraw", { id, reason: "再申請" }));
    await assert.rejects(act(2, "approve", { id, request }));
    await assert.rejects(act(1, "arrive", { id }));
    assert.equal((await act(2, "read")).withdrawals.length, 0);
    assert((await act(0, "read")).events[0].replies[ids[1]].name);
    await act(0, "reject", { id, request });
    assert.equal((await act(1, "read")).withdrawals[0].status, "rejected");
    await assert.rejects(act(0, "approve", { id, request }));
    request = (await act(1, "withdraw", { id, reason: "再申請" }))
      .withdrawals[0].id;
    const done = await act(0, "approve", { id, request });
    assert.equal(done.withdrawals[0].status, "approved");
    assert(done.events[0].replies[ids[1]].no);
    assert.equal((await act(1, "read")).notices[0].id, done.createdNotice);
    assert(
      !(await act(2, "read")).notices.some((n) => n.id === done.createdNotice),
    );
    await assert.rejects(act(0, "remind", { id }));
  } finally {
    await db.close();
  }
});

test("日本時間の終了時刻で予定から履歴に移す", () => {
  const e = { date: "2026-12-01", end: "24:00" };
  assert.equal(historyKind(e, Date.parse("2026-12-01T14:59:59Z")), null);
  assert.equal(historyKind(e, Date.parse("2026-12-01T15:00:00Z")), "finished");
  assert.equal(historyKind({ ...e, stage: "cancelled" }, 0), "cancelled");
});
test("強制退出と解除・招待・履歴の権限・送信予約の保全", async () => {
  const { db, act, ids } = await fixture();
  const target = { member: ids[1] };
  const name = "管理者";
  const event = {
    date: plus(today(), 1),
    start: "18:00",
    end: "22:00",
    place: "会場",
  };
  const reserve = async (nid) => {
    await db.exec("reset role;set role service_role");
    return (
      await db.query("select mid from public.reserve_notice_mail($1,$2)", [
        ids[0],
        nid,
      ])
    ).rows.map((r) => r.mid);
  };
  const hide = (i, kind, ...keys) =>
    act(i, "hide_history", { kind, ids: keys });
  try {
    await act(0, "create", { name, room: "A" });
    const token = await act(0, "invite");
    const join = { token, name: "会員" };
    await act(1, "join", join);
    const slots = [["18:00", "22:00"]];
    await act(1, "days", { date: event.date, slots });
    const plan = await act(0, "plan", event);
    const id = plan.events[0].id;
    await act(1, "respond", { id, answer: "参加予定" });
    const withdrawn = await act(1, "withdraw", { id });
    const log = withdrawn.withdrawals[0].id;
    await assert.rejects(hide(1, "withdrawals", log));
    await act(1, "respond", { id, answer: "参加予定" });
    await act(0, "reserve", { id });
    const key = (
      await act(0, "confirm", {
        ...event,
        id,
        meeting: "17:45",
        facility: "卓",
      })
    ).events[0].id;
    const issued = await act(0, "issue", { id: key });
    const signed = await act(1, "sign", {
      id: key,
      name: "会員",
      checked: true,
    });
    const original = signed.events[0].replies[ids[1]];
    await assert.rejects(act(0, "kick", { member: ids[0] }));
    await assert.rejects(act(1, "kick", target));
    await assert.rejects(act(3, "kick", target));
    await assert.rejects(hide(0, "finished", key));
    await assert.rejects(hide(0, "cancelled", key));
    assert.equal(rank(signed.members, event.date, event.date, 120)[0].count, 1);
    const kicked = await act(0, "kick", target);
    assert.equal(kicked.blocked[0].id, ids[1]);
    assert.equal(kicked.members.length, 1);
    assert.equal(rank(kicked.members, event.date, event.date, 120).length, 0);
    assert.equal(kicked.events[0].replies[ids[1]], undefined);
    assert.equal(kicked.events[0].plan.answers[ids[1]], undefined);
    assert.equal(await act(1, "read"), null);
    await assert.rejects(db.query("select club.deadlines_v5('read','{}')"));
    for (const [op, p] of [
      ["join", join],
      ["release", target],
      ["days", { date: event.date, slots }],
      ["arrive", { id: key }],
      ["sign", { id: key, name, checked: true }],
      ["withdraw", { id: key }],
      ["invite", {}],
    ]) {
      await assert.rejects(act(1, op, p));
    }
    assert.deepEqual(await reserve(issued.createdNotice), [ids[0]]);
    const newNotice = await act(0, "plan", event);
    assert.deepEqual(await reserve(newNotice.createdNotice), [ids[0]]);
    await act(2, "join", { token, name: "別の会員" });
    await assert.rejects(act(2, "release", target));
    await act(0, "release", target);
    assert.equal(await act(1, "read"), null);
    await assert.rejects(act(1, "join", { ...join, token: "invalid" }));
    const back = await act(1, "join", join);
    assert.equal(back.members.length, 3);
    assert.deepEqual(back.members[1].days[event.date], slots);
    assert.deepEqual(
      back.events.find((e) => e.id === key).replies[ids[1]],
      original,
    );
    assert.deepEqual(await reserve(newNotice.createdNotice), []);
    await assert.rejects(hide(1, "mail", issued.createdNotice));
    await assert.rejects(hide(3, "mail", issued.createdNotice));
    await hide(0, "mail", issued.createdNotice, newNotice.createdNotice);
    assert.equal(
      (await db.query("select * from public.notice_mail_results()")).rows
        .length,
      0,
    );
    assert.deepEqual(await reserve(issued.createdNotice), []);
    await db.exec("reset role");
    assert.equal(
      (
        await db.query("select member from club.mail where event=$1", [
          issued.createdNotice,
        ])
      ).rows.length,
      1,
    );
    await hide(0, "withdrawals", log);
    assert.equal((await act(1, "read")).withdrawals.length, 0);
    const cancelled = newNotice.events[0].id;
    await act(0, "cancel", { id: cancelled, reason: "中止" });
    await assert.rejects(hide(0, "cancelled", cancelled, key));
    assert((await act(0, "read")).events.some((e) => e.id === cancelled));
    await hide(0, "cancelled", cancelled);
    await db.exec("reset role");
    await db.query(
      "update club.rooms set data=jsonb_set(data,'{events,1,date}',to_jsonb('2020-01-01'::text)) where id=$1",
      [back.id],
    );
    await hide(0, "finished", key);
    assert.equal((await act(2, "read")).events.length, 0);
    await db.exec("reset role");
    const raw = (
      await db.query("select data from club.rooms where id=$1", [back.id])
    ).rows[0].data;
    assert.deepEqual(raw.events[1].replies[ids[1]], original);
    assert.equal(raw.events[0].cancelReason, "中止");
  } finally {
    await db.close();
  }
});
