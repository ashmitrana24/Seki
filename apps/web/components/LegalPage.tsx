import type { ReactNode } from "react";
import { LogoSprite } from "./Logo";

export const CONTACT = "ashmit.rana2019@gmail.com";

export function ContactLink() {
  return <a href={`mailto:${CONTACT}`}>{CONTACT}</a>;
}

/** The frame of the privacy and terms pages: no engine, no animation, only text. */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <>
      <LogoSprite />
      <div className="legal">
        <header>
          <a href="/" aria-label="Seki, home">
            <svg aria-hidden="true">
              <use href="#lockup" />
            </svg>
          </a>
        </header>
        <main>
          <h1>{title}</h1>
          <p className="m">Last updated {updated}</p>
          {children}
        </main>
        <footer className="m">
          <a href="/">Home</a>
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
        </footer>
      </div>
    </>
  );
}
