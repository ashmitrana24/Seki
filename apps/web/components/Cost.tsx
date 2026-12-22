import { AGENT_RUN } from "@/content/site";
import { Rise, Roll } from "./ui";

export function Cost() {
  return (
    <section id="cost">
      <div className="l">
        <Rise>One unattended agent can undo your week. In twelve minutes.</Rise>
        <p>Every call below is allowed by its access token. Nobody was asked about any of them.</p>
        <div id="big">
          <Roll value={0} pad={2} />
        </div>
        <p className="m" style={{ color: "inherit", maxWidth: "none", marginTop: 18, fontSize: 16 }}>
          Calls nobody reviewed <span className="tag">Sample run</span>
        </p>
      </div>
      <div>
        <ol id="rc">
          <i id="head" />
          <li className="top">
            Agent run<b>Unreviewed</b>
          </li>
          {AGENT_RUN.map((row, i) =>
            "heading" in row ? (
              <li key={i} className="h" data-c={0}>
                {row.heading}
                <b>{row.note}</b>
              </li>
            ) : (
              <li key={i} data-c={row.calls}>
                {row.label}
                <b>{row.calls}</b>
              </li>
            ),
          )}
        </ol>
      </div>
    </section>
  );
}
