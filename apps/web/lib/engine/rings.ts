import { $, cl, ctx2d, hash, isPhone, mix, sm, type Engine, type Layer } from "./core";
import { scrambleTo } from "./scramble";

/** Rotating rings of type, the opening circle, and click and hold. */
const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789$,.·/-*",
  CELL = 44;
let atlas: HTMLCanvasElement[] = [];
export function buildAtlas() {
  atlas = ["#ffffff", "#f04e23"].map((col) => {
    const c = document.createElement("canvas");
    c.width = CHARS.length * CELL;
    c.height = CELL;
    const x = ctx2d(c);
    x.font = '500 36px "Geist Mono",monospace';
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillStyle = col;
    Array.from(CHARS).forEach((h, i) => { x.fillText(h, i * CELL + CELL / 2, CELL / 2 + 2); });
    return c;
  });
}
const SAFE = ["READ TICKETS", "LIST FILES", "SEARCH DOCS", "OPEN ISSUE", "READ CALENDAR", "RUN TESTS", "FETCH ORDER"],
  RISK = ["DROP TABLE", "REFUND $18,400", "EMAIL EVERYONE", "FORCE PUSH", "DELETE BACKUPS", "SHARE PUBLIC"];
interface Ring {
  r: number;
  s: number;
  st: number;
  a: number;
  v: number;
  /** slot, letter, risky, always lit */
  ch: [number, number, boolean, boolean][];
}

interface RingView {
  x: number;
  y: number;
  z: number;
  /** how far the circle in the middle is open, 0 to 1 */
  open: number;
  hide?: boolean;
  max?: number;
  edge?: boolean;
}

class Rings {
  private hold = 0;
  private burst = 0;
  private fade = 0;
  private glow = 0;
  private down = false;
  private rings: Ring[] = [];
  private t0 = 0;
  readonly layer: Layer;
  px?: number;
  py?: number;

  constructor(
    private engine: Engine,
    c: HTMLCanvasElement,
    readonly view: (o: Layer) => RingView,
    private onState: (s: string) => void = () => {},
  ) {
    for (let k = 0; k < 34; k++) {
      const r = 30 * Math.pow(1.105, k) + k * 13,
        s = 9 + Math.min(17, r * 0.021),
        st = (s * 0.66) / r,
        n = Math.floor(6.283 / st),
        ch: Ring["ch"] = [];
      let j = 0,
        q = 0;
      while (j < n - 3) {
        const bad = hash(k, q) > 0.8,
          w = bad ? RISK[(hash(k, q + 50) * RISK.length) | 0] : SAFE[(hash(k, q + 90) * SAFE.length) | 0];
        if (hash(k, q + 20) > 0.24)
          for (let z = 0; z < w.length && j + z < n - 1; z++)
            if (w[z] != " ") ch.push([j + z, CHARS.indexOf(w[z]), bad, bad && hash(k, q + 7) > 0.62]);
        j += w.length + 2;
        q++;
      }
      this.rings.push({
        r,
        s,
        st,
        ch,
        a: hash(k, 3) * 6.28,
        v: (k % 2 ? -1 : 1) * (0.05 + 0.09 * hash(k, 5)) * (k < 4 ? 1.6 : 1),
      });
    }
    this.layer = engine.canvas(c, (o, t) => { this.draw(o, t); });
  }
  private draw(o: Layer, t: number) {
    const dt = Math.min(0.05, (t - this.t0) / 1000);
    this.t0 = t;
    const g = this.view(o);
    if (g.hide) return;
    const { x, w, h, d } = o;
    if (this.down) {
      this.hold = Math.min(1, this.hold + dt / 1.3);
      if (this.hold >= 1) {
        this.down = false;
        this.burst = 1;
        this.onState("Approved");
      }
    } else this.hold = Math.max(0, this.hold - dt * 3);
    this.glow = mix(this.glow, this.down || this.burst > 0.6 ? 1 : 0, 0.14);
    this.burst = Math.max(0, this.burst - dt / 1.7);
    this.fade = Math.max(0, this.fade - dt / 1.6);
    const sp = this.engine.still ? 0 : mix(1, 0.08, this.hold) + this.burst * this.burst * 16,
      z = g.z * (1 - this.hold * 0.07 + Math.sin(this.burst * 3.14) * 0.1);
    x.setTransform(d, 0, 0, d, 0, 0);
    x.globalAlpha = 1;
    x.fillStyle = "#232323";
    x.fillRect(0, 0, w, h);
    const M = Math.hypot(Math.max(g.x, w - g.x), Math.max(g.y, h - g.y));
    x.strokeStyle = "#ffffff40";
    x.lineWidth = 1.2;
    x.setLineDash([1.2, 8]);
    for (const R of this.rings) {
      const r = (R.r + R.s * 0.95) * z;
      if (r > M + 20) break;
      x.beginPath();
      x.arc(g.x, g.y, r, 0, 7);
      x.stroke();
    }
    x.setLineDash([]);
    for (const R of this.rings) {
      R.a += R.v * dt * sp;
      const r = R.r * z;
      if (r > M + 30) break;
      const S = R.s * z * 1.25,
        q = (S / 36) * CELL * 0.8;
      for (const [i, k, bad, au] of R.ch) {
        const a = R.a + i * R.st,
          ca = Math.cos(a),
          sa = Math.sin(a),
          X = g.x + ca * r,
          Y = g.y + sa * r;
        if (X < -20 || Y < -20 || X > w + 20 || Y > h + 20) continue;
        x.setTransform(-sa * d, ca * d, -ca * d, -sa * d, X * d, Y * d);
        const lit = bad ? (au ? 1 : this.glow) : 0;
        x.globalAlpha = bad ? (1 - this.fade) * 1 : 1 - this.glow * 0.72;
        if (lit < 0.98) x.drawImage(atlas[0], k * CELL, 0, CELL, CELL, -q / 2, -q / 2, q, q);
        if (lit > 0.02) {
          x.globalAlpha = lit * (1 - this.fade);
          x.drawImage(atlas[1], k * CELL, 0, CELL, CELL, -q / 2, -q / 2, q, q);
        }
      }
    }
    x.setTransform(d, 0, 0, d, 0, 0);
    x.globalAlpha = 1;
    if (this.hold > 0.01 && this.px != null && this.py != null) {
      x.lineWidth = 3;
      x.strokeStyle = "#fff3";
      x.beginPath();
      x.arc(this.px, this.py, 46, 0, 7);
      x.stroke();
      x.strokeStyle = "#f04e23";
      x.beginPath();
      x.arc(this.px, this.py, 46, -1.57, -1.57 + 6.283 * this.hold);
      x.stroke();
    }
    if (g.edge) {
      const q = x.createLinearGradient(0, 0, 0, h),
        e = Math.min(0.24, 190 / h);
      q.addColorStop(0, "#191919");
      q.addColorStop(e, "#19191900");
      q.addColorStop(1 - e, "#23232300");
      q.addColorStop(1 - e * 0.4, "#232323");
      x.fillStyle = q;
      x.fillRect(0, 0, w, h);
    }
    if (g.open > 0) {
      x.globalCompositeOperation = "destination-out";
      x.fillStyle = "#000";
      x.beginPath();
      x.arc(g.x, g.y, g.open * (g.max || M), 0, 7);
      x.fill();
      x.globalCompositeOperation = "source-over";
      x.strokeStyle = "#ff7d57";
      x.lineWidth = 2.5;
      x.globalAlpha = 0.9;
      x.beginPath();
      x.arc(g.x, g.y, g.open * (g.max || M), 0, 7);
      x.stroke();
      x.globalAlpha = 1;
    }
  }
  press(x: number, y: number) {
    this.px = x;
    this.py = y;
    this.down = true;
    this.fade = 0;
    this.onState("Keep holding");
  }
  release() {
    if (!this.down) return;
    this.down = false;
    this.fade = 1;
    this.onState("Denied");
  }
}

export function initRings(engine: Engine, progress: { hero: number; end: number }) {
  const label = $("#hintb");
  let reset: ReturnType<typeof setTimeout>;
  engine.cleanup(() => { clearTimeout(reset); });
  const setLabel = (s: string) => {
    label.textContent = s;
    scrambleTo(label, s);
    clearTimeout(reset);
    if (s != "Keep holding") reset = setTimeout(() => { scrambleTo(label, "Click & hold"); }, 1900);
  };

  const c = $<HTMLCanvasElement>("#rings");
  const hero = new Rings(
    engine,
    c,
    (o) => {
      const P = progress.hero;
      const a = sm(cl(P / 0.38)),
        b = cl((P - 0.36) / 0.6);
      return {
        x: o.w * (isPhone() ? 0.5 : mix(0.754, 0.5, a)),
        y: o.h * (isPhone() ? mix(0.82, 0.5, a) : 0.5),
        z: mix(1, 1.25, a) * (1 + b * b * 1.6),
        open: b <= 0 ? 0 : b * b * (3 - 2 * b) * 1.04,
        hide: P >= 1,
      };
    },
    setLabel,
  );

  new Rings(engine, $<HTMLCanvasElement>("#rings2"), (o) => ({
    x: o.w / 2,
    y: o.h / 2,
    z: 1.1 + progress.end * 0.35,
    open: sm(cl(progress.end * 1.15)),
    max: Math.min(o.h * 0.36, o.w * 0.46),
    edge: true,
  }));

  engine.on(c, "pointerdown", (e) => {
    if (e.button) return;
    const r = c.getBoundingClientRect();
    hero.press(e.clientX - r.left, e.clientY - r.top);
  });
  engine.on(c, "pointermove", (e) => {
    const r = c.getBoundingClientRect();
    hero.px = e.clientX - r.left;
    hero.py = e.clientY - r.top;
  });
  engine.on(window, "pointerup", () => { hero.release(); });
  engine.on(window, "pointercancel", () => { hero.release(); });
  engine.on(c, "contextmenu", (e) => { e.preventDefault(); });
  engine.on(c, "keydown", (e) => {
    if (e.key == " " || e.key == "Enter") {
      e.preventDefault();
      if (!e.repeat) {
        const g = hero.view(hero.layer);
        hero.press(g.x, g.y);
      }
    }
  });
  engine.on(c, "keyup", () => { hero.release(); });
  engine.on(c, "blur", () => { hero.release(); });
}
