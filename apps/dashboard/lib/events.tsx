"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { AuditEvent } from "./api";

const KEEP = 200;

interface Feed {
  /** Newest first. */
  events: AuditEvent[];
  /** Bumps on every new event: pass it to useResource to refresh with the feed. */
  version: number;
  connected: boolean;
}

const FeedContext = createContext<Feed>({ events: [], version: 0, connected: false });

/**
 * One EventSource per console tab. While it stays open the browser reconnects by itself
 * and sends Last-Event-ID, so the server resumes right after the last event seen (ADR 0020).
 *
 * A hidden tab closes its stream. Over HTTP/1.1 a browser allows only six connections per
 * host, so a handful of idle tabs holding streams would stall every other request. Back in
 * view, the tab reopens the stream; the server's backfill overlaps what is already shown,
 * and events are de-duplicated by seq.
 */
export function FeedProvider({ children }: { children: ReactNode }) {
  const [feed, setFeed] = useState<Feed>({ events: [], version: 0, connected: false });

  useEffect(() => {
    let source: EventSource | undefined;
    const open = () => {
      if (source !== undefined) return;
      source = new EventSource("/api/events");
      source.addEventListener("open", () => {
        setFeed((f) => ({ ...f, connected: true }));
      });
      source.addEventListener("error", () => {
        setFeed((f) => ({ ...f, connected: false }));
      });
      source.addEventListener("audit", (message) => {
        const event = JSON.parse((message as MessageEvent<string>).data) as AuditEvent;
        setFeed((f) =>
          f.events.some((e) => e.seq === event.seq)
            ? f
            : {
                ...f,
                events: [event, ...f.events]
                  .sort((x, y) => (BigInt(y.seq) > BigInt(x.seq) ? 1 : -1))
                  .slice(0, KEEP),
                version: f.version + 1,
              },
        );
      });
    };
    const close = () => {
      source?.close();
      source = undefined;
      setFeed((f) => ({ ...f, connected: false }));
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") open();
      else close();
    };
    if (document.visibilityState === "visible") open();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      close();
    };
  }, []);

  return <FeedContext.Provider value={feed}>{children}</FeedContext.Provider>;
}

export function useFeed(): Feed {
  return useContext(FeedContext);
}

/**
 * The feed's version, changing at most once per `intervalMs`: for refreshes that are too
 * costly to run on every event (re-verifying the whole audit chain, for example).
 */
export function useThrottledVersion(intervalMs: number): number {
  const { version } = useFeed();
  const latest = useRef(version);
  latest.current = version;
  const [throttled, setThrottled] = useState(version);
  const behind = version !== throttled;
  // The timer starts when the first new event arrives and is not reset by later ones, so a
  // steady stream still refreshes once per interval.
  useEffect(() => {
    if (!behind) return;
    const timer = setTimeout(() => {
      setThrottled(latest.current);
    }, intervalMs);
    return () => {
      clearTimeout(timer);
    };
  }, [behind, intervalMs]);
  return throttled;
}
