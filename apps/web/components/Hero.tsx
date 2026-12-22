import { WatchButton } from "./buttons";
import { Rise, SplitLink } from "./ui";

export function Hero() {
  return (
    <div id="start">
      <div className="stage" id="stage">
        <canvas
          id="rings"
          tabIndex={0}
          role="button"
          aria-label="Press and hold to approve the held actions. Let go early to deny them."
        />
        <p id="hint" className="m">
          <b id="hintb">Click &amp; hold</b>
        </p>
        <div id="copy">
          <p className="m">A firewall between AI agents and MCP servers.</p>
          <Rise as="h1">Agents act. You decide.</Rise>
          <p className="t">
            Seki stands between your agents and the tools they call. Safe actions go straight through. Suspicious ones
            stop and wait until a person says yes.
          </p>
          <div className="row">
            <SplitLink href="#pricing" />
            <WatchButton />
          </div>
          <p className="dive m">
            <i />
            Scroll to dive in
          </p>
        </div>
      </div>
    </div>
  );
}
