import { CATCHES } from "@/content/site";
import { RequestCards } from "./RequestCards";
import { Rise, Seam, Walls } from "./ui";

export function Catches() {
  return (
    <section id="catches" className="darkb">
      <Walls />
      <Seam from="#f1eee7" to="#191919" />
      <div className="hd">
        <Rise>The calls worth stopping.</Rise>
        <p>
          Six actions an agent can take with perfectly valid access. Each one is the kind of call Seki is built to hold.
          The scenes are illustrations, not customer incidents.
        </p>
      </div>
      <ul id="gr">
        {CATCHES.map((c, i) => (
          <li key={c.title}>
            <canvas data-i={i} aria-hidden="true" />
            <h3 data-scr="">{c.title}</h3>
            <p>{c.body}</p>
          </li>
        ))}
      </ul>
      <RequestCards />
    </section>
  );
}
