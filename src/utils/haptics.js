// Small safe wrapper around the Vibration API.
// iOS Safari has no navigator.vibrate, so every call must be a no-op there.

function canVibrate() {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function'
  )
}

export function vibrate(pattern) {
  if (!canVibrate()) return false
  try {
    return navigator.vibrate(pattern)
  } catch {
    return false
  }
}

// Your turn to draw.
export function pulseYourTurn() {
  return vibrate([80, 50, 80])
}

// Correct guess.
export function pulseCorrect() {
  return vibrate([50, 40, 100])
}

// Last seconds of the drawing timer.
export function pulseLowTime() {
  return vibrate(30)
}

// Round win or game win.
export function pulseWin() {
  return vibrate([60, 40, 60, 40, 120])
}
