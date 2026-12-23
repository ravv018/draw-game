// Sketchdrop logo: an ink droplet falling onto a painted canvas.
// Inline SVG so it scales cleanly and needs no extra request.
export default function SketchdropLogo({ className = '' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 64 64"
      role="img"
      aria-label="Sketchdrop logo"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id="sd-logo-drop" x1="20" y1="8" x2="44" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ff5fa2" />
          <stop offset="1" stopColor="#ff9a3c" />
        </linearGradient>
        <linearGradient id="sd-logo-canvas" x1="6" y1="41" x2="58" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#22d3ee" />
          <stop offset="0.5" stopColor="#6366f1" />
          <stop offset="1" stopColor="#a855f7" />
        </linearGradient>
      </defs>
      <rect x="6" y="41" width="52" height="17" rx="6" fill="url(#sd-logo-canvas)" />
      <ellipse cx="32" cy="42" rx="14" ry="3.5" fill="#ffffff" opacity="0.35" />
      <circle cx="15" cy="34" r="2.5" fill="#ffb347" />
      <circle cx="49" cy="36" r="2" fill="#22d3ee" />
      <path fill="url(#sd-logo-drop)" d="M32 8c0 0-12 17-12 22a12 12 0 0 0 24 0c0-5-12-22-12-22Z" />
      <path
        d="M26.5 30.5a5.8 5.8 0 0 0 3.8 5.4"
        fill="none"
        stroke="#ffffff"
        strokeWidth="2.2"
        strokeLinecap="round"
        opacity="0.75"
      />
    </svg>
  )
}
