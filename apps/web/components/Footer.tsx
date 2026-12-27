import { GUIDE, REPO } from "@/content/site";
import { LockupPieces } from "./Logo";
import { SignupForm } from "./SignupForm";
import { Seam, SplitLink } from "./ui";

export function Footer() {
  return (
    <footer>
      <div id="end">
        <div className="stage" id="stage2">
          <div id="cta">
            <h2>
              The next action
              <br />
              is your call.
            </h2>
            <SplitLink href="#pricing" />
          </div>
          <canvas id="rings2" aria-hidden="true" style={{ pointerEvents: "none" }} />
        </div>
      </div>
      <div id="ft">
        <canvas id="dawn" aria-hidden="true" />
        <Seam from="#232323" to="#f1eee7" />
        <div className="g">
          <div>
            <div className="lock">
              <svg role="img" aria-label="seki">
                <use href="#lockup" />
              </svg>
            </div>
            <p style={{ color: "var(--dark)", marginTop: 30, fontSize: 18 }}>
              One short email when Seki ships something you can use.
            </p>
            <SignupForm id="e1" button="Stay updated" />
          </div>
          <div>
            <div className="k m">
              <div>
                <h3>Explore</h3>
                <a href="#features">Features</a>
                <a href="#console">Console</a>
                <a href="#faq">FAQ</a>
                <a href={GUIDE}>Setup guide</a>
                <a href={REPO}>GitHub</a>
              </div>
              <div>
                <h3>Legal</h3>
                <a href="/privacy">Privacy</a>
                <a href="/terms">Terms</a>
              </div>
            </div>
            <button id="sign" aria-label="Seki. Replay the signature animation">
              <canvas />
              <div id="mark" aria-hidden="true">
                <LockupPieces />
              </div>
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
