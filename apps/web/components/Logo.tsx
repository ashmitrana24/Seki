/* From seki-brand-kit/logo/svg. The barrier and letters follow the text colour; the dot is always vermilion. */

const LETTERS = [
  "M494 24C724 24 898 -92 898 -288C898 -440 806 -533 604 -581L434 -621C332 -645 270 -692 270 -772C270 -862 353 -934 483 -934C619 -934 706 -852 708 -740H874C868 -950 703 -1080 483 -1080C257 -1080 100 -952 100 -772C100 -618 202 -518 398 -472L568 -432C662 -410 727 -364 727 -284C727 -190 636 -122 490 -122C342 -122 256 -190 244 -316H76C90 -86 268 24 494 24Z",
  "M1523.76 24C1753.76 24 1933.76 -114 1973.76 -316H1803.76C1771.76 -206 1673.76 -130 1523.76 -130C1323.76 -130 1209.76 -272 1201.76 -479H1991.76V-526C1991.76 -854 1805.76 -1080 1511.76 -1080C1231.76 -1080 1033.76 -847 1033.76 -526C1033.76 -208 1213.76 24 1523.76 24ZM1203.76 -625C1221.76 -811 1338.76 -928 1511.76 -928C1685.76 -928 1803.76 -811 1821.76 -625Z",
  "M2175.52 0H2345.52V-390L2463.52 -497L2876.52 0H3092.52L2593.52 -604L3058.52 -1056H2838.52L2347.52 -581H2345.52V-1490H2175.52Z",
  "M3204.2799999999997 0H3374.2799999999997V-1056H3204.2799999999997ZM3289.2799999999997 -1262C3353.2799999999997 -1262 3405.2799999999997 -1314 3405.2799999999997 -1378C3405.2799999999997 -1442 3353.2799999999997 -1494 3289.2799999999997 -1494C3225.2799999999997 -1494 3173.2799999999997 -1442 3173.2799999999997 -1378C3173.2799999999997 -1314 3225.2799999999997 -1262 3289.2799999999997 -1262Z",
];
const LETTERS_AT = "translate(62.643 39.368) scale(0.026350)";

function Barrier({ stroke }: { stroke: number }) {
  return (
    <>
      <path
        d="M0 38H16M8 38V8M8 16H44"
        fill="none"
        stroke="currentColor"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="32" cy="7" r="3.6" fill="#F04E23" />
    </>
  );
}

/** Defines #logo (mark) and #lockup (mark and wordmark). Use them with <svg><use href="#logo" /></svg>. */
export function LogoSprite() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <symbol id="logo" viewBox="0 0 48.5 36.85">
        <g transform="translate(2.25 -3.4)">
          <Barrier stroke={4.5} />
        </g>
      </symbol>
      <symbol id="lockup" viewBox="0 0 152.37 40">
        <g transform="scale(1.08548) translate(2.25 -3.4)">
          <Barrier stroke={4.2} />
        </g>
        <path transform={LETTERS_AT} d={LETTERS.join("")} fill="currentColor" />
      </symbol>
    </svg>
  );
}

/** The lockup in five pieces, so the footer animation can raise them one by one. */
export function LockupPieces() {
  return (
    <svg viewBox="0 0 152.37 40">
      <g className="p">
        <g transform="scale(1.08548) translate(2.25 -3.4)">
          <Barrier stroke={4.2} />
        </g>
      </g>
      {LETTERS.map((d, i) => (
        <g key={i} className="p">
          <path transform={LETTERS_AT} d={d} fill="currentColor" />
        </g>
      ))}
    </svg>
  );
}
