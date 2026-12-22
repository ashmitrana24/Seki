import type { ReactNode } from "react";
import { AGENT_CALLS, type AgentCall, type CardLook } from "@/content/site";
import { hash } from "@/lib/hash";

/*
 * Eight agent calls, each drawn as the thing it is about. This stays a server component:
 * lib/engine/cards.ts copies the cards to fill the loop, moves them, and stamps them at the line.
 */

/** Class names used in styles/07-catches.css */
const CLASS: Record<CardLook, string> = {
  receipt: "rcpt p",
  load: "load",
  badge: "badge s",
  mail: "mail p",
  friday: "fri",
  folder: "fold t",
  cheque: "chq p",
  terminal: "sqlc",
};
const STAMP = { approved: "Approved", denied: "Denied", passed: "Passed" };
const OUTCOME_CLASS = { approved: "ok", denied: "no", passed: "pass" };

const times = (n: number, fn: (i: number) => ReactNode) => Array.from({ length: n }, (_, i) => fn(i));
const round = (n: number) => Math.round(n * 100) / 100;

export function RequestCards() {
  return (
    <>
      <div id="rq">
        <h3>Every request gets an answer.</h3>
        <p style={{ color: "#d5d5d5", fontSize: 18, marginTop: 12 }}>
          Sample calls from agents. Safe ones pass straight through. Risky ones wait for a person.
        </p>
      </div>
      <div id="car" role="group" aria-label="Sample agent requests, moving left to right">
        <div id="line" aria-hidden="true">
          <span>
            <svg>
              <use href="#logo" />
            </svg>
            CHECKPOINT
          </span>
        </div>
        <div id="trk">
          {AGENT_CALLS.map((call, i) => (
            <article
              key={call.agent}
              className={`tix ${CLASS[call.look]} ${OUTCOME_CLASS[call.outcome]}`}
              {...(call.look === "friday" && {
                "data-art": i,
                style: { backgroundRepeat: "no-repeat", backgroundSize: "100% 226px" },
              })}
            >
              <Card call={call} />
            </article>
          ))}
        </div>
      </div>
      <div className="ctl">
        <button id="pv" aria-label="Move cards left">
          [&lt;]
        </button>
        <button id="ps" aria-pressed="false">
          [PAUSE]
        </button>
        <button id="nx" aria-label="Move cards right">
          [&gt;]
        </button>
      </div>
    </>
  );
}

/** Pixel face. The engine draws it, because it needs a canvas. */
function Face({ seed }: { seed: number }) {
  return <img alt="" draggable={false} data-face={seed} />;
}

function Card({ call }: { call: AgentCall }) {
  const passed = call.outcome === "passed";
  const amountIsShown = call.look === "receipt" || call.look === "cheque";

  const who = <div className="who">{call.agent}</div>;
  const action = <blockquote>{call.action}</blockquote>;
  const facts = (
    <dl>
      <div>
        <dt>Tool</dt>
        <dd className="t">{call.tool}</dd>
      </div>
      {!amountIsShown && (
        <div>
          <dt>Touches</dt>
          <dd>{call.touches}</dd>
        </div>
      )}
      <div className="why">
        <dt>{passed ? "Why passed" : "Why held"}</dt>
        <dd>{call.reason}</dd>
      </div>
    </dl>
  );
  const foot = (
    <div className="ft">
      <span className="st">
        <i className="a">{passed ? "Checking" : "Held"}</i>
        <i className="b">{passed ? "No wait" : `By you, ${call.answeredIn}`}</i>
      </span>
      <span className="seal">{STAMP[call.outcome]}</span>
    </div>
  );

  switch (call.look) {
    case "receipt":
      return (
        <>
          <div className="bd">
            {who}
            {action}
            {facts}
            <div className="tot">
              <span>TOTAL</span>
              <b>{call.touches}</b>
            </div>
            <svg className="bar" viewBox="0 0 274 34" preserveAspectRatio="none">
              {times(
                62,
                (i) =>
                  hash(i, 4) > 0.36 && (
                    <rect key={i} x={round(i * 4.45)} width={round(1.2 + hash(i, 8) * 3)} height="34" />
                  ),
              )}
            </svg>
          </div>
          {foot}
        </>
      );
    case "load":
      return (
        <>
          <div className="ch">
            {times(24, (i) => (
              <i
                key={i}
                className={i > 16 ? "h" : ""}
                style={{ height: `${round(Math.min(100, 18 + hash(i, 2) * 14 + (i > 10 ? (i - 10) * 5.4 : 0)))}%` }}
              />
            ))}
            <i className="n">+1</i>
            <i className="n">+1</i>
          </div>
          <div className="bd">
            {who}
            {action}
            {facts}
          </div>
          {foot}
        </>
      );
    case "badge":
      return (
        <>
          <div className="bd">
            <Face seed={2} />
            {who}
            {action}
            {facts}
          </div>
          {foot}
        </>
      );
    case "mail":
      return (
        <>
          <div className="bd">
            <svg className="mk" viewBox="0 0 118 62" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="31" cy="31" r="28" />
              <circle cx="31" cy="31" r="20" />
              {times(5, (i) => (
                <path key={i} d={`M60 ${13 + i * 9}q8-6 16 0t16 0t16 0`} />
              ))}
            </svg>
            <div className="pst">
              <Face seed={5} />
            </div>
            {who}
            {action}
            {facts}
          </div>
          {foot}
        </>
      );
    case "friday":
      return (
        <>
          <div className="bd">
            {who}
            <div className="clk">6:55</div>
            <svg viewBox="0 0 398 52" fill="none" stroke="#fff" strokeWidth="3">
              <path d="M0 40H398M60 40C100 40 96 12 134 12H262C300 12 300 40 338 40" />
              <g fill="var(--black)">
                {[30, 300, 370].map((x) => (
                  <circle key={x} cx={x} cy="40" r="7" />
                ))}
                {[150, 198, 246].map((x) => (
                  <circle key={x} cx={x} cy="12" r="7" />
                ))}
              </g>
            </svg>
            {action}
            {facts}
          </div>
          {foot}
        </>
      );
    case "folder":
      return (
        <>
          {times(2, (n) => (
            <div key={n} className="sh">
              {times(4, (i) => (
                <i key={i} />
              ))}
            </div>
          ))}
          <div className="fr">
            <div className="bd">
              {who}
              {action}
              {facts}
            </div>
            {foot}
          </div>
        </>
      );
    case "cheque":
      return (
        <>
          <svg className="gl" viewBox="0 0 570 372" preserveAspectRatio="none" fill="none" stroke="currentColor">
            {times(15, (i) => (
              <path
                key={i}
                d={
                  `M-10 ${20 + i * 24}` +
                  Array.from({ length: 10 }, (_, k) => `q30 ${k % 2 ? "-" : ""}${10 + i * 3} 60 0`).join("")
                }
              />
            ))}
          </svg>
          <div className="bd">
            <div className="top">
              {who}
              <div className="amt">{call.touches}</div>
            </div>
            {action}
            <div className="sg">
              {facts}
              <svg viewBox="0 0 150 46" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                <path d="M8 34C22 4 34 2 28 22S14 42 30 34 50 14 52 24 44 40 58 32 72 18 74 26 70 38 84 30 98 20 104 26 122 32 142 14" />
              </svg>
            </div>
          </div>
          {foot}
        </>
      );
    case "terminal":
      return (
        <>
          <div className="tb">
            <i />
            <i />
            <i />
            <span>orders_db</span>
          </div>
          <div className="bd">
            {who}
            {action}
            <div className="cmd">DROP TABLE orders_old;</div>
            <div className="tbx" aria-hidden="true">
              {times(16, (i) => (
                <i key={i} />
              ))}
            </div>
            {facts}
          </div>
          {foot}
        </>
      );
  }
}
