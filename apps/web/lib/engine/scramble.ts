import { $$, reducedMotion, type Engine } from "./core";

/** Which run owns each element, so a newer text cancels an older one. */
const busy = new WeakMap<HTMLElement, number>();
let run = 0;
const G = "#%/\\_-+=<>*01";
/** Letters flicker through symbols, then settle into the text. */
export function scramble(e: HTMLElement) {
  if (reducedMotion() || busy.has(e)) return;
  const t = e.dataset.t || (e.dataset.t = e.textContent);
  const id = ++run;
  busy.set(e, id);
  let k = 0;
  const f = () => {
    if (busy.get(e) !== id) return;
    k += Math.max(0.6, t.length / 26);
    e.textContent = Array.from(t)
      .map((c, i) => (i < k || c == " " ? c : i < k + 8 ? G[(Math.random() * G.length) | 0] : " "))
      .join("");
    if (k < t.length) setTimeout(f, 32);
    else {
      e.textContent = t;
      busy.delete(e);
    }
  };
  f();
}

/** Scramble into new text. */
export function scrambleTo(e: HTMLElement, t: string) {
  busy.delete(e);
  e.dataset.t = t;
  scramble(e);
  if (reducedMotion()) e.textContent = t;
}

/** Headlines rise and labels unscramble the first time they are seen. */
export function initReveals(engine: Engine) {
  const io: IntersectionObserver = engine.watch(
    new IntersectionObserver(
      (es) => { es.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            if (e.target.matches("[data-scr]")) scramble(e.target as HTMLElement);
            io.unobserve(e.target);
          }
        }); },
      { threshold: 0.3 },
    ),
  );
  $$("[data-rise],[data-scr]").forEach((e) => { io.observe(e); });
  $$("#nav a:not(.home)").forEach((a) => { engine.on(a, "pointerenter", () => { scramble(a); }); });
}
