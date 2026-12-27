import { Fragment, type CSSProperties } from "react";

/** Headline whose words rise into place. */
export function Rise({ as: Tag = "h2", children }: { as?: "h1" | "h2"; children: string }) {
  return (
    <Tag data-rise="" aria-label={children}>
      {children.split(" ").map((word, i) => (
        <Fragment key={i}>
          {i > 0 && " "}
          <span className="w" aria-hidden="true">
            <i style={{ "--i": i } as CSSProperties}>{word}</i>
          </span>
        </Fragment>
      ))}
    </Tag>
  );
}

/** Number whose digits roll like an odometer. */
export function Roll({ value, pad = 1 }: { value: number; pad?: number }) {
  const digits = Array.from(String(value).padStart(pad, "0"));
  return (
    <span className="roll" role="img" aria-label={digits.join("")}>
      {digits.map((d, i) => (
        <span key={i} style={{ transform: `translateY(${-Number(d)}em)` }}>
          {Array.from("0123456789").map((n) => (
            <i key={n}>{n}</i>
          ))}
        </span>
      ))}
    </span>
  );
}

/** Pixel edge at the top of a section: the colour above, then the colour below. */
export function Seam({ from, to }: { from: string; to: string }) {
  return <canvas className="seam" data-a={from} data-b={to} />;
}

/** Faint text behind dark sections, plus the layer that lights up near the pointer. */
export function Walls() {
  return (
    <>
      <div className="wall" />
      <div className="wall" />
    </>
  );
}

/** Two-part button that links to a section or another page. */
export function SplitLink({
  href,
  words = ["Get", "Access"],
  lite = false,
  style,
}: {
  href: string;
  words?: [string, string];
  lite?: boolean;
  style?: CSSProperties;
}) {
  return (
    <a className={lite ? "split lite" : "split"} href={href} style={style}>
      <span>{words[0]}</span>
      <b />
      <span>{words[1]}</span>
    </a>
  );
}
