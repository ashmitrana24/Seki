import { $$, ctx2d, hash, type Engine } from "./core";

/** Six drawn scenes shown as dots, which clear up under the pointer. */
function scene(i: number) {
  const c = document.createElement("canvas");
  c.width = 640;
  c.height = 360;
  const x = ctx2d(c),
    B = (a: number, b: number, w: number, h: number, f: string) => {
      x.fillStyle = f;
      x.fillRect(a, b, w, h);
    },
    T = (s: string, a: number, b: number, z: number, f = "#fff", mono = false) => {
      x.fillStyle = f;
      x.font = `600 ${z}px ${mono ? '"Geist Mono",monospace' : "Geist,sans-serif"}`;
      x.fillText(s, a, b);
    };
  B(0, 0, 640, 360, "#3a3a3a");
  if (i == 0) {
    for (let r = 0; r < 7; r++)
      for (let k = 0; k < 4; k++) {
        x.save();
        x.translate(60 + k * 135, 30 + r * 30 + (r > 3 ? (r - 3) ** 2 * 9 : 0));
        x.rotate(r > 3 ? (hash(r, k) - 0.5) * 0.6 : 0);
        B(0, 0, 125, 24, r == 5 && k != 1 ? "#ff7d57" : hash(r, k + 4) > 0.5 ? "#dedede" : "#8a8a8a");
        x.restore();
      }
    T("DROP TABLE", 40, 335, 92);
  }
  if (i == 1) {
    for (let k = 0; k < 14; k++) {
      const h = 40 + k * k * 1.35;
      B(24 + k * 43, 360 - h, 34, h, k > 11 ? "#ff7d57" : k > 9 ? "#fff" : "#999");
    }
    T("$18,400", 34, 122, 116);
  }
  if (i == 2) {
    for (let r = 0; r < 6; r++)
      for (let k = 0; k < 9; k++) {
        const X = 18 + k * 68,
          Y = 14 + r * 58;
        B(X, Y, 58, 40, hash(r, k + 3) > 0.86 ? "#ff7d57" : hash(r, k) > 0.3 ? "#e8e8e8" : "#8b8b8b");
        x.strokeStyle = "#232323";
        x.lineWidth = 3;
        x.beginPath();
        x.moveTo(X, Y);
        x.lineTo(X + 29, Y + 22);
        x.lineTo(X + 58, Y);
        x.stroke();
      }
    B(150, 112, 340, 140, "#191919");
    T("4,120", 178, 215, 112);
  }
  if (i == 3) {
    B(40, 30, 560, 300, "#111");
    B(40, 30, 560, 34, "#ff7d57");
    T("$ rm -rf ../", 70, 190, 66, "#fff", true);
    for (let k = 0; k < 5; k++) B(70, 225 + k * 18, 420 * hash(k, 2) + 60, 9, "#777");
  }
  if (i == 4) {
    x.lineWidth = 16;
    x.strokeStyle = "#8a8a8a";
    x.beginPath();
    x.moveTo(0, 110);
    x.lineTo(640, 110);
    x.stroke();
    for (let k = 0; k < 6; k++) {
      x.fillStyle = "#8a8a8a";
      x.beginPath();
      x.arc(60 + k * 105, 110, 26, 0, 7);
      x.fill();
    }
    x.strokeStyle = "#fff";
    x.lineWidth = 26;
    x.beginPath();
    x.moveTo(20, 330);
    x.bezierCurveTo(260, 330, 240, 110, 560, 110);
    x.stroke();
    x.fillStyle = "#ff7d57";
    x.beginPath();
    x.moveTo(540, 50);
    x.lineTo(630, 110);
    x.lineTo(540, 170);
    x.fill();
    T("--force", 300, 310, 78, "#fff", true);
  }
  if (i == 5) {
    for (let k = 9; k > 0; k--) {
      x.fillStyle = k == 1 ? "#ff7d57" : k % 2 ? "#4a4a4a" : "#cfcfcf";
      x.beginPath();
      x.arc(440, 180, k * 42, 0, 7);
      x.fill();
    }
    B(60, 50, 200, 260, "#fff");
    for (let k = 0; k < 8; k++) B(82, 120 + k * 21, k % 3 ? 150 : 110, 9, "#777");
    T("PRIVATE", 80, 94, 34, "#232323");
  }
  return c;
}

export function initHalftones(engine: Engine) {
  $$<HTMLCanvasElement>("#gr canvas").forEach((c) => {
    let src: HTMLCanvasElement | undefined,
      px: Uint8ClampedArray = new Uint8ClampedArray(),
      t = 0,
      to = 0,
      mx = 0.5,
      my = 0.5;
    const li = c.parentElement as HTMLElement;
    const reveal = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      if (!to) {
        mx = (e.clientX - r.left) / r.width;
        my = (e.clientY - r.top) / r.height;
      }
      to = 1;
    };
    engine.on(li, "pointerenter", reveal);
    engine.on(li, "pointermove", reveal);
    engine.on(li, "pointerleave", () => (to = 0));
    let seen = 0;
    engine.canvas(c, (o) => {
      if (!src) {
        src = scene(Number(c.dataset.i));
        px = ctx2d(src).getImageData(0, 0, 640, 360).data;
        o.dirty = true;
      }
      const mv = Math.abs(to - t) > 0.002;
      if (!mv && !o.dirty && seen >= 1) return;
      const r = c.getBoundingClientRect();
      if (r.top < innerHeight * 0.9) seen = Math.min(1, seen + (engine.still ? 1 : 0.022));
      t += (to - t) * 0.09;
      o.dirty = false;
      const { x, w, h, d } = o,
        s = w / 112;
      x.setTransform(d, 0, 0, d, 0, 0);
      x.fillStyle = "#191919";
      x.fillRect(0, 0, w, h);
      const rad = t * w * 1.25;
      const au = new Path2D();
      x.fillStyle = "#e6e6e6";
      x.beginPath();
      for (let j = 0; j * s * 1.15 < h; j++)
        for (let i = 0; i < 112; i++) {
          const X = (i + 0.5) * s,
            Y = (j + 0.5) * s * 1.15;
          if (rad && Math.hypot(X - mx * w, Y - my * h) < rad) continue;
          if (hash(i >> 2, j) > seen) continue;
          const q = ((Math.min(359, (Y / h) * 360) | 0) * 640 + (((X / w) * 640) | 0)) * 4,
            l = px[q] / 255,
            k = l * s * 0.98;
          (px[q] - px[q + 2] > 60 ? au : x).rect(X - k * 0.5, Y - k * 0.42, k, k * 0.84);
        }
      x.fill();
      x.fillStyle = "#ff7d57";
      x.fill(au);
      if (rad > 1) {
        x.save();
        x.beginPath();
        x.arc(mx * w, my * h, rad, 0, 7);
        x.clip();
        x.drawImage(src, 0, 0, w, h);
        x.restore();
        x.fillStyle = "#f04e23";
        x.globalAlpha = t;
        x.fillRect(14, 14, 66, 28);
        x.fillStyle = "#232323";
        x.font = '600 15px "Geist Mono",monospace';
        x.fillText("HELD", 28, 33);
        x.globalAlpha = 1;
      }
    });
  });
}
