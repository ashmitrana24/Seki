"use client";

import { useCallback, useEffect, useRef, useState, type SubmitEvent } from "react";
import { FILES } from "@/content/workspace";
import { listen } from "@/lib/events";
import { checkCall } from "@/lib/policy";
import { Seam } from "./ui";

const NAMES = Object.keys(FILES);
const HELP = `demo              watch a call get held
pending           what is waiting for you
approve | deny    answer it
check <tool> <n>  test a call, e.g. check payments__refund 500
ls, cat <file>, clear`;

type Tone = "" | "o" | "y";
interface Line {
  id: number;
  text: string;
  tone: Tone;
}

export function Console() {
  const [file, setFile] = useState("policy.yaml");
  const [lines, setLines] = useState<Line[]>([{ id: 0, text: "Sample terminal. Type help, or try demo.", tone: "" }]);
  const [pending, setPending] = useState<string | null>('db__query "DROP TABLE orders"');
  const [termOpen, setTermOpen] = useState(true);
  const [findOpen, setFindOpen] = useState(false);
  const [query, setQuery] = useState("");

  const nextId = useRef(1);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const ide = useRef<HTMLDivElement>(null);
  const code = useRef<HTMLPreElement>(null);
  const mini = useRef<HTMLCanvasElement>(null);
  const term = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);

  const print = useCallback((text: string, tone: Tone = "") => {
    setLines((l) => [...l, { id: nextId.current++, text, tone }]);
  }, []);

  const playDemo = useCallback(
    (delay = 0) => {
      const steps: [number, string, Tone][] = [
        [300, 'agent  > tickets__list "open"', ""],
        [900, "ALLOW  tickets__list", "y"],
        [1700, "agent  > payments__refund 18400", ""],
        [
          2500,
          "HOLD   payments__refund 18400\n       Over the limit of 100. Nothing has run.\n       Type approve or deny.",
          "o",
        ],
      ];
      for (const [at, text, tone] of steps)
        timers.current.push(
          setTimeout(() => {
            print(text, tone);
            if (tone === "o") setPending("payments__refund 18400");
          }, delay + at),
        );
    },
    [print],
  );

  useEffect(() => {
    const running = timers.current;
    const off = listen("demo", () => {
      const delay = matchMedia("(prefers-reduced-motion:reduce)").matches ? 200 : 1700;
      running.push(setTimeout(() => { print("~/seki > demo"); }, delay));
      playDemo(delay);
    });
    return () => {
      off();
      running.forEach(clearTimeout);
    };
  }, [playDemo, print]);

  function run(raw: string) {
    const text = raw.trim();
    print("~/seki > " + text);
    const [command, ...args] = text.split(/\s+/);
    const rest = args.join(" ");
    switch (command) {
      case "":
        return;
      case "help":
        { print(HELP); return; }
      case "ls":
        { print(NAMES.join("  ")); return; }
      case "cat":
        if (!FILES[rest]) { print(`No file called ${rest || "that"}. Try ls.`); return; }
        setFile(rest);
        { print("Opened " + rest); return; }
      case "clear":
        { setLines([]); return; }
      case "pending":
        {
          if (pending) print("HELD  " + pending, "o");
          else print("Nothing is waiting.");
          return;
        }
      case "approve":
      case "deny":
        if (!pending) { print("Nothing is waiting."); return; }
        print((command === "approve" ? "Approved. The call runs: " : "Denied. The call never ran: ") + pending, "y");
        { setPending(null); return; }
      case "check": {
        if (!rest) { print("Which tool? Try: check payments__refund 500"); return; }
        const { decision, why } = checkCall(rest);
        if (decision === "deny") { print(`DENY   ${rest}\n       ${why}`, "o"); return; }
        if (decision === "allow") { print("ALLOW  " + rest, "y"); return; }
        print("HOLD   " + rest + "\nType approve or deny.", "o");
        setPending(rest); return;
      }
      case "demo":
        { playDemo(); return; }
      default:
        { print(`Unknown command: ${command}. Try help.`); return; }
    }
  }

  // Keep the newest line in view
  useEffect(() => {
    if (term.current) term.current.scrollTop = term.current.scrollHeight;
  }, [lines]);

  // Minimap beside the code
  const drawMini = useCallback(() => {
    const c = mini.current,
      e = code.current;
    if (!c || !e || !c.clientWidth) return;
    const d = Math.min(devicePixelRatio || 1, 1.75),
      w = c.clientWidth,
      h = c.clientHeight,
      rows = FILES[file].split("\n"),
      total = rows.length * 5 + 16,
      x = c.getContext("2d") as CanvasRenderingContext2D;
    c.width = w * d;
    c.height = h * d;
    x.setTransform(d, 0, 0, d, 0, 0);
    rows.forEach((l, i) => {
      const s = l.search(/\S/);
      if (s < 0) return;
      x.fillStyle = /hold|require_approval|deny/.test(l) ? "#f04e23" : "#8a8a8a";
      x.fillRect(6 + s * 1.2, 8 + i * 5, Math.min(58 - s, l.length * 1.1), 2);
    });
    x.fillStyle = "#ffffff18";
    x.fillRect(0, (e.scrollTop / e.scrollHeight) * total, w, Math.min(1, e.clientHeight / e.scrollHeight) * total);
  }, [file]);

  useEffect(() => {
    if (code.current) code.current.scrollTop = 0;
    drawMini();
    const observer = new ResizeObserver(drawMini);
    if (mini.current) observer.observe(mini.current);
    return () => { observer.disconnect(); };
  }, [drawMini]);

  // Ctrl J and Ctrl K, only while the console is on screen
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setFindOpen(false); return; }
      if (!ide.current) return;
      const r = ide.current.getBoundingClientRect();
      const visible = r.top < innerHeight * 0.6 && r.bottom > innerHeight * 0.4;
      if (!(e.ctrlKey || e.metaKey) || !visible || (e.key !== "j" && e.key !== "k")) return;
      e.preventDefault();
      if (e.key === "j") setTermOpen((v) => !v);
      else setFindOpen((v) => !v);
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); };
  }, []);

  useEffect(() => {
    if (!findOpen) return;
    setQuery("");
    search.current?.focus({ preventScroll: true });
  }, [findOpen]);

  const found = NAMES.filter((n) => n.includes(query.toLowerCase()));
  const pick = (name: string) => {
    setFile(name);
    setFindOpen(false);
  };

  return (
    <section id="console">
      <Seam from="#191919" to="#f1eee7" />
      <div id="fix">
        <div id="ide" ref={ide}>
          <div className="g">
            <div className="bar">
              <div>
                <button aria-pressed={file === "policy.yaml"} onClick={() => { setFile("policy.yaml"); }}>
                  Policy
                </button>
                <button aria-pressed={file === "today.log"} onClick={() => { setFile("today.log"); }}>
                  Log
                </button>
              </div>
              <span className="t">A sample Seki workspace.</span>
              <div>
                <button onClick={() => { setTermOpen(!termOpen); }}>
                  Term <kbd>Ctrl J</kbd>
                </button>
                <button onClick={() => { setFindOpen(!findOpen); }}>
                  Find <kbd>Ctrl K</kbd>
                </button>
              </div>
            </div>
            <div id="tree" data-lenis-prevent="">
              {NAMES.map((n) => (
                <button key={n} className={n === file ? "on" : ""} onClick={() => { setFile(n); }}>
                  {n}
                </button>
              ))}
            </div>
            <div id="tab">{file}</div>
            <div id="codew">
              <pre
                id="code"
                ref={code}
                data-lenis-prevent=""
                tabIndex={0}
                aria-label="File contents"
                onScroll={drawMini}
              >
                {FILES[file].split("\n").map((l, i) => (
                  <div key={i} data-n={i + 1}>
                    <CodeLine text={l} />
                  </div>
                ))}
              </pre>
              <canvas id="mini" ref={mini} aria-hidden="true" />
            </div>
            <div
              id="term"
              ref={term}
              className={termOpen ? "" : "shut"}
              data-lenis-prevent=""
              onClick={() => {
                if (!String(getSelection())) input.current?.focus({ preventScroll: true });
              }}
            >
              <div id="out" aria-live="polite">
                {lines.map((l) => (
                  <div key={l.id} className={l.tone}>
                    {l.text}
                  </div>
                ))}
              </div>
              <form
                id="tf"
                onSubmit={(e: SubmitEvent<HTMLFormElement>) => {
                  e.preventDefault();
                  if (!input.current) return;
                  run(input.current.value);
                  input.current.value = "";
                }}
              >
                <label htmlFor="ti">~/seki &gt;</label>
                <input id="ti" ref={input} autoComplete="off" spellCheck={false} autoCapitalize="off" />
              </form>
            </div>
            <div id="st">
              <span>Sample data</span>
              <span>
                <i />
                <span id="held">{pending ? "1 held" : "0 held"}</span>
              </span>
            </div>
          </div>
          <div id="find" className={findOpen ? "open" : ""}>
            <input
              id="fi"
              ref={search}
              aria-label="Find a file"
              placeholder="Find a file"
              value={query}
              onChange={(e) => { setQuery(e.target.value); }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && found[0]) pick(found[0]);
              }}
            />
            <div id="fr">
              {found.map((n) => (
                <button key={n} onClick={() => { pick(n); }}>
                  {n}
                </button>
              ))}
              {!found.length && <p style={{ padding: "8px 11px", color: "#ccc" }}>No file by that name.</p>}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Light syntax colouring for the sample files. */
function CodeLine({ text }: { text: string }) {
  if (/^\s*#/.test(text)) return <span className="c">{text}</span>;
  return text.split(/("[^"]*")/).map((part, i) => {
    if (i % 2)
      return (
        <span key={i} className="s">
          {part}
        </span>
      );
    const key = part.match(/^\s*(?:- )?[\w.]+:/)?.[0] ?? "";
    return (
      <span key={i}>
        {key && <span className="k">{key}</span>}
        {part
          .slice(key.length)
          .split(/\b(hold|require_approval|deny)\b/)
          .map((w, j) =>
            j % 2 ? (
              <span key={j} className="s">
                {w}
              </span>
            ) : (
              w
            ),
          )}
      </span>
    );
  });
}
