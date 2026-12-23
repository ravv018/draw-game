import express from 'express'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Server } from 'socket.io'
import { WORDS, HINGLISH_WORDS } from './words.js'

const PORT = process.env.PORT || 3001
const HOST = '0.0.0.0'
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DIST_DIR = path.resolve(__dirname, '../dist')
const INDEX_HTML = path.join(DIST_DIR, 'index.html')
const HAS_DIST = existsSync(INDEX_HTML)

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CODE_LENGTH = 5
const MAX_NAME_LENGTH = 16
const MAX_CHAT_LENGTH = 120
const MAX_CHAT_HISTORY = 60
const MAX_STROKES = 20000

const MIN_PLAYERS = 2
const CHOOSE_MS = 15000
const ROUND_END_MS = 5000
const GRACE_MS = 15000
const ROUND_OPTIONS = [2, 3, 5, 7]
const TIME_OPTIONS = [45]
const PROMPT_MS = 18000
const VOTING_MS = 15000
const MAX_PLAYER_OPTIONS = [4, 6, 8, 10, 12]
const WORD_COUNT_OPTIONS = [2, 3, 4]
const HINT_OPTIONS = [0, 1, 2, 3]
const LANGUAGES = ['English', 'Hinglish-Fun']
const MAX_CUSTOM_WORDS = 200
const MAX_CUSTOM_WORD_LENGTH = 40
const REACTION_COOLDOWN_MS = 1200
const PASS_PROMPT_HINTS = 3
const CHAOS_MODIFIERS = [
  {
    id: 'mirror',
    name: 'Mirror Draw',
    description: 'Your strokes mirror across the center of the canvas.',
  },
  {
    id: 'blackout',
    name: 'Blackout Flash',
    description: 'The canvas goes dark and only flashes visible every few seconds.',
  },
  {
    id: 'invisible_ink',
    name: 'Invisible Ink',
    description: "Only the drawer can't see their strokes after a second. Guessers see everything.",
  },
  {
    id: 'one_line',
    name: 'One Line',
    description: "You get one continuous stroke—don't lift your finger or mouse!",
  },
]

// Avatar options. Keep these in sync with src/components/Avatar.jsx.
const AVATAR_COLORS = [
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
const AVATAR_EYES = ['dots', 'happy', 'wide', 'wink']
const AVATAR_MOUTHS = ['smile', 'grin', 'o', 'flat']
const AVATAR_ACCESSORIES = ['none', 'cap', 'crown', 'shades', 'headband', 'party']
const DEFAULT_AVATAR = {
  color: AVATAR_COLORS[0],
  eyes: 'dots',
  mouth: 'smile',
  accessory: 'none',
}

// Score rules.
const GUESS_BASE_MIN = 150
const GUESS_BASE_MAX = 450
const SPEED_BONUS = [75, 40, 20]
// Drawer points scale with how many eligible guessers solved the word.
const DRAWER_BASE_POINTS = 180
const DRAWER_ROOM_SCALE = 15
const DRAWER_ROOM_SCALE_MAX = 6
const DRAWER_POINTS_CAP = 240
const FLAG_PENALTY = 100
const STREAK_BONUS = 25
const STREAK_BONUS_CAP = 100
const MAX_GALLERY = 6
const MAX_SNAPSHOT_LENGTH = 3_000_000
// How long a drawer can stay offline before the turn is skipped.
const DRAWER_OFFLINE_SKIP_MS = 2500

const app = express()

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    rooms: rooms.size,
  })
})

// Serve the built client when it exists (single-service Render deploy).
// Added before Socket.io and /api routes only as static assets; the API
// routes and Socket.io below are matched first.
if (HAS_DIST) {
  app.use(express.static(DIST_DIR))
}

const httpServer = createServer(app)

const io = new Server(httpServer, {
  cors: { origin: true },
  maxHttpBufferSize: 5e6,
})

/**
 * rooms: Map<code, room>
 *
 * room = {
 *   code,
 *   hostId,                       // playerId of the host
 *   players: Map<playerId, {
 *     id, socketId, name, score, connected, graceTimer
 *   }>,
 *   strokes: [{ x0, y0, x1, y1, color, size }],
 *   phase: 'lobby' | 'choosing' | 'drawing' | 'roundEnd' | 'gameEnd',
 *   settings: { rounds, drawTime },
 *   turnOrder: playerId[],
 *   turnIndex,
 *   currentRound,
 *   currentDrawerId,
 *   currentWord,
 *   wordChoices: string[],
 *   guessedPlayers: Set<playerId>,
 *   revealed: Set<index>,
 *   hintsRevealed,
 *   phaseEndsAt,
 *   turnScoreChanges: Map<playerId, number>,
 *   usedWords: Set<string>,
 *   chat: [{ id, kind, playerId, name, text, at }],
 *   chatSeq,
 * }
 */
const rooms = new Map()

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function makeRoomCode() {
  let code = ''
  do {
    code = ''
    for (let i = 0; i < CODE_LENGTH; i += 1) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]
    }
  } while (rooms.has(code))
  return code
}

function makePlayerId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

function sanitizeName(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH)
}

function sanitizeAvatar(value) {
  return {
    color: AVATAR_COLORS.includes(value?.color) ? value.color : DEFAULT_AVATAR.color,
    eyes: AVATAR_EYES.includes(value?.eyes) ? value.eyes : DEFAULT_AVATAR.eyes,
    mouth: AVATAR_MOUTHS.includes(value?.mouth) ? value.mouth : DEFAULT_AVATAR.mouth,
    accessory: AVATAR_ACCESSORIES.includes(value?.accessory)
      ? value.accessory
      : DEFAULT_AVATAR.accessory,
  }
}

function normalizeCode(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase()
}

function normalizeWord(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Lowercase, no accents, letters only: "Café!" and "cafe" compare equal. */
function normalizeGuess(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function shuffle(list) {
  const copy = [...list]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function clamp01(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return null
  return Math.min(1, Math.max(0, number))
}

function sanitizeId(value) {
  const id = String(value ?? '')
    .trim()
    .slice(0, 40)
  return id.length > 0 ? id : null
}

function makePaintId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

function sanitizeColor(value) {
  const color = String(value ?? '')
  if (color.length === 0 || color.length > 32) return null
  return color
}

function sanitizeStroke(payload) {
  const x0 = clamp01(payload?.x0)
  const y0 = clamp01(payload?.y0)
  const x1 = clamp01(payload?.x1)
  const y1 = clamp01(payload?.y1)
  if (x0 === null || y0 === null || x1 === null || y1 === null) return null

  const size = Number(payload?.size)
  const color = sanitizeColor(payload?.color)
  if (!Number.isFinite(size) || !color) return null

  const alpha = Number(payload?.alpha)

  return {
    type: 'stroke',
    strokeId: sanitizeId(payload?.strokeId) ?? makePaintId(),
    x0,
    y0,
    x1,
    y1,
    color,
    size: Math.min(120, Math.max(1, size)),
    alpha: Number.isFinite(alpha) ? Math.min(1, Math.max(0.05, alpha)) : 1,
  }
}

function sanitizeFill(payload) {
  const x = clamp01(payload?.x)
  const y = clamp01(payload?.y)
  const color = sanitizeColor(payload?.color)
  if (x === null || y === null || !color) return null

  return {
    type: 'fill',
    strokeId: sanitizeId(payload?.strokeId) ?? makePaintId(),
    x,
    y,
    color,
  }
}

/** Edit distance, used for the private "Close!" hint. */
function editDistance(a, b) {
  const left = String(a ?? '')
  const right = String(b ?? '')
  if (left === right) return 0
  if (left.length === 0) return right.length
  if (right.length === 0) return left.length

  let previous = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost)
    }
    previous = current
  }
  return previous[right.length]
}

function isCloseGuess(guess, word) {
  if (!word || word.length < 4) return false
  if (!guess || guess === word) return false

  const distance = editDistance(guess, word)
  if (distance > 0 && distance <= 2) return true

  // Also catch guesses that start or end the same way, e.g. "rbbit" for "rabbit".
  if (guess.length >= 3 && word.length >= 3) {
    const head = guess.slice(0, 2)
    const tail = guess.slice(-2)
    if (word.startsWith(head) || word.endsWith(tail)) {
      return distance <= 3
    }
  }

  return false
}

function sanitizeCustomWords(value) {
  const list = Array.isArray(value)
    ? value
    : String(value ?? '').split(',')

  const seen = new Set()
  const words = []
  for (const entry of list) {
    const word = String(entry ?? '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .replace(/[^a-z0-9 \-']/g, '')
      .trim()
      .slice(0, MAX_CUSTOM_WORD_LENGTH)
    if (!word || seen.has(word)) continue
    seen.add(word)
    words.push(word)
    if (words.length >= MAX_CUSTOM_WORDS) break
  }
  return words
}

/** Word list for a room: language list plus the host's custom words. */
function wordPool(room) {
  const base = room.settings.language === 'Hinglish-Fun' ? HINGLISH_WORDS : WORDS
  const custom = room.settings.customWords ?? []
  if (room.settings.useCustomWordsOnly && custom.length >= 3) return custom
  return custom.length > 0 ? [...base, ...custom] : base
}

function applySettings(room, payload) {
  const settings = room.settings

  const rounds = Number(payload?.rounds)
  if (ROUND_OPTIONS.includes(rounds)) settings.rounds = rounds

  const drawTime = Number(payload?.drawTime)
  if (TIME_OPTIONS.includes(drawTime)) settings.drawTime = drawTime

  const maxPlayers = Number(payload?.maxPlayers)
  if (MAX_PLAYER_OPTIONS.includes(maxPlayers)) {
    settings.maxPlayers = Math.max(maxPlayers, MIN_PLAYERS)
  }

  const wordCountChoices = Number(payload?.wordCountChoices)
  if (WORD_COUNT_OPTIONS.includes(wordCountChoices)) {
    settings.wordCountChoices = wordCountChoices
  }

  const hintsCount = Number(payload?.hintsCount)
  if (HINT_OPTIONS.includes(hintsCount)) settings.hintsCount = hintsCount

  if (LANGUAGES.includes(payload?.language)) settings.language = payload.language

  if (payload?.customWords !== undefined) {
    settings.customWords = sanitizeCustomWords(payload.customWords)
  }

  if (typeof payload?.useCustomWordsOnly === 'boolean') {
    settings.useCustomWordsOnly = payload.useCustomWordsOnly
  }

  const modes = ['classic', 'chaos', 'imposter', 'passPrompt']
  if (modes.includes(payload?.mode)) settings.mode = payload.mode

  // Never lock the room into a pool that is too small to play.
  if (settings.useCustomWordsOnly && settings.customWords.length < 3) {
    settings.useCustomWordsOnly = false
  }
  if (settings.maxPlayers < MIN_PLAYERS) settings.maxPlayers = MIN_PLAYERS
}

function containsWord(guess, word) {
  if (!word || !guess) return false
  if (guess.includes(word)) return true
  return guess.length >= 3 && word.includes(guess)
}

function addScore(room, playerId, points, note) {
  const player = room.players.get(playerId)
  if (!player || !points) return
  player.score += points
  room.turnScoreChanges.set(playerId, (room.turnScoreChanges.get(playerId) ?? 0) + points)
  if (note) {
    const notes = room.turnNotes.get(playerId) ?? []
    notes.push(note)
    room.turnNotes.set(playerId, notes)
  }
}

/**
 * Drawer points for a turn with `guessedCount` solvers.
 * Proportional to the share of eligible guessers who solved it, plus a small
 * room-size bonus, capped so fast/streak guessers still earn more.
 */
function drawerPointsFor(room, guessedCount) {
  if (guessedCount <= 0) return 0
  const eligible = Math.max(
    1,
    [...room.players.values()].filter((player) => player.id !== room.currentDrawerId).length,
  )
  const share = Math.min(1, guessedCount / eligible)
  const base = Math.round(DRAWER_BASE_POINTS * share)
  const roomScale = DRAWER_ROOM_SCALE * Math.min(guessedCount, DRAWER_ROOM_SCALE_MAX)
  return Math.min(DRAWER_POINTS_CAP, base + roomScale)
}

function activeGuessers(room) {
  return [...room.players.values()].filter(
    (player) => player.id !== room.currentDrawerId && player.connected,
  )
}

function flagThreshold(room) {
  const guessers = activeGuessers(room)
  return Math.max(1, Math.floor(guessers.length / 2) + 1)
}

function countFlags(room) {
  let count = 0
  for (const playerId of room.flags) {
    const player = room.players.get(playerId)
    if (player && player.connected && playerId !== room.currentDrawerId) count += 1
  }
  return count
}

function createRoom(hostPlayerId) {
  return {
    code: makeRoomCode(),
    hostId: hostPlayerId,
    players: new Map(),
    strokes: [],
    phase: 'lobby',
    settings: {
      rounds: 3,
      drawTime: 45,
      mode: 'classic',
      maxPlayers: 8,
      wordCountChoices: 3,
      hintsCount: 2,
      language: 'English',
      customWords: [],
      useCustomWordsOnly: false,
    },
    turnOrder: [],
    turnIndex: 0,
    currentRound: 0,
    currentDrawerId: null,
    currentWord: '',
    wordChoices: [],
    guessedPlayers: new Set(),
    revealed: new Set(),
    hintsRevealed: 0,
    phaseEndsAt: null,
    turnScoreChanges: new Map(),
    turnNotes: new Map(),
    flags: new Set(),
    reactions: [],
    reactionCooldown: new Map(),
    usedWords: new Set(),
    chat: [],
    chatSeq: 0,
    currentTurn: null,
    turnLog: [],
    gallery: [],
    awards: [],
    playAgainVotes: new Set(),
    imposterId: null,
    gameId: 0,
    currentModifier: null,
    chaosModifier: null,
    promptSubmissions: new Map(),
    promptAssignments: new Map(),
    promptAuthorByDrawer: new Map(),
    promptAuthorsAwarded: new Set(),
    promptPhaseEndsAt: null,
    votingVotes: new Map(),
    revealedImposterId: null,
  }
}

function getRoomOf(socket) {
  const code = socket.data.roomCode
  if (!code) return null
  return rooms.get(code) ?? null
}

function getPlayerOf(room, socket) {
  if (!room) return null
  return room.players.get(socket.data.playerId) ?? null
}

/* ------------------------------------------------------------------ */
/* Views                                                               */
/* ------------------------------------------------------------------ */

function playerList(room) {
  return [...room.players.values()].map((player) => ({
    id: player.id,
    name: player.name,
    isHost: player.id === room.hostId,
    score: player.score,
    streak: player.streak ?? 0,
    winStreak: player.winStreak ?? 0,
    connected: player.connected,
    avatar: player.avatar ?? DEFAULT_AVATAR,
  }))
}

function lobbyView(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    phase: room.phase,
    settings: { ...room.settings },
    players: playerList(room),
  }
}

function maskWord(room) {
  return room.currentWord
    .split('')
    .map((char, index) => {
      if (char === ' ') return '\u00a0'
      if (room.revealed.has(index)) return char
      return '_'
    })
    .join(' ')
}

function leaderboard(room) {
  return [...room.players.values()]
    .map((player) => ({
      id: player.id,
      name: player.name,
      score: player.score,
      isHost: player.id === room.hostId,
      connected: player.connected,
      avatar: player.avatar ?? DEFAULT_AVATAR,
      streak: player.streak ?? 0,
      winStreak: player.winStreak ?? 0,
    }))
    .sort((a, b) => b.score - a.score)
}

function buildState(room, viewerId) {
  const isDrawer = Boolean(room.currentDrawerId) && room.currentDrawerId === viewerId
  const drawer = room.currentDrawerId ? room.players.get(room.currentDrawerId) : null

  let wordPattern = ''
  if (room.phase === 'drawing') {
    wordPattern = maskWord(room)
  } else if (room.phase === 'roundEnd' || room.phase === 'gameEnd') {
    wordPattern = room.currentWord
  }

  return {
    code: room.code,
    you: viewerId,
    phase: room.phase,
    hostId: room.hostId,
    settings: { ...room.settings },
    currentRound: room.currentRound,
    totalRounds: room.settings.rounds,
    hideScores:
      room.phase !== 'lobby' &&
      room.phase !== 'gameEnd',
    turnOrder: [...room.turnOrder],
    turnIndex: room.turnIndex,
    currentDrawerId: room.currentDrawerId,
    currentDrawerName: drawer?.name ?? '',
    isDrawer,
    wordPattern,
    wordLength: room.currentWord.length,
    currentWord: isDrawer && room.phase === 'drawing' ? room.currentWord : '',
    revealedWord: room.phase === 'roundEnd' || room.phase === 'gameEnd' ? room.currentWord : '',
    wordChoices: isDrawer && room.phase === 'choosing' ? [...room.wordChoices] : [],
    guessedPlayerIds: [...room.guessedPlayers],
    phaseEndsAt: room.phaseEndsAt,
    players: playerList(room),
    leaderboard: leaderboard(room),
    mode: room.settings.mode ?? 'classic',
    gameId: room.gameId ?? 0,
    currentModifier: room.currentModifier ?? null,
    isImposter: viewerId === room.imposterId,
    imposterRevealedId: room.revealedImposterId ?? null,
    votingVotes: Object.fromEntries(room.votingVotes ?? new Map()),
    promptSubmitted: (room.promptSubmissions ?? new Map()).has(viewerId),
    promptPhaseEndsAt: room.promptPhaseEndsAt ?? null,
    turnScoreChanges: Object.fromEntries(room.turnScoreChanges),
    turnNotes: Object.fromEntries(room.turnNotes),
    flagCount: room.phase === 'drawing' ? countFlags(room) : 0,
    flagNeeded: room.phase === 'drawing' ? flagThreshold(room) : 0,
    youFlagged: room.flags.has(viewerId),
    chat: room.chat,
    awards: room.phase === 'gameEnd' ? room.awards : [],
    gallery: room.phase === 'gameEnd' ? room.gallery : [],
    playAgainVotes: room.phase === 'gameEnd' ? Array.from(room.playAgainVotes) : [],
    playAgainTotal: room.phase === 'gameEnd' ? onlinePlayers(room).length : 0,
  }
}

function broadcastLobby(room) {
  io.to(room.code).emit('lobby:update', lobbyView(room))
}

function broadcastState(room) {
  for (const player of room.players.values()) {
    if (!player.connected) continue
    io.to(player.socketId).emit('game:state', buildState(room, player.id))
  }
}

function broadcastAll(room) {
  broadcastLobby(room)
  broadcastState(room)
}

function pushChat(room, message) {
  room.chatSeq += 1
  room.chat.push({ id: room.chatSeq, at: Date.now(), ...message })
  if (room.chat.length > MAX_CHAT_HISTORY) {
    room.chat.splice(0, room.chat.length - MAX_CHAT_HISTORY)
  }
}

function systemChat(room, text) {
  pushChat(room, { kind: 'system', name: '', playerId: null, text })
}

/* ------------------------------------------------------------------ */
/* Room membership                                                     */
/* ------------------------------------------------------------------ */

function clearGrace(player) {
  if (player.graceTimer) {
    clearTimeout(player.graceTimer)
    player.graceTimer = null
  }
}

function promoteHost(room) {
  if (room.players.has(room.hostId)) return
  const nextHost =
    [...room.players.values()].find((player) => player.connected) ??
    [...room.players.values()][0]
  if (nextHost) {
    room.hostId = nextHost.id
    console.log(`[room] ${room.code} new host: ${nextHost.name}`)
  }
}

function onlinePlayers(room) {
  return [...room.players.values()].filter((player) => player.connected)
}

/** Drop votes from players who are no longer online. */
function prunePlayAgainVotes(room) {
  const online = onlinePlayers(room)
  const ids = new Set(online.map((player) => player.id))
  for (const id of [...room.playAgainVotes]) {
    if (!ids.has(id)) room.playAgainVotes.delete(id)
  }
  return online
}

/** Start the next game only when every online player voted ready. */
function tryStartPlayAgain(room) {
  if (room.phase !== 'gameEnd') return false
  const online = prunePlayAgainVotes(room)
  if (online.length < MIN_PLAYERS) return false
  if (room.settings.mode === 'imposter' && online.length < 3) return false
  if (!online.every((player) => room.playAgainVotes.has(player.id))) return false
  return startGame(room)
}

function resetToLobby(room, reason) {
  room.playAgainVotes.clear()
  room.phase = 'lobby'
  room.phaseEndsAt = null
  room.currentDrawerId = null
  room.currentWord = ''
  room.wordChoices = []
  room.guessedPlayers.clear()
  room.revealed.clear()
  room.hintsRevealed = 0
  room.turnScoreChanges.clear()
  room.turnNotes.clear()
  room.flags.clear()
  room.currentModifier = null
  room.chaosModifier = null
  room.promptAssignments.clear()
  room.promptAuthorByDrawer.clear()
  room.promptAuthorsAwarded.clear()
  room.turnOrder = []
  room.turnIndex = 0
  room.currentRound = 0
  room.currentTurn = null
  room.turnLog = []
  room.gallery = []
  room.awards = []
  for (const player of room.players.values()) {
    player.score = 0
    player.streak = 0
    player.winStreak = 0
  }
  if (reason) systemChat(room, reason)
  room.strokes.length = 0
  io.to(room.code).emit('draw:clear')
  broadcastAll(room)
}

function removePlayer(room, playerId) {
  const player = room.players.get(playerId)
  if (!player) return

  clearGrace(player)
  room.players.delete(playerId)
  room.playAgainVotes.delete(playerId)
  room.guessedPlayers.delete(playerId)
  room.flags.delete(playerId)
  room.turnScoreChanges.delete(playerId)
  room.turnNotes.delete(playerId)

  const removedIndex = room.turnOrder.indexOf(playerId)
  if (removedIndex !== -1) {
    room.turnOrder.splice(removedIndex, 1)
    if (removedIndex < room.turnIndex) {
      room.turnIndex -= 1
    } else if (removedIndex === room.turnIndex) {
      // Stay on the seat before the removed one, so the next turn lands right.
      room.turnIndex = Math.max(-1, removedIndex - 1)
    }
  }

  if (room.players.size === 0) {
    room.strokes.length = 0
    rooms.delete(room.code)
    console.log(`[room] deleted empty room ${room.code}`)
    return
  }

  promoteHost(room)
  systemChat(room, `${player.name} left the game.`)
  io.to(room.code).emit('player:left', { name: player.name })

  const inGame = room.phase !== 'lobby'

  if (inGame && room.players.size < MIN_PLAYERS) {
    resetToLobby(room, 'Not enough players. Back to the lobby.')
    return
  }

  if (
    (room.phase === 'choosing' || room.phase === 'drawing') &&
    room.currentDrawerId === playerId
  ) {
    endTurn(room)
    return
  }

  if (room.phase === 'drawing' && everyoneGuessed(room)) {
    endTurn(room)
    return
  }

  if (room.phase === 'drawing' && room.turnIndex >= room.turnOrder.length) {
    endTurn(room)
    return
  }

  if (room.phase === 'gameEnd' && tryStartPlayAgain(room)) return

  broadcastAll(room)
}

function leavingRoom(socket) {
  const room = getRoomOf(socket)
  const player = getPlayerOf(room, socket)

  socket.data.roomCode = undefined
  socket.data.playerId = undefined
  if (!room) return

  socket.leave(room.code)
  if (player) {
    removePlayer(room, player.id)
  } else {
    broadcastAll(room)
  }
}

function attachPlayerToRoom(socket, room, player) {
  clearGrace(player)
  if (!room.players.has(player.id)) {
    room.players.set(player.id, player)
  }
  player.socketId = socket.id
  player.connected = true
  player.disconnectedAt = null

  socket.data.roomCode = room.code
  socket.data.playerId = player.id
  socket.data.name = player.name

  socket.join(room.code)
  return player
}

/* ------------------------------------------------------------------ */
/* Game loop                                                           */
/* ------------------------------------------------------------------ */

function pickWordChoices(room) {
  const pool = wordPool(room)
  const wanted = Math.max(2, room.settings.wordCountChoices ?? 3)

  let available = pool.filter((word) => !room.usedWords.has(word))
  if (available.length < wanted) {
    room.usedWords.clear()
    available = [...pool]
  }
  return shuffle(available).slice(0, wanted)
}

/** Moves turnIndex to the next seat that still has a player. False means game over. */
function nextSeat(room) {
  let guard = 0
  const limit = room.turnOrder.length + 1

  while (guard < limit) {
    guard += 1
    room.turnIndex += 1

    if (room.turnIndex >= room.turnOrder.length) {
      room.turnIndex = 0
      room.currentRound += 1
      if (room.currentRound > room.settings.rounds) return false
    }

    const seatId = room.turnOrder[room.turnIndex]
    if (seatId && room.players.has(seatId)) return true
  }

  return false
}

function startPrompting(room) {
  room.phase = 'prompting'
  room.promptSubmissions.clear()
  room.promptAssignments.clear()
  room.promptPhaseEndsAt = Date.now() + PROMPT_MS
  broadcastState(room)
}

function finalizePrompts(room) {
  const players = [...room.players.keys()]
  const submissions = players.map((id) => room.promptSubmissions.get(id) || '')
  const pool = wordPool(room)
  const entries = submissions.map((text, index) => ({
    text: text && text.trim()
      ? text.trim().toLowerCase().slice(0, 40)
      : pool[Math.floor(Math.random() * pool.length)],
    authorId: players[index],
  }))

  const shuffled = shuffle([...entries])
  const assignments = new Map()
  const authorByDrawer = new Map()
  const used = new Set()
  const drawerOrder = shuffle([...players])
  for (const drawerId of drawerOrder) {
    let idx = shuffled.findIndex((entry, i) => !used.has(i) && entry.authorId !== drawerId)
    if (idx === -1) idx = shuffled.findIndex((entry, i) => !used.has(i))
    if (idx === -1) break
    used.add(idx)
    assignments.set(drawerId, shuffled[idx].text)
    authorByDrawer.set(drawerId, shuffled[idx].authorId)
  }

  room.promptAssignments = assignments
  room.promptAuthorByDrawer = authorByDrawer
  room.promptAuthorsAwarded = new Set()
  room.phase = 'lobby'
  room.promptPhaseEndsAt = null
  room.turnOrder = shuffle(players)
  room.turnIndex = 0
  room.currentRound = 1
  broadcastState(room)
  startChoosing(room)
}

function startVoting(room) {
  room.phase = 'voting'
  room.votingVotes.clear()
  room.phaseEndsAt = Date.now() + VOTING_MS
  broadcastState(room)
}

function finalizeVoting(room) {
  room.revealedImposterId = room.imposterId
  // award bonus to correct voters
  for (const [voterId, targetId] of room.votingVotes) {
    if (targetId === room.imposterId) {
      const player = room.players.get(voterId)
      if (player) addScore(room, voterId, 100, '+100 · imposter found')
    }
  }
  room.phase = 'gameEnd'
  room.phaseEndsAt = null
  // compute awards etc
  room.awards = computeAwards(room.turnLog)
  const winner = leaderboard(room)[0]
  for (const player of room.players.values()) {
    if (winner && player.id === winner.id) player.winStreak = (player.winStreak ?? 0) + 1
    else player.winStreak = 0
  }
  systemChat(room, `Imposter revealed: ${room.players.get(room.imposterId)?.name ?? 'unknown'}`)
  broadcastState(room)
}

function startChoosing(room) {
  if (room.players.size < MIN_PLAYERS) {
    resetToLobby(room, 'Not enough players.')
    return
  }

  if (room.turnOrder.length === 0) {
    room.turnOrder = [...room.players.keys()]
    room.turnIndex = 0
  }

  // Skip seats that are no longer in the room.
  const seatId = room.turnOrder[room.turnIndex]
  if (!seatId || !room.players.has(seatId)) {
    if (!nextSeat(room)) {
      endGame(room)
      return
    }
  }

  room.currentDrawerId = room.turnOrder[room.turnIndex]
  room.phase = 'choosing'
  room.currentWord = ''
  if (room.settings.mode === 'passPrompt') {
    const assigned = room.promptAssignments.get(room.currentDrawerId)
    room.wordChoices = assigned ? [assigned] : pickWordChoices(room)
  } else {
    room.wordChoices = pickWordChoices(room)
  }
  room.guessedPlayers.clear()
  room.revealed.clear()
  room.hintsRevealed = 0
  room.turnScoreChanges.clear()
  room.turnNotes.clear()
  room.flags.clear()
  room.phaseEndsAt = Date.now() + CHOOSE_MS

  broadcastState(room)
}

function startDrawing(room, word) {
  const chosen = String(word ?? '').trim()
  if (!chosen || !room.wordChoices.includes(chosen)) return
  if (room.phase !== 'choosing') return

  room.currentWord = chosen
  room.wordChoices = []
  room.usedWords.add(chosen)
  room.phase = 'drawing'
  // Chaos keeps the same single modifier for the whole match.
  room.currentModifier = room.settings.mode === 'chaos' ? room.chaosModifier : null
  if (room.settings.mode === 'chaos' && !room.currentModifier) {
    room.chaosModifier = CHAOS_MODIFIERS[Math.floor(Math.random() * CHAOS_MODIFIERS.length)]
    room.currentModifier = room.chaosModifier
  }
  room.guessedPlayers.clear()
  room.revealed.clear()
  room.hintsRevealed = 0
  room.turnScoreChanges.clear()
  room.turnNotes.clear()
  room.flags.clear()
  room.phaseEndsAt = Date.now() + room.settings.drawTime * 1000
  room.currentTurn = {
    drawerId: room.currentDrawerId,
    drawerName: room.players.get(room.currentDrawerId)?.name ?? '',
    word: chosen,
    startedAt: Date.now(),
    guesses: [],
  }

  room.strokes.length = 0
  io.to(room.code).emit('draw:clear')

  systemChat(room, `${room.players.get(room.currentDrawerId)?.name ?? 'The drawer'} is drawing now.`)
  broadcastState(room)
}

function revealHint(room) {
  const candidates = []
  room.currentWord.split('').forEach((char, index) => {
    if (char === ' ') return
    if (!room.revealed.has(index)) candidates.push(index)
  })
  // Never reveal the last remaining blank.
  if (candidates.length <= 1) return false

  const index = candidates[Math.floor(Math.random() * candidates.length)]
  room.revealed.add(index)
  room.hintsRevealed += 1
  return true
}

function everyoneGuessed(room) {
  const guessers = [...room.players.values()].filter(
    (player) => player.id !== room.currentDrawerId,
  )
  if (guessers.length === 0) return false
  return guessers.every((player) => room.guessedPlayers.has(player.id))
}

function endTurn(room) {
  if (room.phase === 'choosing') {
    // Nobody picked a word, so move on without a word reveal.
    room.wordChoices = []
    advanceTurn(room)
    return
  }
  if (room.phase !== 'drawing') return

  // Save this turn for the end-of-game awards.
  if (room.currentTurn) {
    room.turnLog.push({
      ...room.currentTurn,
      guessCount: room.currentTurn.guesses.length,
    })
    room.currentTurn = null
  }

  // A miss breaks the streak of every guesser who did not solve this turn.
  // The active drawer keeps their streak through their own drawing turn.
  for (const player of room.players.values()) {
    if (player.id === room.currentDrawerId) continue
    if (!room.guessedPlayers.has(player.id)) player.streak = 0
  }

  room.phase = 'roundEnd'
  room.phaseEndsAt = Date.now() + ROUND_END_MS
  broadcastState(room)
}

function advanceTurn(room) {
  if (room.phase !== 'roundEnd' && room.phase !== 'choosing') return

  room.currentWord = ''
  room.flags.clear()

  if (!nextSeat(room)) {
    if (room.settings.mode === 'imposter') {
      startVoting(room)
    } else if (room.settings.mode === 'passPrompt') {
      endGame(room)
    } else {
      endGame(room)
    }
    return
  }

  if (room.settings.mode === 'passPrompt' && room.turnIndex === 0 && room.currentRound > 1) {
    startPrompting(room)
    return
  }
  startChoosing(room)
}

function formatSeconds(ms) {
  return `${(Math.max(0, ms) / 1000).toFixed(1)}s`
}

function computeAwards(turnLog) {
  const awards = []

  // Fastest Guesser: shortest time to a correct guess in the whole game.
  const bestGuesses = new Map()
  for (const turn of turnLog) {
    for (const guess of turn.guesses ?? []) {
      const previous = bestGuesses.get(guess.playerId)
      if (!previous || guess.ms < previous.ms) {
        bestGuesses.set(guess.playerId, { name: guess.name, ms: guess.ms })
      }
    }
  }
  let fastest = null
  for (const entry of bestGuesses.values()) {
    if (!fastest || entry.ms < fastest.ms) fastest = entry
  }
  if (fastest) {
    awards.push({
      id: 'fastest',
      icon: '⚡',
      title: 'Fastest Guesser',
      name: fastest.name,
      detail: `Correct in ${formatSeconds(fastest.ms)}`,
    })
  }

  // Most Misunderstood Artist: zero-guess turns first, then fewest total guesses.
  const drawerStats = new Map()
  for (const turn of turnLog) {
    const id = turn.drawerId
    const stats = drawerStats.get(id) ?? {
      name: turn.drawerName,
      totalGuesses: 0,
      zeroTurns: 0,
    }
    stats.totalGuesses += turn.guessCount ?? 0
    if ((turn.guessCount ?? 0) === 0) stats.zeroTurns += 1
    drawerStats.set(id, stats)
  }
  const drawers = [...drawerStats.values()]
  if (drawers.length > 0) {
    const zeroDrawers = drawers
      .filter((drawer) => drawer.zeroTurns > 0)
      .sort((a, b) => b.zeroTurns - a.zeroTurns || a.totalGuesses - b.totalGuesses)
    if (zeroDrawers.length > 0) {
      const drawer = zeroDrawers[0]
      awards.push({
        id: 'misunderstood',
        icon: '🎨',
        title: 'Most Misunderstood Artist',
        name: drawer.name,
        detail: `${drawer.zeroTurns} turn${drawer.zeroTurns === 1 ? '' : 's'} with 0 guesses`,
      })
    } else {
      const drawer = [...drawers].sort((a, b) => a.totalGuesses - b.totalGuesses)[0]
      awards.push({
        id: 'misunderstood',
        icon: '🎨',
        title: 'Most Misunderstood Artist',
        name: drawer.name,
        detail: `Fewest guesses: ${drawer.totalGuesses}`,
      })
    }
  }

  // Speed Sketcher: drawer whose word was guessed fastest.
  const bestSketches = new Map()
  for (const turn of turnLog) {
    const times = (turn.guesses ?? []).map((guess) => guess.ms)
    if (times.length === 0) continue
    const min = Math.min(...times)
    const previous = bestSketches.get(turn.drawerId)
    if (!previous || min < previous.ms) {
      bestSketches.set(turn.drawerId, { name: turn.drawerName, ms: min })
    }
  }
  let sketcher = null
  for (const entry of bestSketches.values()) {
    if (!sketcher || entry.ms < sketcher.ms) sketcher = entry
  }
  if (sketcher) {
    awards.push({
      id: 'sketcher',
      icon: '✏️',
      title: 'Speed Sketcher',
      name: sketcher.name,
      detail: `Word guessed in ${formatSeconds(sketcher.ms)}`,
    })
  }

  return awards
}

function endGame(room) {
  room.playAgainVotes.clear()
  room.phase = 'gameEnd'
  room.phaseEndsAt = null
  room.currentDrawerId = null
  room.wordChoices = []
  room.guessedPlayers.clear()
  room.currentModifier = null
  room.currentTurn = null
  room.awards = computeAwards(room.turnLog)
  const winner = leaderboard(room)[0]
  // Back-to-back game wins: only the winner keeps a streak, everyone else resets.
  for (const player of room.players.values()) {
    if (winner && player.id === winner.id) {
      player.winStreak = (player.winStreak ?? 0) + 1
    } else {
      player.winStreak = 0
    }
  }
  systemChat(room, winner ? `Game over. ${winner.name} wins!` : 'Game over.')
  broadcastState(room)
}

function startGame(room) {
  const connectedPlayers = [...room.players.values()].filter((player) => player.connected)
  if (connectedPlayers.length < MIN_PLAYERS) return false
  if (room.settings.mode === 'imposter' && connectedPlayers.length < 3) return false

  for (const player of room.players.values()) {
    player.score = 0
    player.streak = 0
  }

  room.phase = 'lobby'
  room.playAgainVotes.clear()
  room.currentTurn = null
  room.turnLog = []
  room.gallery = []
  room.awards = []
  room.turnScoreChanges.clear()
  room.turnNotes.clear()
  room.flags.clear()
  room.guessedPlayers.clear()
  room.revealed.clear()
  room.hintsRevealed = 0
  room.currentDrawerId = null
  room.currentWord = ''
  room.wordChoices = []
  room.phaseEndsAt = null
  room.usedWords.clear()
  room.chat = []
  room.chatSeq = 0
  room.turnOrder = shuffle(connectedPlayers.map((player) => player.id))
  room.turnIndex = 0
  room.currentRound = 1

  room.imposterId = room.settings.mode === 'imposter'
    ? connectedPlayers[Math.floor(Math.random() * connectedPlayers.length)].id
    : null
  room.revealedImposterId = null
  room.votingVotes.clear()
  room.promptSubmissions.clear()
  room.promptAssignments.clear()
  room.promptAuthorByDrawer.clear()
  room.promptAuthorsAwarded.clear()
  room.gameId = (room.gameId ?? 0) + 1
  room.chaosModifier =
    room.settings.mode === 'chaos'
      ? CHAOS_MODIFIERS[Math.floor(Math.random() * CHAOS_MODIFIERS.length)]
      : null
  room.currentModifier = null

  room.strokes.length = 0
  io.to(room.code).emit('draw:clear')
  systemChat(room, 'The game started. Good luck!')

  if (room.settings.mode === 'passPrompt') {
    startPrompting(room)
  } else {
    startChoosing(room)
  }
  return true
}

function tickRoom(room, now) {
  if (room.phase === 'prompting') {
    if (!room.promptPhaseEndsAt) return
    if (now >= room.promptPhaseEndsAt) {
      finalizePrompts(room)
    }
    return
  }
  if (room.phase === 'voting') {
    if (!room.phaseEndsAt) return
    if (now >= room.phaseEndsAt) {
      finalizeVoting(room)
    }
    return
  }
  if (!room.phaseEndsAt) return

  // A drawer left or stayed offline for too long: skip the turn safely.
  if (room.phase === 'choosing' || room.phase === 'drawing') {
    const drawer = room.currentDrawerId ? room.players.get(room.currentDrawerId) : null
    if (!drawer) {
      endTurn(room)
      return
    }
    if (!drawer.connected && drawer.disconnectedAt) {
      if (now - drawer.disconnectedAt > DRAWER_OFFLINE_SKIP_MS) {
        endTurn(room)
        return
      }
    }
  }

  if (room.phase === 'choosing') {
    if (now >= room.phaseEndsAt) {
      const autoWord = room.wordChoices[0]
      if (autoWord) {
        startDrawing(room, autoWord)
      } else {
        startChoosing(room)
      }
    }
    return
  }

  if (room.phase === 'drawing') {
    if (now >= room.phaseEndsAt) {
      endTurn(room)
      return
    }

    const total = room.settings.drawTime * 1000
    const remaining = room.phaseEndsAt - now
    const elapsedRatio = 1 - remaining / total

    // Spread the allowed hints over the turn, e.g. 2 hints at 33% and 66%.
    const hintsCount =
      room.settings.mode === 'passPrompt'
        ? PASS_PROMPT_HINTS
        : (room.settings.hintsCount ?? 2)
    if (room.hintsRevealed < hintsCount) {
      const nextHint = room.hintsRevealed + 1
      const threshold = nextHint / (hintsCount + 1)
      if (elapsedRatio >= threshold && revealHint(room)) {
        broadcastState(room)
      }
    }
    return
  }

  if (room.phase === 'roundEnd') {
    if (now >= room.phaseEndsAt) {
      advanceTurn(room)
    }
  }
}

setInterval(() => {
  const now = Date.now()
  for (const room of rooms.values()) {
    tickRoom(room, now)
  }
}, 400).unref?.()

/* ------------------------------------------------------------------ */
/* Socket handlers                                                     */
/* ------------------------------------------------------------------ */

io.on('connection', (socket) => {
  console.log(`[socket] connected: ${socket.id}`)

  socket.on('lobby:create', (payload, ack) => {
    const name = sanitizeName(payload?.name)
    if (!name) {
      ack?.({ ok: false, error: 'Enter a nickname first.' })
      return
    }

    leavingRoom(socket)

    const playerId = makePlayerId()
    const room = createRoom(playerId)
    rooms.set(room.code, room)

    const player = {
      id: playerId,
      socketId: socket.id,
      name,
      score: 0,
      streak: 0,
      winStreak: 0,
      avatar: sanitizeAvatar(payload?.avatar),
      connected: true,
      graceTimer: null,
    }
    room.players.set(playerId, player)
    attachPlayerToRoom(socket, room, player)

    console.log(`[room] ${room.code} created by ${name} (${socket.id})`)

    ack?.({ ok: true, room: lobbyView(room), playerId })
    broadcastAll(room)
    socket.emit('draw:history', { strokes: room.strokes })
  })

  socket.on('lobby:join', (payload, ack) => {
    const name = sanitizeName(payload?.name)
    const code = normalizeCode(payload?.code)

    if (!name) {
      ack?.({ ok: false, error: 'Enter a nickname first.' })
      return
    }

    const room = rooms.get(code)
    if (!room) {
      ack?.({ ok: false, error: 'Room not found. Check the code.' })
      return
    }

    if (room.players.size >= room.settings.maxPlayers) {
      ack?.({ ok: false, error: 'This room is full.' })
      return
    }

    leavingRoom(socket)

    const playerId = makePlayerId()
    const player = {
      id: playerId,
      socketId: socket.id,
      name,
      score: 0,
      streak: 0,
      winStreak: 0,
      avatar: sanitizeAvatar(payload?.avatar),
      connected: true,
      graceTimer: null,
    }
    room.players.set(playerId, player)
    attachPlayerToRoom(socket, room, player)

    // A late joiner can guess right away and gets a seat in the rotation.
    if (
      (room.phase === 'choosing' || room.phase === 'drawing' || room.phase === 'roundEnd') &&
      !room.turnOrder.includes(playerId)
    ) {
      room.turnOrder.push(playerId)
    }

    systemChat(room, `${name} joined the room.`)
    console.log(`[room] ${code} joined by ${name} (${socket.id})`)

    ack?.({ ok: true, room: lobbyView(room), playerId })
    // Everyone gets the new player list. The joiner also gets the current
    // game:state (masked word blanks while drawing) and the drawing history.
    broadcastAll(room)
    socket.emit('draw:history', { strokes: room.strokes })
    socket.to(room.code).emit('player:joined', { name })
  })

  socket.on('lobby:rejoin', (payload, ack) => {
    const code = normalizeCode(payload?.code)
    const playerId = String(payload?.playerId ?? '')
    const name = sanitizeName(payload?.name ?? payload?.nickname)

    const room = rooms.get(code)
    if (!room) {
      ack?.({ ok: false, error: 'That room is gone.' })
      return
    }

    const player = room.players.get(playerId)
    if (!player) {
      ack?.({ ok: false, error: 'That seat is gone.' })
      return
    }

    if (name) player.name = name
    if (payload?.avatar !== undefined) player.avatar = sanitizeAvatar(payload.avatar)

    // A duplicate reconnect must never remove the seat first.
    const alreadySeated =
      socket.data.roomCode === room.code && socket.data.playerId === player.id
    if (!alreadySeated) {
      leavingRoom(socket)
    }

    // The fresh socket takes over the old seat, score and turn included.
    attachPlayerToRoom(socket, room, player)
    console.log(`[room] ${room.code} rejoined by ${player.name} (${socket.id})`)

    ack?.({ ok: true, room: lobbyView(room), playerId: player.id })
    broadcastAll(room)
    socket.emit('draw:history', { strokes: room.strokes })
  })

  socket.on('lobby:leave', (ack) => {
    leavingRoom(socket)
    ack?.({ ok: true })
  })

  socket.on('lobby:settings', (payload, ack) => {
    const room = getRoomOf(socket)
    const player = getPlayerOf(room, socket)
    if (!room || !player) {
      ack?.({ ok: false, error: 'You are not in a room.' })
      return
    }
    if (room.hostId !== player.id) {
      ack?.({ ok: false, error: 'Only the host can change the settings.' })
      return
    }
    if (room.phase !== 'lobby') {
      ack?.({ ok: false, error: 'Settings are locked during a game.' })
      return
    }

    const rounds = Number(payload?.rounds)
    const drawTime = Number(payload?.drawTime)
    if (ROUND_OPTIONS.includes(rounds)) room.settings.rounds = rounds
    if (TIME_OPTIONS.includes(drawTime)) room.settings.drawTime = drawTime

    applySettings(room, payload)

    broadcastAll(room)
    ack?.({ ok: true })
  })

  socket.on('game:start', (ack) => {
    const room = getRoomOf(socket)
    const player = getPlayerOf(room, socket)
    if (!room || !player) {
      ack?.({ ok: false, error: 'You are not in a room.' })
      return
    }
    if (room.hostId !== player.id) {
      ack?.({ ok: false, error: 'Only the host can start the game.' })
      return
    }
    if (room.phase !== 'lobby' && room.phase !== 'gameEnd') {
      ack?.({ ok: false, error: 'The game already runs.' })
      return
    }

    const connectedPlayers = [...room.players.values()].filter((player) => player.connected)
    if (room.settings.mode === 'imposter' && connectedPlayers.length < 3) {
      ack?.({ ok: false, error: 'Imposter mode needs at least 3 players.' })
      return
    }

    const started = startGame(room)
    if (!started) {
      ack?.({ ok: false, error: `You need at least ${MIN_PLAYERS} players.` })
      return
    }
    ack?.({ ok: true })
  })

  socket.on('game:chooseWord', (payload) => {
    const room = getRoomOf(socket)
    const player = getPlayerOf(room, socket)
    if (!room || !player) return
    if (room.phase !== 'choosing') return
    if (room.currentDrawerId !== player.id) return

    startDrawing(room, payload?.word)
  })

  socket.on('game:reset', (ack) => {
    const room = getRoomOf(socket)
    const player = getPlayerOf(room, socket)
    if (!room || !player) {
      ack?.({ ok: false, error: 'You are not in a room.' })
      return
    }
    if (room.hostId !== player.id) {
      ack?.({ ok: false, error: 'Only the host can stop the game.' })
      return
    }
    resetToLobby(room)
    ack?.({ ok: true })
  })

  // Any player can vote ready for the next game from the end screen.
  // The new game starts only when every online player is ready.
  socket.on('game:playAgain', (ack) => {
    const room = getRoomOf(socket)
    const player = getPlayerOf(room, socket)
    if (!room || !player) {
      ack?.({ ok: false, error: 'You are not in a room.' })
      return
    }
    if (room.phase !== 'gameEnd') {
      ack?.({ ok: false, error: 'The game is not over yet.' })
      return
    }

    const online = prunePlayAgainVotes(room)
    if (online.length < MIN_PLAYERS) {
      ack?.({ ok: false, error: `You need at least ${MIN_PLAYERS} players.` })
      return
    }

    if (room.playAgainVotes.has(player.id)) {
      room.playAgainVotes.delete(player.id)
    } else {
      room.playAgainVotes.add(player.id)
    }

    ack?.({ ok: true, ready: room.playAgainVotes.has(player.id) })

    if (tryStartPlayAgain(room)) return
    broadcastState(room)
  })

  // Any player can send the room back to the lobby from the end screen.
  socket.on('lobby:return', (ack) => {
    const room = getRoomOf(socket)
    const player = getPlayerOf(room, socket)
    if (!room || !player) {
      ack?.({ ok: false, error: 'You are not in a room.' })
      return
    }
    if (room.phase !== 'gameEnd') {
      ack?.({ ok: false, error: 'The game is not over yet.' })
      return
    }
    resetToLobby(room)
    ack?.({ ok: true })
  })

  socket.on('chat:message', (payload, ack) => {
    const room = getRoomOf(socket)
    const player = getPlayerOf(room, socket)
    if (!room || !player) {
      ack?.({ ok: false, error: 'You are not in a room.' })
      return
    }

    const text = String(payload?.text ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_CHAT_LENGTH)
    if (!text) {
      ack?.({ ok: false })
      return
    }

    const isDrawer = room.currentDrawerId === player.id
    const hasGuessed = room.guessedPlayers.has(player.id)
    const word = normalizeWord(room.currentWord)

    if (room.phase === 'drawing') {
      // The drawer must not write hints in chat.
      if (isDrawer) {
        ack?.({ ok: false, error: "You're drawing—no hints in chat!" })
        return
      }

      const guess = normalizeWord(text)

      // Players who already solved it must not spoil the word for others.
      if (hasGuessed) {
        if (containsWord(guess, word)) {
          ack?.({ ok: false, error: 'That word is hidden now.' })
          return
        }
        pushChat(room, {
          kind: 'chat',
          playerId: player.id,
          name: player.name,
          text,
        })
        ack?.({ ok: true })
        broadcastState(room)
        return
      }

      if (word && guess === word) {
        const now = Date.now()
        const total = room.settings.drawTime * 1000
        const remaining = Math.max(0, (room.phaseEndsAt ?? now) - now)
        const ratio = Math.min(1, Math.max(0, remaining / total))
        const order = room.guessedPlayers.size + 1
        const base = GUESS_BASE_MIN + Math.round(ratio * (GUESS_BASE_MAX - GUESS_BASE_MIN))
        const speedBonus = SPEED_BONUS[order - 1] ?? 0

        // A streak grows with each turn the player guesses correctly in a row.
        const elapsedMs = Math.max(0, now - (room.currentTurn?.startedAt ?? now))
        player.streak = (player.streak ?? 0) + 1
        const streak = player.streak
        const streakBonus =
          streak > 1 ? Math.min(STREAK_BONUS_CAP, STREAK_BONUS * (streak - 1)) : 0
        const points = base + speedBonus + streakBonus

        room.currentTurn?.guesses.push({ playerId: player.id, name: player.name, ms: elapsedMs })
        room.guessedPlayers.add(player.id)
        addScore(
          room,
          player.id,
          points,
          streak > 1
            ? `+${points} · guess #${order} · streak x${streak}`
            : `+${points} · guess #${order}`,
        )

        const drawer = room.players.get(room.currentDrawerId)
        if (drawer) {
          const solved = room.guessedPlayers.size
          const before = drawerPointsFor(room, solved - 1)
          const after = drawerPointsFor(room, solved)
          const bonus = after - before
          if (bonus > 0) {
            addScore(room, drawer.id, bonus, `+${bonus} · drawing (${solved} solved)`)
          }
        }

        pushChat(room, {
          kind: 'guess',
          playerId: player.id,
          name: player.name,
          text: `${player.name} guessed the word!`,
        })
        ack?.({ ok: true, correct: true, points, streak, streakBonus })
        room.flags.clear()

        if (room.settings.mode === 'passPrompt') {
          const authorId = room.promptAuthorByDrawer.get(room.currentDrawerId)
          if (authorId && !room.promptAuthorsAwarded.has(authorId)) {
            room.promptAuthorsAwarded.add(authorId)
            addScore(room, authorId, 50, '+50 · prompt guessed')
          }
        }

        if (everyoneGuessed(room)) {
          endTurn(room)
        } else {
          broadcastState(room)
        }
        return
      }

      // Never let a guesser print the word or a large part of it.
      if (word && containsWord(guess, word)) {
        ack?.({ ok: false, error: 'Do not write the word.' })
        return
      }

      // Very near misses get a private hint, not the answer.
      const normalizedGuess = normalizeGuess(text)
      const normalizedWord = normalizeGuess(word)
      if (normalizedWord && isCloseGuess(normalizedGuess, normalizedWord)) {
        ack?.({ ok: true, close: true })
        socket.emit('guess:close', {
          id: `close-${Date.now()}`,
          message: "Almost! You're close 👀",
          words: normalizedGuess.split(' ').length,
        })
        return
      }
    }

    pushChat(room, {
      kind: 'chat',
      playerId: player.id,
      name: player.name,
      text,
    })
    ack?.({ ok: true })
    broadcastState(room)
  })

  // Guessers vote to flag the drawer for writing text on the canvas.
  socket.on('game:flag', (ack) => {
    const room = getRoomOf(socket)
    const player = getPlayerOf(room, socket)
    if (!room || !player) {
      ack?.({ ok: false, error: 'You are not in a room.' })
      return
    }
    if (room.phase !== 'drawing') {
      ack?.({ ok: false, error: 'You can only flag during a drawing turn.' })
      return
    }
    if (room.currentDrawerId === player.id) {
      ack?.({ ok: false, error: 'You cannot flag yourself.' })
      return
    }
    if (room.flags.has(player.id)) {
      ack?.({ ok: false, error: 'You already flagged this drawing.' })
      return
    }

    room.flags.add(player.id)
    const needed = flagThreshold(room)
    const count = countFlags(room)

    if (count >= needed) {
      const drawer = room.players.get(room.currentDrawerId)
      if (drawer) {
        const lost = Math.min(FLAG_PENALTY, Math.max(0, drawer.score))
        if (lost > 0) {
          addScore(room, drawer.id, -lost, `-${lost} · flagged`)
        } else {
          const notes = room.turnNotes.get(drawer.id) ?? []
          notes.push('-0 · flagged')
          room.turnNotes.set(drawer.id, notes)
        }
      }
      systemChat(room, 'Drawing flagged for text/cheating.')
      room.flags.clear()
      ack?.({ ok: true, flagged: true })
      endTurn(room)
      return
    }

    ack?.({ ok: true, flagged: false, count, needed })
    broadcastState(room)
  })

  socket.on('game:submitPrompt', (payload, ack) => {
    const room = getRoomOf(socket)
    const player = getPlayerOf(room, socket)
    if (!room || !player) {
      ack?.({ ok: false, error: 'You are not in a room.' })
      return
    }
    if (room.phase !== 'prompting') {
      ack?.({ ok: false, error: 'Not in prompt phase.' })
      return
    }
    const text = String(payload?.text ?? '').trim().slice(0, 40)
    room.promptSubmissions.set(player.id, text)
    ack?.({ ok: true })
    // If everyone submitted, finalize early.
    if (room.promptSubmissions.size >= room.players.size) {
      finalizePrompts(room)
    } else {
      broadcastState(room)
    }
  })

  socket.on('game:voteImposter', (payload, ack) => {
    const room = getRoomOf(socket)
    const player = getPlayerOf(room, socket)
    if (!room || !player) {
      ack?.({ ok: false, error: 'You are not in a room.' })
      return
    }
    if (room.phase !== 'voting') {
      ack?.({ ok: false, error: 'Not in voting phase.' })
      return
    }
    const targetId = String(payload?.targetId ?? '')
    if (!room.players.has(targetId) || targetId === player.id) {
      ack?.({ ok: false, error: 'Invalid vote.' })
      return
    }
    room.votingVotes.set(player.id, targetId)
    ack?.({ ok: true })
    if (room.votingVotes.size >= room.players.size) {
      finalizeVoting(room)
    } else {
      broadcastState(room)
    }
  })

  socket.on('draw:history:request', () => {
    const room = getRoomOf(socket)
    if (!room) return
    socket.emit('draw:history', { strokes: room.strokes })
  })

  socket.on('draw:stroke', (payload) => {
    const room = getRoomOf(socket)
    const player = getPlayerOf(room, socket)
    if (!room || !player) return
    if (room.phase !== 'drawing') return
    if (room.currentDrawerId !== player.id) return
    if (room.strokes.length >= MAX_STROKES) return

    const stroke = sanitizeStroke(payload)
    if (!stroke) return

    room.strokes.push(stroke)
    socket.to(room.code).emit('draw:stroke', stroke)
  })

  socket.on('draw:fill', (payload) => {
    const room = getRoomOf(socket)
    const player = getPlayerOf(room, socket)
    if (!room || !player) return
    if (room.phase !== 'drawing') return
    if (room.currentDrawerId !== player.id) return
    if (room.strokes.length >= MAX_STROKES) return

    const fill = sanitizeFill(payload)
    if (!fill) return

    room.strokes.push(fill)
    socket.to(room.code).emit('draw:fill', fill)
  })

  // One undo removes the whole last drag on every screen.
  socket.on('draw:undo', () => {
    const room = getRoomOf(socket)
    const player = getPlayerOf(room, socket)
    if (!room || !player) return
    if (room.phase !== 'drawing') return
    if (room.currentDrawerId !== player.id) return

    let lastId = null
    for (let index = room.strokes.length - 1; index >= 0; index -= 1) {
      const strokeId = room.strokes[index]?.strokeId
      if (strokeId) {
        lastId = strokeId
        break
      }
    }
    if (!lastId) return

    room.strokes = room.strokes.filter((stroke) => stroke.strokeId !== lastId)
    io.to(room.code).emit('draw:undo', { strokeId: lastId })
  })

  // Quick reactions float over the canvas for everyone.
  socket.on('draw:reaction', (payload, ack) => {
    const room = getRoomOf(socket)
    const player = getPlayerOf(room, socket)
    if (!room || !player) {
      ack?.({ ok: false })
      return
    }
    if (room.phase !== 'drawing') {
      ack?.({ ok: false, error: 'You can only react while someone draws.' })
      return
    }

    const kind = payload?.kind === 'down' ? 'down' : payload?.kind === 'up' ? 'up' : null
    if (!kind) {
      ack?.({ ok: false })
      return
    }

    const now = Date.now()
    const last = room.reactionCooldown.get(player.id) ?? 0
    if (now - last < REACTION_COOLDOWN_MS) {
      ack?.({ ok: false, error: 'Easy there, one reaction at a time.' })
      return
    }
    room.reactionCooldown.set(player.id, now)

    const reaction = {
      id: makePaintId(),
      playerId: player.id,
      name: player.name,
      kind,
      at: now,
    }
    io.to(room.code).emit('draw:reaction', reaction)
    ack?.({ ok: true })
  })

  // The client sends a PNG of the finished drawing at the end of a turn.
  socket.on('draw:snapshot', (payload, ack) => {
    const room = getRoomOf(socket)
    const player = getPlayerOf(room, socket)
    if (!room || !player) {
      ack?.({ ok: false })
      return
    }
    if (room.phase !== 'roundEnd') {
      ack?.({ ok: false })
      return
    }

    const dataUrl = String(payload?.dataUrl ?? '')
    const isImage =
      dataUrl.startsWith('data:image/png;base64,') ||
      dataUrl.startsWith('data:image/jpeg;base64,')
    if (!isImage || dataUrl.length > MAX_SNAPSHOT_LENGTH) {
      ack?.({ ok: false })
      return
    }

    const key = `${room.currentRound}:${room.turnIndex}:${room.currentDrawerId}`
    if (room.gallery.some((item) => item.key === key)) {
      ack?.({ ok: false })
      return
    }

    const drawer = room.currentDrawerId ? room.players.get(room.currentDrawerId) : null
    room.gallery.push({
      key,
      id: key,
      round: room.currentRound,
      word: room.currentWord,
      drawerId: room.currentDrawerId,
      drawerName: drawer?.name ?? '',
      dataUrl,
      at: Date.now(),
    })
    if (room.gallery.length > MAX_GALLERY) {
      room.gallery.splice(0, room.gallery.length - MAX_GALLERY)
    }
    ack?.({ ok: true })
  })

  socket.on('draw:clear', () => {
    const room = getRoomOf(socket)
    const player = getPlayerOf(room, socket)
    if (!room || !player) return

    const allowed =
      (room.phase === 'drawing' && room.currentDrawerId === player.id) ||
      (room.phase !== 'drawing' && room.hostId === player.id)
    if (!allowed) return

    room.strokes.length = 0
    io.to(room.code).emit('draw:clear')
  })

  socket.on('disconnect', (reason) => {
    const room = getRoomOf(socket)
    const player = getPlayerOf(room, socket)

    socket.data.roomCode = undefined
    socket.data.playerId = undefined

    if (room && player && player.socketId === socket.id) {
      player.connected = false
      player.disconnectedAt = Date.now()
      player.socketId = null
      clearGrace(player)
      player.graceTimer = setTimeout(() => {
        player.graceTimer = null
        if (player.connected) return
        const liveRoom = rooms.get(room.code)
        if (!liveRoom) return
        removePlayer(liveRoom, player.id)
      }, GRACE_MS)

      // An offline player cannot be ready. Re-check the votes that remain.
      if (room.phase === 'gameEnd') {
        room.playAgainVotes.delete(player.id)
        if (tryStartPlayAgain(room)) return
      }

      broadcastAll(room)
    }

    console.log(`[socket] disconnected: ${socket.id} (${reason})`)
  })
})

/* ------------------------------------------------------------------ */
/* Server start                                                        */
/* ------------------------------------------------------------------ */

function getLocalIPv4Addresses() {
  const addresses = []
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        addresses.push(entry.address)
      }
    }
  }
  return addresses
}

// SPA fallback: any other GET (not /health, not /socket.io) gets index.html.
// Express 5 rejects app.get('*'), so use a GET-only fallback middleware.
if (HAS_DIST) {
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next()
    if (req.path.startsWith('/socket.io') || req.path.startsWith('/api')) return next()
    res.sendFile(INDEX_HTML)
  })
}

httpServer.listen(PORT, HOST, () => {
  console.log(`[server] listening on http://${HOST}:${PORT}`)
  console.log(`[server] health check: http://127.0.0.1:${PORT}/health`)

  const addresses = getLocalIPv4Addresses()
  if (addresses.length === 0) {
    console.log('[server] no local IPv4 address found')
  } else {
    for (const address of addresses) {
      console.log(`[server] local network: http://${address}:${PORT}`)
    }
  }
})
