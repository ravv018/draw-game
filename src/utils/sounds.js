// Synthesized Web Audio sound effects. No audio files are used.
// Every call is safe when audio is blocked or not supported.

const MUTE_KEY = 'draw-game:muted'

let audioContext = null
let muted = readMuted()

function readMuted() {
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

function getAudioCtor() {
  if (typeof window === 'undefined') return null
  return window.AudioContext || window.webkitAudioContext || null
}

function getContext() {
  const AudioCtor = getAudioCtor()
  if (!AudioCtor) return null

  if (!audioContext) {
    try {
      audioContext = new AudioCtor()
    } catch {
      return null
    }
  }

  if (audioContext.state === 'suspended') {
    try {
      audioContext.resume().catch(() => {})
    } catch {
      // Ignore a blocked resume.
    }
  }

  return audioContext
}

/**
 * Call from a user gesture (tap, key press) so iOS Safari and Android Chrome
 * allow sound for the rest of the match.
 * Creates the shared context, resumes it, and plays a 1ms silent buffer.
 */
export function unlockAudio() {
  if (typeof window === 'undefined') return false
  const AudioCtor = getAudioCtor()
  if (!AudioCtor) return false

  if (!audioContext) {
    try {
      audioContext = new AudioCtor()
    } catch {
      return false
    }
  }

  const ctx = audioContext
  if (ctx.state === 'suspended') {
    try {
      ctx.resume().catch(() => {})
    } catch {
      // Ignore a blocked resume.
    }
  }

  // A tiny silent buffer kicks iOS Safari out of its locked state.
  try {
    const buffer = ctx.createBuffer(1, 1, 22050)
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(ctx.destination)
    source.start(0)
  } catch {
    // Ignore. Audio is simply not available yet.
  }

  return true
}

/* ------------------------------------------------------------------ */
/* Building blocks                                                     */
/* ------------------------------------------------------------------ */

function tone({
  freq,
  slideTo = null,
  duration = 0.12,
  delay = 0,
  type = 'sine',
  gain = 0.07,
  attack = 0.012,
  vibrato = 0,
}) {
  if (muted) return
  const ctx = getContext()
  if (!ctx) return

  try {
    const start = ctx.currentTime + delay
    const osc = ctx.createOscillator()
    const amp = ctx.createGain()

    osc.type = type
    osc.frequency.setValueAtTime(freq, start)
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, start + duration)
    }
    if (vibrato) {
      const lfo = ctx.createOscillator()
      const lfoGain = ctx.createGain()
      lfo.frequency.setValueAtTime(vibrato, start)
      lfoGain.gain.setValueAtTime(freq * 0.012, start)
      lfo.connect(lfoGain)
      lfoGain.connect(osc.frequency)
      lfo.start(start)
      lfo.stop(start + duration + 0.06)
    }

    amp.gain.setValueAtTime(0.0001, start)
    amp.gain.exponentialRampToValueAtTime(gain, start + attack)
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration)

    osc.connect(amp)
    amp.connect(ctx.destination)
    osc.start(start)
    osc.stop(start + duration + 0.05)
  } catch {
    // Audio can fail at any time. A missing sound must not break the game.
  }
}

/** Filtered noise chopped into quick clap bursts. */
function applauseNoise({ duration = 1.5, delay = 0, gain = 0.05 }) {
  if (muted) return
  const ctx = getContext()
  if (!ctx) return

  try {
    const start = ctx.currentTime + delay
    const sampleCount = Math.floor(ctx.sampleRate * duration)
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < sampleCount; i += 1) {
      data[i] = Math.random() * 2 - 1
    }

    const source = ctx.createBufferSource()
    source.buffer = buffer

    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(1400, start)
    filter.Q.setValueAtTime(0.7, start)

    const amp = ctx.createGain()
    amp.gain.setValueAtTime(0.0001, start)

    // Quick clap-like amplitude bursts, then a smooth fade out.
    const step = 0.055
    for (let t = 0; t < duration - 0.18; t += step) {
      const peak = gain * (0.45 + Math.random() * 0.75)
      const at = start + t
      amp.gain.setValueAtTime(0.0001, at)
      amp.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + 0.012)
      amp.gain.exponentialRampToValueAtTime(0.0001, at + step * 0.85)
    }
    amp.gain.setValueAtTime(0.0001, start + duration)

    source.connect(filter)
    filter.connect(amp)
    amp.connect(ctx.destination)
    source.start(start)
    source.stop(start + duration + 0.05)
  } catch {
    // Ignore.
  }
}

/* ------------------------------------------------------------------ */
/* Game sounds                                                         */
/* ------------------------------------------------------------------ */

// Soft pop for incoming chat messages.
export function playPop() {
  tone({ freq: 520, slideTo: 720, duration: 0.09, type: 'sine', gain: 0.05 })
}

// Bright two-note ding for a right guess (E5 -> B5).
// The self variant is higher and richer so your own solve stands out.
export function playCorrect(self = false) {
  if (self) {
    tone({ freq: 659.25, duration: 0.16, type: 'triangle', gain: 0.075, attack: 0.005 })
    tone({ freq: 987.77, duration: 0.42, delay: 0.1, type: 'triangle', gain: 0.085, attack: 0.005 })
    tone({ freq: 987.77, duration: 0.42, delay: 0.1, type: 'sine', gain: 0.035, attack: 0.005 })
    tone({ freq: 1975.5, duration: 0.3, delay: 0.1, type: 'sine', gain: 0.022, attack: 0.005 })
    tone({ freq: 1318.5, duration: 0.34, delay: 0.2, type: 'triangle', gain: 0.045, attack: 0.005 })
    return
  }
  tone({ freq: 659.25, duration: 0.15, type: 'triangle', gain: 0.07, attack: 0.005 })
  tone({ freq: 987.77, duration: 0.36, delay: 0.09, type: 'triangle', gain: 0.075, attack: 0.005 })
  tone({ freq: 987.77, duration: 0.36, delay: 0.09, type: 'sine', gain: 0.025, attack: 0.005 })
}

// Friendly upward pop-chime when a player joins (C5 -> G5).
export function playJoin() {
  tone({ freq: 523.25, duration: 0.11, type: 'sine', gain: 0.06, attack: 0.008 })
  tone({ freq: 783.99, duration: 0.2, delay: 0.09, type: 'triangle', gain: 0.065, attack: 0.008 })
  tone({ freq: 783.99, duration: 0.2, delay: 0.09, type: 'sine', gain: 0.022, attack: 0.008 })
}

// Soft downward blip when a player leaves (G4 -> D4).
export function playLeave() {
  tone({ freq: 392, slideTo: 370, duration: 0.13, type: 'sine', gain: 0.05, attack: 0.01 })
  tone({ freq: 293.66, duration: 0.2, delay: 0.1, type: 'sine', gain: 0.048, attack: 0.01 })
}

// Clear two-tone attention chime for your turn to draw.
export function playYourTurn() {
  tone({ freq: 880, duration: 0.16, type: 'triangle', gain: 0.075, attack: 0.006 })
  tone({ freq: 1318.5, duration: 0.34, delay: 0.14, type: 'triangle', gain: 0.08, attack: 0.006 })
  tone({ freq: 1318.5, duration: 0.34, delay: 0.14, type: 'sine', gain: 0.03, attack: 0.006 })
  tone({ freq: 880, duration: 0.14, delay: 0.32, type: 'triangle', gain: 0.05, attack: 0.006 })
}

// Crisp woodblock click each second during the last 10 seconds.
// The urgent variant (last 5 seconds) is louder and a bit higher.
export function playTick(urgent = false) {
  const freq = urgent ? 1240 : 920
  const gain = urgent ? 0.055 : 0.036
  tone({ freq, duration: 0.035, type: 'square', gain, attack: 0.002 })
  tone({ freq: freq * 0.5, duration: 0.045, type: 'triangle', gain: gain * 0.6, attack: 0.002 })
}

// Gentle double low buzz for the private "You're close" hint.
export function playBuzz() {
  tone({ freq: 170, slideTo: 145, duration: 0.11, type: 'sawtooth', gain: 0.035, attack: 0.015 })
  tone({ freq: 170, slideTo: 145, duration: 0.13, delay: 0.17, type: 'sawtooth', gain: 0.035, attack: 0.015 })
}

// Triumphant major chord fanfare plus a synthesized clap/cheer burst.
export function playApplause(duration = 1.5) {
  const notes = [523.25, 659.25, 783.99, 1046.5]
  notes.forEach((freq, index) => {
    tone({
      freq,
      duration: 0.5,
      delay: index * 0.07,
      type: 'triangle',
      gain: 0.06,
      attack: 0.008,
      vibrato: 5,
    })
    tone({
      freq: freq * 2,
      duration: 0.35,
      delay: index * 0.07,
      type: 'sine',
      gain: 0.018,
      attack: 0.008,
    })
  })
  // Final high top note.
  tone({ freq: 1567.98, duration: 0.6, delay: 0.3, type: 'triangle', gain: 0.06, attack: 0.008 })
  tone({ freq: 1046.5, duration: 0.7, delay: 0.3, type: 'triangle', gain: 0.04, attack: 0.008 })
  applauseNoise({ duration: Math.max(0.9, duration), delay: 0.05, gain: 0.055 })
}

// Crisp victory fanfare (short rising call, then a held major chord) with a
// filtered-noise applause burst. Safe when audio is muted or not started yet.
export function playVictory() {
  const call = [
    { freq: 392, at: 0, len: 0.12 },
    { freq: 523.25, at: 0.12, len: 0.12 },
    { freq: 659.25, at: 0.24, len: 0.12 },
    { freq: 783.99, at: 0.36, len: 0.2 },
  ]
  call.forEach((note) => {
    tone({
      freq: note.freq,
      duration: note.len,
      delay: note.at,
      type: 'triangle',
      gain: 0.085,
      attack: 0.006,
    })
    tone({
      freq: note.freq,
      duration: note.len,
      delay: note.at,
      type: 'sine',
      gain: 0.032,
      attack: 0.006,
    })
  })

  const chordAt = 0.58
  const chordLen = 0.85
  ;[523.25, 659.25, 783.99, 1046.5].forEach((freq) => {
    tone({
      freq,
      duration: chordLen,
      delay: chordAt,
      type: 'triangle',
      gain: 0.055,
      attack: 0.012,
    })
    tone({
      freq: freq * 2,
      duration: chordLen * 0.7,
      delay: chordAt,
      type: 'sine',
      gain: 0.018,
      attack: 0.012,
    })
  })
  tone({ freq: 1567.98, duration: 0.55, delay: chordAt + 0.06, type: 'sine', gain: 0.034, attack: 0.01 })
  applauseNoise({ duration: 1.8, delay: 0.05, gain: 0.05 })
}

export function isMuted() {
  return muted
}

export function setMuted(value) {
  muted = Boolean(value)
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0')
  } catch {
    // Ignore storage errors.
  }
  if (!muted) unlockAudio()
  return muted
}

export function toggleMuted() {
  return setMuted(!muted)
}
