"use client";

import { useEffect, useRef, useState } from "react";
import { scramble } from "@/lib/engine/scramble";
import { emit, listen } from "@/lib/events";
import { SignupForm } from "./SignupForm";

/** The "Learn more" button and its side panel, and the email popup. */
export function Overlays() {
  const [popup, setPopup] = useState(false);
  const [sheet, setSheet] = useState(false);
  const fab = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const offPopup = listen("popup", ({ open, focus }) => {
      setPopup(open);
      if (!open) {
        try {
          if (document.querySelector("#pop.open")) sessionStorage.setItem("sekiPop", "1");
        } catch {
          // Storage blocked (private mode): the popup may show again this session.
        }
      }
      clearTimeout(timer);
      if (focus) timer = setTimeout(() => document.getElementById("e2")?.focus({ preventScroll: true }), 300);
    });
    const offSheet = listen("sheet", ({ open }) => { setSheet(open); });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector("#sheet.open")) emit("sheet", { open: false });
      if (document.querySelector("#pop.open")) emit("popup", { open: false });
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      offPopup();
      offSheet();
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    if (sheet) {
      close.current?.focus({ preventScroll: true });
      panel.current?.querySelectorAll<HTMLElement>("[data-scr]").forEach(scramble);
    } else if (wasOpen.current) fab.current?.focus({ preventScroll: true });
    wasOpen.current = sheet;
  }, [sheet]);

  const closeSheet = () => { emit("sheet", { open: false }); };

  return (
    <>
      <button
        id="fab"
        ref={fab}
        aria-haspopup="dialog"
        onClick={() => {
          if (popup) emit("popup", { open: false });
          emit("sheet", { open: true });
        }}
      >
        <span>LEARN MORE</span>
        <b>+</b>
      </button>

      <aside id="pop" className={popup ? "open" : ""} aria-label="Early access">
        <button className="x" aria-label="Close" onClick={() => { emit("popup", { open: false }); }}>
          X
        </button>
        <h2>Not ready today? Stay close.</h2>
        <p>Leave an email and hear when early access opens. Nothing else.</p>
        <SignupForm id="e2" button="Subscribe" />
      </aside>

      <div id="veil" className={sheet ? "open" : ""} onClick={closeSheet} />
      <div
        id="sheet"
        ref={panel}
        className={sheet ? "open" : ""}
        role="dialog"
        aria-modal="true"
        aria-label="About Seki"
        data-lenis-prevent=""
        onKeyDown={(e) => {
          if (e.key !== "Tab") return;
          e.preventDefault(); // the close button is the only control in here
          close.current?.focus();
        }}
      >
        <button className="x" ref={close} aria-label="Close" onClick={closeSheet}>
          X
        </button>
        <p className="m" style={{ margin: 0 }}>
          Readme / Seki
        </p>
        <p className="m" style={{ margin: "6px 0 0", color: "var(--dark)" }}>
          A note from the maker
        </p>
        <section>
          <h3 className="m" data-scr="">
            001 / Why this exists
          </h3>
          <p>
            {
              "An agent with a token can do anything that token allows. The token doesn't know whether the refund is sensible, whether the table matters, or whether anyone wanted that email sent."
            }
          </p>
          <p>
            So people pick between two bad options: give agents almost no access, or give them everything and hope. Seki
            is the middle: full access, with a person in the loop at the moments that count.
          </p>
        </section>
        <section>
          <h3 className="m" data-scr="">
            002 / Why the name
          </h3>
          <p>
            Seki, <span lang="ja">関</span>, is Japanese for a checkpoint. Travellers with nothing to hide were waved
            on. Anyone suspicious was stopped and asked. That is the whole product.
          </p>
          <p>The logo is a checkpoint barrier. The dot resting on it is a call, waiting for you.</p>
        </section>
        <section>
          <h3 className="m" data-scr="">
            003 / Who is building it
          </h3>
          <p>
            {
              "I'm Ashmit. I build backend systems and developer tools, and I wanted agents I could trust with the real thing."
            }
          </p>
        </section>
      </div>
    </>
  );
}
