/**
 * Small typed messages between React components and the animation engine,
 * so neither has to import the other's state.
 */
export interface SiteEvents {
  /** Email popup. `auto` marks the one that opens by itself while scrolling. */
  popup: { open: boolean; auto?: boolean; focus?: boolean };
  /** "Learn more" side panel */
  sheet: { open: boolean };
  /** Smooth scroll to a section by id */
  scrollTo: { id: string };
  /** Play the demo in the sample console */
  demo: Record<string, never>;
}

export function emit<K extends keyof SiteEvents>(name: K, detail: SiteEvents[K]) {
  window.dispatchEvent(new CustomEvent(`seki:${name}`, { detail }));
}

export function listen<K extends keyof SiteEvents>(name: K, fn: (detail: SiteEvents[K]) => void) {
  const handler = (e: Event) => { fn((e as CustomEvent<SiteEvents[K]>).detail); };
  window.addEventListener(`seki:${name}`, handler);
  return () => { window.removeEventListener(`seki:${name}`, handler); };
}
