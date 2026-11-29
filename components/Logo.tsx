import { ACCENTS, type SeasonId } from "@/lib/seasons";

const r2 = (n: number) => Math.round(n * 100) / 100;

/** A firework: eight rays from 35% of the radius out to the rim. */
function burst(cx: number, cy: number, r: number): string {
  let d = "";
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    d += `M${r2(cx + c * r * 0.35)} ${r2(cy + s * r * 0.35)}L${r2(cx + c * r)} ${r2(cy + s * r)}`;
  }
  return d;
}

/** A heart of half-width ~s, centred on (cx, cy). */
function heart(cx: number, cy: number, s: number): string {
  return `M${cx} ${r2(cy + s * 0.9)}C${r2(cx - s * 1.2)} ${r2(cy + s * 0.2)} ${r2(cx - s * 0.8)} ${r2(cy - s * 0.9)} ${cx} ${r2(cy - s * 0.3)}C${r2(cx + s * 0.8)} ${r2(cy - s * 0.9)} ${r2(cx + s * 1.2)} ${r2(cy + s * 0.2)} ${cx} ${r2(cy + s * 0.9)}Z`;
}

/** A bat, 12 wide, centred on the origin (place it with a transform). */
const BAT =
  "M-6 -1Q-4.5 -3 -3 -1.2Q-2 -2.4 -1 -1.5L-0.6 -2.8L0 -1.7L0.6 -2.8L1 -1.5Q2 -2.4 3 -1.2Q4.5 -3 6 -1Q4 0 3.4 2Q2 0.6 0 2.6Q-2 0.6 -3.4 2Q-4 0 -6 -1Z";

/**
 * The skyline logo. Seasonal accents (lib/seasons.ts) are all drawn but hidden;
 * globals.css shows the one named by <html data-season>. `preview` pins one
 * season regardless of the date, for /admin/seasons only.
 */
export function Logo({ preview }: { preview?: SeasonId } = {}) {
  const A = ACCENTS;
  return (
    <a className={preview ? `brand preview-${preview}` : "brand"} href="/" aria-label="City Pulse MN — home">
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
        <defs>
          <linearGradient id="cp-pride" gradientUnits="userSpaceOnUse" x1="6" y1="0" x2="74" y2="0">
            {A.pride.map((c, i) => (
              <stop key={c} offset={i / (A.pride.length - 1)} stopColor={c} />
            ))}
          </linearGradient>
        </defs>
        <path
          className="skyline"
          d="M6 56 V42 H14 V52 H20 V30 H26 V20 L30 16 L34 20 V30 H40 V8 H44 V6 H48 V8 V34 H54 V26 H60 V18 H64 V14 H68 V18 V40 H74 V56"
        />
        <g strokeLinecap="round">
          <g className="season s-winter" stroke={A.winter[0]} strokeWidth="2">
            <path d="M7 30H15M9 26.54L13 33.46M9 33.46L13 26.54" />
            <path d="M17 12H23M18.5 9.4L21.5 14.6M18.5 14.6L21.5 9.4" />
            <path d="M49.5 15H56.5M51.25 11.97L54.75 18.03M51.25 18.03L54.75 11.97" />
            <path d="M70 30H78M72 26.54L76 33.46M72 33.46L76 26.54" />
          </g>
          <g className="season s-newyear" strokeWidth="1.8">
            <path d={burst(12, 16, 8)} stroke={A.newyear[0]} />
            <path d={burst(74.5, 27, 5)} stroke={A.newyear[1]} />
            <path d={burst(54, 10, 4.5)} stroke={A.newyear[1]} />
          </g>
          <g className="season s-july4" strokeWidth="1.8">
            <path d={burst(12, 16, 8)} stroke={A.july4[0]} />
            <path d={burst(74.5, 27, 5)} stroke={A.july4[2]} />
            <path d={burst(54, 10, 4.5)} stroke={A.july4[1]} />
          </g>
          <g className="season s-valentine" stroke="none" fill={A.valentine[0]}>
            <path d={heart(74.5, 25, 5)} />
            <path d={heart(12, 28, 3.5)} />
          </g>
          <g className="season s-stpatrick" fill={A.stpatrick[0]} stroke="none">
            <circle cx="74" cy="21" r="2.8" />
            <circle cx="71.2" cy="25.2" r="2.8" />
            <circle cx="76.8" cy="25.2" r="2.8" />
            <path d="M74 25L75.6 31.5" stroke={A.stpatrick[0]} strokeWidth="1.6" />
          </g>
          <g className="season s-fair" stroke={A.fair[0]}>
            <circle cx="10" cy="25" r="8" strokeWidth="1.6" />
            <path d="M10 17V33M2 25H18M4.34 19.34L15.66 30.66M4.34 30.66L15.66 19.34" strokeWidth="0.9" />
            <path d="M10 25L6 42M10 25L14 42" strokeWidth="1.6" />
          </g>
          <g className="season s-halloween">
            <circle cx="13" cy="17" r="8" fill={A.halloween[0]} stroke="none" />
            <path d={BAT} transform="translate(13 17)" fill="var(--navy-900)" stroke="none" />
            <path d={BAT} transform="translate(74.5 27) scale(0.85)" fill={A.halloween[0]} stroke="none" />
          </g>
          <g className="season s-carnival" stroke={A.carnival[0]} strokeWidth="1.8">
            <path d="M69 40V30L71 26.5L73 30V40" />
            <path d="M8 42V35L10 31.5L12 35V42" />
            <path d="M71 26.5V22.5L73.5 23.7L71 24.9" strokeWidth="1.2" />
          </g>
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
