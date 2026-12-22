/** The Seki mark: the barrier in the current text colour, the held call in Shu (brand/BRAND.md). */
export function SekiMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48.5 36.85" className={className} aria-hidden="true">
      <g transform="translate(2.25 -3.4)">
        <path
          d="M0 38H16M8 38V8M8 16H44"
          fill="none"
          stroke="currentColor"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="32" cy="7" r="3.6" fill="#F04E23" />
      </g>
    </svg>
  );
}
