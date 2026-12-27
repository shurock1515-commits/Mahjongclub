import { createClient } from "@supabase/supabase-js";
import { demo, today, type Room } from "./core.ts";
const env = import.meta.env;
export const mail = env.VITE_MAIL === "true";
export const db =
  env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY
    ? createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY)
    : null;
export const query = new URLSearchParams(location.search);
const base = location.origin + location.pathname;
export const link = (k: string, v: string) =>
  base + "?" + k + "=" + encodeURIComponent(v);
export async function action(op: string, p: any = {}) {
  if (db) {
    const { data, error } = await db.rpc("club_action", { op, p });
    if (error) throw error;
    return data;
  }
  const r: Room = JSON.parse(localStorage.clubDemo || "null") || demo();
  const e = r.events.find((x) => x.id === p.id);
  const now = new Date().toISOString();
  if (op === "days") {
    if (p.slots) r.members[0].days[p.date] = p.slots;
    else delete r.members[0].days[p.date];
  }
  if (op === "event") {
    r.events = [
      { ...p, id: crypto.randomUUID(), history: e?.history || [], replies: {} },
      ...r.events.filter((x) => x !== e),
    ];
  }
  if (e) {
    if (op === "sign") e.replies[0] = { name: p.name, time: now };
    if (op === "no") e.replies[0] = { no: true };
    if (op === "arrive" && today() === e.date) e.replies[0].arrival = now;
    if (op === "fix") {
      if (Date.parse(p.arrival) > Date.now()) throw Error("未来の時刻です");
      const reply = e.replies[p.member];
      e.history.push(
        now +
          " 管理者 あおい / " +
          r.members[p.member].name +
          " / " +
          (reply.arrival || "未報告") +
          " → " +
          p.arrival,
      );
      reply.arrival = p.arrival;
    }
  }
  localStorage.clubDemo = JSON.stringify(r);
  return r;
}
