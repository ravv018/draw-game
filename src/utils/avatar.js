// Avatar options and storage helpers. Shared by the builder and the join screen.

export const AVATAR_STORAGE_KEY = 'draw-game:avatar'

export const AVATAR_COLORS = [
  '#ffd7b5',
  '#f4c19a',
  '#e0a878',
  '#c88a5a',
  '#a66a3f',
  '#7d4b2b',
  '#ffb3c1',
  '#ffd166',
  '#b8e986',
  '#7bdff2',
  '#b6a6ff',
  '#f7a8ff',
]

export const EYES_OPTIONS = [
  { id: 'dots', label: 'Dots' },
  { id: 'happy', label: 'Happy' },
  { id: 'wide', label: 'Wide' },
  { id: 'wink', label: 'Wink' },
]

export const MOUTH_OPTIONS = [
  { id: 'smile', label: 'Smile' },
  { id: 'grin', label: 'Grin' },
  { id: 'o', label: 'Oh!' },
  { id: 'flat', label: 'Flat' },
]

export const ACCESSORY_OPTIONS = [
  { id: 'none', label: 'None' },
  { id: 'cap', label: 'Cap' },
  { id: 'crown', label: 'Crown' },
  { id: 'shades', label: 'Shades' },
  { id: 'headband', label: 'Headband' },
  { id: 'party', label: 'Party Hat' },
]

export const DEFAULT_AVATAR = Object.freeze({
  color: AVATAR_COLORS[0],
  eyes: 'dots',
  mouth: 'smile',
  accessory: 'none',
})

function hasOption(options, value) {
  return options.some((option) => option.id === value)
}

export function normalizeAvatar(value) {
  const source = value && typeof value === 'object' ? value : {}
  return {
    color: AVATAR_COLORS.includes(source.color) ? source.color : DEFAULT_AVATAR.color,
    eyes: hasOption(EYES_OPTIONS, source.eyes) ? source.eyes : DEFAULT_AVATAR.eyes,
    mouth: hasOption(MOUTH_OPTIONS, source.mouth) ? source.mouth : DEFAULT_AVATAR.mouth,
    accessory: hasOption(ACCESSORY_OPTIONS, source.accessory)
      ? source.accessory
      : DEFAULT_AVATAR.accessory,
  }
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)]
}

export function randomAvatar() {
  return {
    color: pick(AVATAR_COLORS),
    eyes: pick(EYES_OPTIONS).id,
    mouth: pick(MOUTH_OPTIONS).id,
    accessory: pick(ACCESSORY_OPTIONS).id,
  }
}

export function readStoredAvatar() {
  try {
    const raw = window.localStorage.getItem(AVATAR_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_AVATAR }
    return normalizeAvatar(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_AVATAR }
  }
}

export function saveStoredAvatar(avatar) {
  try {
    window.localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify(normalizeAvatar(avatar)))
  } catch {
    // Private mode can block storage. The avatar still works for this session.
  }
}
