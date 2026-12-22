import { Engine } from "./core";
import { initCards } from "./cards";
import { initCursor } from "./cursor";
import { initHalftones } from "./halftone";
import { initPageMap } from "./pageMap";
import { initPaper } from "./paper";
import { buildAtlas, initRings } from "./rings";
import { initReveals } from "./scramble";
import { initScroll } from "./scroll";
import { initSeams } from "./seams";
import { initSignature } from "./signature";
import { initStamp } from "./stamp";
import { initSpotlight, paintWallpaper } from "./wallpaper";

/** Starts every animation on the page. Returns a function that stops them all. */
export function startSite() {
  const engine = new Engine();
  const progress = { hero: 0, end: 0 };

  initReveals(engine);
  initSpotlight(engine);
  const scroll = initScroll(engine, progress);
  initSeams(engine);
  buildAtlas();
  initRings(engine, progress);
  initCursor(engine);
  initStamp(engine);
  initHalftones(engine);
  initCards(engine);
  initPaper(engine);
  initSignature(engine);
  initPageMap(engine, scroll.speed);

  // Canvases draw letters, so draw again once the fonts are in.
  let alive = true;
  engine.cleanup(() => (alive = false));
  paintWallpaper();
  Promise.all([document.fonts.load('500 20px "Geist Mono"'), document.fonts.load("600 20px Geist")])
    .then(() => {
      if (!alive) return;
      buildAtlas();
      paintWallpaper();
      engine.layers.forEach((o) => (o.dirty = true));
    })
    .catch(() => {});

  engine.start();
  return () => { engine.destroy(); };
}
