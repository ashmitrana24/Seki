"use client";

import { useEffect, useRef, useState } from "react";
import { GUIDE, PLANS } from "@/content/site";
import { scramble } from "@/lib/engine/scramble";
import { GetAccessButton } from "./buttons";
import { Rise, Roll, Seam, SplitLink } from "./ui";

export function Pricing() {
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const plan = PLANS[index];

  useEffect(() => {
    list.current?.querySelectorAll<HTMLElement>("[data-scr]").forEach(scramble);
  }, [index]);

  return (
    <section id="pricing">
      <Seam from="#191919" to="#f1eee7" />
      <div className="hd">
        <Rise>Two plans. One checkpoint. Your call.</Rise>
      </div>
      <div id="tk">
        <div>
          <p className="m" id="pl">
            {plan.label}
          </p>
          <div id="pr">
            {plan.price === null ? (
              "TBA"
            ) : (
              <>
                {"$"}
                <Roll value={plan.price} />
              </>
            )}
          </div>
        </div>
        <div>
          <ul id="pi" ref={list}>
            {plan.includes.map((item, i) => (
              <li key={plan.name + item}>
                <i>{`0${i + 1}`}</i>
                <span data-scr="">{item}</span>
              </li>
            ))}
          </ul>
          <div className={index ? "seg r" : "seg"} id="seg">
            {PLANS.map((p, i) => (
              <button key={p.name} aria-pressed={i === index} onClick={() => { setIndex(i); }}>
                {p.name}
              </button>
            ))}
          </div>
          {plan.price === null ? (
            <GetAccessButton style={{ alignSelf: "start" }} />
          ) : (
            <SplitLink href={GUIDE} words={["Get", "Started"]} lite style={{ alignSelf: "start" }} />
          )}
        </div>
      </div>
      <p className="fine" id="pf">
        {plan.footnote}
      </p>
    </section>
  );
}
