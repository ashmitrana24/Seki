import { $$, ctx2d, hash, type Engine } from "./core";
import { WORDS } from "./words";

/** Faint text behind the dark sections, brighter near the pointer. */
function tile(col: string) {
  const c = document.createElement("canvas");
  c.width = 1080;
  c.height = 680;
  const x = ctx2d(c);
  x.font = '11px "Geist Mono",monospace';
  x.fillStyle = col;
  for (let r = 0; r < 40; r++)
    for (let i = 0; i < 120; i++)
      if (hash(i >> 2, r) > 0.12) x.fillText(WORDS[(i + r * 31) % WORDS.length], i * 9, r * 17 + 12);
  return `url(${c.toDataURL()})`;
}
export function initSpotlight(engine: Engine) {
  $$(".darkb").forEach((d) => {
    engine.on(d, "pointermove", (e) => {
      const r = d.getBoundingClientRect();
      d.style.setProperty("--mx", `${e.clientX - r.left}px`);
      d.style.setProperty("--my", `${e.clientY - r.top}px`);
    });
  });
}

export const paintWallpaper = () => {
  const a = tile("#2b2b2b"),
    b = tile("#94452f");
  $$(".darkb").forEach((d) => {
    const w = $$(".wall", d);
    w[0].style.backgroundImage = a;
    w[1].style.backgroundImage = b;
  });
};
