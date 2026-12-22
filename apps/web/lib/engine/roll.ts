/** Moves the digits of a server-rendered <Roll>. */
export function setRoll(el: HTMLElement, n: number, pad = 1) {
  const s = String(n).padStart(pad, "0");
  Array.from(s).forEach((c, i) => ((el.children[i] as HTMLElement).style.transform = `translateY(${-Number(c)}em)`));
  el.setAttribute("aria-label", s);
}
