export function Logo() {
  return (
    <a className="brand" href="/" aria-label="City Pulse MN — home">
      <svg
        width="44"
        height="40"
        viewBox="0 0 80 70"
        fill="none"
        stroke="var(--gold)"
        strokeWidth="2.4"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M6 56 V42 H14 V52 H20 V30 H26 V20 L30 16 L34 20 V30 H40 V8 H44 V6 H48 V8 V34 H54 V26 H60 V18 H64 V14 H68 V18 V40 H74 V56" />
        {/* Seasonal accents (lib/seasons.ts). Hidden unless <html data-season>
            names them; globals.css does the showing. */}
        <g className="season s-winter" stroke="var(--cream)" strokeWidth="2" strokeLinecap="round">
          <path d="M7 30H15M9 26.54L13 33.46M9 33.46L13 26.54" />
          <path d="M17 12H23M18.5 9.4L21.5 14.6M18.5 14.6L21.5 9.4" />
          <path d="M49.5 15H56.5M51.25 11.97L54.75 18.03M51.25 18.03L54.75 11.97" />
          <path d="M70 30H78M72 26.54L76 33.46M72 33.46L76 26.54" />
        </g>
      </svg>
      {/* The stylized letterforms read as "CITY PULSEM N" to screen readers and
          crawlers, so they're presentation-only; the link's aria-label carries
          the real name. */}
      <span className="word" aria-hidden="true">
        <span className="cp">CITY PULSE</span>
        <span className="mn">M N</span>
      </span>
    </a>
  );
}
