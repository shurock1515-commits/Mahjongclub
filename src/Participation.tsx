import { useState } from "react";
import { Art } from "./art";
import {
  remaining,
  seatGroups,
  type Match,
  type Member,
  type Limits,
  type Room,
} from "./core";
const headings = {
  answer: "予定書の回答期限",
  sign: "宣誓書の署名期限",
  cancel: "参加キャンセル期限",
};
const keys = Object.keys(headings) as (keyof Limits)[];
const format = (t: string) =>
  new Date(t).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
const statuses = {
  pending: "申請中",
  approved: "承認・取消済み",
  rejected: "却下",
  withdrawn: "取消済み",
  closed: "開催中止・申請終了",
};
function relative(delta: number) {
  if (delta <= 0) return "期限終了";
  const n = Math.ceil(delta / 1000);
  return (
    "あと " +
    (n >= 86400 ? Math.floor(n / 86400) + "日 " : "") +
    [Math.floor(n / 3600) % 24, Math.floor(n / 60) % 60, n % 60]
      .map((v) => String(v).padStart(2, "0"))
      .join(":")
  );
}
export function Deadlines({ event, now }: { event: Match; now: number }) {
  return (
    <div className="limits">
      {keys.map((k) => {
        const t = event.limits?.[k],
          left = remaining(t, now);
        return (
          <div key={k}>
            <b>{headings[k]}</b>
            <span>{t ? t.replace("T", " ") : "設定なし"}</span>
            {t && (
              <small className={left <= 0 ? "expired" : ""}>
                {relative(left)}
              </small>
            )}
          </div>
        );
      })}
    </div>
  );
}
export function LimitInputs({
  value = {},
  change,
}: {
  value?: Limits;
  change: (v: Limits) => void;
}) {
  return (
    <div>
      {keys.map((k) => (
        <label key={k}>
          {headings[k]}（JST）
          <input
            type="datetime-local"
            value={value[k] ?? ""}
            onChange={(ev) => change({ ...value, [k]: ev.target.value })}
          />
        </label>
      ))}
      <small>空欄にすると期限なしで受け付けます。</small>
    </div>
  );
}
type Action = (op: string, p: any) => void;
export function AdminControls({
  event: e,
  save,
  now,
}: {
  event: Match;
  save: Action;
  now: number;
}) {
  const [limits, set] = useState(e.limits ?? {});
  const [reason, R] = useState("");
  const [closing, C] = useState(false);
  const kind =
    e.stage === "plan"
      ? "answer"
      : !e.stage || ["issued", "booked"].includes(e.stage)
        ? "sign"
        : null;
  return (
    <>
      <details className="editor">
        <summary>締切を変更・受付を再開</summary>
        <LimitInputs value={limits} change={set} />
        <button
          onClick={(ev) => {
            ev.currentTarget.closest("details")!.open = false;
            save("limits", { id: e.id, limits });
          }}
        >
          締切を保存
        </button>
      </details>
      {kind && (
        <button
          disabled={remaining(e.limits?.[kind], now) <= 0}
          onClick={() => {
            if (confirm("対象者にリマインドを送信しますか？"))
              save("remind", { id: e.id });
          }}
        >
          {kind === "answer" ? "未回答者" : "未署名者"}にリマインド
        </button>
      )}
      <button className="danger" onClick={() => C(!closing)}>
        {closing ? "閉じる" : "開催を中止"}
      </button>
      {closing && (
        <form
          onSubmit={(ev) => {
            ev.preventDefault();
            save("cancel", { id: e.id, reason });
          }}
        >
          <label>
            中止理由
            <textarea
              required
              maxLength={500}
              onChange={(ev) => R(ev.target.value)}
              value={reason}
            />
          </label>
          <button className="danger" disabled={!reason.trim()}>
            {e.stage === "draft"
              ? "通知せず仮日程を中止"
              : "中止を確定して全員に通知"}
          </button>
        </form>
      )}
    </>
  );
}
export function Counts({
  event: e,
  members,
}: {
  event: Match;
  members: Member[];
}) {
  const numbers = [
    members.filter((m) => e.plan?.answers[m.id]?.answer === "参加予定").length,
    members.filter((m) => e.replies[m.id]?.name).length,
    members.filter((m) => e.replies[m.id]?.arrival).length,
  ];
  return (
    <div className="numbers">
      {["参加予定", "署名済み", "到着済み"].map((label, i) => (
        <div key={label}>
          {label}
          <div>
            <strong>{numbers[i]}</strong> 人
          </div>
        </div>
      ))}
    </div>
  );
}
export function AllSeats({
  event: e,
  members,
}: {
  event: Match;
  members: Member[];
}) {
  return (
    <section>
      <h2>全卓の着席状況</h2>
      <div className="allSeats">
        {seatGroups(members, e).map((group, i) => (
          <div key={i}>
            <h3>
              第 {i + 1} 卓　{group.length} / 4 人
            </h3>
            <Art ids={group.map((m) => members.indexOf(m))} />
            <div>
              {group.map((m) => (
                <div className="seat" key={m.id}>
                  <Art avatar ids={[members.indexOf(m)]} />
                  {m.name}
                  {e.replies[m.id].arrival && <small>到着</small>}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
export function Withdraw({
  event: e,
  save,
  late,
}: {
  event: Match;
  save: Action;
  late: boolean;
}) {
  const [show, toggle] = useState(false);
  return (
    <section>
      <button onClick={() => toggle(!show)}>
        {show ? "閉じる" : late ? "参加取消を申請" : "参加を取り消す"}
      </button>
      {show && (
        <form
          onSubmit={(ev) => {
            ev.preventDefault();
            save("withdraw", {
              id: e.id,
              reason: new FormData(ev.currentTarget).get("reason"),
            });
          }}
        >
          {late && (
            <p>期限を過ぎています。管理者の承認まで参加状態は変わりません。</p>
          )}
          <label>
            取消理由（{late ? "必須" : "任意"}）
            <textarea name="reason" maxLength={500} required={late} />
          </label>
          <button className="danger">
            {late ? "管理者へ申請する" : "参加取消を確定"}
          </button>
        </form>
      )}
    </section>
  );
}
export function History({
  room,
  admin,
  save,
}: {
  room: Room;
  admin: boolean;
  save: Action;
}) {
  const rows = room.withdrawals ?? [];
  const cancelled = room.events.filter((e) => e.stage === "cancelled");
  const name = (id: string) =>
    room.members.find((m) => m.id === id)?.name ?? "メンバー";
  if (!rows.length && !cancelled.length) return null;
  return (
    <section>
      <h2>取消・中止履歴</h2>
      {rows.map((r) => (
        <article className="warnings" key={r.id}>
          <b>
            {r.date}　{name(r.member)} ・ {statuses[r.status]}
          </b>
          <div>受付　{format(r.requested)}</div>
          {r.reason && <div>理由　{r.reason}</div>}
          {r.resolved && (
            <div>
              処理　{format(r.resolved)}　{r.by && name(r.by)}
            </div>
          )}
          {admin && r.status === "pending" && (
            <>
              <p>{room.events.find((e) => e.id === r.event)?.place}</p>
              <div className="controls">
                {["approve", "reject"].map((op, i) => (
                  <button
                    key={op}
                    onClick={() => save(op, { id: r.event, request: r.id })}
                  >
                    {i ? "却下" : "承認"}
                  </button>
                ))}
              </div>
            </>
          )}
        </article>
      ))}
      {cancelled.map((e) => (
        <article className="warnings" key={e.id}>
          <b>
            開催中止　{e.date} {e.start}　{e.place}
          </b>
          <div>{e.cancelledAt && format(e.cancelledAt)}</div>
          {e.cancelReason}
        </article>
      ))}
    </section>
  );
}
