import { $, $$, cl, type Engine } from "./core";

/** Small live map of the page in the top corner. The scan line shows scroll speed. */
export function initPageMap(engine: Engine, speed: () => number) {
  const mapped = $$("h1,h2,h3,#copy p,#cost p,#rc li,#fl p,#ide,#gr canvas,.tix,#tk,.q,#ft .g>div,.asc");
  engine.canvas($<HTMLCanvasElement>("#map"), (o, t) => {
    if (++o.n % 3) return;
    const { x, w, h, d } = o,
      s = w / innerWidth,
      sy = h / innerHeight;
    x.setTransform(d, 0, 0, d, 0, 0);
    x.clearRect(0, 0, w, h);
    x.fillStyle = "#5b5a5699";
    x.fillRect(0, 0, w, h);
    x.fillStyle = "#f1eee799";
    for (const e of mapped) {
      const r = e.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight || !r.width) continue;
      x.fillRect(r.left * s, r.top * sy, r.width * s, Math.max(1.5, r.height * sy - 1));
    }
    const g = cl(speed() / 50);
    if (g > 0.03) {
      const l = h * ((t / 500) % 1),
        gr = x.createLinearGradient(0, l - 22, 0, l);
      gr.addColorStop(0, "#f04e2300");
      gr.addColorStop(1, "#f04e23");
      x.globalAlpha = g;
      x.fillStyle = gr;
      x.fillRect(0, l - 22, w, 22);
      x.globalAlpha = 1;
    }
    x.strokeStyle = "#8888";
    x.strokeRect(0.5, 0.5, w - 1, h - 1);
  });
}
