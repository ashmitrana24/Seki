import { $, cl, ctx2d, mix, type Engine } from "./core";

/** Grainy stepped gradient behind the footer. Drawn once per size. */
export function initPaper(engine: Engine) {
  const c = $<HTMLCanvasElement>("#dawn");
  const RAMP: [number, number[]][] = [
    [0, [241, 238, 231]],
    [0.2, [250, 205, 186]],
    [0.52, [240, 78, 35]],
    [0.74, [240, 78, 35]],
    [1, [255, 214, 196]],
  ];
  const LUT = Array.from({ length: 512 }, (_, i) => {
    const t = i / 511;
    let k = 0;
    while (k < RAMP.length - 2 && t > RAMP[k + 1][0]) k++;
    const [a, A] = RAMP[k],
      [b, B] = RAMP[k + 1],
      u = cl((t - a) / (b - a));
    return A.map((v, n) => mix(v, B[n], u));
  });
  let tm: ReturnType<typeof setTimeout>;
  engine.cleanup(() => { clearTimeout(tm); });
  const paint = () => {
    const w = c.clientWidth,
      h = c.clientHeight;
    if (!w) return;
    c.width = w;
    c.height = h;
    const x = ctx2d(c),
      im = x.createImageData(w, h),
      D = im.data,
      n = w <= 800 ? 5 : 7,
      m = (n - 1) / 2,
      lim = c.getBoundingClientRect().bottom - $("#sign").getBoundingClientRect().top + (w <= 800 ? -10 : 36),
      peak = Math.min(h * 0.76, lim),
      H = Array.from({ length: n }, (_, i) => peak * (1 - (0.56 * Math.abs(i - m)) / m));
    let sd = 7;
    const rnd = () => {
      sd = (sd * 1664525 + 1013904223) >>> 0;
      return sd / 4294967296;
    };
    for (let y = 0, q = 0; y < h; y++)
      for (let i = 0; i < w; i++, q += 4) {
        const g = rnd() + rnd() - 1,
          k = Math.min(n - 1, ((i * n) / w) | 0),
          t = 1 - (h - y) / H[k],
          v = t <= -0.08 ? LUT[0] : LUT[(cl(t + g * 0.11, 0, 1) * 511) | 0],
          p = g * (t > 0 ? 15 : 6);
        D[q] = v[0] + p;
        D[q + 1] = v[1] + p;
        D[q + 2] = v[2] + p;
        D[q + 3] = 255;
      }
    x.putImageData(im, 0, 0);
    for (let k = 1; k < n; k++) {
      const X = Math.round((k * w) / n),
        T = Math.max(H[k - 1], H[k]);
      for (let y = h - 5; y > h - T; y -= 10) {
        x.fillStyle = `rgba(255,255,255,${cl((1 - (h - y) / T) * 2.2, 0, 0.95)})`;
        x.fillRect(X - 1, y, 2, 2);
      }
    }
  };
  let first = true;
  engine
    .watch(
      new ResizeObserver(() => {
        clearTimeout(tm);
        tm = setTimeout(paint, first ? 0 : 140);
        first = false;
      }),
    )
    .observe(c);
}
