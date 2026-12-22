import { $, $$, cl, hash, makeCanvas, mix, type Engine } from "./core";

/** Agent calls drift left to right and are decided as they cross the checkpoint line. */
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/** Grainy stepped gradient for the top of the Friday card. */
function art(i: number, w: number, h: number, n: number) {
  const [c, x] = makeCanvas(w, h);
  const im = x.createImageData(w, h);
  const R = ["#232323", "#5a2a1c", "#f04e23", "#ff7d57"].map(rgb);
  let sd = i * 977 + 5;
  const rnd = () => {
    sd = (sd * 1664525 + 1013904223) >>> 0;
    return sd / 4294967296;
  };
  for (let y = 0, q = 0; y < h; y++)
    for (let X = 0; X < w; X++, q += 4) {
      const k = ((X * n) / w) | 0,
        H = h * (0.5 + 0.42 * hash(k, i + 3)),
        g = rnd() + rnd() - 1,
        v = cl(1 - (h - y) / H + g * 0.13) * 2.999,
        a = v | 0,
        u = v - a;
      for (let m = 0; m < 3; m++) im.data[q + m] = mix(R[a][m], R[a + 1][m], u) + g * 9;
      im.data[q + 3] = 255;
    }
  x.putImageData(im, 0, 0);
  x.fillStyle = "#ffffffb0";
  for (let k = 1; k < n; k++) for (let y = h - 3; y > 14; y -= 9) x.fillRect(((k * w) / n) | 0, y, 2, 2);
  return c.toDataURL();
}

/** Pixel face for an agent. */
function face(i: number) {
  const [c, x] = makeCanvas(9, 9);
  x.fillStyle = "#f1eee7";
  x.fillRect(0, 0, 9, 9);
  x.fillStyle = "#232323";
  for (let a = 0; a < 4; a++)
    for (let b = 1; b < 8; b++)
      if (hash(a + i * 5, b + i) > 0.48) {
        x.fillRect(a + 1, b, 1, 1);
        x.fillRect(7 - a, b, 1, 1);
      }
  x.fillStyle = "#f04e23";
  x.fillRect(2, 3, 1, 1);
  x.fillRect(6, 3, 1, 1);
  return c.toDataURL();
}

export function initCards(engine: Engine) {
  const car = $("#car"),
    trk = $("#trk");
  const originals = $$(".tix:not([aria-hidden])", trk);
  for (const e of originals) {
    if (e.dataset.art) e.style.backgroundImage = `url(${art(Number(e.dataset.art), 450, 252, 9)})`;
    for (const img of $$<HTMLImageElement>("img[data-face]", e)) img.src = face(Number(img.dataset.face));
  }
  let clones: HTMLElement[] = [];
  engine.cleanup(() => { clones.forEach((e) => { e.remove(); }); });
  let W = trk.offsetWidth,
    x = 0,
    v = 0,
    paused = engine.still,
    over = false,
    drag: number | null = null,
    push = 0,
    last = 0,
    on = false;
  const fill = () => {
    clones.forEach((e) => { e.remove(); });
    clones = [];
    W = trk.offsetWidth;
    const n = Math.ceil(innerWidth / W) + 1;
    for (let i = 1; i <= n; i++) {
      for (const e of originals) {
        const copy = e.cloneNode(true) as HTMLElement;
        copy.setAttribute("aria-hidden", "true");
        trk.append(copy);
        clones.push(copy);
      }
    }
    cards = [...originals, ...clones];
    step = W / originals.length;
  };
  let cards: HTMLElement[] = [],
    step = 1,
    vw = innerWidth;
  fill();
  x = -W * 0.62;
  engine.on(window, "resize", () => {
    if (innerWidth != vw) {
      vw = innerWidth;
      const p = x / W;
      fill();
      x = p * W;
    }
  });
  engine
    .watch(new IntersectionObserver((e) => (on = e[e.length - 1].isIntersecting), { rootMargin: "80px" }))
    .observe(car);
  const ps = $("#ps"),
    lab = () => {
      ps.textContent = paused ? "[PLAY]" : "[PAUSE]";
      ps.setAttribute("aria-pressed", String(paused));
    };
  lab();
  engine.on(ps, "click", () => {
    paused = !paused;
    lab();
  });
  engine.on($("#pv"), "click", () => (push -= step));
  engine.on($("#nx"), "click", () => (push += step));
  engine.on(car, "pointerenter", (e) => {
    if (e.pointerType == "mouse") over = true;
  });
  engine.on(car, "pointerleave", () => (over = false));
  engine.on(car, "pointerdown", (e) => {
    if (e.button) return;
    drag = e.clientX;
    car.setPointerCapture(e.pointerId);
    car.classList.add("drag");
  });
  engine.on(car, "pointermove", (e) => {
    if (drag == null) return;
    x += e.clientX - drag;
    drag = e.clientX;
  });
  for (const n of ["pointerup", "pointercancel"] as const)
    engine.on(car, n, () => {
      drag = null;
      car.classList.remove("drag");
    });
  engine.frame((t) => {
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    if (!on) return;
    v = mix(v, paused || over || drag != null ? 0 : 52, 0.07);
    const p = push * (engine.still ? 1 : 0.12);
    push -= p;
    if (Math.abs(push) < 0.3) push = 0;
    x += v * dt + p;
    while (x > 0) x -= W;
    while (x < -W) x += W;
    trk.style.transform = `translate3d(${x.toFixed(2)}px,0,0)`;
    const mid = car.clientWidth / 2 - x;
    for (const c of cards) c.classList.toggle("done", c.offsetLeft + c.offsetWidth * 0.5 > mid);
  });
}
