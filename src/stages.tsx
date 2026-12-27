import { useState, useEffect } from "react";
import { type Match, type Member, stamp, conflicts, today } from "./core";
export function stageLabel(x: Match) {
  switch (x.stage) {
    case "draft":
      return "仮日程決定";
    case "plan":
      return "参加予定書の回答受付";
    case "reserved":
      return "施設予約完了";
    case "confirmed":
      return "正式開催決定";
    case "cancelled":
      return "開催中止";
    default:
      return x.date === today() ? "当日集合" : "参加宣誓書発行済み";
  }
}
export function Countdown({ event }: { event: Match }) {
  const [now, tick] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const left = Math.ceil(
    (Date.parse(stamp(event.date, event.meeting ?? event.start)) - now) / 1000,
  );
  const clock = [
    Math.floor(left / 3600) % 24,
    Math.floor(left / 60) % 60,
    left % 60,
  ]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  return (
    <div className="countdown">
      {left <= 0 ? (
        "集合時刻を過ぎました"
      ) : (
        <>
          集合まで{" "}
          <b>
            {Math.floor(left / 86400)}日 {clock}
          </b>
        </>
      )}
    </div>
  );
}
export function ProposalWarnings({
  members,
  events,
  draft,
}: {
  members: Member[];
  events: Match[];
  draft: Match;
}) {
  const warnings = conflicts(members, events, draft);
  return warnings.length ? (
    <aside className="warnings">
      {warnings.map((w) => (
        <div key={w}>{w}</div>
      ))}
      <small>このまま提案できます。</small>
    </aside>
  ) : null;
}
