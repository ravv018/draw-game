// Three-throne victory stage. Each throne carries the player's Avatar head
// on an animated stick body with its own seated body language.

import { useEffect, useState } from 'react'
import Avatar from './Avatar.jsx'

const PLACE_META = {
  1: { label: '1st', medal: '🥇' },
  2: { label: '2nd', medal: '🥈' },
  3: { label: '3rd', medal: '🥉' },
}

// Podium mouths are fixed by rank, not the lobby avatar choice.
const PLACE_MOUTH = { 1: 'grin', 2: 'frown', 3: 'smile' }

function pickDialogue(place, winStreak) {
  if (place === 1) {
    if (winStreak >= 2) return "It's too easy now"
    const lines = ['Yayyy!', 'Hahahaha', 'Noobs lol']
    return lines[Math.floor(Math.random() * lines.length)]
  }
  const lines =
    place === 2
      ? ['I was close', 'I wish I did better', 'I tried']
      : ['Letsgooo', 'Muhehehe', 'Bachgyee guru']
  return lines[Math.floor(Math.random() * lines.length)]
}

function ThroneArt({ place }) {
  return (
    <svg
      viewBox="0 0 140 200"
      className="throne-art"
      aria-hidden="true"
      focusable="false"
    >
      <ellipse cx="70" cy="188" rx="54" ry="8" className="throne-shadow" />

      {/* Throne back, cushion and trim */}
      <path
        d="M26 156 L26 52 Q26 22 56 16 Q70 8 84 16 Q114 22 114 52 L114 156 Z"
        className="throne-back"
      />
      <path
        d="M36 144 L36 58 Q36 34 70 28 Q104 34 104 58 L104 144 Z"
        className="throne-cushion"
      />
      <path
        d="M26 52 Q26 22 56 16 Q70 8 84 16 Q114 22 114 52"
        className="throne-trim-line"
        fill="none"
      />
      <circle cx="56" cy="17" r="5" className="throne-trim" />
      <circle cx="84" cy="17" r="5" className="throne-trim" />
      <circle cx="70" cy="11" r="6" className="throne-gem" />

      {/* Seat and legs */}
      <rect x="14" y="146" width="112" height="24" rx="9" className="throne-seat-pad" />
      <rect x="20" y="170" width="14" height="16" rx="4" className="throne-leg" />
      <rect x="106" y="170" width="14" height="16" rx="4" className="throne-leg" />

      {/* Stick body, seated on the throne */}
      {place === 1 ? (
        <g className="stick-figure place-1">
          <path d="M70 84 Q64 108 66 138" className="stick-line" />
          <path d="M66 138 Q48 148 46 178" className="stick-line" />
          <path d="M70 138 Q92 148 94 178" className="stick-line" />
          <g className="stick-arm arm-up-left">
            <path d="M62 98 L38 68 L30 42" className="stick-line" />
            <circle cx="30" cy="40" r="5" className="stick-hand" />
          </g>
          <g className="stick-arm arm-up-right">
            <path d="M78 98 L102 68 L110 42" className="stick-line" />
            <circle cx="110" cy="40" r="5" className="stick-hand" />
          </g>
        </g>
      ) : null}

      {place === 2 ? (
        <g className="stick-figure place-2">
          <path d="M70 84 Q73 110 68 138" className="stick-line" />
          <path d="M64 138 Q48 150 46 178" className="stick-line" />
          <path d="M72 138 Q92 150 94 178" className="stick-line" />
          <g className="stick-arm arm-chin">
            <path d="M78 100 L44 120 L62 88" className="stick-line" />
            <circle cx="63" cy="86" r="5" className="stick-hand" />
          </g>
          <g className="stick-arm arm-slump">
            <path d="M62 100 L42 122 L52 146" className="stick-line" />
            <circle cx="53" cy="148" r="4.5" className="stick-hand" />
          </g>
        </g>
      ) : null}

      {place === 3 ? (
        <g className="stick-figure place-3">
          <path d="M70 84 Q75 110 70 138" className="stick-line" />
          <path d="M64 138 Q46 150 42 178" className="stick-line" />
          <path d="M74 138 Q94 150 98 178" className="stick-line" />
          <g className="stick-arm arm-wave">
            <path d="M62 100 L40 82 L30 60" className="stick-line" />
            <circle cx="28" cy="58" r="5" className="stick-hand" />
          </g>
          <g className="stick-arm arm-scratch">
            <path d="M80 102 L102 78 L88 56" className="stick-line" />
            <circle cx="86" cy="52" r="5" className="stick-hand" />
          </g>
        </g>
      ) : null}

      {/* Armrests sit in front of the seated figure */}
      <rect x="6" y="112" width="22" height="48" rx="9" className="throne-arm" />
      <rect x="112" y="112" width="22" height="48" rx="9" className="throne-arm" />
      <circle cx="17" cy="112" r="7" className="throne-trim" />
      <circle cx="123" cy="112" r="7" className="throne-trim" />
    </svg>
  )
}

export default function ThroneStage({ topThree = [], youId }) {
  const winner = topThree[0]
  const winStreak = winner?.winStreak ?? 0
  const [revealed, setRevealed] = useState(false)

  // Wait for the curtain animation (about 2.6s) before showing the winner quote.
  useEffect(() => {
    const timer = setTimeout(() => setRevealed(true), 2700)
    return () => clearTimeout(timer)
  }, [])

  // Pick each player's line once when the end screen starts.
  const [lines] = useState(() => {
    const assigned = {}
    for (let place = 1; place <= 3; place += 1) {
      const player = topThree[place - 1]
      if (player) assigned[player.id] = pickDialogue(place, winStreak)
    }
    return assigned
  })

  // Left: 2nd, center: 1st, right: 3rd. Two-player rooms show 1st and 2nd.
  const seats = [
    { place: 2, player: topThree[1] },
    { place: 1, player: topThree[0] },
    { place: 3, player: topThree[2] },
  ].filter((seat) => seat.player)

  return (
    <div className={`throne-stage-wrap ${revealed ? 'is-revealed' : ''}`}>
      <div className={`throne-stage has-${seats.length}`}>
        {seats.map(({ place, player }) => {
          const line = lines[player.id] ?? pickDialogue(place, winStreak)
          const meta = PLACE_META[place]
          return (
            <div key={player.id} className={`throne-seat place-${place}`}>
              <p className={`throne-bubble place-${place}`} aria-live="polite">
                {line}
              </p>

              <div className="throne-art-wrap">
                <ThroneArt place={place} />
                <span className="throne-head">
                  <Avatar
                    avatar={player.avatar}
                    size={44}
                    mouthOverride={PLACE_MOUTH[place]}
                  />
                </span>
              </div>

              <div className="throne-plate">
                <span className="throne-place">
                  <span aria-hidden="true">{meta.medal}</span> {meta.label}
                </span>
                <span className="throne-name">
                  {player.name}
                  {player.id === youId ? ' (you)' : ''}
                </span>
                <span className="throne-score">{player.score}</span>
                {place === 1 && winStreak >= 2 ? (
                  <span className="throne-streak">🔥 {winStreak} wins in a row</span>
                ) : null}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
