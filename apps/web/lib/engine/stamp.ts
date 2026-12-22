import { $, cl, mix, type Engine } from "./core";
import { WORDS } from "./words";

/** The approval stamp, a turned 3D shape drawn in letters. Press and hold to stamp. */
export function initStamp(engine: Engine) {
  const c = $<HTMLCanvasElement>("#stamp"),
    pts: number[][] = [],
    prof = [
      [0, -1.75],
      [0.3, -1.7],
      [0.47, -1.5],
      [0.5, -1.25],
      [0.4, -1],
      [0.24, -0.8],
      [0.19, -0.5],
      [0.2, -0.1],
      [0.3, 0.12],
      [0.62, 0.3],
      [1.02, 0.4],
      [1.12, 0.5],
      [1.12, 0.86],
      [1.05, 0.92],
      [0, 0.92],
    ];
  for (let s = 0; s < prof.length - 1; s++) {
    const [r0, y0] = prof[s],
      [r1, y1] = prof[s + 1],
      L = Math.hypot(r1 - r0, y1 - y0),
      n = Math.max(2, Math.ceil(L / 0.035)),
      nx = (y1 - y0) / L,
      ny = -(r1 - r0) / L;
    for (let i = 0; i < n; i++) {
      const r = mix(r0, r1, i / n),
        y = mix(y0, y1, i / n),
        m = Math.max(6, Math.ceil(r * 150));
      for (let j = 0; j < m; j++) {
        const a = (j / m) * 6.283;
        pts.push([r * Math.cos(a), y, r * Math.sin(a), nx * Math.cos(a), ny, nx * Math.sin(a), a]);
      }
    }
  }
  const ring: [number, number][] = [];
  for (let r = 0.35; r < 1.95; r += 0.045)
    for (let j = 0, m = (r * 130) | 0; j < m; j++) ring.push([r, (j / m) * 6.283]);
  let down = false,
    pr = 0,
    ink = 0,
    last = 0,
    mx = 0,
    done = false;
  engine.on(c, "pointerdown", () => (down = true));
  engine.on(window, "pointerup", () => (down = false));
  engine.on(window, "pointercancel", () => (down = false));
  engine.on(c, "contextmenu", (e) => { e.preventDefault(); });
  engine.on(c, "keydown", (e) => {
    if (e.key == " " || e.key == "Enter") {
      e.preventDefault();
      down = true;
    }
  });
  engine.on(c, "keyup", () => (down = false));
  engine.on(c, "blur", () => (down = false));
  engine.on(c, "pointermove", (e) => (mx = e.offsetX / c.clientWidth - 0.5));
  engine.canvas(c, (o, t) => {
    if (t - last < 33 || (engine.still && !o.dirty && !down && pr < 0.01)) return;
    last = t;
    o.dirty = false;
    const { x, w, h, d } = o,
      cw = 9.4,
      ch = 16,
      C = Math.floor(w / cw),
      Rw = Math.floor(h / ch);
    pr += ((down ? 1 : 0) - pr) * (down ? 0.16 : 0.1);
    if (pr > 0.95 && !done) {
      ink = 1;
      done = true;
    }
    if (!down) done = false;
    ink = Math.max(0, ink - (down ? 0 : 0.007));
    const zb = new Float32Array(C * Rw).fill(-9),
      lu = new Float32Array(C * Rw),
      ty = new Uint8Array(C * Rw),
      yaw = scrollY / 900 + mx * 1.4 + (engine.still ? 0 : t / 5000),
      tilt = 0.42 + pr * 0.12,
      cy = Math.cos(yaw),
      sy = Math.sin(yaw),
      ct = Math.cos(tilt),
      st = Math.sin(tilt),
      sc = Math.min(w * 0.29, h * 0.2),
      lift = -0.42 + pr * 0.55;
    const put = (X: number, Y: number, Z: number, l: number, k: number) => {
      const y2 = Y * ct + Z * st,
        z2 = Z * ct - Y * st;
      const per = 4.6 / (4.6 - z2),
        i = Math.round((w / 2 + X * sc * per) / cw),
        j = Math.round((h * 0.5 + y2 * sc * per) / ch);
      if (i < 0 || j < 0 || i >= C || j >= Rw) return;
      const q = j * C + i;
      if (z2 > zb[q]) {
        zb[q] = z2;
        lu[q] = l;
        ty[q] = k;
      }
    };
    for (const [r, a] of ring) {
      const wv = Math.abs(r - 1.12),
        lit = ink > 0 && (wv < 0.09 || (r < 0.95 && Math.cos(a * 2 + r * 3) > 0.35));
      put(
        r * Math.cos(a + yaw),
        1.08,
        r * Math.sin(a + yaw),
        lit ? 0.45 + ink * 0.55 : r > 1.14 && r < 1.28 ? 0.42 : 0.12 * (1.95 - r),
        lit || (r > 1.14 && r < 1.28) ? 2 : 1,
      );
    }
    for (const p of pts) {
      const X = p[0] * cy - p[2] * sy,
        Z = p[0] * sy + p[2] * cy,
        nx = p[3] * cy - p[5] * sy,
        nz = p[3] * sy + p[5] * cy,
        l = cl(nx * -0.45 + p[4] * -0.55 + nz * 0.6) * 0.95 + 0.12 + (Math.sin(p[6] * 12) > 0.93 ? 0.12 : 0);
      put(X, p[1] + lift, Z, l, 0);
    }
    x.setTransform(d, 0, 0, d, 0, 0);
    x.clearRect(0, 0, w, h);
    x.font = '500 12px "Geist Mono",monospace';
    for (let j = 0; j < Rw; j++)
      for (let i = 0; i < C; i++) {
        const q = j * C + i;
        if (!lu[q]) continue;
        x.fillStyle = ty[q] == 2 ? "#f04e23" : "#fff";
        x.globalAlpha = cl(lu[q], 0.07);
        x.fillText(WORDS[(i + j * 29) % WORDS.length], i * cw, j * ch + 12);
      }
    x.globalAlpha = 1;
    x.font = '500 15px "Geist Mono",monospace';
    x.textAlign = "center";
    const s = ink > 0.05 && pr > 0.9 ? "APPROVED" : down ? "KEEP HOLDING" : "CLICK & HOLD";
    x.fillStyle = ink > 0.3 ? "#f04e23" : "#aaa";
    x.fillText(ink > 0.3 ? "APPROVED" : s, w / 2, h - 46);
    x.textAlign = "left";
  });
}
