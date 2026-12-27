"use client";

import { useState } from "react";
import { REPO, TICKER } from "@/content/site";

export function Header() {
  const [open, setOpen] = useState(false);
  const close = () => { setOpen(false); };
  return (
    <header id="top">
      <div className="in1">
        <nav id="nav" aria-label="Main" className={open ? "open" : ""}>
          <i id="pill" />
          <a
            className="home"
            href="#start"
            aria-label="Seki, back to top"
            style={{ padding: "0 13px 0 8px" }}
            onClick={close}
          >
            <svg>
              <use href="#logo" />
            </svg>
          </a>
          <a href="#features" onClick={close}>
            Features
          </a>
          <a href="#console" onClick={close}>
            Console
          </a>
          <a href="#catches" onClick={close}>
            Catches
          </a>
          <a href="#pricing" className="dot" onClick={close}>
            Pricing
          </a>
          <a href="#faq" onClick={close}>
            FAQ
          </a>
          <a href={REPO}>GitHub</a>
          <button id="menu" aria-expanded={open} onClick={() => { setOpen(!open); }}>
            MENU
          </button>
        </nav>
        <div className="tick">
          <div id="tick">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} style={{ paddingRight: 30 }} aria-hidden={i > 0}>
                {TICKER}
              </span>
            ))}
          </div>
        </div>
      </div>
    </header>
  );
}
