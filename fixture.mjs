import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
export async function fixture() {
  const db = new PGlite();
  const ids = Array.from({ length: 10 }, () => crypto.randomUUID());
  await db.exec(`create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz default now());create role anon;create role authenticated;create role service_role;
create function auth.uid() returns uuid language sql as $$ select current_setting('app.uid')::uuid $$;
${ids.map((id) => "insert into auth.users values('" + id + "','" + id + "@example.org');").join("")}`);
  await db.exec(
    readFileSync("supabase/migrations/20260601000000_club.sql", "utf8"),
  );
  const legacy = await act(3, "create", { name: "旧管理者", room: "既存" });
  const old = (
    await act(3, "event", {
      date: "2199-01-01",
      start: "10:00",
      end: "14:00",
      place: "旧会場",
    })
  ).events[0];
  const beforeMigration = await act(3, "sign", {
    id: old.id,
    checked: true,
    name: legacy.members[0].name,
  });
  await db.exec("reset role");
  await db.exec(
    readFileSync("supabase/migrations/20260602000000_reservations.sql", "utf8"),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20260603000000_notifications.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20260604000000_brevo_results.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync("supabase/migrations/20260605000000_deadlines.sql", "utf8"),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20260606000000_history_membership.sql",
      "utf8",
    ),
  );
  await db.query("insert into club.bootstrap(email) values($1)", [
    ids[0] + "@example.org",
  ]);
  async function act(i, op, p = {}) {
    await db.exec("set role authenticated;set app.uid='" + ids[i] + "'");
    return (
      await db.query("select public.club_action($1,$2) as d", [
        op,
        JSON.stringify(p),
      ])
    ).rows[0].d;
  }

  return { db, ids, act, beforeMigration };
}
