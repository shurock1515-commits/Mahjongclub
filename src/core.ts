export type Member = {
  id: string;
  name: string;
  days: Record<string, string[][]>;
};
export type Reply = {
  name?: string;
  time?: string;
  no?: boolean;
  arrival?: string;
};
export type Match = {
  id: string;
  date: string;
  start: string;
  end: string;
  place: string;
  replies: Record<string, Reply>;
  history: string[];
};
export type Room = {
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
    Math.floor((Date.parse(t) - Date.parse(stamp(e.date, e.start))) / 60000),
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
    const slots = members.map((m) => m.days[d]);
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
export function demo(): Room {
  const date = today(),
    time = new Date().toISOString();
  const members = ["あおい", "レン", "ミカ", "タクミ", "ユウ", "ハル"].map(
    (name, i) => {
      const days: Member["days"] = {};
      for (let j = 0; j < 24; j++)
        if ((j + i) % 6)
          days[plus(date, j)] =
            (i + j) % 5 ? [[i % 2 ? "18:00" : "16:00", "23:00"]] : [];
      return { name, id: String(i), days };
    },
  );
  return {
    id: "demo",
    name: "東風麻雀サークル",
    admin: "0",
    members,
    events: [
      {
        id: "first",
        date,
        start: "19:00",
        end: "23:00",
        place: "麻雀荘 つばめ　新宿店",
        replies: Object.fromEntries(
          members.slice(1, 4).map((m) => [m.id, { name: m.name, time }]),
        ),
        history: [],
      },
    ],
  };
}
