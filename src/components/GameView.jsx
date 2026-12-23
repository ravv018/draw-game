import { useEffect, useRef, useState } from 'react'
import Avatar from './Avatar.jsx'
import CanvasBoard from './CanvasBoard.jsx'
import ThroneStage from './ThroneStage.jsx'
import {
  pulseCorrect,
  pulseLowTime,
  pulseWin,
  pulseYourTurn,
} from '../utils/haptics.js'
import {
  isMuted as isSoundMuted,
  playApplause,
  playBuzz,
  playCorrect,
  playPop,
  playTick,
  playVictory,
  playYourTurn,
  setMuted as setSoundMuted,
  unlockAudio,
} from '../utils/sounds.js'

function useTick(active) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [active])

  return now
}

function sortByScore(players) {
  return [...players].sort((a, b) => b.score - a.score)
}

function inviteLink(code) {
  try {
    const url = new URL(window.location.href)
    url.search = ''
    url.hash = ''
    url.searchParams.set('room', code)
    return url.toString()
  } catch {
    return code
  }
}

export default function GameView({
  game,
  socket,
  youId,
  connected,
  closeHint = null,
  onSendChat,
  onChooseWord,
  onFlag,
  onLeave,
  onStart,
  onReset,
}) {
  const [draft, setDraft] = useState('')
  const [promptDraft, setPromptDraft] = useState('')
  const [celebrate, setCelebrate] = useState(0)
  const [reactions, setReactions] = useState([])
  const [reactionLocked, setReactionLocked] = useState(false)
  const [soundMuted, setSoundMutedState] = useState(() => isSoundMuted())
  const [codeCopied, setCodeCopied] = useState(false)
  const feedRef = useRef(null)
  const canvasRef = useRef(null)
  const [modifierVisible, setModifierVisible] = useState(false)
  const modifierKeyRef = useRef('')
  const wasGuessedRef = useRef(false)
  const lowTickRef = useRef(-1)
  const reactionSeqRef = useRef(0)
  const lastChatIdRef = useRef(0)
  const prevPhaseRef = useRef(null)
  const snapshotSentRef = useRef('')

  const running =
    game.phase === 'choosing' ||
    game.phase === 'drawing' ||
    game.phase === 'roundEnd' ||
    game.phase === 'prompting' ||
    game.phase === 'voting'
  const now = useTick(running)
  const remainingMs = Math.max(0, (game.phaseEndsAt ?? 0) - now)
  const seconds = Math.ceil(remainingMs / 1000)

  const hasGuessed = game.guessedPlayerIds.includes(youId)
  const canDraw = game.phase === 'drawing' && game.isDrawer
  const drawerLocked = game.phase === 'drawing' && game.isDrawer
  const wordShown = game.isDrawer && game.currentWord ? game.currentWord : game.wordPattern
  const myDelta = game.turnScoreChanges[youId] ?? 0

  const timerClass = [
    'timer',
    game.phase === 'drawing' && seconds <= 5 ? 'is-danger' : '',
    game.phase === 'drawing' && seconds > 5 && seconds <= 10 ? 'is-warn' : '',
    game.phase !== 'drawing' && running ? 'is-quiet' : '',
  ]
    .filter(Boolean)
    .join(' ')

  useEffect(() => {
    const feed = feedRef.current
    if (feed) feed.scrollTop = feed.scrollHeight
  }, [game.chat.length, game.phase])

  // Show the Chaos modifier popup once for the whole match.
  useEffect(() => {
    if (game.phase !== 'drawing' || !game.currentModifier) {
      setModifierVisible(false)
      return undefined
    }
    const key = `${game.gameId ?? 0}:${game.currentModifier.id}`
    if (modifierKeyRef.current === key) return undefined
    modifierKeyRef.current = key
    setModifierVisible(true)
    const timer = setTimeout(() => setModifierVisible(false), 4800)
    return () => clearTimeout(timer)
  }, [game.phase, game.currentModifier, game.gameId])

  // Sounds for new chat lines and correct guesses.
  useEffect(() => {
    const chat = game.chat ?? []
    const last = chat[chat.length - 1]
    if (!last) {
      lastChatIdRef.current = 0
      return
    }
    const previous = lastChatIdRef.current
    if (previous === 0 || last.id < previous) {
      lastChatIdRef.current = last.id
      return
    }
    if (last.id > previous) {
      lastChatIdRef.current = last.id
      if (last.kind === 'chat') playPop()
      else if (last.kind === 'guess') playCorrect(last.playerId === youId)
    }
  }, [game.chat, youId])

  // Gentle buzz for the private "You're close" hint.
  useEffect(() => {
    if (closeHint) playBuzz()
  }, [closeHint])

  // Save a small JPEG of each finished drawing for the end-of-game gallery.
  // The drawer's canvas is the source of truth, so it sends first. Other
  // devices send a fallback a moment later in case the drawer left early.
  useEffect(() => {
    const previousPhase = prevPhaseRef.current
    prevPhaseRef.current = game.phase
    if (previousPhase !== 'drawing' || game.phase !== 'roundEnd') return

    const key = `${game.currentRound}:${game.turnIndex}:${game.currentDrawerId}`
    if (snapshotSentRef.current === key) return
    if (!socket?.connected) return

    let cancelled = false
    const timers = []

    const capture = (attempt, retry = false) => {
      if (cancelled || (!retry && snapshotSentRef.current === key)) return
      let dataUrl = ''
      try {
        dataUrl = canvasRef.current?.snapshot?.() ?? ''
      } catch {
        dataUrl = ''
      }
      if (!dataUrl || dataUrl.length > 3_000_000) return
      snapshotSentRef.current = key
      socket.emit('draw:snapshot', { dataUrl }, (res) => {
        if (res?.ok) return
        // A clash or a lost request: one more try is harmless because the
        // server keeps only the first snapshot for each turn.
        if (attempt < 1 && !cancelled) {
          timers.push(setTimeout(() => capture(attempt + 1, true), 700))
        }
      })
    }

    if (game.isDrawer) {
      capture(0)
    } else {
      timers.push(setTimeout(() => capture(0), 1200))
    }

    return () => {
      cancelled = true
      timers.forEach((timer) => clearTimeout(timer))
    }
  }, [
    game.phase,
    game.currentRound,
    game.turnIndex,
    game.currentDrawerId,
    game.isDrawer,
    socket,
  ])

  // Floating thumbs from every player.
  useEffect(() => {
    if (!socket) return

    const onReaction = (reaction) => {
      if (!reaction) return
      reactionSeqRef.current += 1
      const id = reaction.id ?? `reaction-${reactionSeqRef.current}`
      setReactions((list) => [...list.slice(-8), { ...reaction, id }])
      setTimeout(() => {
        setReactions((list) => list.filter((item) => item.id !== id))
      }, 2000)
    }

    socket.on('draw:reaction', onReaction)
    return () => socket.off('draw:reaction', onReaction)
  }, [socket])

  const sendReaction = (kind) => {
    if (!socket?.connected || reactionLocked || game.isDrawer) return
    setReactionLocked(true)
    setTimeout(() => setReactionLocked(false), 1300)
    socket.emit('draw:reaction', { kind }, () => {})
  }

  const toggleSound = () => {
    const next = !soundMuted
    setSoundMuted(next)
    setSoundMutedState(next)
    if (!next && socket?.connected) unlockAudio()
  }

  const copyRoomCode = async () => {
    const text = inviteLink(game.code)
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // Older browsers may block the clipboard. Show a prompt instead.
      try {
        window.prompt('Copy this invite link:', text)
      } catch {
        // Ignore.
      }
    }
    setCodeCopied(true)
    setTimeout(() => setCodeCopied(false), 1600)
  }

  // Your turn to draw.
  useEffect(() => {
    if (game.phase === 'choosing' && game.isDrawer) {
      playYourTurn()
      pulseYourTurn()
    }
  }, [game.phase, game.isDrawer, game.currentDrawerId])

  // Correct guess: pop animation and a short pulse.
  useEffect(() => {
    if (hasGuessed && !wasGuessedRef.current) {
      setCelebrate((value) => value + 1)
      pulseCorrect()
    }
    wasGuessedRef.current = hasGuessed
  }, [hasGuessed])

  // Last 10 seconds while drawing: tick for everyone each second.
  // The last 5 ticks are louder and higher, and only the drawer gets a pulse.
  useEffect(() => {
    if (game.phase !== 'drawing') {
      lowTickRef.current = -1
      return
    }
    if (seconds > 10) {
      lowTickRef.current = -1
      return
    }
    if (seconds <= 10 && seconds > 0 && lowTickRef.current !== seconds) {
      lowTickRef.current = seconds
      const urgent = seconds <= 5
      playTick(urgent)
      if (canDraw && urgent) pulseLowTime()
    }
  }, [game.phase, canDraw, seconds])

  // Round win: applause and fanfare for everyone, plus a pulse for winners.
  useEffect(() => {
    if (game.phase === 'roundEnd') {
      playApplause(1.1)
      if (myDelta > 0) pulseWin()
    }
  }, [game.phase, myDelta])

  const isWinner = game.phase === 'gameEnd' && game.leaderboard[0]?.id === youId
  useEffect(() => {
    if (isWinner) pulseWin()
  }, [isWinner])

  // Game win: full fanfare and clap burst.
  useEffect(() => {
    if (game.phase === 'gameEnd') playVictory()
  }, [game.phase])

  const submitGuess = (event) => {
    event.preventDefault()
    const text = draft.trim()
    if (!text) return
    onSendChat(text)
    setDraft('')
  }

  const placeholder =
    drawerLocked
      ? "You're drawing—no hints in chat!"
      : game.phase === 'drawing' && !hasGuessed
        ? 'Type your guess…'
        : game.phase === 'drawing' && hasGuessed
          ? 'You guessed it. Chat with the room…'
          : 'Say something…'

  const topThree = game.leaderboard.slice(0, 3)
  const restPlayers = game.leaderboard.slice(3)
  const hideScores = Boolean(game.hideScores)
  const stripPlayers = hideScores
    ? [...game.players].sort((a, b) => a.name.localeCompare(b.name))
    : sortByScore(game.players)
  const awards = game.awards ?? []
  const gallery = game.gallery ?? []
  const readyVotes = game.playAgainVotes ?? []
  const readyTotal = game.playAgainTotal ?? 0
  const readyCount = readyVotes.length
  const youReady = readyVotes.includes(youId)

  return (
    <div className={`game ${game.phase === 'gameEnd' ? 'is-end' : ''}`}>
      <div className="game-topbar">
        <div className="round-badge">
          <span className="round-label">Round</span>
          <strong>
            {game.currentRound}/{game.totalRounds}
          </strong>
        </div>

        <span className={`phase-pill is-${game.phase}`}>{game.phase === 'roundEnd' ? 'Reveal' : game.phase === 'gameEnd' ? 'Over' : game.phase}</span>

        <div className={timerClass} aria-live="off">
          {game.phase === 'gameEnd' ? 'End' : `${seconds}s`}
        </div>

        <button
          type="button"
          className={`room-pill ${codeCopied ? 'is-copied' : ''}`}
          onClick={copyRoomCode}
          aria-label={`Copy invite link for room ${game.code}`}
          title="Copy invite link"
        >
          <span className="room-pill-code">{codeCopied ? 'Copied!' : game.code}</span>
          <span className="room-pill-icon" aria-hidden="true">
            {codeCopied ? '✓' : '⧉'}
          </span>
        </button>

        <button
          type="button"
          className="button secondary compact sound-toggle"
          onClick={toggleSound}
          aria-pressed={soundMuted}
          aria-label={soundMuted ? 'Unmute sounds' : 'Mute sounds'}
          title={soundMuted ? 'Unmute sounds' : 'Mute sounds'}
        >
          <span aria-hidden="true">{soundMuted ? '🔇' : '🔊'}</span>
        </button>

        <button type="button" className="button secondary compact" onClick={onLeave}>
          Leave
        </button>
      </div>

      {game.phase === 'gameEnd' ? (
        <div className="game-end">
          <div className="end-confetti" aria-hidden="true">
            {Array.from({ length: 18 }, (_, index) => (
              <span key={index} style={{ '--i': String(index) }} />
            ))}
          </div>

          <h2 className="end-title">
            {isWinner ? 'You win! 🏆' : 'Final Scores'}
          </h2>

          <div className="throne-reveal">
            <ThroneStage topThree={topThree} youId={youId} />
            <div className="stage-curtains" aria-hidden="true">
              <span className="stage-curtain curtain-left" />
              <span className="stage-curtain curtain-right" />
            </div>
          </div>

          {restPlayers.length > 0 ? (
            <ol className="podium-rest">
              {restPlayers.map((player, index) => (
                <li key={player.id}>
                  <span className="rank">{index + 4}</span>
                  <Avatar avatar={player.avatar} size={24} />
                  <span className="podium-name">
                    {player.name}
                    {player.id === youId ? ' (you)' : ''}
                  </span>
                  <span className="podium-score">{player.score}</span>
                </li>
              ))}
            </ol>
          ) : null}

          {awards.length > 0 ? (
            <div className="awards">
              <h3 className="end-subtitle">Awards</h3>
              <ul className="award-list">
                {awards.map((award) => (
                  <li key={award.id} className="award-card">
                    <span className="award-icon" aria-hidden="true">
                      {award.icon}
                    </span>
                    <span className="award-body">
                      <span className="award-title">{award.title}</span>
                      <span className="award-name">{award.name}</span>
                      <span className="award-detail">{award.detail}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="gallery">
            <h3 className="end-subtitle">Drawing Gallery</h3>
            {gallery.length > 0 ? (
              <div className="gallery-grid">
                {gallery.map((item) => {
                  const isJpeg = item.dataUrl.startsWith('data:image/jpeg')
                  return (
                    <figure key={item.id} className="gallery-card">
                      <img
                        src={item.dataUrl}
                        alt={`Round ${item.round}: ${item.word}`}
                        loading="lazy"
                      />
                      <figcaption>
                        <span className="gallery-meta">
                          Round {item.round} · {item.word}
                          {item.drawerName ? ` · ${item.drawerName}` : ''}
                        </span>
                        <a
                          className="gallery-save"
                          href={item.dataUrl}
                          download={`drawing-round-${item.round}.${isJpeg ? 'jpg' : 'png'}`}
                        >
                          Save Drawing
                        </a>
                      </figcaption>
                    </figure>
                  )
                })}
              </div>
            ) : (
              <p className="overlay-note gallery-empty">No drawings saved this game.</p>
            )}
          </div>

          <div className="overlay-actions end-actions">
            <p
              className={`ready-badge ${readyCount > 0 ? 'is-active' : ''}`}
              role="status"
              aria-live="polite"
            >
              {readyCount}/{readyTotal} ready
            </p>
            <button
              type="button"
              className={`button compact ${youReady ? 'secondary' : 'primary'}`}
              onClick={onStart}
              disabled={!connected}
            >
              {youReady ? `Cancel Ready (${readyCount}/${readyTotal})` : 'Play Again'}
            </button>
            <button type="button" className="button secondary compact" onClick={onReset}>
              Back to Lobby
            </button>
          </div>
        </div>
      ) : game.phase === 'prompting' ? (
        <div className="prompt-phase">
          <h3>Submit a prompt</h3>
          <p className="overlay-note">You have {Math.ceil(((game.promptPhaseEndsAt ?? 0) - now) / 1000)}s</p>
          {game.promptSubmitted ? (
            <p className="overlay-note">Submitted! Waiting for others…</p>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault()
                const text = promptDraft.trim()
                if (!text) return
                socket?.emit('game:submitPrompt', { text }, () => {})
                setPromptDraft('')
              }}
            >
              <input
                type="text"
                value={promptDraft}
                onChange={(event) => setPromptDraft(event.target.value)}
                placeholder="Type a word or phrase"
                maxLength={40}
              />
              <button type="submit">Submit</button>
            </form>
          )}
        </div>
      ) : game.phase === 'voting' ? (
        <div className="voting-phase">
          <h3>Who is the Imposter?</h3>
          <p className="overlay-note">{Math.ceil(((game.phaseEndsAt ?? 0) - now) / 1000)}s left</p>
          {game.imposterRevealedId ? (
            <p className="overlay-title">Imposter: {game.players.find((p) => p.id === game.imposterRevealedId)?.name}</p>
          ) : (
            <ul>
              {game.players
                .filter((p) => p.id !== youId)
                .map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      disabled={game.votingVotes?.[youId]}
                      onClick={() => socket?.emit('game:voteImposter', { targetId: p.id }, () => {})}
                    >
                      {p.name}
                    </button>
                  </li>
                ))}
            </ul>
          )}
          {game.isImposter ? <p className="overlay-title">YOU ARE THE IMPOSTER</p> : null}
        </div>
      ) : (
        <>
          <div className="word-row">
            {game.isImposter ? (
              <span className="word-blanks">YOU ARE THE IMPOSTER</span>
            ) : null}
            {game.phase === 'choosing' ? (
              <span className="word-hint">
                {game.isDrawer
                  ? 'Pick a word to draw'
                  : `${game.currentDrawerName} is picking a word…`}
              </span>
            ) : null}

            {game.phase === 'drawing' ? (
              <>
                <span className="word-blanks" aria-label="Word to guess">
                  {wordShown}
                </span>
                <span className="word-hint">
                  {game.isDrawer ? 'You are drawing' : `${game.wordLength} letters`}
                </span>
              </>
            ) : null}

            {game.phase === 'roundEnd' ? (
              <span className="word-blanks">
                The word was <strong>{game.revealedWord}</strong>
              </span>
            ) : null}
          </div>

          {game.phase === 'drawing' && !game.isDrawer ? (
            <div className="action-row">
              <button
                type="button"
                className={`flag-button ${game.youFlagged ? 'is-flagged' : ''}`}
                onClick={onFlag}
                disabled={game.youFlagged || !connected}
                title="Report text or cheating on the canvas"
              >
                <span aria-hidden="true">🚩</span>
                {game.youFlagged
                  ? `Flagged ${game.flagCount}/${game.flagNeeded}`
                  : `Flag writing ${game.flagCount}/${game.flagNeeded}`}
              </button>
            </div>
          ) : null}

          <div className="stage">
            {modifierVisible && game.currentModifier && game.phase === 'drawing' ? (
              <div
                className="modifier-popup"
                role="status"
                onClick={() => setModifierVisible(false)}
              >
                <div className="modifier-card">
                  <p className="modifier-name">{game.currentModifier.name}</p>
                  <p className="modifier-desc">{game.currentModifier.description}</p>
                  <p className="modifier-dismiss">Tap to dismiss</p>
                </div>
              </div>
            ) : null}
            <CanvasBoard
              socket={socket}
              roomCode={game.code}
              canDraw={canDraw}
              isDrawer={Boolean(game.isDrawer)}
              modifier={game.phase === 'drawing' ? game.currentModifier : null}
              turnKey={`${game.currentRound}:${game.turnIndex}`}
              ref={canvasRef}
            />

            {game.phase === 'drawing' && !game.isDrawer ? (
              <div className="reaction-bar" role="group" aria-label="Drawing reactions">
                <button
                  type="button"
                  className="reaction-button"
                  title="Liked the drawing"
                  aria-label="Thumbs up"
                  disabled={!connected || reactionLocked}
                  onClick={() => sendReaction('up')}
                >
                  👍
                </button>
                <button
                  type="button"
                  className="reaction-button"
                  title="Did not like the drawing"
                  aria-label="Thumbs down"
                  disabled={!connected || reactionLocked}
                  onClick={() => sendReaction('down')}
                >
                  👎
                </button>
              </div>
            ) : null}

            <div className="reaction-layer" aria-live="polite">
              {reactions.map((reaction) => (
                <span
                  key={reaction.id}
                  className={`reaction-pop is-${reaction.kind === 'down' ? 'down' : 'up'}`}
                >
                  <span aria-hidden="true">{reaction.kind === 'down' ? '👎' : '👍'}</span>
                  <span className="reaction-name">{reaction.name}</span>
                </span>
              ))}
            </div>

            {celebrate > 0 && hasGuessed ? (
              <div className="confetti" key={celebrate} aria-hidden="true">
                {Array.from({ length: 10 }, (_, index) => (
                  <span key={index} style={{ '--i': String(index) }} />
                ))}
              </div>
            ) : null}

            {game.phase === 'choosing' ? (
              <div className="stage-overlay">
                {game.isDrawer ? (
                  <>
                    <p className="overlay-title">Pick a word</p>
                    <div className="word-choices">
                      {game.wordChoices.map((word) => (
                        <button
                          key={word}
                          type="button"
                          className="choice-button"
                          onClick={() => onChooseWord(word)}
                        >
                          {word}
                        </button>
                      ))}
                    </div>
                    <p className="overlay-note">Auto pick in {seconds}s</p>
                  </>
                ) : (
                  <>
                    <p className="overlay-title">
                      {game.currentDrawerName || 'The drawer'} is choosing a word
                    </p>
                    <p className="overlay-note">Get ready to guess</p>
                  </>
                )}
              </div>
            ) : null}

            {game.phase === 'roundEnd' ? (
              <div className="stage-overlay">
                <p className="overlay-title">
                  The word was <span className="reveal-word">“{game.revealedWord}”</span>
                </p>
                <ul className="turn-scores">
                  {game.players.map((player) => {
                    const delta = game.turnScoreChanges[player.id] ?? 0
                    const notes = game.turnNotes?.[player.id] ?? []
                    return (
                      <li key={player.id} className={delta < 0 ? 'is-negative' : ''}>
                        <div className="turn-score-main">
                          <span className="turn-score-name">{player.name}</span>
                          <span className={`delta ${delta < 0 ? 'is-negative' : delta > 0 ? 'is-positive' : ''}`}>
                            {delta > 0 ? '+' : ''}
                            {delta}
                          </span>
                        </div>
                        {notes.length > 0 ? (
                          <div className="turn-score-notes">{notes.join(' · ')}</div>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
                <p className="overlay-note">Next turn in {seconds}s</p>
              </div>
            ) : null}
          </div>

          <div className="game-columns">
            <div className="leaderboard-column flex flex-col gap-1.5 overflow-y-auto overflow-x-hidden min-w-0">
              <ol className="player-strip flex flex-col gap-1.5 overflow-y-auto overflow-x-hidden min-w-0">
                {stripPlayers.map((player, index) => {
                  const isDrawer = player.id === game.currentDrawerId
                  const guessed = game.guessedPlayerIds.includes(player.id)
                  const streak = player.streak ?? 0
                  const classes = [
                    'player-card',
                    isDrawer ? 'is-drawer' : '',
                    guessed ? 'is-guessed' : '',
                    player.connected ? '' : 'is-offline',
                    player.id === youId ? 'is-you' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')
                  return (
                    <li key={player.id} className={classes}>
                      <span
                        className={`rank-badge ${hideScores ? 'is-hidden' : `rank-${index + 1}`}`}
                        aria-label={hideScores ? 'Score hidden' : `Rank ${index + 1}`}
                      >
                        {hideScores ? '?' : index + 1}
                      </span>
                      <Avatar avatar={player.avatar} size={30} />
                      <span className="player-meta">
                        <span className="player-title">
                          <span className="player-name">
                            {player.name}
                            {player.id === youId ? ' (you)' : ''}
                          </span>
                          {streak >= 2 ? (
                            <span className="streak-badge" title={`${streak}x guess streak`}>
                              🔥 {streak}x
                            </span>
                          ) : null}
                        </span>
                        <span className="player-score">{hideScores ? '???' : player.score}</span>
                      </span>
                      <span className="player-marks" aria-hidden="true">
                        {isDrawer ? '✏️' : null}
                        {guessed ? '✅' : null}
                      </span>
                    </li>
                  )
                })}
              </ol>
            </div>
            <div className="chat-column">
          <div className="chat">
            <div className="chat-feed" ref={feedRef}>
              {game.chat.length === 0 ? (
                <p className="chat-empty">Chat and guesses appear here.</p>
              ) : null}

              {game.chat.map((message) =>
                message.kind === 'system' ? (
                  <p key={message.id} className="chat-line is-system">
                    {message.text}
                  </p>
                ) : message.kind === 'guess' ? (
                  <p key={message.id} className="chat-line is-guess">
                    <span aria-hidden="true">✅ </span>
                    {message.text}
                  </p>
                ) : (
                  <p key={message.id} className="chat-line">
                    <span className="chat-author">{message.name}:</span> {message.text}
                  </p>
                ),
              )}
            </div>

            {closeHint ? (
              <p className="close-toast" key={closeHint.id} role="status">
                {closeHint.message}
              </p>
            ) : null}
          </div>
            </div>
          </div>

          <div className="chat-bar">
            <form className="chat-input" onSubmit={submitGuess}>
              <input
                type="text"
                value={draft}
                maxLength={120}
                autoComplete="off"
                autoCorrect="off"
                enterKeyHint="send"
                placeholder={placeholder}
                aria-label="Guess or chat"
                disabled={drawerLocked || !connected}
                onChange={(event) => setDraft(event.target.value)}
              />
              <button
                type="submit"
                className="button secondary compact"
                disabled={drawerLocked || !draft.trim() || !connected}
              >
                Send
              </button>
            </form>
            {drawerLocked ? (
              <p className="chat-lock-note">You are drawing. Do not write hints in chat.</p>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}
