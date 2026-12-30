import { useState, useEffect, useRef, type ReactNode } from "react";
import { History, ShieldAlert, Trash2 } from "lucide-react";
import { db } from "./api";
import { historyKind, type Room, type Member, type Match } from "./core";

const labels = {
  finished: "対局履歴",
  cancelled: "中止履歴",
  withdrawals: "参加取消履歴",
  mail: "メール配信履歴",
};
export type Kind = keyof typeof labels;
type Save = (op: string, p: unknown, after?: () => void) => void;
type Report = {
  notice_id: string;
  title: string;
  created_at: string;
  total: number;
  accepted: number;
  failed: number;
  uncertain: number;
};
const format = (v: string) =>
  new Date(v).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
const statuses = {
  pending: "申請中",
  approved: "承認・取消済み",
  rejected: "却下",
  withdrawn: "取消済み",
  closed: "申請終了",
};
type Confirm = {
  title: string;
  message: string;
  button: string;
  run: () => void;
};
function Confirmation({ item, close }: { item: Confirm; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="confirmBox"
      onCancel={close}
      aria-label={item.title}
    >
      <h2>
        <ShieldAlert />
        {item.title}
      </h2>
      <p>{item.message}</p>
      <div className="controls">
        <button onClick={close}>戻る</button>
        <button
          className="danger"
          onClick={() => {
            close();
            item.run();
          }}
        >
          {item.button}
        </button>
      </div>
    </dialog>
  );
}
export function Membership({ room, save }: { room: Room; save: Save }) {
  const [confirm, set] = useState<Confirm>();
  const [result, report] = useState("");
  function choose(m: Pick<Member, "id" | "name">, release: boolean) {
    const button = release ? "強制退出を解除" : "強制退出を実行";
    set({
      title: release ? "解除の確認" : "強制退出の確認",
      button,
      message: release
        ? `「${m.name}」さんが有効な招待リンクで再参加できるようになります。自動では復帰しません。`
        : `「${m.name}」さんを「${room.name}」から強制退出させます。以後は予定・人数・通知の対象外となり、解除するまで再参加できません。過去の署名は残ります。`,
      run: () =>
        save(release ? "release" : "kick", { member: m.id }, () =>
          report(
            m.name +
              (release
                ? " さんの強制退出を解除しました。"
                : " さんを強制退出させました。"),
          ),
        ),
    });
  }
  return (
    <section>
      <h2>メンバー管理</h2>
      <p role="status">{result}</p>
      {room.members
        .filter((m) => m.id !== room.admin)
        .map((m) => (
          <div key={m.id} className="person row">
            <span>
              {m.name}
              <small>　{m.id.slice(0, 6)}</small>
            </span>
            <button className="danger" onClick={() => choose(m, false)}>
              強制退出
            </button>
          </div>
        ))}
      {room.members.length === 1 && <p>ほかのメンバーはいません。</p>}
      {!!room.blocked?.length && <h3>強制退出中</h3>}
      {room.blocked?.map((m) => (
        <div key={m.id} className="person row">
          <span>
            {m.name}　{m.id.slice(0, 6)}
            <br />
            <small>{format(m.time)}</small>
          </span>
          <button onClick={() => choose(m, true)}>解除</button>
        </div>
      ))}
      {confirm && <Confirmation item={confirm} close={() => set(undefined)} />}
    </section>
  );
}

function EventRecord({ e, room }: { e: Match; room: Room }) {
  const names = Object.fromEntries(room.members.map((m) => [m.id, m.name]));
  const ids = new Set([
    ...Object.keys(e.plan?.answers ?? {}),
    ...Object.keys(e.replies),
  ]);
  return (
    <>
      <h3>
        {e.date}　{e.start}〜{e.end}
      </h3>
      <p>{[e.facility, e.place].filter(Boolean).join("　")}</p>
      {e.cancelledAt && (
        <p>
          中止日時　{format(e.cancelledAt)}
          <br />
          {e.cancelReason}
        </p>
      )}
      {ids.size > 0 && (
        <details>
          <summary>参加記録（{ids.size}人）</summary>
          {[...ids].map((id) => {
            const r = e.replies[id];
            return (
              <p key={id}>
                <b>
                  {names[id] ?? room.formerNames?.[id] ?? r?.name ?? "退出者"}
                </b>
                　
                {r?.name
                  ? "署名済み"
                  : r?.no
                    ? "不参加"
                    : e.plan?.answers[id]?.answer}
                {r?.time && <>　署名 {format(r.time)}</>}
                {r?.arrival && <>　到着 {format(r.arrival)}</>}
              </p>
            );
          })}
        </details>
      )}
    </>
  );
}

export function Archive({
  room,
  admin,
  save,
  busy,
  now,
  initial,
}: {
  room: Room;
  admin: boolean;
  save: Save;
  busy: boolean;
  now: number;
  initial: Kind;
}) {
  const [kind, choose] = useState<Kind>(initial);
  const [selected, select] = useState<string[]>([]);
  const [confirm, set] = useState<Confirm>();
  const [reports, list] = useState<Report[]>([]);
  const [status, message] = useState("");
  useEffect(() => {
    if (kind !== "mail" || !admin || busy || !db) return;
    let live = true;
    async function load() {
      const { data, error } = await db!.rpc("notice_mail_results");
      if (!live) return;
      list(data ?? []);
      message(error ? "配信履歴を取得できません。" : "");
    }
    load();
    const t = setInterval(load, 15000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [busy, kind, admin]);
  const rows: {
    id: string;
    body: ReactNode;
    pending?: boolean;
    title: string;
  }[] = [];
  if (kind === "mail" && admin) {
    for (const r of reports)
      rows.push({
        id: r.notice_id,
        title: r.title + " " + format(r.created_at),
        body: (
          <>
            <h3>{r.title}</h3>
            <p>{format(r.created_at)}</p>
            <p>
              受付 {r.accepted}/{r.total} 件 ・ 失敗 {r.failed} 件<br />
              処理中・結果未確認 {r.uncertain} 件
            </p>
          </>
        ),
      });
  } else if (kind === "withdrawals") {
    for (const w of room.withdrawals ?? []) {
      const name =
        room.members.find((m) => m.id === w.member)?.name ??
        room.formerNames?.[w.member] ??
        "退出者";
      rows.push({
        id: w.id,
        title: w.date + " " + name,
        pending: w.status === "pending",
        body: (
          <>
            <h3>
              {w.date}　{name} ・ {statuses[w.status]}
            </h3>
            <p>{room.events.find((e) => e.id === w.event)?.place}</p>
            <div>受付　{format(w.requested)}</div>
            {w.reason && <p>理由　{w.reason}</p>}
            {w.resolved && (
              <div>
                処理　{format(w.resolved)}　
                {room.members.find((m) => m.id === w.by)?.name ??
                  room.formerNames?.[w.by ?? ""]}
              </div>
            )}
            {admin && w.status === "pending" && (
              <div className="controls">
                {["approve", "reject"].map((op, i) => (
                  <button
                    key={op}
                    onClick={() => save(op, { id: w.event, request: w.id })}
                  >
                    {i ? "却下" : "承認"}
                  </button>
                ))}
              </div>
            )}
          </>
        ),
      });
    }
  } else {
    for (const e of room.events
      .filter((x) => historyKind(x, now) === kind)
      .sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start))) {
      rows.push({
        id: e.id,
        title: e.date + " " + e.start + " " + e.place,
        body: <EventRecord e={e} room={room} />,
      });
    }
  }
  const ids = rows.filter((r) => !r.pending).map((r) => r.id);
  const checked = selected.filter((id) => ids.includes(id));
  function remove(items: string[]) {
    const title =
      items.length === 1
        ? rows.find((r) => r.id === items[0])?.title
        : items.length + "件";
    set({
      title: "履歴の削除",
      message: `${labels[kind]}から「${title}」を削除します。全員の一覧から消えます。参加記録とメール重複防止用のデータは保持します。`,
      button: "削除を確定",
      run: () =>
        save("hide_history", { kind, ids: items }, () => {
          select([]);
          if (kind === "mail")
            list((current) =>
              current.filter((r) => !items.includes(r.notice_id)),
            );
        }),
    });
  }
  return (
    <>
      <section>
        <h2>
          <History />
          履歴
        </h2>
        <div className="historyTabs">
          {(Object.keys(labels) as Kind[])
            .filter((k) => admin || k !== "mail")
            .map((k) => (
              <button
                key={k}
                aria-pressed={kind === k}
                className={kind === k ? "active" : ""}
                onClick={() => {
                  select([]);
                  choose(k);
                }}
              >
                {labels[k]}
              </button>
            ))}
        </div>
        {kind === "mail" && (
          <p>
            {status ||
              "Brevo の受付件数です。最終的な配達状況は Brevo で確認できます。"}
          </p>
        )}
        {admin && ids.length > 0 && (
          <div className="controls">
            <button
              onClick={() => select(checked.length === ids.length ? [] : ids)}
            >
              {checked.length === ids.length ? "選択解除" : "すべて選択"}
            </button>
            <button
              disabled={!checked.length}
              className="danger"
              onClick={() => remove(checked)}
            >
              選択した{checked.length}件を削除
            </button>
          </div>
        )}
        {!rows.length && <p>表示する履歴はありません。</p>}
      </section>
      {rows.map((r) => (
        <section key={r.id} className="historyItem">
          {r.body}
          {admin && !r.pending && (
            <div className="row">
              <label>
                <input
                  type="checkbox"
                  checked={checked.includes(r.id)}
                  onChange={(ev) =>
                    select(
                      ev.target.checked
                        ? [...checked, r.id]
                        : checked.filter((x) => x !== r.id),
                    )
                  }
                />
                選択
              </label>
              <button className="danger" onClick={() => remove([r.id])}>
                <Trash2 />
                削除
              </button>
            </div>
          )}
        </section>
      ))}
      {confirm && <Confirmation item={confirm} close={() => set(undefined)} />}
    </>
  );
}
