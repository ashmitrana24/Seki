import Lenis from "lenis";
import { emit, listen } from "../events";
import { $, $$, cl, isPhone, mix, sm, type Engine } from "./core";
import { setRoll } from "./roll";

/** Everything tied to scroll position: hero, receipt, console, menu highlight and popup. */
export function initScroll(engine: Engine, progress: { hero: number; end: number }) {
  const lenis = engine.still ? null : new Lenis({ lerp: 0.11 });
  engine.cleanup(() => lenis?.destroy());

  const to = (e: HTMLElement) => {
    const y =
      e.id == "start"
        ? 0
        : e.getBoundingClientRect().top +
          scrollY +
          (e.id == "console" && innerWidth > 800
            ? innerHeight * 0.95
            : e.classList.contains("darkb") || e.id == "pricing"
              ? 70
              : 0);
    if (lenis) lenis.scrollTo(y, { duration: 1.5 });
    else scrollTo(0, y);
  };

  engine.on(document, "click", (e) => {
    const t = e.target;
    const link = t instanceof Element ? t.closest<HTMLAnchorElement>('a[href^="#"]') : null;
    const target = link && document.getElementById((link.getAttribute("href") ?? "").slice(1));
    if (!target) return;
    e.preventDefault();
    to(target);
  });
  engine.cleanup(
    listen("scrollTo", ({ id }) => {
      const el = document.getElementById(id);
      if (el) to(el);
    }),
  );
  engine.cleanup(listen("sheet", ({ open }) => (open ? lenis?.stop() : lenis?.start())));

  // The email popup opens once per session, by itself, at "The calls worth stopping".
  let shown = false,
    popY: number | null = null;
  try {
    shown = sessionStorage.getItem("sekiPop") == "1";
  } catch {
    // Storage blocked (private mode): the popup may show again this session.
  }
  engine.cleanup(
    listen("popup", ({ open, auto }) => {
      if (open) shown = true;
      if (!auto) popY = null;
    }),
  );

  const bigNumber = $("#big .roll");
  const secs = ["features", "console", "catches", "pricing", "faq"].map((i) => $("#" + i)),
    rows = $$("#rc li");
  let act: HTMLElement | null = null,
    vel = 0,
    py = 0,
    cnt = -1;

  engine.frame((t) => {
    lenis?.raf(t);

    const y = scrollY,
      H = innerHeight,
      q = $("#start");
    vel = mix(vel, Math.abs(y - py), 0.2);
    py = y;
    const P = (progress.hero = cl(y / (q.offsetHeight - H)));
    const a = sm(cl(P / 0.38));
    $("#copy").style.transform = isPhone() ? `translateY(${-a * 102}%)` : `translateX(${-a * 102}%)`;
    $("#hint").style.opacity = String(1 - cl(P * 6));
    $("#stage").style.visibility = P >= 1 ? "hidden" : "visible";
    const e = $("#end").getBoundingClientRect();
    const F = (progress.end = cl((-e.top + H * 0.25) / (e.height - H)));
    $("#cta h2").style.opacity = $("#cta .split").style.opacity = String(cl((F * 1.15 - 0.6) / 0.2));
    $("#cta .split").style.visibility = F > 0.55 ? "visible" : "hidden";
    let sum = 0,
      lastr: HTMLElement | null = null;
    for (const r of rows) {
      const on = r.getBoundingClientRect().top < H * 0.76;
      r.classList.toggle("off", !on);
      if (on) {
        lastr = r;
        sum += Number(r.dataset.c) || 0;
      }
    }
    const nr = lastr && lastr != rows[rows.length - 1] && !lastr.matches(".h,.top") ? lastr : null;
    for (const r of rows) r.classList.toggle("now", r === nr);
    $("#head").style.transform = `translateY(${lastr ? lastr.offsetTop + lastr.offsetHeight : 0}px)`;
    if (sum != cnt) setRoll(bigNumber, (cnt = sum), 2);
    const c = $("#console").getBoundingClientRect(),
      wide = innerWidth > 800,
      k = wide
        ? Math.max(1 - sm(cl((-c.top + H * 0.15) / (H * 0.75))), 1 - sm(cl((c.bottom - H * 1.02) / (H * 0.5))))
        : 1;
    $("#ide").style.setProperty("--q", String(k));
    const full = wide && k < 0.25;
    $("#top").classList.toggle("away", full);
    $("#fab").classList.toggle("hush", full);
    $("#map").classList.toggle("hush", full);
    let n: HTMLElement | null = null;
    for (const s of secs) if (s.getBoundingClientRect().top < H * 0.4) n = s;
    if ($("#end").getBoundingClientRect().top < H * 0.4) n = null;
    if (n !== act) {
      act = n;
      let hit: HTMLElement | undefined;
      $$("#nav a").forEach((l) => {
        const o = !!n && l.getAttribute("href") == "#" + n.id;
        l.classList.toggle("on", o);
        if (o) hit = l;
      });
      const p = $("#pill");
      p.style.opacity = hit ? "1" : "0";
      if (hit) {
        p.style.width = `${hit.offsetWidth}px`;
        p.style.transform = `translateX(${hit.offsetLeft}px)`;
      }
    }
    if (!shown && act && act.id == "catches" && !$("#sheet").classList.contains("open")) {
      emit("popup", { open: true, auto: true });
      popY = y;
    }
    if (popY != null && Math.abs(y - popY) > H * 1.1 && !$("#pop").contains(document.activeElement)) {
      popY = null;
      emit("popup", { open: false });
    }
  });

  return { speed: () => vel };
}
