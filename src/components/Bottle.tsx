/** A honey-amber serum bottle drawn in SVG (no images): glass, liquid, label, steel cap and a slow drip. */
export function Bottle({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 220 420" className={className} role="img" aria-label="Glowleaf serum oil bottle">
      <defs>
        <linearGradient id="gl-liquid" x1="0" x2="1">
          <stop offset="0" stopColor="#8a4f06" />
          <stop offset="0.35" stopColor="#d9941f" />
          <stop offset="0.6" stopColor="#f3c15a" />
          <stop offset="1" stopColor="#a8620c" />
        </linearGradient>
        <linearGradient id="gl-glass" x1="0" x2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.35" />
          <stop offset="0.2" stopColor="#ffffff" stopOpacity="0.05" />
          <stop offset="0.8" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0.25" />
        </linearGradient>
        <linearGradient id="gl-cap" x1="0" x2="1">
          <stop offset="0" stopColor="#6b6b66" />
          <stop offset="0.3" stopColor="#e8e8e4" />
          <stop offset="0.55" stopColor="#9b9b95" />
          <stop offset="1" stopColor="#4a4a46" />
        </linearGradient>
        <radialGradient id="gl-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#f3c15a" stopOpacity="0.55" />
          <stop offset="1" stopColor="#f3c15a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="110" cy="250" rx="120" ry="150" fill="url(#gl-glow)" />
      {/* cap */}
      <rect x="78" y="18" width="64" height="64" rx="10" fill="url(#gl-cap)" />
      <rect x="86" y="80" width="48" height="16" rx="3" fill="#2b2b28" opacity="0.85" />
      {/* bottle body */}
      <path d="M70 96h80c14 0 26 12 30 26l6 34v196c0 22-18 40-40 40H74c-22 0-40-18-40-40V156l6-34c4-14 16-26 30-26z" fill="url(#gl-liquid)" />
      <path d="M70 96h80c14 0 26 12 30 26l6 34v196c0 22-18 40-40 40H74c-22 0-40-18-40-40V156l6-34c4-14 16-26 30-26z" fill="url(#gl-glass)" />
      <rect x="44" y="150" width="10" height="200" rx="5" fill="#fff" opacity="0.28" />
      {/* label */}
      <rect x="62" y="176" width="96" height="150" rx="6" fill="#f3ecdf" />
      <text x="110" y="230" textAnchor="middle" fontSize="26" fontWeight="700" fill="#111" letterSpacing="-1">glowleaf</text>
      <line x1="76" y1="246" x2="144" y2="246" stroke="#111" strokeOpacity="0.25" />
      <text x="110" y="266" textAnchor="middle" fontSize="9" fill="#111" letterSpacing="1.5">SERUM OIL</text>
      <text x="110" y="282" textAnchor="middle" fontSize="7.5" fill="#111" opacity="0.6">vitamin c · everyday glow</text>
      <text x="110" y="312" textAnchor="middle" fontSize="7" fill="#111" opacity="0.5">30 ml / 1.0 fl oz</text>
      {/* drip */}
      <path className="drip" d="M106 392c0 0-6 10-6 16a6 6 0 0 0 12 0c0-6-6-16-6-16z" fill="#d9941f" />
    </svg>
  );
}
