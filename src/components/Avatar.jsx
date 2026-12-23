// Inline SVG avatars. No image files are used.

import {
  ACCESSORY_OPTIONS,
  AVATAR_COLORS,
  EYES_OPTIONS,
  MOUTH_OPTIONS,
  normalizeAvatar,
  randomAvatar,
} from '../utils/avatar.js'

const COLOR_OPTIONS = AVATAR_COLORS.map((color) => ({ id: color, label: color }))

function AvatarEyes({ type }) {
  if (type === 'happy') {
    return (
      <g fill="none" stroke="#1f2937" strokeWidth="2.4" strokeLinecap="round">
        <path d="M19 31 Q24 25 29 31" />
        <path d="M35 31 Q40 25 45 31" />
      </g>
    )
  }

  if (type === 'wide') {
    return (
      <g>
        <circle cx="24" cy="30" r="4.4" fill="#ffffff" stroke="#1f2937" strokeWidth="1.6" />
        <circle cx="40" cy="30" r="4.4" fill="#ffffff" stroke="#1f2937" strokeWidth="1.6" />
        <circle cx="24.5" cy="30.5" r="2" fill="#1f2937" />
        <circle cx="40.5" cy="30.5" r="2" fill="#1f2937" />
      </g>
    )
  }

  if (type === 'wink') {
    return (
      <g stroke="#1f2937" strokeWidth="2.4" strokeLinecap="round">
        <circle cx="24" cy="30" r="2.6" fill="#1f2937" stroke="none" />
        <path d="M35 31 Q40 25 45 31" fill="none" />
      </g>
    )
  }

  return (
    <g fill="#1f2937">
      <circle cx="24" cy="30" r="2.8" />
      <circle cx="40" cy="30" r="2.8" />
    </g>
  )
}

function AvatarMouth({ type }) {
  if (type === 'grin') {
    return (
      <g>
        <path
          d="M23 39 Q32 51 41 39 Z"
          fill="#7f1d1d"
          stroke="#1f2937"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path d="M27 44 Q32 48 37 44" fill="#f87171" />
      </g>
    )
  }

  if (type === 'o') {
    return (
      <ellipse
        cx="32"
        cy="43"
        rx="3.2"
        ry="4"
        fill="#7f1d1d"
        stroke="#1f2937"
        strokeWidth="1.6"
      />
    )
  }

  if (type === 'flat') {
    return (
      <line
        x1="26"
        y1="42"
        x2="38"
        y2="42"
        stroke="#1f2937"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    )
  }

  if (type === 'frown') {
    return (
      <path
        d="M24 46 Q32 37 40 46"
        fill="none"
        stroke="#1f2937"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    )
  }

  return (
    <path
      d="M24 40 Q32 48 40 40"
      fill="none"
      stroke="#1f2937"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  )
}

function AvatarAccessory({ type }) {
  if (type === 'cap') {
    return (
      <g>
        <path
          d="M12 27 C12 10 52 10 52 27 Z"
          fill="#ef4444"
          stroke="#7f1d1d"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path
          d="M40 27 Q61 27 61 33 L44 33 Q42 30 40 27 Z"
          fill="#dc2626"
          stroke="#7f1d1d"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <circle cx="32" cy="12" r="2.6" fill="#fca5a5" stroke="#7f1d1d" strokeWidth="1.2" />
      </g>
    )
  }

  if (type === 'crown') {
    return (
      <g>
        <path
          d="M16 25 L20 11 L26 19 L32 8 L38 19 L44 11 L48 25 Z"
          fill="#fbbf24"
          stroke="#b45309"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <circle cx="32" cy="16" r="1.8" fill="#ef4444" />
        <circle cx="23" cy="20" r="1.5" fill="#3b82f6" />
        <circle cx="41" cy="20" r="1.5" fill="#22c55e" />
      </g>
    )
  }

  if (type === 'shades') {
    return (
      <g>
        <path d="M15 29 H17 M47 29 H49" stroke="#111827" strokeWidth="2.4" strokeLinecap="round" />
        <rect x="17" y="26" width="13" height="9" rx="3.5" fill="#111827" />
        <rect x="34" y="26" width="13" height="9" rx="3.5" fill="#111827" />
        <path d="M30 29 H34" stroke="#111827" strokeWidth="2.4" />
        <path d="M20 29 L25 29" stroke="#94a3b8" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M37 29 L42 29" stroke="#94a3b8" strokeWidth="1.6" strokeLinecap="round" />
      </g>
    )
  }

  if (type === 'headband') {
    return (
      <g>
        <path
          d="M12.5 26 Q32 17 51.5 26 L51.5 30 Q32 21 12.5 30 Z"
          fill="#f97316"
          stroke="#9a3412"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <path d="M15 27.6 Q32 19.6 49 27.6" fill="none" stroke="#fde68a" strokeWidth="1.4" />
      </g>
    )
  }

  if (type === 'party') {
    return (
      <g>
        <path
          d="M32 5 L43 25 L21 25 Z"
          fill="#ec4899"
          stroke="#9d174d"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M27.5 16 L36.5 16" stroke="#fde68a" strokeWidth="2" strokeLinecap="round" />
        <path d="M25 22 L39 22" stroke="#67e8f9" strokeWidth="2" strokeLinecap="round" />
        <circle cx="32" cy="5" r="3" fill="#fde68a" stroke="#9d174d" strokeWidth="1.2" />
      </g>
    )
  }

  return null
}

export default function Avatar({ avatar, size = 36, className = '', mouthOverride }) {
  const look = normalizeAvatar(avatar)
  const mouth = mouthOverride || look.mouth
  return (
    <span
      className={`avatar ${className}`.trim()}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false">
        <circle cx="32" cy="33" r="21" fill={look.color} stroke="rgba(15,23,42,0.35)" strokeWidth="2" />
        <circle cx="21" cy="39" r="3.2" fill="rgba(244,114,182,0.32)" />
        <circle cx="43" cy="39" r="3.2" fill="rgba(244,114,182,0.32)" />
        <AvatarEyes type={look.eyes} />
        <AvatarMouth type={mouth} />
        <AvatarAccessory type={look.accessory} />
      </svg>
    </span>
  )
}

export function AvatarBuilder({ avatar, onChange, title = 'Your avatar' }) {
  const current = normalizeAvatar(avatar)

  const rows = [
    { key: 'color', label: 'Color', options: COLOR_OPTIONS },
    { key: 'eyes', label: 'Eyes', options: EYES_OPTIONS },
    { key: 'mouth', label: 'Mouth', options: MOUTH_OPTIONS },
    { key: 'accessory', label: 'Accessory', options: ACCESSORY_OPTIONS },
  ]

  const step = (key, options, direction) => {
    const index = options.findIndex((option) => option.id === current[key])
    const next = options[(index + direction + options.length) % options.length]
    onChange({ ...current, [key]: next.id })
  }

  return (
    <div className="avatar-builder">
      <div className="avatar-preview w-24 h-24 flex-shrink-0 overflow-hidden rounded-full border-2 border-slate-700">
        <Avatar avatar={current} size={64} />
        <span className="avatar-builder-title">{title}</span>
      </div>

      <div className="avatar-controls">
        {rows.map((row) => {
          const selected = row.options.find((option) => option.id === current[row.key])
          return (
            <div className="avatar-row" key={row.key}>
              <span className="avatar-row-label">{row.label}</span>
              <div className="avatar-stepper flex items-center w-full min-w-0 gap-2">
                <button
                  type="button"
                  className="avatar-arrow flex-shrink-0 w-8 h-8"
                  aria-label={`Previous ${row.label.toLowerCase()}`}
                  onClick={() => step(row.key, row.options, -1)}
                >
                  &lt;
                </button>
                <span className="avatar-value flex-1 min-w-0 truncate text-center">
                  {row.key === 'color' ? (
                    <span
                      className="avatar-color-dot"
                      style={{ background: current.color }}
                      aria-label={current.color}
                    />
                  ) : (
                    selected?.label ?? '—'
                  )}
                </span>
                <button
                  type="button"
                  className="avatar-arrow flex-shrink-0 w-8 h-8"
                  aria-label={`Next ${row.label.toLowerCase()}`}
                  onClick={() => step(row.key, row.options, 1)}
                >
                  &gt;
                </button>
              </div>
            </div>
          )
        })}

        <button
          type="button"
          className="button secondary compact avatar-random"
          onClick={() => onChange(randomAvatar())}
        >
          🎲 Randomize
        </button>
      </div>
    </div>
  )
}
