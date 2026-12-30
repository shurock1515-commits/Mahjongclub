import { useState, useEffect } from "react";
import { db } from "./api";
import { today, type Room } from "./core";
import { Calculator, Tabs, Field } from "./Calculator";
import {
  sum,
  game,
  round,
  path,
  balance,
  result,
  rank,
  stats,
  transfer,
  type Game,
  type Round,
} from "./games";
type Row = { id?: string; rev?: number; author?: string; body: Game };
function Plot({ values }: { values: number[] }) {
  if (values.length < 2) return <p>集計不可（{values.length}件）</p>;
  const lo = Math.min(...values),
    hi = Math.max(...values);
  return (
    <>
      <svg viewBox="0 0 300 68" role="img" aria-label={values.join(" → ")}>
        <polyline
          fill="none"
          stroke="var(--gold)"
          strokeWidth="2"
          points={values
            .map((y, i) =>
              [
                3 + (294 * i) / (values.length - 1),
                64 - (59 * (y - lo)) / (hi - lo || 1),
              ].join(","),
            )
            .join(" ")}
        />
      </svg>
      <small>
        {values[0]} → {values.at(-1)}（最低 {lo}・最高 {hi}）
      </small>
    </>
  );
}
function Analysis({ rows }: { rows: Row[] }) {
  const [n, N] = useState(4),
    [from, F] = useState(""),
    [to, T] = useState(""),
    [who, W] = useState("");
  const gs = rows
    .map((x) => x.body)
    .filter(
      (b) =>
        b.done &&
        b.players.length === n &&
        b.date >= from &&
        (!to || b.date <= to),
    );
  const names = Object.assign({}, ...gs.map((b) => b.names));
  const avg = (xs: number[], pct = false) =>
    xs.length
      ? ((sum(xs) * (pct ? 100 : 1)) / xs.length).toFixed(2) +
        (pct ? "%" : "") +
        "（" +
        xs.length +
        "件）"
      : "集計不可（0件）";
  return (
    <>
      <section>
        <h2>成績比較</h2>
        <Tabs
          values={["三麻", "四麻"]}
          i={n - 3}
          set={(i) => {
            N(i + 3);
            W("");
          }}
        />
        <div className="choices">
          <Field type="date" label="開始日" v={from} set={F} />
          <Field type="date" label="終了日" v={to} set={T} />
        </div>
        <select
          aria-label="メンバー"
          value={who}
          onChange={(e) => W(e.target.value)}
        >
          <option value="">全員を比較</option>
          {Object.keys(names).map((id) => (
            <option key={id} value={id}>
              {names[id]}
            </option>
          ))}
        </select>
        <p>確定分のみ ・ 括弧内は有効件数。空欄は除外。</p>
      </section>
      {!gs.length || (who && !names[who]) ? (
        <section>集計不可（0件）</section>
      ) : (
        Object.keys(names)
          .filter((id) => !who || who === id)
          .map((id) => {
            const s = stats(gs, id),
              k = s.places.length;
            return (
              <section key={id}>
                <h2>
                  {names[id]} ・ {k}対局
                </h2>
                <p>
                  平均順位 {avg(s.places)}　平均持ち点 {avg(s.scores)}
                </p>
                <p>
                  累計 {sum(s.net)}点 ・ {sum(s.pts).toFixed(1)}pt（{k}件）
                </p>
                <p>
                  順位分布（{k}件）{" "}
                  {Array.from(
                    { length: n },
                    (_, i) =>
                      i +
                      1 +
                      "位 " +
                      s.places.filter((x) => x === i + 1).length +
                      "回",
                  ).join(" ／ ")}
                </p>
                <p>
                  トップ率{" "}
                  {avg(
                    s.places.map((x) => +(x === 1)),
                    true,
                  )}
                  　ラス率{" "}
                  {avg(
                    s.places.map((x) => +(x === n)),
                    true,
                  )}
                </p>
                <p>
                  和了率 {avg(s.wins, true)}　放銃率 {avg(s.loss, true)}
                </p>
                <p>
                  リーチ率 {avg(s.riichi, true)}　副露率 {avg(s.open, true)}
                </p>
                <p>
                  平均和了点 {avg(s.value)}　平均和了巡目 {avg(s.turn)}
                </p>
                <p>
                  役（{s.hands}件）{" "}
                  {[...s.roles]
                    .map(([k, v]) => k + " " + v + "回")
                    .join(" ／ ") || "集計不可"}
                </p>
                <h3>累計収支の推移（{k}対局）</h3>
                <Plot values={[0, ...s.trend]} />
              </section>
            );
          })
      )}
    </>
  );
}
function Hand({
  q,
  names,
  update,
}: {
  q: Round;
  names: string[];
  update: (a: Round) => void;
}) {
  const [calc, show] = useState(false);
  const patch = (p: Partial<Round>) => update({ ...q, ...p });
  const numeric = (
    key: "dealer" | "honba" | "pot",
    label: string,
    opts?: string[],
  ) => (
    <Field
      label={label}
      v={q[key]}
      opts={opts}
      set={(x) => patch({ [key]: +x })}
    />
  );
  const player = (key: "winner" | "loser", label: string) => (
    <Field
      label={label}
      opts={["未記録", ...names]}
      v={q[key] + 1}
      set={(x) => patch({ [key]: +x - 1 })}
    />
  );
  const text = (key: keyof Round, label: string, type = "text") => (
    <Field
      label={label}
      type={type}
      v={String(q[key])}
      set={(x) => patch({ [key]: x })}
    />
  );
  const n = names.length;
  return (
    <>
      <div className="choices">
        {text("label", "局（例 東1局）")}
        {numeric("dealer", "親", names)}
        <label>
          結果
          <select
            value={q.kind}
            onChange={(e) => {
              const kind = e.target.value;
              patch({
                kind,
                loser: kind === "ロン" ? q.loser : -1,
                winner: kind === "流局" ? -1 : q.winner,
              });
            }}
          >
            {["", "ロン", "ツモ", "流局"].map((x) => (
              <option key={x} value={x}>
                {x || "未記録"}
              </option>
            ))}
          </select>
        </label>
        {q.kind !== "流局" && player("winner", "和了者")}
        {q.kind === "ロン" && player("loser", "放銃者")}
        {numeric("honba", "本場")}
        {numeric("pot", "供託本数（当局分込）")}
        {text("points", "和了点（供託除く）", "number")}
      </div>
      <p>
        移動はリーチ支出・供託受取を含む差額。巡目・副露は未記録なら空欄、なしなら0。
      </p>
      {names.map((name, i) => (
        <div className="choices" key={i}>
          {(["move", "ready", "calls", "tenpai"] as const).map((key, j) =>
            j === 3 && q.kind !== "流局" ? null : (
              <Field
                key={key}
                label={
                  (j ? "" : name + " ") +
                  ["移動", "立直巡目", "副露回数", "聴牌"][j]
                }
                opts={j === 3 ? ["未記録", "聴牌", "ノーテン"] : undefined}
                v={q[key][i]}
                set={(x) =>
                  patch({ [key]: q[key].map((v, k) => (i === k ? x : v)) })
                }
              />
            ),
          )}
        </div>
      ))}
      {q.kind !== "流局" && (
        <button onClick={() => show(!calc)}>
          {calc ? "計算機を閉じる" : "点数計算機から入力"}
        </button>
      )}
      {calc && q.kind !== "流局" && (
        <Calculator
          key={[q.winner, q.kind, q.dealer].join("-")}
          initial={{
            n,
            seat: q.winner < 0 ? 0 : (q.winner - q.dealer + n) % n,
            tsumo: q.kind === "ツモ",
            pot: q.pot,
            honba: q.honba,
            ready: +q.ready[q.winner] > 0 ? 1 : 0,
            wind: Math.max(0, "東南西北".indexOf(q.label[0])),
          }}
          apply={(a) => {
            try {
              const v = transfer(q, a);
              if (confirm("点数移動と和了情報を計算結果で更新しますか？")) {
                update(v);
                show(false);
              }
            } catch (e) {
              alert((e as Error).message);
            }
          }}
        />
      )}
      <details>
        <summary>詳細記録（すべて任意）</summary>
        {text("yaku", "和了役（読点区切り）")}
        <div className="choices">
          {text("han", "翻", "number")}
          {text("fu", "符", "number")}
          {text("turn", "和了巡目", "number")}
          {text("dora", "ドラ")}
        </div>
        {text("hand", "和了時の手牌")}
        {text("memo", "メモ")}
      </details>
    </>
  );
}
export function Play({
  room,
  uid,
  calc = false,
}: {
  room: Room;
  uid: string;
  calc?: boolean;
}) {
  const [rows, R] = useState<Row[]>([]),
    [edit, E] = useState<Row>(),
    [tab, T] = useState(0),
    [busy, B] = useState(false),
    [error, S] = useState("");
  async function request(op: string, p: object = {}) {
    B(true);
    S("");
    try {
      const { data, error } = await db!.rpc("play_action", { op, p });
      if (error) throw error;
      if (op === "list") R(data);
      else {
        R((old) => [
          ...(op === "save" ? [data] : []),
          ...old.filter((x) => x.id !== edit?.id),
        ]);
        E(undefined);
        T(0);
        window.scrollTo(0, 0);
      }
    } catch (e) {
      S((e as Error).message);
    } finally {
      B(false);
    }
  }
  useEffect(() => {
    if (!calc) void request("list");
  }, [calc]);
  if (calc) return <Calculator />;
  if (!edit)
    return (
      <div className="play">
        <section>
          <h2>対局記録・成績</h2>
          <Tabs values={["対局一覧", "成績分析"]} i={tab} set={T} />
          <button disabled={busy} onClick={() => request("list")}>
            再読込
          </button>{" "}
          <button
            className="gold"
            onClick={() => E({ body: game(4, today()) })}
          >
            ＋ 対局登録
          </button>
          <p>{error}</p>
        </section>
        {tab ? (
          <Analysis rows={rows} />
        ) : (
          rows.map((row) => (
            <section key={row.id}>
              <h3>
                {row.body.date} ・ {row.body.table}卓 ・{" "}
                {row.body.players.length}麻 ・ {row.body.done ? "確定" : "途中"}
              </h3>
              <p>
                {row.body.players
                  .map(
                    (id, i) =>
                      row.body.names[id] +
                      " " +
                      (row.body.final[i] ?? path(row.body).at(-1)![i]),
                  )
                  .join(" ／ ")}
              </p>
              <button
                onClick={() => {
                  E(row);
                  S("");
                  window.scrollTo(0, 0);
                }}
              >
                詳細・再開
              </button>
            </section>
          ))
        )}
      </div>
    );
  const b = edit.body,
    n = b.players.length,
    can = !edit.id || edit.author === uid || room.admin === uid;
  const patch = (p: Partial<Game>) => E({ ...edit, body: { ...b, ...p } });
  const event = room.events.find((x) => x.id === b.event);
  const pool = room.members.filter(
    (m) =>
      !b.event ||
      event?.replies[m.id]?.name ||
      event?.plan?.answers[m.id]?.answer === "参加予定",
  );
  const ids = [
    ...new Set([...pool.map((m) => m.id), ...b.players.filter(Boolean)]),
  ];
  const name = (id: string) =>
    room.members.find((m) => m.id === id)?.name || b.names[id] || "未選択";
  const names = b.players.map(name),
    history = path(b),
    current = history.at(-1)!,
    checks = balance(b);
  const final = b.final.length ? b.final : current;
  function save(done: boolean) {
    const problems =
      checks.some((x) => x.error) ||
      b.rounds.some(
        (q) => q.kind === "ロン" && q.winner >= 0 && q.winner === q.loser,
      );
    if (
      !b.date ||
      b.players.includes("") ||
      new Set(b.players).size !== n ||
      b.start <= 0 ||
      b.back <= 0 ||
      Math.abs(sum(b.uma)) > 0.00001
    )
      return S("日付・参加者・持ち点・ウマ合計（0）を確認してください");
    if (
      done &&
      (problems || sum(final) !== n * b.start || !final.every(Number.isInteger))
    )
      return S("点数移動・放銃者と最終点合計を確認してください");
    if (
      (done || edit?.id) &&
      !confirm(
        done
          ? "この内容で成績を確定しますか？"
          : "途中保存しますか？ 確定済みの場合は集計から外れます。",
      )
    )
      return;
    request("save", {
      ...edit,
      body: { ...b, done, final: done ? final : b.final },
    });
  }
  return (
    <div className="play">
      <section>
        <button
          onClick={() => {
            if (!can || confirm("未保存の変更を破棄して戻りますか？")) {
              E(undefined);
              S("");
            }
          }}
        >
          一覧に戻る
        </button>
        <h2>対局記録 {can ? "" : "・閲覧のみ"}</h2>
        <fieldset disabled={!can || busy}>
          {!edit.id && (
            <Tabs
              values={["三麻", "四麻"]}
              i={n - 3}
              set={(i) => {
                if (
                  i + 3 !== n &&
                  confirm("人数を変えて入力をやり直しますか？")
                )
                  E({ body: game(i + 3, b.date) });
              }}
            />
          )}
          <label>
            開催予定
            <select
              disabled={!!edit.id || !!b.rounds.length}
              value={b.event}
              onChange={(e) => {
                const id = e.target.value;
                patch({
                  event: id,
                  date: room.events.find((x) => x.id === id)?.date || b.date,
                  players: b.players.map(() => ""),
                  final: [],
                });
              }}
            >
              <option value="">手動登録</option>
              {b.event && !event && (
                <option value={b.event}>履歴整理済み</option>
              )}
              {room.events
                .filter((x) => x.stage !== "cancelled" || x.id === b.event)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.date} {x.start} {x.place}
                  </option>
                ))}
            </select>
          </label>
          {b.event ? (
            <p>{b.date} ・ 参加予定または署名済みから選択</p>
          ) : (
            <Field
              label="対局日"
              type="date"
              v={b.date}
              set={(date) => patch({ date })}
            />
          )}
          <div className="choices">
            <Field
              label="卓名"
              type="text"
              v={b.table}
              set={(table) => patch({ table })}
            />
            <Field
              label="開始持ち点"
              v={b.start}
              set={(x) => patch({ start: +x })}
            />
            <Field label="返し点" v={b.back} set={(x) => patch({ back: +x })} />
          </div>
          <p>起家から順に選択。同点は起家に近い順。オカはトップに加算。</p>
          {b.players.map((id, i) => (
            <div key={i} className="choices">
              <label>
                {i + 1}席
                <select
                  value={id}
                  onChange={(e) =>
                    patch({
                      players: b.players.map((x, j) =>
                        i === j ? e.target.value : x,
                      ),
                    })
                  }
                >
                  <option value="">選択</option>
                  {ids.map((x) => (
                    <option value={x} key={x}>
                      {name(x)}
                    </option>
                  ))}
                </select>
              </label>
              <Field
                label={i + 1 + "位 ウマ（pt）"}
                v={b.uma[i]}
                set={(v) =>
                  patch({ uma: b.uma.map((x, j) => (i === j ? +v : x)) })
                }
              />
            </div>
          ))}
          <h3>局ごとの記録（任意）</h3>
          {b.rounds.map((q, i) => (
            <details key={i}>
              <summary>
                {i + 1}. {q.label} {q.kind}{" "}
                {checks[i].error ? "⚠ 点数不一致" : ""}
              </summary>
              <Hand
                q={q}
                names={names}
                update={(a) =>
                  patch({
                    rounds: b.rounds.map((v, j) => (i === j ? a : v)),
                    final:
                      b.final.length &&
                      b.final.every((v, j) => v === current[j])
                        ? []
                        : b.final,
                  })
                }
              />
              <button
                onClick={() =>
                  confirm("この局を削除しますか？") &&
                  patch({ rounds: b.rounds.filter((_, j) => i !== j) })
                }
              >
                局を削除
              </button>
            </details>
          ))}
          <button onClick={() => patch({ rounds: [...b.rounds, round(n)] })}>
            ＋ 局を追加
          </button>
          <p>
            現在 {names.map((x, i) => x + " " + current[i]).join(" ／ ")}
            　供託残 {checks.at(-1)?.bank || 0}本
          </p>
          {b.rounds.length > 0 && (
            <details>
              <summary>持ち点推移</summary>
              {names.map((x, i) => (
                <div key={i}>
                  {x}
                  <Plot values={history.map((a) => a[i])} />
                </div>
              ))}
            </details>
          )}
          <h3>最終持ち点 ・ 順位</h3>
          {b.final.length > 0 && (
            <button onClick={() => patch({ final: [] })}>局の合計に戻す</button>
          )}
          {names.map((x, i) => (
            <Field
              key={i}
              label={
                x +
                "　" +
                rank({ ...b, final }, i) +
                "位　" +
                result({ ...b, final }, i).toFixed(1) +
                "pt"
              }
              v={final[i]}
              set={(s) =>
                patch({ final: final.map((v, j) => (i === j ? +s : v)) })
              }
            />
          ))}
          <p>
            合計 {sum(final)} / {n * b.start}点{" "}
            {b.final.length
              ? "・ 手動固定（局の変更は反映されません）"
              : "・ 自動計算"}
          </p>
          {can && (
            <>
              <div className="choices">
                <button onClick={() => save(false)}>途中保存</button>
                <button className="gold" onClick={() => save(true)}>
                  確定して保存
                </button>
              </div>
              {edit.id && (
                <button
                  onClick={() =>
                    confirm(
                      b.date +
                        " " +
                        b.table +
                        "卓の記録を削除しますか？ 元に戻せません。",
                    ) && request("delete", { id: edit.id, rev: edit.rev })
                  }
                >
                  記録を削除
                </button>
              )}
            </>
          )}
        </fieldset>
        <p role="alert">{error}</p>
      </section>
    </div>
  );
}
