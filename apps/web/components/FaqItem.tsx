"use client";

import { useState } from "react";

export function FaqItem(props: { number: number; question: string; answer: string; link?: { text: string; href: string }; startOpen: boolean }) {
  const [open, setOpen] = useState(props.startOpen);
  return (
    <div className={open ? "q o" : "q"}>
      <button aria-expanded={open} onClick={() => { setOpen(!open); }}>
        <span>
          <i>{`Q.00${props.number} / `}</i>
          {props.question}
        </span>
        <b />
      </button>
      <div>
        <p>
          {props.answer}
          {props.link && (
            <>
              {" "}
              <a href={props.link.href}>{props.link.text}</a>.
            </>
          )}
        </p>
      </div>
    </div>
  );
}
