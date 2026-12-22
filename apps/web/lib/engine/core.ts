export { hash } from "../hash";

/** First match. Only used for elements the page always renders, so it is typed non-null. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- caller picks the element type, as with querySelector
export const $ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document): T =>
  r.querySelector<T>(s) as T;
export const $$ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => [
  ...r.querySelectorAll<T>(s),
];

export const cl = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const sm = (t: number) => t * t * (3 - 2 * t);

export const reducedMotion = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
export const isPhone = () => innerWidth <= 700;

/** A canvas's 2D context. Every supported browser has one, so it is typed non-null. */
export const ctx2d = (c: HTMLCanvasElement) => c.getContext("2d") as CanvasRenderingContext2D;

export function makeCanvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, ctx2d(c)] as const;
}

export interface Layer {
  c: HTMLCanvasElement;
  x: CanvasRenderingContext2D;
  /** size in CSS pixels, and the pixel ratio */
  w: number;
  h: number;
  d: number;
  on: boolean;
  dirty: boolean;
  n: number;
  draw: (o: Layer, t: number) => void;
}

/**
 * Owns every listener, observer and frame callback, so the whole engine can be
 * stopped in one call. React Strict Mode mounts twice in development, so this matters.
 */
export class Engine {
  readonly still = reducedMotion();
  readonly layers: Layer[] = [];
  private frames: ((t: number) => void)[] = [];
  private cleanups: (() => void)[] = [];
  private abort = new AbortController();
  private raf = 0;

  on<K extends keyof GlobalEventHandlersEventMap>(
    target: EventTarget,
    type: K,
    fn: (e: GlobalEventHandlersEventMap[K]) => void,
    options: AddEventListenerOptions = {},
  ) {
    target.addEventListener(type, fn as EventListener, { ...options, signal: this.abort.signal });
  }

  cleanup(fn: () => void) {
    this.cleanups.push(fn);
  }

  watch<T extends { disconnect(): void }>(observer: T) {
    this.cleanup(() => { observer.disconnect(); });
    return observer;
  }

  frame(fn: (t: number) => void) {
    this.frames.push(fn);
  }

  /** A canvas that keeps its size in sync and only draws while it is on screen. */
  canvas(c: HTMLCanvasElement, draw: Layer["draw"]) {
    const o: Layer = { c, x: ctx2d(c), w: 0, h: 0, d: 1, on: false, dirty: false, n: 0, draw };
    this.watch(
      new ResizeObserver(() => {
        const d = Math.min(devicePixelRatio || 1, 1.75);
        o.d = d;
        o.w = c.clientWidth;
        o.h = c.clientHeight;
        c.width = o.w * d;
        c.height = o.h * d;
        o.dirty = true;
      }),
    ).observe(c);
    this.watch(
      new IntersectionObserver((e) => (o.on = e[e.length - 1].isIntersecting), { rootMargin: "60px" }),
    ).observe(c);
    this.layers.push(o);
    return o;
  }

  start() {
    const tick = (t: number) => {
      for (const f of this.frames) f(t);
      for (const o of this.layers) if (o.on && o.w) o.draw(o, t);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.abort.abort();
    this.cleanups.forEach((f) => { f(); });
  }
}
