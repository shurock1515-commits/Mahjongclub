import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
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
  const db = new PGlite();
  const ids = Array.from({ length: 3 }, () => crypto.randomUUID());
  await db.exec(`create schema auth;create table auth.users(id uuid primary key,email text);create role anon;create role authenticated;create role service_role;
create function auth.uid() returns uuid language sql as $$ select current_setting('app.uid')::uuid $$;
${ids.map((id) => "insert into auth.users values('" + id + "','dummy@example.org');").join("")}`);
  await db.exec(
    readFileSync("supabase/migrations/20260601000000_club.sql", "utf8"),
  );
  async function act(i, op, p = {}) {
    await db.exec("set role authenticated;set app.uid='" + ids[i] + "'");
    return (
      await db.query("select public.club_action($1,$2) as d", [
        op,
        JSON.stringify(p),
      ])
    ).rows[0].d;
  }
  const name = "テスト";
  await act(0, "create", { room: "A", name });
  const token = await act(0, "invite");
  await act(1, "join", { token, name });
  await act(0, "revoke");
  await assert.rejects(act(2, "join", { token, name }));
  await act(2, "create", { room: "B", name });
  await assert.rejects(act(1, "invite"));
  await assert.rejects(db.query("select * from club.rooms"));
  const date = today(),
    event = { date, start: "10:00", end: "14:00", place: "A" };
  await assert.rejects(act(1, "event", event));
  const id = (await act(0, "event", event)).events[0].id;
  await assert.rejects(act(2, "sign", { id, name, checked: true }));
  await act(1, "days", { date, slots: [["10:00", "14:00"]], member: ids[0] });
  assert.deepEqual((await act(0, "read")).members[0].days, {});
  await act(1, "sign", { id, name, checked: true, member: ids[0] });
  await act(1, "arrive", { id });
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
    (await act(0, "event", { ...event, id, place: "B" })).events[0].replies,
    {},
  );
  await assert.rejects(act(1, "sign", { id, name, checked: true }));
  await db.close();
});
