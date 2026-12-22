"use client";

import type { CSSProperties } from "react";
import { emit } from "@/lib/events";

/** Opens the email popup. */
export function GetAccessButton({ style }: { style?: CSSProperties }) {
  return (
    <button className="split lite" style={style} onClick={() => { emit("popup", { open: true, focus: true }); }}>
      <span>Get</span>
      <b />
      <span>Access</span>
    </button>
  );
}

/** Scrolls to the console and plays the demo there. */
export function WatchButton() {
  return (
    <button
      className="btn"
      onClick={() => {
        emit("scrollTo", { id: "console" });
        emit("demo", {});
      }}
    >
      Watch a hold
    </button>
  );
}
