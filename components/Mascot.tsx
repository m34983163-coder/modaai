/**
 * The RekoAi mascot, drawn as SVG so it needs no image file and stays sharp on
 * any phone: a friendly robot in a graduation cap holding a glowing book.
 * Decorative only — every path is inert and there is no script in it.
 */
export default function Mascot({ size = 150 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 200 200"
      role="img"
      aria-label="روبو ريكو"
      className="mascot"
    >
      <defs>
        <linearGradient id="reko-body" x1="0" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="#f6f8ff" />
          <stop offset="0.55" stopColor="#d3dcf7" />
          <stop offset="1" stopColor="#9fabd6" />
        </linearGradient>
        <linearGradient id="reko-visor" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0a0b18" />
          <stop offset="1" stopColor="#191d3a" />
        </linearGradient>
        <linearGradient id="reko-neon" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#35d6c4" />
          <stop offset="0.55" stopColor="#7ef0ff" />
          <stop offset="1" stopColor="#8b7bff" />
        </linearGradient>
        <linearGradient id="reko-cap" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1b1f3d" />
          <stop offset="1" stopColor="#0c0e20" />
        </linearGradient>
        <radialGradient id="reko-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#8b7bff" stopOpacity="0.55" />
          <stop offset="0.6" stopColor="#6f8dff" stopOpacity="0.16" />
          <stop offset="1" stopColor="#35d6c4" stopOpacity="0" />
        </radialGradient>
        <filter id="reko-soft" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="2.4" />
        </filter>
      </defs>

      <ellipse cx="100" cy="118" rx="86" ry="76" fill="url(#reko-glow)" />

      {/* body */}
      <rect x="50" y="112" width="100" height="78" rx="32" fill="url(#reko-body)" />
      <path d="M62 176c8-10 20-14 38-14s30 4 38 14" fill="none" stroke="rgba(12,16,40,0.12)" strokeWidth="2" />

      {/* arms */}
      <path d="M58 130c-12 4-17 13-16 24" fill="none" stroke="url(#reko-body)" strokeWidth="13" strokeLinecap="round" />
      <path d="M142 130c12 4 17 13 16 24" fill="none" stroke="url(#reko-body)" strokeWidth="13" strokeLinecap="round" />
      <circle cx="41" cy="158" r="7.5" fill="#dfe6fb" />
      <circle cx="159" cy="158" r="7.5" fill="#c8d2f0" />

      {/* neck */}
      <rect x="87" y="104" width="26" height="16" rx="7" fill="#bcc7e9" />

      {/* ears */}
      <rect x="38" y="58" width="13" height="26" rx="6.5" fill="#c2cdec" />
      <rect x="149" y="58" width="13" height="26" rx="6.5" fill="#c2cdec" />

      {/* head */}
      <rect x="48" y="32" width="104" height="82" rx="33" fill="url(#reko-body)" />
      <rect
        x="48"
        y="32"
        width="104"
        height="82"
        rx="33"
        fill="none"
        stroke="rgba(255,255,255,0.55)"
        strokeWidth="1.2"
      />

      {/* visor */}
      <rect x="60" y="50" width="80" height="48" rx="23" fill="url(#reko-visor)" />
      <rect
        x="60"
        y="50"
        width="80"
        height="48"
        rx="23"
        fill="none"
        stroke="rgba(126,240,255,0.4)"
        strokeWidth="1.3"
      />
      <g filter="url(#reko-soft)" opacity="0.85">
        <path d="M79 76c3.4-6.4 9.6-6.4 13 0" fill="none" stroke="#7ef0ff" strokeWidth="6" strokeLinecap="round" />
        <path d="M108 76c3.4-6.4 9.6-6.4 13 0" fill="none" stroke="#7ef0ff" strokeWidth="6" strokeLinecap="round" />
      </g>
      <path d="M79 76c3.4-6.4 9.6-6.4 13 0" fill="none" stroke="#d8fbff" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M108 76c3.4-6.4 9.6-6.4 13 0" fill="none" stroke="#d8fbff" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M92 88c4 3 12 3 16 0" fill="none" stroke="rgba(126,240,255,0.75)" strokeWidth="2" strokeLinecap="round" />

      {/* graduation cap */}
      <path d="M100 8 172 30 100 52 28 30z" fill="url(#reko-cap)" stroke="url(#reko-neon)" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M70 39v11c0 7.5 60 7.5 60 0V39" fill="#12152c" stroke="rgba(139,123,255,0.7)" strokeWidth="1.6" />
      <path d="M170 32v24" stroke="#e8c89a" strokeWidth="2" strokeLinecap="round" />
      <circle cx="170" cy="59" r="4.4" fill="#e8c89a" />

      {/* book */}
      <ellipse cx="100" cy="180" rx="42" ry="7" fill="rgba(10,12,30,0.35)" filter="url(#reko-soft)" />
      <g>
        <path d="M64 142c11-6 24-7 35-3v33c-11-4-24-3-35 3z" fill="#ffffff" stroke="#7d6bf0" strokeWidth="2" />
        <path d="M136 142c-11-6-24-7-35-3v33c11-4 24-3 35 3z" fill="#f1f5ff" stroke="#7d6bf0" strokeWidth="2" />
        <path d="M100 139v33" stroke="rgba(53,214,196,0.9)" strokeWidth="1.8" strokeLinecap="round" />
        <g stroke="#8b7bff" strokeWidth="1.7" strokeLinecap="round" opacity="0.75">
          <path d="M71 150c7-2.6 14-3 20-1.6" />
          <path d="M71 158c7-2.6 14-3 20-1.6" />
          <path d="M71 166c7-2.6 14-3 20-1.6" />
        </g>
        <g stroke="#35d6c4" strokeWidth="1.7" strokeLinecap="round" opacity="0.8">
          <path d="M109 148.4c6-1.4 13-1 20 1.6" />
          <path d="M109 156.4c6-1.4 13-1 20 1.6" />
          <path d="M109 164.4c6-1.4 13-1 20 1.6" />
        </g>
      </g>
    </svg>
  );
}
