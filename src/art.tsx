import { useRef, useEffect } from "react";
const sprite = [
  "      kk  k     ",
  "    kkhhkkhk    ",
  "   khhlhhhhhkk  ",
  "  khllhhhhhhshk ",
  " khhhhhhshhhssk ",
  " khhhshsfshhssk ",
  " kshkffpffskhsk ",
  " kskffkkfffkkfk ",
  " kspffkkfffkkpk ",
  "  kfrrffffffrrk ",
  "   kkppffffppk  ",
  "  kcckkkkkkcck  ",
  " kclccggggcclck ",
  " kccsccccccscck ",
  " kppskggggksppk ",
  "  kkksssssskkk  ",
  "    kkk  kkk    ",
];
const colors = [
  ["60b8df", "226093", "bffaff"],
  ["fb9149", "af4231", "ffdf72"],
  ["b798ff", "68439b", "ffe0ff"],
  ["6ed598", "207256", "d8ff91"],
  ["ef7397", "a73662", "ffd8c2"],
  ["f7ca5f", "a16530", "fffbbb"],
];
export function Art({ ids, avatar }: { ids: number[]; avatar?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null),
    key = ids.join();
  useEffect(() => {
    const ctx = ref.current!.getContext("2d")!;
    const box = (x: number, y: number, w: number, h: number, c: string) => {
      ctx.fillStyle = "#" + c;
      ctx.fillRect(Math.floor(x), Math.floor(y), w, h);
    };
    const dark = "10172a";
    function hero(x: number, y: number, id: number, flip = false) {
      const [h, s, l] = colors[id % 6];
      const p: Record<string, string> = {
        k: dark,
        h,
        s,
        l,
        c: h,
        f: "ffdfae",
        p: "f49e68",
        g: "ffdd61",
        r: "ef866d",
      };
      sprite.forEach((row, j) =>
        [...row].forEach((v, i) => {
          if (p[v]) box(x + (flip ? 15 - i : i), y + j, 1, 1, p[v]);
        }),
      );
      if (id % 3 === 2) {
        box(x + 1, y + 4, 4, 2, "ff769c");
        box(x + 2, y + 3, 2, 4, "ff769c");
        box(x + 2, y + 4, 1, 1, "ffeb7b");
      }
    }
    ctx.clearRect(0, 0, 192, 112);
    if (avatar) {
      hero(0, 0, ids[0]);
      return;
    }
    let seed = 42;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    [
      "141f45",
      "1c3060",
      "274579",
      "346191",
      "5083a0",
      "9598ad",
      "f0a58d",
    ].forEach((c, i) => box(0, i * 7, 192, 8, c));
    for (let i = 0; i < 82; i++) {
      const x = rand() * 192,
        y = rand() * 30;
      box(x, y, 1, 1, "fffbc7");
      if (i % 9 === 0) {
        box(x - 1, y, 3, 1, "fffbc7");
        box(x, y - 1, 1, 3, "fffbc7");
      }
    }
    for (let r = 13; r >= 8; r--)
      for (let y = -r; y <= r; y++) {
        let a = Math.round(Math.sqrt(r * r - y * y));
        box(143 - a, 16 + y, a * 2 + 1, 1, r === 8 ? "fff2b2" : "ffda7111");
      }
    for (let i = 0; i < 19; i++)
      box(rand() * 192, 23 + rand() * 16, 6 + rand() * 21, 1, "ffd4bb66");
    for (let j = 0; j < 2; j++)
      for (let x = 0; x < 192; x += 2) {
        let y =
          37 +
          j * 6 +
          Math.sin(x / 10 + j * 3) * 5 +
          Math.sin(x / 4) * 2 +
          rand() * 2;
        box(x, y, 2, 26, j ? "193752" : "36527a");
      }
    for (let i = 0; i < 33; i++) {
      let x = i * 6,
        y = 44 + rand() * 10;
      box(x, y, 8, 14, dark);
      for (let k = 0; k < 3; k++)
        box(x + k * 3, y + 2, 1, 2, rand() > 0.4 ? "ffbb62" : "884549");
    }
    for (let i = 0; i < 3; i++) {
      let y = 25 + i * 8;
      box(41, y, 10, 22, dark);
      box(45, 15, 1, 16, dark);
      for (let k = 0; k < 4; k++)
        box(44 - k * 2 - i, y + k, 4 + k * 4 + 2 * i, 1, dark);
      for (let k = 0; k < 3; k++) box(42 + k * 3, y + 5, 2, 2, "ffb852");
    }
    for (let y = 59; y < 112; y += 6) {
      box(0, y, 192, 6, "301f32");
      box(0, y + 1, 192, 5, "64404a");
      for (let i = 0; i < 20; i++)
        box(rand() * 192, y + rand() * 5, rand() * 16, 1, "885343");
    }
    for (let x = 0; x < 192; x += 12) box(x, 52, 3, 13, dark);
    box(0, 54, 192, 3, dark);
    box(0, 53, 192, 1, "b46147");
    for (let x of [9, 176]) {
      box(x, 0, 6, 72, dark);
      box(x + 2, 0, 2, 71, "713640");
      for (let i = 0; i < 90; i++) {
        let a = rand() * 36,
          b = rand() * (28 - a * 0.65);
        box(
          x === 9 ? a : 188 - a,
          b,
          5,
          4,
          ["401e41", "912f50", "d75165", "fa8976"][i % 4],
        );
      }
      box(x + 2, 12, 1, 17, dark);
      box(x - 1, 25, 8, 17, dark);
      box(x - 3, 27, 12, 13, "ee4830");
      box(x - 2, 28, 10, 10, "ff8939");
      box(x, 28, 6, 10, "ffd962");
      box(x + 2, 42, 2, 4, "fc5241");
    }
    box(50, 72, 92, 19, "251b2b");
    box(60, 67, 72, 30, "251b2b");
    if (ids.length) hero(88, 34, ids[0]);
    for (let i = 0; i < 26; i++) {
      const x = 67 - Math.floor(i * 0.34),
        w = 192 - x * 2;
      box(x - 2, 50 + i, w + 4, 10, dark);
      box(x, 50 + i, w, 7, "975132");
      box(x, 50 + i, w, 1, "ffce73");
      box(x + 2, 50 + i, w - 4, 1, "12302e");
      if (i > 1 && i < 24) box(x + 4, 50 + i, w - 8, 1, "0a795d");
    }
    box(90, 59, 12, 7, "153639");
    box(92, 60, 8, 4, "e5a64a");
    box(94, 61, 4, 2, dark);
    function tile(x: number, y: number) {
      box(x, y, 3, 4, "ca9148");
      box(x, y, 3, 3, "fff8d7");
      box(x + 1, y + 1, 1, 1, rand() > 0.5 ? "e33535" : "174959");
    }
    for (let i = 0; i < 9; i++) {
      tile(78 + i * 4, 52);
      tile(78 + i * 4, 70);
      if (i < 6) {
        tile(72 - i, 54 + i * 3);
        tile(117 + i, 54 + i * 3);
      }
    }
    for (let i = 0; i < 6; i++)
      tile(81 + (i % 2) * 4, 57 + Math.floor(i / 2) * 4);
    if (ids.length > 1) hero(49, 53, ids[1]);
    if (ids.length > 2) hero(127, 53, ids[2], true);
    if (ids.length > 3) hero(88, 77, ids[3]);
    else {
      box(86, 84, 20, 12, dark);
      box(87, 85, 18, 9, "bd7240");
      box(88, 86, 16, 7, "773236");
      box(93, 88, 6, 2, "ffe296");
      box(95, 86, 2, 6, "ffe296");
    }
    for (let i = 0; i < 28; i++)
      box(rand() * 192, 65 + rand() * 45, 2, 1, "ff9982");
  }, [key, avatar]);
  return (
    <canvas
      aria-hidden
      ref={ref}
      width={avatar ? 16 : 192}
      height={avatar ? 17 : 112}
    />
  );
}
