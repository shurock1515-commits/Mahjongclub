import { useState } from "react";
import {
  auto,
  simple,
  defaults,
  winds,
  face,
  meld,
  type Rules,
  type Result,
} from "./score";
const list = `立直|1|門前で聴牌し千点供託
一発|1|立直後、鳴きなく一巡以内
門前清自摸和|1|門前でツモ
平和|1|全順子・無符の頭・両面待ち
一盃口|1|同じ順子を二組
断幺九|1/1|中張牌のみ（クイタン設定）
役牌|1/1|場風・自風・三元牌の刻子か槓子ごと
海底摸月・河底撈魚|1/1|最後のツモ・最後の捨て牌でロン
嶺上開花・槍槓|1/1|槓の補充牌でツモ・加槓牌でロン
ダブル立直|2|鳴きのない第一打で立直
七対子|2|異なる七対子
三色同順|2/1|三色で同じ順子
一気通貫|2/1|一色で123・456・789
混全帯幺九|2/1|全組に一九字牌、順子と字牌あり
対々和|2/2|四組が刻子か槓子
三暗刻|2/2|暗刻・暗槓が三組
三槓子|2/2|槓が三組
三色同刻|2/2|三色で同じ数字の刻子
混老頭|2/2|一九字牌のみ
小三元|2/2|三元牌を二刻子と頭
混一色|3/2|一色の数牌と字牌
純全帯幺九|3/2|全組に一九牌、順子あり字牌なし
二盃口|3|一盃口が二組
清一色|6/5|一色の数牌のみ
国士無双|満|一九字牌全種と一対（十三面は倍）
四暗刻|満|暗刻・暗槓四組（単騎は倍）
九蓮宝燈|満|同色1112345678999＋同色一枚（九面は倍）
大三元|満/満|三元牌三刻子
小四喜・大四喜|満/満|風牌三刻子と風牌頭・四刻子は倍
字一色|満/満|字牌のみ
緑一色|満/満|索子23468と發のみ
清老頭|満/満|一九牌のみ
四槓子|満/満|槓が四組
天和・地和|満|親の配牌・鳴きのない子の第一ツモ`;
export function Tabs({
  values,
  i,
  set,
}: {
  values: string[];
  i: number;
  set: (i: number) => void;
}) {
  return (
    <div className="choices">
      {values.map((v, j) => (
        <button
          key={v}
          className={i === j ? "active" : ""}
          onClick={() => set(j)}
        >
          {v}
        </button>
      ))}
    </div>
  );
}
export function Field({
  label,
  v,
  set,
  opts,
  type = "number",
}: {
  label: string;
  v: string | number;
  set: (s: string) => void;
  opts?: string[];
  type?: string;
}) {
  return (
    <label>
      {label}
      {opts ? (
        <select value={v} onChange={(e) => set(e.target.value)}>
          {opts.map((x, i) => (
            <option key={i} value={i}>
              {x}
            </option>
          ))}
        </select>
      ) : (
        <input type={type} value={v} onChange={(e) => set(e.target.value)} />
      )}
    </label>
  );
}
function Guide({ r }: { r: Rules }) {
  return (
    <>
      <details open>
        <summary>点数表 ・ 本場・供託を除く</summary>
        <p>ロン ／ ツモ（子の負担・親の負担）</p>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>符</th>
                {[1, 2, 3, 4].map((h) => (
                  <th key={h}>{h}翻</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110].map((f) => (
                <tr key={f}>
                  <th>{f}</th>
                  {[1, 2, 3, 4].map((h) => (
                    <td key={h}>
                      {[false, true]
                        .map((t) => {
                          try {
                            const p = simple(
                              { ...r, tsumo: t, honba: 0, pot: 0 },
                              h,
                              f,
                            );
                            return t
                              ? p.child + (r.seat ? "・" + p.parent : "ずつ")
                              : p.ron;
                          } catch {
                            return "—";
                          }
                        })
                        .join(" / ")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {[5, 6, 8, 11, 13].map((h) => {
          const p = simple({ ...r, honba: 0, pot: 0 }, h, 30);
          return (
            <p key={h}>
              {h}翻〜 {p.limit}　{p.ron} / {p.child}
              {r.seat ? "・" + p.parent : "ずつ"}
            </p>
          );
        })}
      </details>
      <details>
        <summary>符の数え方</summary>
        <p>
          副底20。門前ロン＋10、ツモ＋2（平和ツモは20固定）。役牌頭は各2、連風4。単騎・嵌張・辺張＋2。中張牌の明刻2、暗刻4、明槓8、暗槓16。一九字牌は各2倍。ロンで完成した刻子は明刻扱い。合計を10単位で切り上げ、喰い平和形は30、七対子は25固定。
        </p>
      </details>
      <details>
        <summary>役と成立条件</summary>
        <p>門前 / 副露（単独表記は門前限定、満は役満）</p>
        {list.split("\n").map((line) => {
          const [name, h, c] = line.split("|");
          return (
            <p key={name}>
              <b>
                {name}　{h}
                {h.includes("満") ? "" : " 翻"}
              </b>
              <br />
              {c}
            </p>
          );
        })}
      </details>
    </>
  );
}
export function Calculator({
  initial,
  apply,
}: {
  initial?: Partial<Rules>;
  apply?: (a: Result) => void;
}) {
  const [r, set] = useState({ ...defaults, ...initial }),
    [tab, T] = useState(0),
    [h, H] = useState(3),
    [f, F] = useState(30),
    [y, Y] = useState(0),
    [mode, A] = useState(0),
    [tiles, B] = useState<string[]>([]),
    [win, W] = useState(""),
    [calls, C] = useState<string[]>([]);
  const modes = ["手牌", "和了牌", "チー", "ポン", "明槓", "暗槓"];
  function field(k: keyof Rules, label: string, opts?: string[]) {
    return (
      <Field
        key={k}
        label={label}
        v={Number(r[k])}
        opts={opts}
        set={(v) => set({ ...r, [k]: +v })}
      />
    );
  }
  function check(k: keyof Rules, label: string) {
    return (
      <label key={k}>
        <input
          type="checkbox"
          checked={!!r[k]}
          onChange={() => set({ ...r, [k]: !r[k] })}
        />
        {label}
      </label>
    );
  }
  let a: Result | undefined,
    msg = "";
  try {
    a = tab === 1 ? auto(r, tiles, win, calls) : simple(r, h, f, y);
  } catch (e) {
    msg = (e as Error).message;
  }
  return (
    <section className="play">
      <h2>点数計算機</h2>
      <Tabs values={["簡易計算", "手牌から", "早見表"]} i={tab} set={T} />
      {!initial && (
        <Tabs
          values={["三麻", "四麻"]}
          i={r.n - 3}
          set={(i) => set({ ...r, n: i + 3, seat: 0 })}
        />
      )}
      <details>
        <summary>ルール設定</summary>
        {r.n === 3 && (
          <>
            {check("loss", "ツモ損あり")}
            {check("north", "抜き北をドラにする")}
            {check("chi", "チー可")}
            <p>
              損なしは欠けた子の支払いを折半後に百点単位で切り上げ。ツモ本場は一人100点。二〜八萬なし。
            </p>
          </>
        )}
        {check("kuitan", "クイタン")}
        {check("double", "ダブル役満")}
        {check("stack", "役満複合")}
        {check("counted", "数え役満")}
        <p>責任払いなし。ドラは表示牌でなく該当枚数を入力します。</p>
      </details>
      <div className="choices">
        {field(
          "seat",
          "自風",
          ["東（親）", "南（子）", "西（子）", "北（子）"].slice(0, r.n),
        )}
        {tab === 1 && field("wind", "場風", [...winds])}
        {tab !== 2 && (
          <>
            <Field
              label="和了"
              v={+r.tsumo}
              opts={["ロン", "ツモ"]}
              set={(v) => set({ ...r, tsumo: !!+v })}
            />
            {field("honba", "本場")}
            {field("pot", "供託（本）")}
          </>
        )}
      </div>
      {tab === 2 ? (
        <Guide r={r} />
      ) : (
        <>
          {!tab ? (
            <div className="choices">
              <Field label="翻" v={h} set={(v) => H(+v)} />
              <Field
                label="符"
                opts={[20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110].map(
                  String,
                )}
                v={[20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110].indexOf(f)}
                set={(v) =>
                  F([20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110][+v])
                }
              />
              <Field
                label="役満倍率（翻符優先なら0）"
                v={y}
                set={(v) => Y(+v)}
              />
            </div>
          ) : (
            <>
              <Tabs values={modes} i={mode} set={A} />
              <p>タップで削除 ・ チーは最小牌を指定</p>
              <div>
                {tiles.map((t, i) => (
                  <button
                    key={i}
                    onClick={() => B(tiles.filter((_, j) => j !== i))}
                  >
                    {face(t)}
                  </button>
                ))}
                {calls.map((m, i) => (
                  <button
                    key={i}
                    onClick={() => C(calls.filter((_, j) => j !== i))}
                  >
                    {m.replace(/\D/g, "").length === 4
                      ? m.includes("+")
                        ? "明槓"
                        : "暗槓"
                      : m.includes("-")
                        ? "チー"
                        : "ポン"}
                    {[...m.replace(/\D/g, "")]
                      .map((v) => face(m[0] + v))
                      .join("")}
                  </button>
                ))}
                <button
                  className="gold"
                  onClick={() => {
                    W("");
                    A(1);
                  }}
                >
                  和了 {win ? face(win) : "未選択"}
                </button>
              </div>
              {["m", "p", "s", "z"].map((s) => (
                <div key={s} className="tiles">
                  {Array.from({ length: s === "z" ? 7 : 9 }, (_, i) => {
                    const t = s + (i + 1),
                      m = meld(t, modes[mode]);
                    return (
                      <button
                        key={t}
                        disabled={
                          (r.n === 3 && s === "m" && i > 0 && i < 8) ||
                          (mode === 2 && (!m || (r.n === 3 && !r.chi)))
                        }
                        onClick={() => {
                          if (mode === 1) W(t);
                          else if (!mode) {
                            if (tiles.length + calls.length * 3 < 13)
                              B([...tiles, t]);
                          } else if (calls.length < 4) C([...calls, m]);
                        }}
                      >
                        {face(t)}
                      </button>
                    );
                  })}
                </div>
              ))}
              <button
                onClick={() => {
                  B([]);
                  W("");
                  C([]);
                  A(0);
                }}
              >
                牌をクリア
              </button>
              <div className="choices">
                {field("ready", "立直", ["なし", "立直", "ダブル立直"])}
                {check("ippatsu", "一発")}
                <label>
                  状況
                  <select
                    value={r.special}
                    onChange={(e) => set({ ...r, special: e.target.value })}
                  >
                    {["通常", "最終牌", "嶺上開花", "槍槓", "天和・地和"].map(
                      (x) => (
                        <option key={x}>{x}</option>
                      ),
                    )}
                  </select>
                </label>
                {field("dora", "ドラ")}
                {field("ura", "裏ドラ")}
                {field("red", "赤ドラ")}
                {r.n === 3 && r.north && field("kita", "抜き北")}
              </div>
            </>
          )}
          {a ? (
            <>
              <h3>
                {a.y ? "" : a.h + "翻 " + a.f + "符"} {a.limit}　{a.total}点
              </h3>
              <p>{a.detail.join(" ／ ")}</p>
              <p>
                {r.tsumo
                  ? (r.seat ? "親 " + a.parent + "点 ・ " : "") +
                    "子 " +
                    a.child +
                    "点ずつ"
                  : "放銃者 " + a.ron + "点"}
                　供託込 ＋{a.gain}
              </p>
              {apply && (
                <button className="gold" onClick={() => apply(a!)}>
                  この局に反映
                </button>
              )}
            </>
          ) : (
            <p>{msg}</p>
          )}
        </>
      )}
    </section>
  );
}
