import { useCallback, useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import GameView from './components/GameView.jsx'
import RoomLobby from './components/RoomLobby.jsx'
import { AvatarBuilder } from './components/Avatar.jsx'
import SketchdropLogo from './components/Logo.jsx'
import { readStoredAvatar, saveStoredAvatar } from './utils/avatar.js'
import { playJoin, playLeave, unlockAudio } from './utils/sounds.js'
import './App.css'

const SESSION_KEY = 'draw-game:session'

function readSession() {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const value = JSON.parse(raw)
    if (!value || typeof value !== 'object') return null
    return value
  } catch {
    return null
  }
}

function writeSession(data) {
  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(data))
  } catch {
    // Private mode can block storage. The game still works without it.
  }
}

function clearSession() {
  try {
    window.sessionStorage.removeItem(SESSION_KEY)
  } catch {
    // Ignore.
  }
}

function App() {
  const [socket, setSocket] = useState(null)
  const [connected, setConnected] = useState(false)
  const [socketId, setSocketId] = useState('')
  const [name, setName] = useState(() => readSession()?.nickname ?? '')
  const [avatar, setAvatar] = useState(() => readStoredAvatar())
  const [code, setCode] = useState('')
  const [room, setRoom] = useState(null)
  const [game, setGame] = useState(null)
  const [playerId, setPlayerId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [rejoining, setRejoining] = useState(false)
  const [privateMessages, setPrivateMessages] = useState([])
  const [closeHint, setCloseHint] = useState(null)
  const [pongAt, setPongAt] = useState('')
  const [sentAt, setSentAt] = useState('')
  const socketRef = useRef(null)

  // Phones only allow audio after a real gesture. Unlock on the first one.
  useEffect(() => {
    const unlock = () => unlockAudio()
    const options = { passive: true, once: true }
    window.addEventListener('pointerdown', unlock, options)
    window.addEventListener('touchstart', unlock, options)
    window.addEventListener('keydown', unlock, options)
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('touchstart', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [])

  useEffect(() => {
    // Same-origin in production (Render, HTTPS/WSS). In local Vite dev,
    // the Vite proxy forwards /socket.io to the backend on port 3001.
    const isViteDev =
      typeof window !== 'undefined' &&
      (window.location.port === '5173' || window.location.port === '4173')
    const live = io(isViteDev ? undefined : window.location.origin, {
      transports: ['websocket', 'polling'],
    })
    socketRef.current = live
    setSocket(live)

    const onConnect = () => {
      setConnected(true)
      setSocketId(live.id)

      // A refresh keeps the same seat: ask the server to give it back.
      const saved = readSession()
      if (saved?.roomCode && saved?.playerId) {
        setRejoining(true)
        live.emit(
          'lobby:rejoin',
          {
            code: saved.roomCode,
            playerId: saved.playerId,
            nickname: saved.nickname,
            avatar: readStoredAvatar(),
          },
          (res) => {
            setRejoining(false)
            if (res?.ok) {
              setRoom(res.room)
              setPlayerId(res.playerId)
              setCode(res.room.code)
            } else {
              clearSession()
              setRoom(null)
              setGame(null)
              setPlayerId('')
              setNotice(res?.error ?? 'Could not rejoin the room.')
            }
          },
        )
      }
    }

    const onDisconnect = () => {
      setConnected(false)
      setSocketId('')
    }

    live.on('connect', onConnect)
    live.on('disconnect', onDisconnect)
    live.on('lobby:update', (data) => setRoom(data))
    live.on('game:state', (data) => {
      setGame(data)
      // Private hints only live for the current drawing turn.
      if (data?.phase !== 'drawing') setPrivateMessages([])
    })
    live.on('chat:private', (data) => {
      if (!data?.text) return
      setPrivateMessages((list) => [
        ...list.slice(-20),
        { id: data.id ?? `private-${Date.now()}`, text: data.text },
      ])
    })
    live.on('guess:close', (data) => {
      setCloseHint({
        id: data?.id ?? `close-${Date.now()}`,
        message: data?.message ?? "Almost! You're close 👀",
      })
    })
    live.on('pong', (data) => {
      setPongAt(data?.timestamp ?? new Date().toISOString())
    })
    live.on('player:joined', () => playJoin())
    live.on('player:left', () => playLeave())

    return () => {
      live.off('connect', onConnect)
      live.off('disconnect', onDisconnect)
      live.off('lobby:update')
      live.off('game:state')
      live.off('chat:private')
      live.off('guess:close')
      live.off('pong')
      live.off('player:joined')
      live.off('player:left')
      live.disconnect()
      socketRef.current = null
      setSocket(null)
    }
  }, [])

  // Ask before a refresh or a closed tab throws the player out of a room.
  const roomCode = room?.code ?? ''
  useEffect(() => {
    if (!roomCode) return

    const warn = (event) => {
      event.preventDefault()
      event.returnValue = ''
      return ''
    }

    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [roomCode])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(timer)
  }, [notice])

  // The "close guess" toast floats for a moment, then fades.
  useEffect(() => {
    if (!closeHint) return
    const timer = setTimeout(() => setCloseHint(null), 2200)
    return () => clearTimeout(timer)
  }, [closeHint])

  // An invite link like ?room=ABCDE fills in the code for a new player.
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search)
      const invite = String(params.get('room') ?? '')
        .trim()
        .toUpperCase()
        .slice(0, 6)
      if (invite) setCode(invite)
    } catch {
      // Ignore a broken URL.
    }
  }, [])

  const remember = useCallback((nextCode, nickname, id) => {
    writeSession({ roomCode: nextCode, nickname, playerId: id })
  }, [])

  const updateAvatar = (nextAvatar) => {
    setAvatar(nextAvatar)
    saveStoredAvatar(nextAvatar)
  }

  const createRoom = () => {
    if (!socket || !socket.connected) return
    unlockAudio()
    setError('')
    setBusy(true)
    socket.emit('lobby:create', { name, avatar }, (res) => {
      setBusy(false)
      if (!res?.ok) {
        setError(res?.error ?? 'Could not create the room.')
        return
      }
      setRoom(res.room)
      setCode(res.room.code)
      setPlayerId(res.playerId)
      setGame(null)
      remember(res.room.code, name, res.playerId)
    })
  }

  const joinRoom = () => {
    if (!socket || !socket.connected) return
    unlockAudio()
    setError('')
    setBusy(true)
    socket.emit('lobby:join', { name, code, avatar }, (res) => {
      setBusy(false)
      if (!res?.ok) {
        setError(res?.error ?? 'Could not join the room.')
        return
      }
      setRoom(res.room)
      setCode(res.room.code)
      setPlayerId(res.playerId)
      setGame(null)
      remember(res.room.code, name, res.playerId)
    })
  }

  const leaveRoom = () => {
    clearSession()
    setRoom(null)
    setGame(null)
    setPlayerId('')
    setCode('')
    setError('')
    setPrivateMessages([])
    if (socket?.connected) {
      socket.emit('lobby:leave', () => {})
    }
  }

  const changeSettings = (settings) => {
    if (!socket?.connected) return
    socket.emit('lobby:settings', settings, (res) => {
      if (res?.ok === false && res.error) setNotice(res.error)
    })
  }

  const startGame = () => {
    if (!socket?.connected) return
    unlockAudio()
    socket.emit('game:start', (res) => {
      if (res?.ok === false) setNotice(res?.error ?? 'Could not start the game.')
    })
  }

  const playAgain = () => {
    if (!socket?.connected) return
    unlockAudio()
    socket.emit('game:playAgain', (res) => {
      if (res?.ok === false) setNotice(res?.error ?? 'Could not start the game.')
    })
  }

  const returnToLobby = () => {
    if (!socket?.connected) return
    socket.emit('lobby:return', (res) => {
      if (res?.ok === false) setNotice(res?.error ?? 'Could not return to the lobby.')
    })
  }

  const chooseWord = (word) => {
    if (!socket?.connected) return
    socket.emit('game:chooseWord', { word })
  }

  const sendChat = (text) => {
    if (!socket?.connected) return
    socket.emit('chat:message', { text }, (res) => {
      if (res?.correct) {
        setNotice(
          res.streak >= 2
            ? `Correct! +${res.points} points · 🔥 ${res.streak}x streak`
            : `Correct! +${res.points} points`,
        )
        return
      }
      if (res?.ok === false && res.error) setNotice(res.error)
    })
  }

  const flagDrawing = () => {
    if (!socket?.connected) return
    socket.emit('game:flag', (res) => {
      if (res?.ok === false && res.error) {
        setNotice(res.error)
        return
      }
      if (res?.flagged) setNotice('Drawing flagged for text/cheating.')
      else setNotice('Flag recorded. More votes needed.')
    })
  }

  const sendPing = () => {
    if (!socket?.connected) return
    setSentAt(new Date().toLocaleTimeString())
    setPongAt('')
    socket.emit('ping', { sentAt: new Date().toISOString() })
  }

  const canSubmit = connected && name.trim().length > 0 && !busy
  const inGame = Boolean(room) && Boolean(game) && game.phase !== 'lobby'

  return (
    <main className={`app ${inGame ? 'is-playing' : ''}`}>
      {!inGame ? (
        <header className="site-head">
          <h1 className="brand">
            <SketchdropLogo className="brand-logo" />
            <span className="brand-name">Sketchdrop</span>
          </h1>
          <div className={`status-card ${connected ? 'is-online' : 'is-offline'}`}>
            <span className="dot" aria-hidden="true"></span>
            <span>{connected ? 'Connected' : 'Disconnected'}</span>
          </div>
        </header>
      ) : null}

      {rejoining ? <p className="toast">Rejoining your room…</p> : null}

      {room && inGame ? (
        <GameView
          game={game}
          socket={socket}
          youId={playerId}
          connected={connected}
          privateMessages={privateMessages}
          closeHint={closeHint}
          onSendChat={sendChat}
          onChooseWord={chooseWord}
          onFlag={flagDrawing}
          onLeave={leaveRoom}
          onStart={playAgain}
          onReset={returnToLobby}
        />
      ) : room ? (
        <RoomLobby
          room={room}
          youId={playerId}
          connected={connected}
          onLeave={leaveRoom}
          onChangeSettings={changeSettings}
          onStart={startGame}
        />
      ) : (
        <section className="panel">
          <label className="field">
            <span>Nickname</span>
            <input
              type="text"
              value={name}
              maxLength={16}
              autoComplete="off"
              placeholder="Your name"
              onChange={(event) => setName(event.target.value)}
            />
          </label>

          <AvatarBuilder avatar={avatar} onChange={updateAvatar} />

          <button
            type="button"
            className="button primary"
            onClick={createRoom}
            disabled={!canSubmit}
          >
            Create Room
          </button>

          <div className="divider">or join a room</div>

          <label className="field">
            <span>Room code</span>
            <input
              type="text"
              value={code}
              maxLength={6}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="ABCDE"
              className="code-input"
              onChange={(event) => setCode(event.target.value.toUpperCase())}
            />
          </label>

          <button
            type="button"
            className="button secondary"
            onClick={joinRoom}
            disabled={!canSubmit || code.trim().length === 0}
          >
            Join Room
          </button>

          {error ? <p className="error">{error}</p> : null}
        </section>
      )}

      {notice ? (
        <p className="toast" role="status">
          {notice}
        </p>
      ) : null}

      <details className="debug">
        <summary>Debug status</summary>
        <dl className="details">
          <dt>Socket ID</dt>
          <dd>{socketId || '—'}</dd>
          <dt>Player ID</dt>
          <dd>{playerId || '—'}</dd>
          <dt>Last ping sent</dt>
          <dd>{sentAt || '—'}</dd>
          <dt>Server pong timestamp</dt>
          <dd>{pongAt || '—'}</dd>
        </dl>
        <button
          type="button"
          className="button secondary"
          onClick={sendPing}
          disabled={!connected}
        >
          Send Ping
        </button>
      </details>
    </main>
  )
}

export default App
