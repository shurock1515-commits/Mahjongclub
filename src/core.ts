import holidays from "@holiday-jp/holiday_jp";
export type Member = {
  id: string;
  name: string;
  days: Record<string, string[][] | null>;
};
export type Reply = {
  name?: string;
  time?: string;
  no?: boolean;
  arrival?: string;
};
export type Limits = Partial<Record<"answer" | "sign" | "cancel", string>>;
export type Withdrawal = {
  id: string;
  event: string;
  member: string;
  status: "pending" | "approved" | "rejected" | "withdrawn" | "closed";
  date: string;
  requested: string;
  resolved?: string;
  by?: string;
  reason: string;
};
export type Match = {
  limits?: Limits;
  cancelledAt?: string;
  cancelReason?: string;
  stage?:
    | "finished"
    | "draft"
    | "plan"
    | "reserved"
    | "confirmed"
    | "issued"
    | "booked"
    | "cancelled";
  facility?: string;
  notes?: string;
  meeting?: string;
  plan?: {
    date: string;
    start: string;
    end: string;
    place: string;
    answers: Record<string, { answer: string; time: string }>;
  };
  id: string;
  date: string;
  start: string;
  end: string;
  place: string;
  replies: Record<string, Reply>;
  history: string[];
};
export type Room = {
  blocked?: { id: string; name: string; time: string }[];
  formerNames?: Record<string, string>;
  serverNow?: string;
  withdrawals?: Withdrawal[];
  notices?: {
    id: string;
    event: string;
    title: string;
    summary: string;
    time: string;
    read: string | null;
  }[];
  id: string;
  name: string;
  admin: string;
  members: Member[];
  events: Match[];
};
export const today = () =>
  new Date(Date.now() + 32400000).toISOString().slice(0, 10);
export const plus = (date: string, n: number) =>
  new Date(+new Date(date) + 86400000 * n).toISOString().slice(0, 10);
export const label = (date: string) =>
  Number(date.slice(5, 7)) +
  "月" +
  Number(date.slice(8)) +
  "日（" +
  "日月火水木金土"[new Date(date).getUTCDay()] +
  "）";
export const stamp = (date: string, time: string) =>
  date + "T" + time + ":00+09:00";
export const late = (e: Match, t: string) =>
  Math.max(
    0,
    Math.floor(
      (Date.parse(t) - Date.parse(stamp(e.date, e.meeting ?? e.start))) / 60000,
    ),
  );
export const minutes = (t: string) =>
  Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
export const clock = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, "0") +
  ":" +
  String(n % 60).padStart(2, "0");
export function merge(rows: string[][]) {
  const out: string[][] = [];
  for (const [a, b] of [...rows].sort()) {
    if (!a || !b || a >= b) throw Error("終了は開始より後にしてください");
    const last = out.at(-1);
    if (last && a <= last[1]) last[1] = b > last[1] ? b : last[1];
    else out.push([a, b]);
  }
  return out;
}
export function rank(members: Member[], from: string, to: string, len: number) {
  const results = [];
  if (
    !from ||
    !to ||
    to < from ||
    len <= 0 ||
    len > 1440 ||
    Date.parse(to) - Date.parse(from) > 366 * 86400000
  )
    return [];
  for (let d = from; d <= to; d = plus(d, 1)) {
    const slots = members.map((m) => schedule(m, d));
    const seen = new Set<string>();
    for (const start of [
      ...new Set(slots.flatMap((s) => s?.map((x) => x[0]) || [])),
    ].sort()) {
      if (minutes(start) + len > 1440) continue;
      const end = clock(minutes(start) + len);
      const states = slots.map((s) =>
        !s
          ? "未回答"
          : s.some(([a, b]) => a <= start && b >= end)
            ? "可能"
            : s.length
              ? "時間外"
              : "不可",
      );
      const count = states.filter((x) => x === "可能").length;
      if (count && !seen.has(states.join()))
        results.push({ date: d, start, end, count, states });
      seen.add(states.join());
    }
  }
  return results.sort((a, b) => b.count - a.count);
}

export function conflicts(
  members: Member[],
  events: Match[],
  d: Pick<Match, "id" | "date" | "start" | "end">,
) {
  const unavailable: string[] = [],
    unknown: string[] = [],
    overlap = new Set<string>();
  const other = events.filter(
    (x) =>
      x.id !== d.id &&
      x.stage !== "cancelled" &&
      x.date === d.date &&
      x.start < d.end &&
      x.end > d.start,
  );
  for (const m of members) {
    const slots = schedule(m, d.date);
    if (!slots) unknown.push(m.name);
    else if (!slots.some(([a, b]) => a <= d.start && b >= d.end))
      unavailable.push(m.name);
    if (
      other.some(
        (x) =>
          x.replies[m.id]?.name ||
          (!x.replies[m.id]?.no &&
            x.plan?.answers[m.id]?.answer === "参加予定"),
      )
    )
      overlap.add(m.name);
  }
  return [
    unknown.length ? "未回答　" + unknown.join("、") : "",
    unavailable.length ? "参加可能時間外　" + unavailable.join("、") : "",
    other.length ? "重複する対局　" + other.map((x) => x.place).join("、") : "",
    overlap.size ? "参加予定が重複　" + [...overlap].join("、") : "",
  ].filter(Boolean);
}

export function schedule(m: Member, date: string) {
  if (Object.hasOwn(m.days, date)) return m.days[date];
  return holidays.isHoliday(date) || [0, 6].includes(new Date(date).getUTCDay())
    ? null
    : [];
}
export function seatGroups(members: Member[], event: Match) {
  const signed = members.filter((m) => event.replies[m.id]?.name);
  return Array.from(
    { length: Math.max(1, Math.ceil(signed.length / 4)) },
    (_, i) => signed.slice(i * 4, i * 4 + 4),
  );
}
export function remaining(limit: string | undefined, now: number) {
  return limit ? Date.parse(limit + ":00+09:00") - now : Infinity;
}

export function historyKind(e: Match, now: number) {
  if (e.stage === "cancelled") return "cancelled";
  if (e.stage === "finished" || Date.parse(stamp(e.date, e.end)) <= now)
    return "finished";
  return null;
}
