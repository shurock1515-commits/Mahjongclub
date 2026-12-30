import type { Result } from "./score.ts";
export const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
export function round(n: number) {
  const blanks = () => Array<string>(n).fill("");
  return {
    label: "",
    dealer: 0,
    winner: -1,
    loser: -1,
    kind: "",
    honba: 0,
    pot: 0,
    move: blanks(),
    ready: blanks(),
    calls: blanks(),
    tenpai: blanks(),
    yaku: "",
    han: "",
    fu: "",
    turn: "",
    dora: "",
    hand: "",
    memo: "",
    points: "",
  };
}
export type Round = ReturnType<typeof round>;
export function game(n: number, date: string) {
  return {
    players: Array<string>(n).fill(""),
    date,
    event: "",
    table: "1",
    start: n === 3 ? 35000 : 25000,
    back: n === 3 ? 40000 : 30000,
    uma: n === 3 ? [10, 0, -10] : [20, 10, -10, -20],
    rounds: [] as Round[],
    done: false,
    final: [] as number[],
    names: {} as Record<string, string>,
  };
}
export type Game = ReturnType<typeof game>;
export function path(b: Game) {
  const rows = [b.players.map(() => b.start)];
  for (const q of b.rounds)
    rows.push(rows.at(-1)!.map((x, i) => x + Number(q.move[i] || 0)));
  return rows;
}
export function transfer(q: Round, a: Result) {
  const { r } = a,
    w = q.winner;
  if (
    w < 0 ||
    (!r.tsumo && (q.loser < 0 || q.loser === w)) ||
    r.seat !== (w - q.dealer + r.n) % r.n
  )
    throw Error("親・和了者・自風とロン時の放銃者を確認してください");
  const move = q.move.map((_, i) =>
    String(
      (i === w
        ? a.gain
        : r.tsumo
          ? -(i === q.dealer ? a.parent : a.child)
          : i === q.loser
            ? -a.ron
            : 0) - (+q.ready[i] > 0 ? 1000 : 0),
    ),
  );
  return {
    ...q,
    move,
    honba: r.honba,
    pot: r.pot,
    kind: r.tsumo ? "ツモ" : "ロン",
    loser: r.tsumo ? -1 : q.loser,
    points: String(a.total),
    yaku: a.yaku.join("、"),
    han: a.h ? String(a.h) : "",
    fu: a.f ? String(a.f) : "",
    hand: a.hand,
    dora: a.hand
      ? String(r.dora + r.ura + r.red + (r.n === 3 && r.north ? r.kita : 0))
      : "",
  };
}
export function balance(b: Game) {
  let bank = 0;
  return b.rounds.map((q) => {
    const deposit = q.ready.filter((x) => +x > 0).length;
    const payout = q.kind === "ロン" || q.kind === "ツモ";
    const error =
      q.move.some((x) => x !== "") &&
      (q.move.some((x) => !Number.isInteger(+x)) ||
        sum(q.move.map(Number)) !== 1000 * ((payout ? q.pot : 0) - deposit));
    bank += deposit - (payout ? q.pot : 0);
    return { bank, error };
  });
}
export function rank(b: Game, i: number) {
  return (
    1 +
    b.final.filter((x, j) => x > b.final[i] || (x === b.final[i] && j < i))
      .length
  );
}
export function result(b: Game, i: number) {
  const place = rank(b, i);
  return (
    (b.final[i] -
      b.back +
      (place === 1 ? (b.back - b.start) * b.players.length : 0)) /
      1000 +
    b.uma[place - 1]
  );
}
export function stats(games: Game[], id: string) {
  const gs = games
    .filter((b) => b.done && b.players.includes(id))
    .sort((a, b) => a.date.localeCompare(b.date));
  const places: number[] = [],
    scores: number[] = [],
    net: number[] = [],
    pts: number[] = [],
    wins: number[] = [],
    loss: number[] = [],
    riichi: number[] = [],
    open: number[] = [],
    value: number[] = [],
    turn: number[] = [],
    trend: number[] = [],
    roles = new Map<string, number>();
  let hands = 0,
    total = 0;
  for (const b of gs) {
    const i = b.players.indexOf(id);
    places.push(rank(b, i));
    scores.push(b.final[i]);
    net.push(b.final[i] - b.start);
    pts.push(result(b, i));
    total += net.at(-1)!;
    trend.push(total);
    for (const q of b.rounds) {
      if (q.ready[i] !== "") riichi.push(+(+q.ready[i] > 0));
      if (q.calls[i] !== "") open.push(+(+q.calls[i] > 0));
      if (q.kind === "流局") {
        wins.push(0);
        loss.push(0);
        continue;
      }
      if (q.kind === "ツモ") loss.push(0);
      if (q.kind === "ロン" && q.loser >= 0) loss.push(+(q.loser === i));
      if (!["ロン", "ツモ"].includes(q.kind) || q.winner < 0) continue;
      wins.push(+(q.winner === i));
      if (q.winner !== i) continue;
      if (+q.points > 0) value.push(+q.points);
      if (+q.turn > 0) turn.push(+q.turn);
      if (q.yaku.trim()) {
        hands++;
        for (const role of new Set(
          q.yaku
            .trim()
            .split(/[、,，\s]+/)
            .filter(Boolean),
        ))
          roles.set(role, (roles.get(role) || 0) + 1);
      }
    }
  }
  return {
    places,
    scores,
    net,
    pts,
    wins,
    loss,
    riichi,
    open,
    value,
    turn,
    roles,
    hands,
    trend,
  };
}
