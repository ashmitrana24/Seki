import { FEATURES } from "@/content/site";
import { Rise, Seam, Walls } from "./ui";

export function Features() {
  return (
    <section id="features" className="darkb">
      <Walls />
      <Seam from="#f1eee7" to="#191919" />
      <Rise>{"The decision stays with a person. The busywork doesn't."}</Rise>
      <p className="i">
        Agents need real tools to be useful, and real tools can do real damage. Seki reads each call before it runs,
        lets the ordinary ones through and brings you only the ones worth a look.
      </p>
      <ol id="fl">
        {FEATURES.map((f, i) => (
          <li key={f.title}>
            <h3>
              <i>{`00${i + 1} / `}</i>
              <span data-scr="">{f.title}</span>
            </h3>
            <p>{f.body}</p>
          </li>
        ))}
      </ol>
      <div className="asc">
        <canvas id="stamp" tabIndex={0} role="button" aria-label="Press and hold to stamp the action approved" />
      </div>
    </section>
  );
}
