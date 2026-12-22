import { $, type Engine } from "./core";

/** The HOLD tag that follows the mouse. */
export function initCursor(engine: Engine) {
  const u = $("#cur");
  for (const c of [$("#rings"), $("#stamp")]) {
    engine.on(c, "pointermove", (e) => {
      if (e.pointerType != "mouse") return;
      u.style.opacity = "1";
      u.style.transform = `translate(${e.clientX}px,${e.clientY}px) translate(-50%,-50%)`;
    });
    engine.on(c, "pointerleave", () => (u.style.opacity = "0"));
  }
  engine.on(
    window,
    "scroll",
    () => {
      u.style.opacity = "0";
    },
    { passive: true },
  );
}
