"use client";

import { useEffect } from "react";
import { startSite } from "@/lib/engine";

/** Starts the canvas and scroll animations once the page is in the browser. */
export function SiteEngine() {
  useEffect(() => startSite(), []);
  return null;
}
