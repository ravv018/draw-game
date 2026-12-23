import { useEffect, useState } from 'react'
import Avatar from './Avatar.jsx'

const ROUND_OPTIONS = [2, 3, 5, 7]
const TIME_OPTIONS = [45]
const MAX_PLAYER_OPTIONS = [4, 6, 8, 10, 12]
const WORD_COUNT_OPTIONS = [2, 3, 4]
const HINT_OPTIONS = [0, 1, 2, 3]
const LANGUAGES = ['English', 'Hinglish-Fun']
const MODE_VALUES = {
  Classic: 'classic',
  Chaos: 'chaos',
  Imposter: 'imposter',
  'Pass the Prompt': 'passPrompt',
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

export default function RoomLobby({
  room,
  youId,
  connected,
  onLeave,
  onChangeSettings,
  onStart,
}) {
  const [copied, setCopied] = useState('')
  const [customText, setCustomText] = useState(
    () => (room.settings.customWords ?? []).join(', '),
  )

  const isHost = room.hostId === youId
  const enoughPlayers = room.players.length >= 2
  const settings = room.settings ?? {}
  const imposterNeedsMore = (settings.mode ?? 'classic') === 'imposter' && room.players.length < 3

  // A fresh room starts with its own custom word text.
  useEffect(() => {
    setCustomText((room.settings.customWords ?? []).join(', '))
  }, [room.code])

  const update = (patch) => {
    if (!isHost) return
    onChangeSettings({
      rounds: settings.rounds,
      drawTime: settings.drawTime,
      maxPlayers: settings.maxPlayers,
      wordCountChoices: settings.wordCountChoices,
      hintsCount: settings.hintsCount,
      language: settings.language,
      useCustomWordsOnly: settings.useCustomWordsOnly,
      ...patch,
    })
  }

  const copyText = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(label)
      setTimeout(() => setCopied(''), 1800)
    } catch {
      setCopied('')
    }
  }

  const customWords = settings.customWords ?? []

  return (
    <section className="panel room-panel">
      <div className="room-header">
        <div>
          <span className="room-label">Room code</span>
          <strong className="room-code">{room.code}</strong>
        </div>
        <button type="button" className="button secondary compact" onClick={onLeave}>
          Leave Room
        </button>
      </div>

      <div className="copy-row">
        <button
          type="button"
          className="button secondary compact copy-button"
          onClick={() => copyText(room.code, 'code')}
        >
          {copied === 'code' ? 'Copied!' : 'Copy code'}
        </button>
        <button
          type="button"
          className="button secondary compact copy-button"
          onClick={() => copyText(inviteLink(room.code), 'link')}
        >
          {copied === 'link' ? 'Copied!' : 'Copy invite link'}
        </button>
      </div>

      <p className="hint">
        {connected
          ? 'Share the link or code so friends can join from their phone.'
          : 'Reconnecting to the server…'}
      </p>

      <div className="settings-grid">
        <label className="settings-field">
          <span>Mode</span>
          <select
            value={settings.mode ?? 'classic'}
            disabled={!isHost}
            onChange={(event) => update({ mode: event.target.value })}
          >
            {Object.entries(MODE_VALUES).map(([label, value]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label className="settings-field">
          <span>Rounds</span>
          <select
            value={settings.rounds}
            disabled={!isHost}
            onChange={(event) => update({ rounds: Number(event.target.value) })}
          >
            {ROUND_OPTIONS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>

        <label className="settings-field">
          <span>Draw time</span>
          <select
            value={settings.drawTime}
            disabled={!isHost}
            onChange={(event) => update({ drawTime: Number(event.target.value) })}
          >
            {TIME_OPTIONS.map((value) => (
              <option key={value} value={value}>
                {value}s
              </option>
            ))}
          </select>
        </label>

        <label className="settings-field">
          <span>Max players</span>
          <select
            value={settings.maxPlayers ?? 8}
            disabled={!isHost}
            onChange={(event) => update({ maxPlayers: Number(event.target.value) })}
          >
            {MAX_PLAYER_OPTIONS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>

        <label className="settings-field">
          <span>Word choices</span>
          <select
            value={settings.wordCountChoices ?? 3}
            disabled={!isHost}
            onChange={(event) => update({ wordCountChoices: Number(event.target.value) })}
          >
            {WORD_COUNT_OPTIONS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>

        <label className="settings-field">
          <span>Hints</span>
          <select
            value={settings.hintsCount ?? 2}
            disabled={!isHost}
            onChange={(event) => update({ hintsCount: Number(event.target.value) })}
          >
            {HINT_OPTIONS.map((value) => (
              <option key={value} value={value}>
                {value === 0 ? 'None' : value}
              </option>
            ))}
          </select>
        </label>

        <label className="settings-field">
          <span>Word list</span>
          <select
            value={settings.language ?? 'English'}
            disabled={!isHost}
            onChange={(event) => update({ language: event.target.value })}
          >
            {LANGUAGES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="settings-field custom-words">
        <span>Custom words (comma separated)</span>
        <textarea
          rows={2}
          value={customText}
          disabled={!isHost}
          placeholder="pizza, rocket, chai"
          onChange={(event) => {
            setCustomText(event.target.value)
            update({ customWords: event.target.value })
          }}
        />
        <span className="muted">
          {customWords.length > 0
            ? `${customWords.length} custom word${customWords.length === 1 ? '' : 's'} added`
            : 'Leave empty to use the built-in list'}
        </span>
      </label>

      <label className="checkbox-field">
        <input
          type="checkbox"
          checked={Boolean(settings.useCustomWordsOnly)}
          disabled={!isHost || customWords.length < 3}
          onChange={(event) => update({ useCustomWordsOnly: event.target.checked })}
        />
        <span>Use only custom words (needs 3 or more)</span>
      </label>

      <div>
        <span className="room-label">Players ({room.players.length})</span>
        <ul className="player-chips">
          {room.players.map((player) => (
            <li
              key={player.id}
              className={`player-chip ${player.connected ? '' : 'is-offline'}`}
            >
              <Avatar avatar={player.avatar} size={26} />
              <span className="player-name">
                {player.name}
                {player.id === youId ? ' (you)' : ''}
              </span>
              {player.isHost ? <span className="badge">Host</span> : null}
              {player.connected ? null : <span className="muted">offline</span>}
            </li>
          ))}
        </ul>
      </div>

      {isHost ? (
        <>
          <button
            type="button"
            className="button primary start-button"
            onClick={onStart}
            disabled={!enoughPlayers || imposterNeedsMore || !connected}
          >
            Start Game
          </button>
          {enoughPlayers ? null : (
            <p className="hint">You need at least 2 players to start.</p>
          )}
          {imposterNeedsMore ? (
            <p className="hint">Imposter requires at least 3 players ({room.players.length}/3 joined).</p>
          ) : null}
        </>
      ) : (
        <p className="hint waiting">Waiting for the host to start the game…</p>
      )}
    </section>
  )
}
