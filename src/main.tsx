import { Play } from "./Play";
import {
  AdminControls,
  AllSeats,
  Counts,
  Deadlines,
  LimitInputs,
  Withdraw,
} from "./Participation";
import { remaining, schedule } from "./core";
import { Archive, Membership, type Kind } from "./History";
import { historyKind } from "./core";
import { Countdown, stageLabel, ProposalWarnings } from "./stages";
import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  History,
  House,
  CalendarDays,
  ChartNoAxesColumn,
  ScrollText,
  Users,
  Clock,
  MapPin,
  ChevronRight,
  ChevronLeft,
  PenLine,
  Check,
  Share2,
  CalendarCheck,
  Star,
  Crown,
  Settings,
  Bell,
} from "lucide-react";
import { action, db, query, link, mail } from "./api";
import { Art } from "./art";
import {
  today,
  label,
  plus,
  rank,
  merge,
  late,
  stamp,
  type Room,
  type Match,
} from "./core";
import "./style.css";
const tabs = [
  "ホーム",
  "カレンダー",
  "日程候補",
  "出欠・署名",
  "メンバー",
  "履歴",
];
const icons = [
  House,
  CalendarDays,
  ChartNoAxesColumn,
  ScrollText,
  Users,
  History,
];
const fmt = (t: string) =>
  new Date(t).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
const time = (e: Match) => e.start + " 〜 " + e.end;
const full = [["00:00", "24:00"]];
function Copy({ value }: { value: string }) {
  const [msg, set] = useState("");
  return (
    <>
      <textarea
        readOnly
        onClick={(e) => e.currentTarget.select()}
        value={value}
      />
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            set("コピーしました");
          } catch {
            set("上の文を選択してコピーしてください");
          }
        }}
      >
        コピー
      </button>{" "}
      {msg}
    </>
  );
}
function App() {
  const [uid, setUid] = useState(""),
    [eligible, setEligible] = useState(false),
    [room, setRoom] = useState<Room | null>(),
    [err, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [page, setPage] = useState(query.has("event") ? 3 : 0),
    [id, setId] = useState(query.get("event") || ""),
    [feedback, setFeedback] = useState(""),
    [modal, setModal] = useState(""),
    [draft, setDraft] = useState<any>({}),
    [token, setToken] = useState(""),
    [msg, setMessage] = useState(""),
    [day, setDay] = useState(today());
  const [category, setCategory] = useState<Kind>("finished");
  function archive(kind: Kind) {
    setCategory(kind);
    go(7);
  }
  function go(n: number) {
    setPage(n);
    setModal("");
    setError("");
    window.scrollTo(0, 0);
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e: any) {
      setError("エラー　" + e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!db) return;
    const { data } = db.auth.onAuthStateChange((event, s) => {
      setUid(s?.user.id || "");
      if (!s) setRoom(null);
      if (event === "SIGNED_OUT") location.replace(location.pathname);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!uid) return;
    let active = true;
    async function refresh() {
      try {
        const r = await action("read");
        const allowed = !r && (await action("eligible"));
        if (active) {
          if (!r) {
            setModal("");
            setToken("");
            setDraft({});
            setFeedback("");
          }
          setEligible(allowed);
          setRoom(r);
        }
      } catch (e: any) {
        if (active) {
          setError("接続エラー " + e.message);
          setRoom((previous) => previous ?? null);
        }
      }
    }
    if (!busy) refresh();
    const focus = () => {
      if (!busy) refresh();
    };
    window.addEventListener("focus", focus);
    const t = setInterval(() => {
      if (!busy) refresh();
      setDay(today());
    }, 8000);
    return () => {
      active = false;
      window.removeEventListener("focus", focus);
      clearInterval(t);
    };
  }, [uid, busy]);
  const members = room?.members || [],
    me = members.find((x) => x.id === uid),
    admin = room?.admin === uid;
  const [now, tick] = useState(Date.now());
  useEffect(() => {
    const offset = room?.serverNow
      ? Date.parse(room.serverNow) - Date.now()
      : 0;
    tick(Date.now() + offset);
    const timer = setInterval(() => tick(Date.now() + offset), 1000);
    return () => clearInterval(timer);
  }, [room?.serverNow]);
  const events = [...(room?.events || [])]
    .filter((x) => !historyKind(x, now))
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const selected = room?.events.find((x) => x.id === id);
  const pastKind = selected && historyKind(selected, now);
  const pendingCount =
    room?.withdrawals?.filter((x) => x.status === "pending").length ?? 0;
  const e =
    events.find((x) => x.id === id) ||
    events.find(
      (x) =>
        x.date >= day &&
        [undefined, "booked", "issued", "confirmed"].includes(x.stage),
    ) ||
    events.find((x) => x.date >= day && x.stage !== "cancelled") ||
    events.at(-1);
  const planning = e?.stage === "plan",
    issued = !!e && [undefined, "issued", "booked"].includes(e.stage),
    formal = issued || e?.stage === "confirmed",
    notices = room?.notices ?? [],
    unread = notices.filter((n) => !n.read).length,
    plan = e?.plan,
    answer = plan?.answers[uid]?.answer;
  const mine = e?.replies[uid],
    signed = members.filter((x) => e?.replies[x.id]?.name);
  const pending = room?.withdrawals?.some(
    (w) => w.event === e?.id && w.member === uid && w.status === "pending",
  );
  const joined = !!mine?.name || answer === "参加予定";
  const answerClosed = !admin && remaining(e?.limits?.answer, now) <= 0;
  const signClosed = !admin && remaining(e?.limits?.sign, now) <= 0;
  const cancelClosed = !admin && remaining(e?.limits?.cancel, now) <= 0;
  const index = (m: typeof me) => members.indexOf(m!);
  const [table, setTable] = useState(0);
  if (!db)
    return (
      <main className="setup">
        <section>
          <div className="logo">
            <i>中</i>卓集合！
          </div>
          <h2>設定エラー</h2>
          <p>Supabase の接続設定が未完了です。現在ログインできません。</p>
          <p>
            管理者はプロジェクト URL と公開キーを確認し、再ビルドしてください。
          </p>
        </section>
      </main>
    );
  const tables = Math.max(1, Math.ceil(signed.length / 4)),
    num = Math.min(table, tables - 1);
  const share = () => {
    setMessage("");
    setModal("対局を共有");
  };
  async function sendNotice(nid: string) {
    if (!mail) return "メール未設定・送信なし";
    try {
      const { data, error } = await db!.functions.invoke("notify", {
        body: { nid },
      });
      return error ? "メール送信結果を確認できません" : data.message;
    } catch {
      return "メール送信結果を確認できません";
    }
  }
  const save = (op: string, p: any, after?: () => void) =>
    run(async () => {
      const administrative = [
        "draft",
        "plan",
        "reserve",
        "confirm",
        "issue",
        "change",
        "cancel",
        "limits",
        "remind",
        "approve",
        "reject",
      ];
      if (
        room &&
        !room.serverNow &&
        [...administrative, "withdraw"].includes(op)
      )
        throw Error("締切機能の追加SQLが必要です");
      const r = await action(op, p);
      setRoom(r);
      setModal("");
      if (administrative.includes(op)) {
        setId(
          op === "cancel"
            ? ""
            : ["draft", "plan", "confirm", "change"].includes(op)
              ? r.events[0].id
              : p.id,
        );
        go(5);
        setFeedback(
          r.createdNotice
            ? (op === "remind"
                ? r.recipientCount + "人にリマインドしました。"
                : op === "approve" || op === "reject"
                  ? "申請を処理し、関係者に通知しました。"
                  : "全員にアプリ内通知を登録しました。") +
                (await sendNotice(r.createdNotice))
            : op === "limits"
              ? "締切を保存しました。"
              : op === "cancel"
                ? "仮日程を中止しました。"
                : op === "reserve"
                  ? "施設予約を登録しました。正式開催決定へ進んでください。"
                  : "仮日程を保存しました。",
        );
      }
      after?.();
    });
  const nameInput = (
    <input name="name" required maxLength={24} placeholder="表示名" />
  );
  const login = !uid ? (
    <form
      onSubmit={(ev) => {
        ev.preventDefault();
        const email = String(new FormData(ev.currentTarget).get("email"));
        run(async () => {
          const { error } = await db!.auth.signInWithOtp({
            email,
            options: { emailRedirectTo: location.href.split("#")[0] },
          });
          if (error) throw error;
          setMessage("メールのログインリンクを開いてください");
        });
      }}
    >
      <h2>メールでログイン</h2>
      <input name="email" required type="email" placeholder="メールアドレス" />
      <button className="gold">ログインリンクを送る</button>
      {msg}
    </form>
  ) : !eligible && !query.has("invite") ? (
    <p>サークルの招待リンクを開いてください。</p>
  ) : (
    <form
      onSubmit={(ev) => {
        ev.preventDefault();
        save(
          query.has("invite") ? "join" : "create",
          {
            ...Object.fromEntries(new FormData(ev.currentTarget)),
            token: query.get("invite"),
          },
          () => history.replaceState(null, "", location.pathname),
        );
      }}
    >
      <h2>
        {query.has("invite") ? "招待されたサークルに参加" : "サークルを作成"}
      </h2>
      {!query.has("invite") && (
        <>
          <p>参加する方は招待リンクを開いてください。</p>
          <input name="room" placeholder="サークル名" maxLength={40} required />
        </>
      )}
      {nameInput}
      <button className="gold">決定</button>
    </form>
  );
  const statuses = ["参加予定", "不参加", "保留", "未回答"];
  const responses = plan && (
    <section>
      <h2>
        <Users />
        参加予定書の回答
      </h2>
      <p>
        {plan.date}　{plan.start}〜{plan.end}　{plan.place}
      </p>
      <div className="choices">
        {statuses.map((status) => (
          <b key={status}>
            {status}　
            {
              members.filter(
                (m) => (plan.answers[m.id]?.answer ?? "未回答") === status,
              ).length
            }
            人
          </b>
        ))}
      </div>
      {admin &&
        members.map((m, i) => (
          <div className="person" key={m.id}>
            <Art avatar ids={[i]} />
            {m.name}
            <span>{plan.answers[m.id]?.answer ?? "未回答"}</span>
          </div>
        ))}
    </section>
  );
  const roster = !issued ? (
    responses
  ) : (
    <section>
      <div className="row">
        <h2>
          <Users />
          集合状況
        </h2>
        <b className="count">
          署名済み　<strong>{signed.length}</strong> / {members.length} 人
        </b>
      </div>
      <div className="track">
        {members.map((m, i) => (
          <i key={m.id} className={i < signed.length ? "filled" : ""} />
        ))}
      </div>
      <div className="grid">
        {members.map((m, i) => {
          const r = e?.replies[m.id];
          return (
            <div className="person" key={m.id}>
              <Art avatar ids={[i]} />
              <div>
                <b>
                  {m.name} {m === me && <small>あなた</small>}
                </b>
                {r?.arrival && (
                  <div>
                    {fmt(r.arrival).split(" ")[1]}　{late(e!, r.arrival)}分遅刻
                  </div>
                )}
              </div>
              <span className={r?.name ? "yes" : "pending"}>
                {r?.name ? (
                  <>
                    <Check />
                    {r.arrival ? "到着" : "署名済み"}
                  </>
                ) : r?.no ? (
                  "不参加"
                ) : (
                  "未署名"
                )}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
  const details = e && (
    <>
      <h1>
        {e.date.slice(0, 4)}年 {label(e.date)}
      </h1>
      <p>
        <Clock />
        {time(e)}
      </p>
      <p>
        <MapPin />
        {e.facility && (
          <>
            {e.facility}
            <br />
          </>
        )}
        {formal || e.facility ? "集合場所　" : "施設　"}
        {e.place}
      </p>
      {e.notes && <p className="summary">{e.notes}</p>}
      {formal && (
        <p>
          <Clock />
          集合時刻　{e.meeting ?? e.start}
        </p>
      )}
    </>
  );
  const picker = events.length > 1 && (
    <select
      aria-label="対局を選択"
      value={e?.id}
      onChange={(ev) => {
        setId(ev.target.value);
        setTable(0);
      }}
    >
      {events.map((x) => (
        <option key={x.id} value={x.id}>
          {x.date}　{x.start}　{x.place} ・ {stageLabel(x)}
        </option>
      ))}
    </select>
  );
  const summary = e && (
    <>
      <Counts event={e} members={members} />
      <Deadlines event={e} now={now} />
    </>
  );
  const withdrawal =
    e &&
    joined &&
    !mine?.arrival &&
    (pending ? (
      <section>取消申請中です。管理者の処理をお待ちください。</section>
    ) : (
      <Withdraw key={e.id} event={e} late={cancelClosed} save={save} />
    ));
  const home = e && (
    <>
      {picker}
      <section className="hero">
        <div className="info">
          <div className="caption">
            <Star fill="currentColor" />
            {stageLabel(e)}
            {e.date === day && <em>本日</em>}
          </div>
          {details}
          {formal && <Countdown event={e} />}
          {(issued || planning) && (
            <button
              className="gold"
              onClick={() =>
                mine?.name && !pending && !mine.arrival && day === e.date
                  ? save("arrive", { id: e.id })
                  : go(3)
              }
            >
              {mine?.name && !pending && !mine.arrival && day === e.date ? (
                <>
                  <MapPin />
                  到着を報告
                </>
              ) : (
                <>
                  <PenLine />
                  {planning
                    ? answerClosed
                      ? "参加予定書を確認"
                      : "参加予定書に回答"
                    : mine?.name || signClosed
                      ? "宣誓書を確認"
                      : "参加宣誓書に署名"}
                </>
              )}
              <ChevronRight />
            </button>
          )}
        </div>
        <div className="scene">
          <Art ids={signed.slice(num * 4, num * 4 + 4).map(index)} />
          <button
            className="badge"
            disabled={tables === 1}
            onClick={() => setTable((num + 1) % tables)}
          >
            第 {num + 1} 卓　{Math.min(4, signed.length - num * 4)} / 4 人{" "}
            {tables > 1 ? "▶" : ""}
          </button>
        </div>
      </section>
      {summary}
      {roster}
      {issued && <AllSeats event={e} members={members} />}
      <div className="row actions">
        <button onClick={share}>
          <Share2 />
          共有
        </button>
        {admin && (
          <button onClick={() => go(5)}>
            <Settings />
            管理画面
          </button>
        )}
      </div>
    </>
  );
  function edit(x: any, op = "plan") {
    setDraft({
      op,
      limits: x.limits ?? {},
      facility: x.facility ?? x.plan?.place ?? x.place ?? "",
      notes: x.notes ?? "",
      meeting: x.meeting ?? x.start,
      date: x.date,
      start: x.start,
      end: x.end,
      place: x.place || "",
      id: x.id,
    });
    setModal(
      op === "confirm"
        ? "正式開催決定"
        : op === "change"
          ? "開催内容の変更"
          : "参加予定書を発行",
    );
  }
  const pledge =
    e && !issued && !planning ? (
      <>
        {picker}
        <section>
          <h2>{stageLabel(e)}</h2>
          {details}
          {e.stage !== "cancelled" && (
            <p>
              {formal
                ? "参加宣誓書の発行をお待ちください。"
                : "正式開催は未決定です。"}
            </p>
          )}
        </section>
      </>
    ) : e && planning ? (
      <>
        {picker}
        <section className="paper">
          <h2>
            <ScrollText />
            参加予定書
          </h2>
          {details}
          <p>施設予約前の仮日程です。正式決定後に参加宣誓書が発行されます。</p>
          {answerClosed && (
            <p>回答期限を過ぎました。受付再開は管理者にご相談ください。</p>
          )}
          <h3>
            {me?.name}　{answer ?? "未回答"}
          </h3>
          <div className="choices">
            {statuses.slice(0, 3).map((a) => (
              <button
                key={a}
                className={answer === a ? "gold" : ""}
                disabled={
                  answerClosed || pending || (joined && a !== "参加予定")
                }
                onClick={() => save("respond", { id: e.id, answer: a })}
              >
                {a}
              </button>
            ))}
          </div>
        </section>
        {responses}
      </>
    ) : (
      e && (
        <>
          {picker}
          <section className="paper">
            <h2>
              <ScrollText />
              参加宣誓書
            </h2>
            {details}
            <hr />
            <p>参加者　{me?.name}</p>
            <p>サークル内の参加意思の確認です。法的な契約ではありません。</p>
            {mine?.name ? (
              <>
                <h2>署名済み　{mine.name}</h2>
                {fmt(mine.time!)}
                {mine.arrival ? (
                  <p>到着　{fmt(mine.arrival)}</p>
                ) : (
                  !pending &&
                  day === e.date && (
                    <button
                      className="gold"
                      onClick={() => save("arrive", { id: e.id })}
                    >
                      到着を報告
                    </button>
                  )
                )}
              </>
            ) : signClosed || pending ? (
              <p>{pending ? "取消申請中" : "署名期限を過ぎました"}</p>
            ) : (
              <form
                key={e.id}
                onSubmit={(ev) => {
                  ev.preventDefault();
                  save(
                    "sign",
                    {
                      id: e.id,
                      name: String(
                        new FormData(ev.currentTarget).get("name"),
                      ).trim(),
                      checked: true,
                    },
                    () => go(0),
                  );
                }}
              >
                {mine?.no && <b>現在は不参加です</b>}
                <label>
                  <input type="checkbox" required />
                  上記の日時・場所を確認し、参加します
                </label>
                <input
                  name="name"
                  placeholder="署名（氏名を入力）"
                  pattern=".*\S.*"
                  maxLength={50}
                  required
                />
                <button className="gold">署名して参加する</button>
              </form>
            )}
            {!joined &&
              !signClosed &&
              !pending &&
              !mine?.arrival &&
              !mine?.no && (
                <button onClick={() => save("no", { id: e.id })}>
                  不参加にする
                </button>
              )}
          </section>
          {roster}
        </>
      )
    );
  const settings = (
    <>
      <section>
        <h2>
          <Users />
          {room?.name}
        </h2>
        {members.map((m, i) => (
          <div className="person" key={i}>
            <Art avatar ids={[i]} />
            {m.name}
            {m === me && "（あなた）"}
            {m.id === room?.admin && (
              <span>
                <Crown />
                管理者
              </span>
            )}
          </div>
        ))}
        {admin && (
          <button className="gold" onClick={() => go(5)}>
            管理画面
          </button>
        )}
        <button onClick={() => db!.auth.signOut()}>ログアウト</button>
      </section>
      {room && admin && <Membership room={room} save={save} />}
    </>
  );
  const management = admin && (
    <>
      <section>
        <h2>
          <Crown />
          管理画面
        </h2>
        <button onClick={() => go(4)}>メンバー管理</button>
        <button onClick={() => archive("withdrawals")}>
          参加取消申請（未処理 {pendingCount}件）
        </button>
        <button className="gold" onClick={() => go(2)}>
          日程候補から参加予定書を作成
        </button>
        <button
          onClick={() => edit({ date: day, start: "18:00", end: "22:00" })}
        >
          日時を直接指定する
        </button>
        {feedback && (
          <p className="warnings" role="status">
            {feedback}
          </p>
        )}
        {picker}
        {e && (
          <>
            {details}
            <p className="caption">{stageLabel(e)}</p>
            <div className="controls">
              {e.stage === "draft" && (
                <button className="gold" onClick={() => edit(e)}>
                  参加予定書を発行
                </button>
              )}
              {planning && (
                <>
                  <button
                    className="gold"
                    onClick={() => {
                      if (
                        confirm(
                          "施設予約が完了しましたか？ 回答受付を終了します。",
                        )
                      )
                        save("reserve", { id: e.id });
                    }}
                  >
                    施設予約完了を登録
                  </button>
                  <button onClick={() => edit(e)}>仮開催を変更</button>
                </>
              )}
              {e.stage === "reserved" && (
                <button className="gold" onClick={() => edit(e, "confirm")}>
                  正式開催決定へ
                </button>
              )}
              {e.stage === "confirmed" && (
                <button
                  className="gold"
                  onClick={() => save("issue", { id: e.id })}
                >
                  参加宣誓書を発行
                </button>
              )}
              {formal && (
                <button onClick={() => edit(e, "change")}>
                  日時・場所を変更
                </button>
              )}
            </div>
            <AdminControls
              key={e.id + JSON.stringify(e.limits)}
              event={e}
              now={now}
              save={save}
            />
            <button onClick={share}>共有</button>
          </>
        )}
      </section>
      {responses}
      {summary}

      {e && issued && roster}
      {e && issued && <AllSeats event={e} members={members} />}

      <section>
        {admin && db && (
          <>
            <h3>招待リンク</h3>
            <p>再発行すると古いリンクは失効します。</p>
            {token && <Copy value={token} />}
            <div className="row">
              {["invite", "revoke"].map((op, i) => (
                <button
                  key={op}
                  onClick={() =>
                    run(async () => {
                      const t = await action(op);
                      setToken(t ? link("invite", t) : "");
                      setMessage(t ? "" : "招待を失効しました");
                    })
                  }
                >
                  {i ? "失効" : "発行"}
                </button>
              ))}
            </div>
            {msg}
          </>
        )}
        {admin && issued && e && (
          <>
            <h3>到着時刻の訂正</h3>
            {picker}
            {signed.map((m) => (
              <form
                key={m.id}
                className="row"
                onSubmit={(ev) => {
                  ev.preventDefault();
                  save("fix", {
                    id: e.id,
                    member: m.id,
                    arrival: stamp(
                      e.date,
                      String(new FormData(ev.currentTarget).get("time")),
                    ),
                  });
                }}
              >
                {m.name}
                <input type="time" name="time" required />
                <button>訂正</button>
              </form>
            ))}
            <h3>訂正履歴</h3>
            {e.history.map((h, i) => (
              <p key={i}>
                {members.reduce((s, m) => s.replaceAll(m.id, m.name), h)}
              </p>
            ))}
          </>
        )}
      </section>
    </>
  );
  const empty = (
    <section>
      <h2>日程調整</h2>
      <button onClick={() => go(1)}>予定を入力する</button>
      {admin && <button onClick={() => go(2)}>日程を決める</button>}
    </section>
  );
  return (
    <>
      <header>
        <div className="row">
          <button
            className="logo"
            onClick={() => {
              setId("");
              go(0);
            }}
          >
            <i>中</i>卓集合！
          </button>
          <div className="row">
            {me && (
              <button
                className="bell"
                aria-label={"通知センター 未読" + unread + "件"}
                onClick={() => go(6)}
              >
                <Bell />
                {unread > 0 && <b>{unread}</b>}
              </button>
            )}
            {admin && <button onClick={() => go(5)}>管理</button>}
            {me && (
              <button
                aria-label="メンバー設定"
                className="avatar"
                onClick={() => go(4)}
              >
                <Art avatar ids={[index(me)]} />
              </button>
            )}
          </div>
        </div>
      </header>
      <main>
        {room && (
          <div className="row sub">
            <b>
              <Users />
              {room.name}
            </b>
            <span>{label(day)} ・ JST</span>
          </div>
        )}
        {room && id && page === 3 && !events.some((x) => x.id === id) && (
          <section>
            <p>
              {pastKind === "cancelled"
                ? "この対局は中止されました。"
                : pastKind === "finished"
                  ? "この対局は終了しました。"
                  : "この対局は変更または整理されています。"}
            </p>
            {pastKind && (
              <button onClick={() => archive(pastKind)}>履歴を見る</button>
            )}
            <button onClick={() => setId("")}>現在の対局を表示</button>
          </section>
        )}
        {room === undefined ? (
          "読み込み中…"
        ) : !room ? (
          <section>
            {login}
            {uid && (
              <button onClick={() => db!.auth.signOut()}>ログアウト</button>
            )}
          </section>
        ) : (
          [
            <>
              <section className="choices">
                <button onClick={() => go(8)}>点数計算機</button>
                <button onClick={() => go(9)}>対局記録・成績</button>
              </section>
              {home || empty}
            </>,
            <Calendar me={me!} save={save} />,
            <Candidates members={members} edit={edit} admin={admin} />,
            id && !events.some((x) => x.id === id) ? null : (
              <>
                {summary}
                {pledge || empty}
                {withdrawal}
              </>
            ),
            settings,
            management,
            <>
              <section>
                <div className="row">
                  <h2>
                    <Bell />
                    通知センター
                  </h2>
                  <strong>未読 {unread}</strong>
                </div>
                {!!unread && (
                  <button onClick={() => save("seen", { id: "all" })}>
                    すべて既読にする
                  </button>
                )}
                {!notices.length && <p>通知はまだありません。</p>}
              </section>
              {notices.map((n) => (
                <section key={n.id} className={n.read ? "" : "unread"}>
                  <div className="row">
                    <h2>{n.title}</h2>
                    <small>{n.read ? "既読" : "未読"}</small>
                  </div>
                  <p>{fmt(n.time)}</p>
                  <p className="summary">{n.summary}</p>
                  {!n.read && (
                    <button onClick={() => save("seen", { id: n.id })}>
                      既読にする
                    </button>
                  )}
                  {events.some((x) => x.id === n.event) ? (
                    <button
                      onClick={() =>
                        save("seen", { id: n.id }, () => {
                          setId(n.event);
                          go(3);
                        })
                      }
                    >
                      対局を開く
                    </button>
                  ) : room.events.some((x) => x.id === n.event) ? (
                    <button
                      onClick={() =>
                        save("seen", { id: n.id }, () =>
                          archive(
                            historyKind(
                              room.events.find((x) => x.id === n.event)!,
                              now,
                            ) ?? "finished",
                          ),
                        )
                      }
                    >
                      履歴を見る
                    </button>
                  ) : (
                    <small>変更・整理済みの対局です</small>
                  )}
                </section>
              ))}
            </>,
            <Archive
              key={category}
              room={room}
              admin={admin}
              save={save}
              busy={busy}
              now={now}
              initial={category}
            />,
            <Play key="calc" room={room} uid={uid!} calc />,
            <Play key="records" room={room} uid={uid!} />,
          ][page]
        )}
        <footer>
          {!mail
            ? "対局案内メール未設定 ・ 共有文を利用できます"
            : "日本時間（JST）"}
        </footer>
      </main>
      {room && (
        <nav>
          <div>
            {tabs.map((t, i) => {
              const Icon = icons[i];
              return (
                <button
                  key={t}
                  className={(i === 5 ? 7 : i) === page ? "active" : ""}
                  onClick={() => (i === 5 ? archive("finished") : go(i))}
                >
                  <Icon />
                  {t}
                </button>
              );
            })}
          </div>
        </nav>
      )}
      {room && modal && (
        <div className="overlay">
          <section>
            <div className="row">
              <h2>{modal}</h2>
              <button onClick={() => setModal("")}>閉じる</button>
            </div>
            {modal === "対局を共有" && e ? (
              <>
                <Copy
                  value={[
                    room?.name,
                    stageLabel(e),
                    e.date + " " + time(e) + " JST",
                    e.facility,
                    e.place,
                    formal ? "集合 " + (e.meeting ?? e.start) : "",
                    e.notes,
                    link("event", e.id),
                  ]
                    .filter(Boolean)
                    .join("\n")}
                />
                {admin && mail && notices.find((n) => n.event === e.id) && (
                  <button
                    onClick={() =>
                      run(async () =>
                        setMessage(
                          await sendNotice(
                            notices.find((n) => n.event === e.id)!.id,
                          ),
                        ),
                      )
                    }
                  >
                    最新通知のメール送信
                  </button>
                )}
                <p>{msg}</p>
              </>
            ) : (
              <form
                onSubmit={(ev) => {
                  ev.preventDefault();
                  if (draft.start >= draft.end || !draft.place.trim()) {
                    setError("時間と場所をご確認ください");
                    return;
                  }
                  const op =
                    (ev.nativeEvent as SubmitEvent).submitter?.getAttribute(
                      "value",
                    ) === "draft"
                      ? "draft"
                      : draft.op;
                  save(op, draft);
                }}
              >
                {["date", "start", "end", "place"].map((k, i) => (
                  <label key={k}>
                    {
                      [
                        "開催日",
                        "開始",
                        "終了",
                        draft.op === "plan" ? "予約予定施設" : "集合場所",
                      ][i]
                    }
                    <input
                      required
                      maxLength={100}
                      min={i === 0 ? day : undefined}
                      type={
                        [
                          "date",
                          "time",
                          draft.end === "24:00" ? "text" : "time",
                          "text",
                        ][i]
                      }
                      pattern={
                        i === 2
                          ? "([01][0-9]|2[0-3]):[0-5][0-9]|24:00"
                          : undefined
                      }
                      value={draft[k]}
                      onChange={(ev) =>
                        setDraft({ ...draft, [k]: ev.target.value })
                      }
                    />
                  </label>
                ))}
                {draft.op !== "plan" && (
                  <label>
                    集合時刻
                    <input
                      type="time"
                      required
                      max={draft.start}
                      value={draft.meeting}
                      onChange={(ev) =>
                        setDraft({ ...draft, meeting: ev.target.value })
                      }
                    />
                  </label>
                )}
                {draft.op === "plan" ? (
                  <>
                    <ProposalWarnings
                      members={members}
                      events={events}
                      draft={draft}
                    />
                    {!draft.id ||
                    events.find((x) => x.id === draft.id)?.stage === "draft" ? (
                      <button value="draft">仮日程として保存</button>
                    ) : (
                      <p>回答を履歴に移し、新たに回答を受け付けます。</p>
                    )}
                  </>
                ) : (
                  <>
                    <label>
                      施設名
                      <input
                        required
                        maxLength={100}
                        value={draft.facility}
                        onChange={(ev) =>
                          setDraft({ ...draft, facility: ev.target.value })
                        }
                      />
                    </label>
                    <label>
                      補足事項
                      <textarea
                        maxLength={1000}
                        value={draft.notes}
                        onChange={(ev) =>
                          setDraft({ ...draft, notes: ev.target.value })
                        }
                      />
                    </label>
                    {draft.op === "change" && (
                      <p>
                        以前の署名・到着は履歴に残ります。変更後に宣誓書を再発行してください。
                      </p>
                    )}
                  </>
                )}
                <details className="editor">
                  <summary>締切を設定（日本時間）</summary>
                  <LimitInputs
                    value={draft.limits}
                    change={(limits) => setDraft({ ...draft, limits })}
                  />
                </details>
                <button className="gold">
                  {draft.op === "confirm"
                    ? "開催を確定して全員に通知"
                    : draft.op === "change"
                      ? "変更して全員に通知"
                      : modal}
                </button>
              </form>
            )}
          </section>
        </div>
      )}
      {busy && <div className="busy">通信中…</div>}
      {err && (
        <button className="error" onClick={() => setError("")}>
          {err} ×
        </button>
      )}
    </>
  );
}
function Calendar({
  me,
  save,
}: {
  me: Room["members"][number];
  save: Function;
}) {
  const [date, setDate] = useState(today()),
    [slots, setSlots] = useState<string[][] | null>(schedule(me, date)),
    [error, setError] = useState("");
  const first = date.slice(0, 8) + "01",
    next = plus(first, 32).slice(0, 8) + "01";
  function select(d: string) {
    setDate(d);
    setSlots(schedule(me, d));
    setError("");
  }
  const [mode, choose] = useState(0),
    [range, toggle] = useState(false),
    [anchor, mark] = useState(""),
    [draft, stage] = useState<typeof me.days>({}),
    [before, snapshot] = useState<typeof me.days>({}),
    [skip, protect] = useState(true);
  const count = Object.keys(draft).length;
  function clear() {
    stage({});
    snapshot({});
    mark("");
    setSlots(schedule(me, date));
  }
  function paint(day: string) {
    select(day);
    if (!mode) return;
    if (range && !anchor) {
      mark(day);
      return;
    }
    let [a, b] = [anchor || day, day].sort();
    const next = { ...draft },
      old = { ...before };
    let skipped = 0;
    for (; a <= b; a = plus(a, 1)) {
      if (skip && Object.hasOwn(me.days, a)) {
        skipped++;
        continue;
      }
      if (!(a in draft) && Object.hasOwn(me.days, a)) old[a] = me.days[a];
      next[a] = [null, full, [], null][mode];
    }
    stage(next);
    snapshot(old);
    mark("");
    if (skipped) setError(skipped + "件の登録済み予定を保護しました");
  }
  const kind = (s?: string[][] | null) =>
    !s ? 0 : !s.length ? 1 : JSON.stringify(s) === JSON.stringify(full) ? 2 : 3;
  return (
    <section>
      <h2>
        <CalendarDays />
        マイカレンダー
      </h2>
      <div className="row">
        <button onClick={() => select(plus(first, -1))}>
          <ChevronLeft />
        </button>
        {date.slice(0, 4)}年 {Number(date.slice(5, 7))}月
        <button onClick={() => select(next)}>
          <ChevronRight />
        </button>
      </div>
      <div className="choices">
        {["個別・時間指定", "○ 終日可能", "× 終日不可", "空白・未回答"].map(
          (v, i) => (
            <button
              key={v}
              disabled={!i && !!count}
              className={mode === i ? "active" : ""}
              onClick={() => {
                choose(i);
                mark("");
                setError("");
              }}
            >
              {v}
            </button>
          ),
        )}
      </div>
      {!!mode && (
        <>
          <label>
            <input
              type="checkbox"
              checked={range}
              onChange={() => {
                toggle(!range);
                mark("");
              }}
            />
            範囲選択
          </label>
          <label>
            <input
              type="checkbox"
              checked={skip}
              onChange={() => protect(!skip)}
            />
            登録済みを保護
          </label>
          <p>
            {range
              ? anchor
                ? anchor + " からの終了日をタップ"
                : "開始日をタップ"
              : "日付を続けてタップ"}{" "}
            ・ 枠付きは未保存
          </p>
        </>
      )}
      <div className="calendar">
        {[..."日月火水木金土"].map((v) => (
          <b key={v}>{v}</b>
        ))}
        {Array.from({ length: new Date(first).getUTCDay() }, (_, i) => (
          <div key={i} />
        ))}
        {Array.from({ length: Number(plus(next, -1).slice(8)) }, (_, i) => {
          const d = plus(first, i),
            k = kind(d in draft ? draft[d] : schedule(me, d));
          return (
            <button
              key={d}
              className={date === d ? "active" : ""}
              style={d in draft ? { outline: "2px solid #efab30" } : {}}
              onClick={() => paint(d)}
            >
              {i + 1}
              <b className={"k" + k}>{["　", "×", "○", "△"][k]}</b>
            </button>
          );
        })}
      </div>
      <p>初期表示は平日が ×、土日・祝日・振替休日が空白です。</p>
      {!!mode ? (
        <>
          <p>{error}</p>
          <div className="choices">
            <button
              onClick={() => {
                clear();
                setError("");
              }}
            >
              変更を取り消す
            </button>
            <button
              className="gold"
              disabled={!count}
              onClick={() =>
                save("batch", { changes: draft, before }, () => {
                  clear();
                  setSlots(date in draft ? draft[date] : schedule(me, date));
                  setError("保存しました");
                })
              }
            >
              {count}日分を保存
            </button>
          </div>
        </>
      ) : (
        <>
          <h3>{label(date)} の予定</h3>
          <div className="choices">
            {["未回答", "× 終日不可", "○ 終日可能", "△ 時間指定"].map(
              (s, i) => (
                <button
                  className={kind(slots) === i ? "active" : ""}
                  key={i}
                  onClick={() => {
                    setError("");
                    setSlots([null, [], full, [["18:00", "22:00"]]][i]);
                  }}
                >
                  {s}
                </button>
              ),
            )}
          </div>
          {kind(slots) === 3 && (
            <>
              {slots!.map((x, i) => (
                <div className="row" key={i}>
                  {x.map((v, j) => (
                    <input
                      key={j}
                      aria-label={j ? "終了" : "開始"}
                      type="time"
                      value={v}
                      onChange={(ev) => {
                        setError("");
                        const a = structuredClone(slots!);
                        a[i][j] = ev.target.value;
                        setSlots(a);
                      }}
                    />
                  ))}
                  <button
                    onClick={() => {
                      setError("");
                      setSlots(slots!.filter((_, n) => n !== i));
                    }}
                  >
                    削除
                  </button>
                </div>
              ))}
              <button
                onClick={() => {
                  setError("");
                  setSlots([...slots!, ["10:00", "12:00"]]);
                }}
              >
                ＋ 時間帯を追加
              </button>
            </>
          )}
          <p>{error}</p>
          <button
            className="gold"
            onClick={() => {
              try {
                save("days", { date, slots: slots && merge(slots) }, () =>
                  setError("保存しました"),
                );
              } catch {
                setError("時間帯を確認してください");
              }
            }}
          >
            予定を保存
          </button>
        </>
      )}
    </section>
  );
}
function Candidates({
  members,
  admin,
  edit,
}: {
  members: Room["members"];
  admin: boolean;
  edit: Function;
}) {
  const [from, setFrom] = useState(today()),
    [to, setTo] = useState(plus(today(), 13)),
    [len, setLength] = useState(240);
  const list = rank(members, from, to, len);
  return (
    <>
      <section>
        <h2>
          <CalendarCheck />
          日程候補
        </h2>
        <div className="choices">
          <label>
            開始日
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            終了日
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
          <label>
            開催時間
            <select value={len} onChange={(e) => setLength(+e.target.value)}>
              {Array.from({ length: 48 }, (_, i) => (
                <option key={i} value={(i + 1) * 30}>
                  {(i + 1) / 2}時間
                </option>
              ))}
            </select>
          </label>
        </div>
        <p>
          最長367日間。参加可能人数の多い順に、同じ顔ぶれなら各日の最初の枠を表示します。
        </p>
        {admin && (
          <button
            onClick={() => edit({ date: from, start: "18:00", end: "22:00" })}
          >
            日時を直接指定する
          </button>
        )}
      </section>
      {!list.length && (
        <p>該当する候補がありません。期間や予定を確認してください。</p>
      )}
      {list.map((x, i) => (
        <section key={i}>
          <div className="row">
            <h3>
              {i + 1}位　{label(x.date)}　{x.start}〜{x.end}
            </h3>
            <b className="count">{x.count}人</b>
          </div>
          <div className="choices">
            {members.map((m, j) => (
              <span key={j} className={x.states[j] === "可能" ? "yes" : ""}>
                {m.name} {x.states[j]}
              </span>
            ))}
          </div>
          {admin && <button onClick={() => edit(x)}>この候補で設定</button>}
        </section>
      ))}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
