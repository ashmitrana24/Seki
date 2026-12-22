import { $$, hash, type Engine } from "./core";

/** Pixel edges between sections. */
export function initSeams(engine: Engine) {
  $$<HTMLCanvasElement>(".seam").forEach((c, k) => {
    let last = 0;
    engine.canvas(c, (o, t) => {
      if (!o.dirty && (engine.still || t - last < 90)) return;
      last = t;
      o.dirty = false;
      const { x, w, h, d } = o,
        z = 14,
        rows = 10,
        n = Math.ceil(w / z),
        sh = (c.getBoundingClientRect().top / innerHeight - 0.5) * 0.2;
      x.setTransform(d, 0, 0, d, 0, 0);
      x.clearRect(0, 0, w, h);
      for (let r = 0; r < rows; r++) {
        const up = r < 5,
          dist = up ? (5 - r) / 5 : (r - 4) / 5;
        x.fillStyle = (up ? c.dataset.b : c.dataset.a) as string;
        for (let i = 0; i < n; i++) {
          const v =
            hash(i >> 2, k + 7) * 0.5 +
            hash(i, r + k * 9) * 0.5 -
            dist * 0.8 +
            (up ? -sh : sh) +
            0.03 * Math.sin(t / 900 + i);
          if (v > 0.12) {
            const au = hash(i, r + k * 13) > 0.965;
            if (au) x.fillStyle = hash(i, r) > 0.5 ? "#f04e23" : "#ff7d57";
            x.fillRect(i * z, r * z, z + 0.5, z + 0.5);
            if (au) x.fillStyle = (up ? c.dataset.b : c.dataset.a) as string;
          }
        }
      }
    });
  });
}
