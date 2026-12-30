import M from "@kobalab/majiang-core";
export const defaults = {
  n: 4,
  seat: 1,
  wind: 0,
  tsumo: false,
  honba: 0,
  pot: 0,
  loss: true,
  north: true,
  kuitan: true,
  double: true,
  stack: true,
  counted: true,
  chi: false,
  ready: 0,
  ippatsu: false,
  special: "通常",
  red: 0,
  dora: 0,
  ura: 0,
  kita: 0,
};
export type Rules = typeof defaults;
export function pay(r: Rules, h: number, f: number, y = 0) {
  const dealer = !r.seat;
  if (
    ![h, f, y, r.honba, r.pot].every(
      (x) => Number.isInteger(x) && x >= 0 && x <= 999,
    ) ||
    (!y && (!h || f < 20))
  )
    throw Error("翻・符・本場・供託を確認してください");
  const base = y
    ? 8000 * y
    : h >= 13 && r.counted
      ? 8000
      : h >= 11
        ? 6000
        : h >= 8
          ? 4000
          : h >= 6
            ? 3000
            : Math.min(2000, f * 2 ** (2 + h));
  const round = (x: number) => Math.ceil(x / 100) * 100;
  const extra = r.n === 3 && !r.loss ? (dealer ? 1 : 0.5) : 0;
  const ron = round(base * (dealer ? 6 : 4)) + 300 * r.honba;
  const parent = round(base * (2 + extra)) + 100 * r.honba;
  const child = round(base * ((dealer ? 2 : 1) + extra)) + 100 * r.honba;
  const total = r.tsumo
    ? (dealer ? 0 : parent) + child * (r.n - (dealer ? 1 : 2))
    : ron;
  return {
    ron,
    parent,
    child,
    total,
    gain: total + 1000 * r.pot,
    limit:
      base >= 8000
        ? (y > 1 ? y + "倍" : "") + "役満"
        : base === 6000
          ? "三倍満"
          : base === 4000
            ? "倍満"
            : base === 3000
              ? "跳満"
              : base === 2000
                ? "満貫"
                : "",
  };
}
export type Result = ReturnType<typeof pay> & {
  r: Rules;
  h: number;
  f: number;
  y: number;
  yaku: string[];
  detail: string[];
  hand: string;
};
export function simple(r: Rules, h: number, f: number, y = 0): Result {
  if (
    !y &&
    ((f === 20 && (!r.tsumo || h < 2)) || (f === 25 && h < (r.tsumo ? 3 : 2)))
  )
    throw Error("この符・翻と和了方法は両立しません");
  return {
    ...pay(r, h, f, y),
    r,
    h: y ? 0 : h,
    f: y ? 0 : f,
    y,
    yaku: [],
    detail: [],
    hand: "",
  };
}
export const winds = "東南西北";
export function face(t: string) {
  return t[0] === "z"
    ? "東南西北白發中"[+t[1] - 1]
    : t[1] + ({ m: "萬", s: "索", p: "筒" } as Record<string, string>)[t[0]];
}
export function meld(t: string, mode: string) {
  const i = +t[1];
  if (mode === "チー")
    return i > 7 || t[0] === "z" ? "" : t + "-" + (i + 1) + (i + 2);
  return (
    t[0] + t[1].repeat(mode === "ポン" ? 3 : 4) + (mode === "暗槓" ? "" : "+")
  );
}
function breakdown(ms: string[], r: Rules, closed: boolean) {
  let sum = 20,
    items = ["副底20"];
  function add(name: string, n: number) {
    sum += n;
    items.push(name + n);
  }
  for (const [i, m] of ms.entries()) {
    const digits = m.replace(/\D/g, ""),
      v = +digits[0],
      z = m[0] === "z",
      win = m.includes("!");
    if (!i) {
      if (z && v >= 5) add("三元牌頭", 2);
      if (z && v === r.wind + 1) add("場風頭", 2);
      if (z && v === r.seat + 1) add("自風頭", 2);
      if (win) add("単騎", 2);
    } else if (digits[0] === digits[1]) {
      const open = /[+=-]/.test(m),
        kan = digits.length === 4;
      add(
        (open ? "明" : "暗") + (kan ? "槓" : "刻") + face(m) + " ",
        (open ? 2 : 4) * (kan ? 4 : 1) * (z || v === 1 || v === 9 ? 2 : 1),
      );
    } else if (win) {
      const pos = m.split("!")[0].replace(/\D/g, "").length;
      if (pos === 2) add("嵌張", 2);
      if ((pos === 3 && v === 1) || (pos === 1 && v === 7)) add("辺張", 2);
    }
  }
  if (r.tsumo && !(closed && sum === 20)) add("ツモ", 2);
  if (!r.tsumo && closed) add("門前ロン", 10);
  if (sum === 20 && !closed) add("喰い平和形", 10);
  if (sum % 10) add("切上げ", 10 - (sum % 10));
  return { sum, items };
}
export function auto(
  r: Rules,
  tiles: string[],
  win: string,
  calls: string[],
): Result {
  const three = r.n === 3,
    closed = calls.every((m) => !/[+=-]/.test(m));
  const all = [
    ...tiles,
    win,
    ...calls.flatMap((m) => [...m.replace(/\D/g, "")].map((v) => m[0] + v)),
  ];
  if (!win || tiles.length + calls.length * 3 !== 13)
    throw Error("手牌・面子を13枚分と和了牌1枚にしてください");
  if (
    three &&
    (all.some((t) => /^m[2-8]/.test(t)) ||
      (!r.chi && calls.some((m) => m.includes("-"))) ||
      r.seat > 2)
  )
    throw Error("三麻の使用牌・チー・自風を確認してください");
  const kita = three && r.north ? r.kita : 0;
  if (
    all.some((t) => all.filter((a) => a === t).length > 4) ||
    all.filter((t) => t === "z4").length + kita > 4 ||
    r.red > all.filter((t) => t[1] === "5").length
  )
    throw Error("同牌は4枚までです。赤・抜き北も確認してください");
  if (
    ![r.red, kita, r.dora, r.ura].every((n) => Number.isInteger(n) && n >= 0) ||
    r.dora > all.length * 5 ||
    r.ura > all.length * 5
  )
    throw Error("ドラ枚数を確認してください");
  const last = r.special === "最終牌",
    kan = r.special === "嶺上開花",
    rob = r.special === "槍槓",
    first = r.special === "天和・地和";
  if (
    (r.ready && !closed) ||
    (!r.ready && (r.ippatsu || r.ura)) ||
    (kan &&
      (!r.tsumo || !calls.some((m) => m.replace(/\D/g, "").length === 4))) ||
    (rob && r.tsumo) ||
    (first && (!r.tsumo || calls.length || r.ready || kita)) ||
    (r.ippatsu && (kan || rob)) ||
    (r.ready === 2 && r.ippatsu && last)
  )
    throw Error("リーチ・和了状況と手牌が両立しません");
  const hand = M.Shoupai.fromString(
    tiles.join("") + (r.tsumo ? win : "") + calls.map((m) => "," + m).join(""),
  );
  const ron = r.tsumo ? null : win + "+";
  const param = M.Util.hule_param({
    rule: M.rule({
      クイタンあり: r.kuitan,
      ダブル役満あり: r.double,
      役満の複合あり: r.stack,
      数え役満あり: r.counted,
      役満パオあり: false,
    }),
    menfeng: r.seat,
    zhuangfeng: r.wind,
    lizhi: r.ready,
    yifa: r.ippatsu,
    haidi: last ? (r.tsumo ? 1 : 2) : 0,
    lingshang: kan,
    qianggang: rob,
    tianhu: first ? (r.seat ? 2 : 1) : 0,
  });
  const best = M.Util.hule(hand, ron, param);
  if (!best) throw Error("和了形が成立していません");
  if (!best.hupai) throw Error("和了形です。役がありません");
  const y = best.damanguan || 0,
    f = best.fu || 0;
  let h = best.fanshu || 0;
  const yaku: string[] = [],
    detail: string[] = [];
  for (const a of best.hupai) {
    yaku.push(a.name);
    detail.push(
      a.name +
        " " +
        (y ? (a.fanshu === "**" ? "ダブル役満" : "役満") : a.fanshu + "翻"),
    );
  }
  if (!y) {
    for (const [k, v] of Object.entries({
      ドラ: r.dora,
      赤ドラ: r.red,
      裏ドラ: r.ura,
      抜きドラ: kita,
    }))
      if (v) {
        h += v;
        detail.push(k + v + "翻");
      }
    if (f === 25) detail.push("七対子固定25符");
    else {
      const forms: string[][] = M.Util.hule_mianzi(hand, ron);
      const parts = forms
        .filter((m) => m.length === 5)
        .map((m) => breakdown(m, r, closed))
        .find((a) => a.sum === f);
      if (parts) detail.push(parts.items.join(" ＋ ") + " 符");
    }
  }
  return {
    ...pay(r, h, f, y),
    h,
    f,
    y,
    r,
    yaku,
    detail,
    hand: all.map(face).join(" "),
  };
}
