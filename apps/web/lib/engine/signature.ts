import { $, $$, cl, hash, type Engine } from "./core";

/** Footer: "Seki" is handwritten, scanned, then becomes the logo. Loops every 9.4 seconds. */
export function initSignature(engine: Engine) {
  const PEN = [
    [
      [262, 84],
      [250, 66],
      [222, 62],
      [198, 78],
      [196, 104],
      [218, 126],
      [238, 150],
      [232, 180],
      [202, 197],
      [166, 192],
      [150, 174],
      [160, 160],
      [184, 166],
      [214, 181],
      [250, 180],
      [280, 163],
      [294, 142],
      [284, 128],
      [266, 136],
      [256, 160],
      [264, 186],
      [288, 193],
      [316, 176],
      [342, 138],
      [362, 92],
      [366, 64],
      [354, 56],
      [342, 78],
      [332, 130],
      [322, 193],
    ],
    [
      [325, 176],
      [340, 150],
      [360, 136],
      [372, 144],
      [362, 160],
      [336, 166],
      [352, 178],
      [368, 193],
      [390, 186],
      [408, 162],
      [420, 136],
      [414, 162],
      [412, 184],
      [424, 194],
      [448, 184],
      [480, 160],
      [506, 150],
    ],
    [
      [430, 103],
      [433, 101],
      [434, 104],
    ],
  ];
  const ink: [number, number, number, boolean][] = [];
  let len = 0;
  PEN.forEach((P, k) => {
    let last: [number, number] | null = null;
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[i - 1] || P[i],
        b = P[i],
        c = P[i + 1],
        d = P[i + 2] || c;
      for (let j = 0; j < 14; j++) {
        const t = j / 14,
          f = (n: number) =>
            0.5 *
            (2 * b[n] +
              (c[n] - a[n]) * t +
              (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t +
              (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t),
          y = f(1),
          x = f(0) + (190 - y) * 0.16 - 14;
        if (last) len += Math.hypot(x - last[0], y - last[1]);
        else if (k) len += k == 2 ? 70 : 26;
        ink.push([x, y, len, !last]);
        last = [x, y];
      }
    }
  });
  const W = 2300,
    ez = (t: number) => 1 - (1 - t) ** 3,
    io2 = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
    sg = (t: number, a: number, b: number) => cl((t - a) / (b - a)),
    mark = $("#mark"),
    bits = $$<SVGGElement>("#mark g.p");
  let t0: number | null = null,
    was = 0;
  engine.on($("#sign"), "click", () => (t0 = null));
  engine.canvas($<HTMLCanvasElement>("#sign canvas"), (o, now) => {
    if (now - was > 400) t0 = null;
    was = now;
    if (t0 == null) t0 = now;
    let t = now - t0;
    if (engine.still) t = 6000;
    else if (t > 9400) {
      t0 = now;
      t = 0;
    }
    const { x, w, d } = o,
      z = (w / 640) * d,
      bx = 112,
      by = 36,
      bw = 416,
      bh = 192,
      out = sg(t, 8700, 9200);
    x.setTransform(z, 0, 0, z, 0, 0);
    x.clearRect(0, 0, 640, 288);
    x.lineWidth = 1;
    x.strokeStyle = "#23232317";
    x.beginPath();
    for (let i = 0; i <= 40; i++) {
      x.moveTo(i * 16, 0);
      x.lineTo(i * 16, 288);
    }
    for (let j = 0; j <= 18; j++) {
      x.moveTo(0, j * 16);
      x.lineTo(640, j * 16);
    }
    x.stroke();
    x.translate(0, 12);
    x.globalAlpha = 1 - out;
    const fill = io2(sg(t, 3950, 4800)),
      fy = by + bh - bh * fill,
      frame = ez(sg(t, 2150, 2700)),
      scan = io2(sg(t, 2650, 3850));
    if (scan > 0 && fill < 1) {
      const g = x.createLinearGradient(bx, 0, bx + bw * scan, 0);
      g.addColorStop(0, "#f04e2314");
      g.addColorStop(1, "#f04e234d");
      x.fillStyle = g;
      x.fillRect(bx, by, bw * scan, bh);
    }
    if (fill > 0) {
      x.fillStyle = "#232323";
      x.fillRect(bx, fy, bw, by + bh - fy);
      if (fill < 1)
        for (let i = 0; i < 52; i++)
          for (let j = 0; j < 4; j++)
            if (hash(i >> 1, j + 3) * 0.5 + hash(i, j) * 0.5 > 0.36 + j * 0.14) {
              x.fillStyle = hash(i, j + 9) > 0.8 ? "#f04e23" : "#232323";
              const Y = fy - 8 * (j + 1);
              if (Y >= by) x.fillRect(bx + i * 8, Y, 8.3, 8.3);
            }
    }
    const gone = sg(t, 4500, 4850),
      at = len * (1 - Math.pow(1 - sg(t, 150, W), 1.5));
    if (gone < 1) {
      x.lineCap = "round";
      x.strokeStyle = "#232323";
      for (let i = 1; i < ink.length; i++) {
        const a = ink[i - 1],
          b = ink[i];
        if (b[2] > at) break;
        if (b[3]) continue;
        const an = Math.atan2(b[1] - a[1], b[0] - a[0]);
        x.lineWidth = 4.1 + 2.9 * Math.abs(Math.sin(an - 0.35));
        x.beginPath();
        x.moveTo(a[0], a[1]);
        x.lineTo(b[0], b[1]);
        x.stroke();
      }
      x.globalAlpha = 1 - out;
    }
    if (frame > 0) {
      const p = (1 - frame) * 22;
      x.globalAlpha = frame * (1 - out);
      x.strokeStyle = fill >= 1 ? "#f04e23" : "#5b5a56";
      x.lineWidth = 1.6;
      x.setLineDash(fill >= 1 ? [] : [7, 6]);
      x.strokeRect(bx - 9 - p, by - 9 - p, bw + 18 + p * 2, bh + 18 + p * 2);
      x.setLineDash([]);
      x.strokeStyle = "#f04e23";
      x.lineWidth = 3.5;
      for (const [X, Y, a, b] of [
        [bx - 9 - p, by - 9 - p, 1, 1],
        [bx + bw + 9 + p, by - 9 - p, -1, 1],
        [bx - 9 - p, by + bh + 9 + p, 1, -1],
        [bx + bw + 9 + p, by + bh + 9 + p, -1, -1],
      ]) {
        x.beginPath();
        x.moveTo(X + 18 * a, Y);
        x.lineTo(X, Y);
        x.lineTo(X, Y + 18 * b);
        x.stroke();
      }
      x.globalAlpha = 1 - out;
    }
    if (scan > 0 && scan < 1) {
      x.fillStyle = "#f04e23";
      x.fillRect(bx + bw * scan - 1.5, by - 17, 3, bh + 34);
      x.fillRect(bx + bw * scan - 6, by - 21, 12, 6);
      x.fillRect(bx + bw * scan - 6, by + bh + 15, 12, 6);
    }
    x.globalAlpha = 1;
    bits.forEach((b, i) => (b.style.visibility = t > 4550 + i * 75 ? "inherit" : "hidden"));
    mark.style.visibility = t > 4500 ? "visible" : "hidden";
    mark.style.opacity = String(1 - out);
    bits.forEach((b, i) => (b.style.transform = `translateY(${(1 - ez(sg(t, 4550 + i * 75, 5250 + i * 75))) * 115}%)`));
  });
}
