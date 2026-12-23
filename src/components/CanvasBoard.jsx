import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'

// Fixed stroke space, so every device shows the same picture.
const CANVAS_WIDTH = 800
const CANVAS_HEIGHT = 600
const BACKGROUND = '#ffffff'

const COLORS = [
  '#111827',
  '#ffffff',
  '#e5484d',
  '#f76b15',
  '#ffb224',
  '#f5e960',
  '#30a46c',
  '#12a594',
  '#0091ff',
  '#3e63dd',
  '#8e4ec6',
  '#e93d82',
]

const SIZES = [
  { label: 'S', value: 4 },
  { label: 'M', value: 10 },
  { label: 'L', value: 22 },
]

const TOOLS = [
  { id: 'pen', label: 'Pen', icon: '✏️' },
  { id: 'highlighter', label: 'Marker', icon: '🖍️' },
  { id: 'fill', label: 'Fill', icon: '🪣' },
  { id: 'eraser', label: 'Eraser', icon: '🧽' },
]

const HIGHLIGHTER_ALPHA = 0.32
const HIGHLIGHTER_SCALE = 2.6

function makeStrokeId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function paintStroke(ctx, stroke) {
  const alpha = Number.isFinite(stroke.alpha) ? stroke.alpha : 1
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.strokeStyle = stroke.color
  ctx.lineWidth = stroke.size
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(stroke.x0 * CANVAS_WIDTH, stroke.y0 * CANVAS_HEIGHT)
  ctx.lineTo(stroke.x1 * CANVAS_WIDTH, stroke.y1 * CANVAS_HEIGHT)
  ctx.stroke()
  ctx.restore()
}

function parseColor(value) {
  const text = String(value ?? '').trim()
  if (/^#[0-9a-f]{6}$/i.test(text)) {
    return [
      parseInt(text.slice(1, 3), 16),
      parseInt(text.slice(3, 5), 16),
      parseInt(text.slice(5, 7), 16),
    ]
  }
  if (/^#[0-9a-f]{3}$/i.test(text)) {
    return [
      parseInt(text[1] + text[1], 16),
      parseInt(text[2] + text[2], 16),
      parseInt(text[3] + text[3], 16),
    ]
  }
  return [255, 255, 255]
}

/** Bucket fill on the fixed-size source canvas. Same result on every device. */
function floodFill(canvas, xRatio, yRatio, color) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return

  const startX = Math.min(CANVAS_WIDTH - 1, Math.max(0, Math.floor(xRatio * CANVAS_WIDTH)))
  const startY = Math.min(CANVAS_HEIGHT - 1, Math.max(0, Math.floor(yRatio * CANVAS_HEIGHT)))
  const image = ctx.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
  const data = image.data

  const startOffset = (startY * CANVAS_WIDTH + startX) * 4
  const targetR = data[startOffset]
  const targetG = data[startOffset + 1]
  const targetB = data[startOffset + 2]
  const targetA = data[startOffset + 3]

  const [fillR, fillG, fillB] = parseColor(color)
  if (
    Math.abs(targetR - fillR) < 4 &&
    Math.abs(targetG - fillG) < 4 &&
    Math.abs(targetB - fillB) < 4 &&
    targetA === 255
  ) {
    return
  }

  const visited = new Uint8Array(CANVAS_WIDTH * CANVAS_HEIGHT)
  const stack = [startY * CANVAS_WIDTH + startX]

  while (stack.length > 0) {
    const index = stack.pop()
    if (visited[index]) continue
    visited[index] = 1

    const offset = index * 4
    if (
      Math.abs(data[offset] - targetR) > 10 ||
      Math.abs(data[offset + 1] - targetG) > 10 ||
      Math.abs(data[offset + 2] - targetB) > 10 ||
      Math.abs(data[offset + 3] - targetA) > 10
    ) {
      continue
    }

    data[offset] = fillR
    data[offset + 1] = fillG
    data[offset + 2] = fillB
    data[offset + 3] = 255

    const column = index % CANVAS_WIDTH
    if (column > 0) stack.push(index - 1)
    if (column < CANVAS_WIDTH - 1) stack.push(index + 1)
    if (index >= CANVAS_WIDTH) stack.push(index - CANVAS_WIDTH)
    if (index < CANVAS_WIDTH * (CANVAS_HEIGHT - 1)) stack.push(index + CANVAS_WIDTH)
  }

  ctx.putImageData(image, 0, 0)
}

const CanvasBoard = forwardRef(function CanvasBoard(
  { socket, roomCode, canDraw = false, isDrawer = false, modifier = null, turnKey = '' },
  ref,
) {
  const canvasRef = useRef(null)
  const sourceRef = useRef(null)
  const strokesRef = useRef([])
  const strokeTimersRef = useRef(new Map())
  const scheduledStrokesRef = useRef(new Set())
  const lastPointRef = useRef(null)
  const drawingRef = useRef(false)
  const strokeIdRef = useRef(null)

  const [color, setColor] = useState(COLORS[0])
  const [size, setSize] = useState(SIZES[1].value)
  const [tool, setTool] = useState('pen')
  const [blackoutDark, setBlackoutDark] = useState(false)
  const [oneLineLocked, setOneLineLocked] = useState(false)
  const modifierId = modifier?.id ?? null
  const isInvisibleInk = canDraw && modifierId === 'invisible_ink'
  const isMirror = modifierId === 'mirror'
  // Blackout Flash only affects guessers and spectators, never the drawer.
  const isBlackout = !isDrawer && modifierId === 'blackout'
  const isOneLine = canDraw && modifierId === 'one_line'

  const getSource = useCallback(() => {
    if (!sourceRef.current) {
      const canvas = document.createElement('canvas')
      canvas.width = CANVAS_WIDTH
      canvas.height = CANVAS_HEIGHT
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (ctx) {
        ctx.fillStyle = BACKGROUND
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
      }
      sourceRef.current = canvas
    }
    return sourceRef.current
  }, [])

  const resetSource = useCallback(() => {
    const source = getSource()
    const ctx = source.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.fillStyle = BACKGROUND
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
    return ctx
  }, [getSource])

  // A new turn clears the One Line lock.
  useEffect(() => {
    setOneLineLocked(false)
  }, [turnKey])

  // Blackout Flash: darken the canvas for a moment, then flash it visible.
  useEffect(() => {
    if (!isBlackout) {
      setBlackoutDark(false)
      return undefined
    }
    let dark = true
    let timer = null
    setBlackoutDark(true)
    const tick = () => {
      dark = !dark
      setBlackoutDark(dark)
      timer = setTimeout(tick, dark ? 2200 : 600)
    }
    timer = setTimeout(tick, 2200)
    return () => {
      if (timer) clearTimeout(timer)
    }
  }, [isBlackout, turnKey])

  // Let the parent take a small JPEG snapshot of the finished drawing.
  // 480x360 keeps the share payload tiny so every device can show it later.
  useImperativeHandle(
    ref,
    () => ({
      snapshot: () => {
        if (strokesRef.current.length === 0) return ''
        const source = getSource()
        try {
          const out = document.createElement('canvas')
          out.width = 480
          out.height = 360
          const ctx = out.getContext('2d')
          if (!ctx) return ''
          ctx.fillStyle = BACKGROUND
          ctx.fillRect(0, 0, out.width, out.height)
          ctx.drawImage(source, 0, 0, out.width, out.height)

          // Skip empty white frames: only keep a drawing with real strokes.
          const pixels = ctx.getImageData(0, 0, out.width, out.height).data
          let hasInk = false
          for (let index = 0; index < pixels.length; index += 4) {
            if (pixels[index] < 250 || pixels[index + 1] < 250 || pixels[index + 2] < 250) {
              hasInk = true
              break
            }
          }
          if (!hasInk) return ''

          return out.toDataURL('image/jpeg', 0.84)
        } catch {
          return ''
        }
      },
    }),
    [getSource],
  )

  // Size the visible buffer for the screen density, then draw in 800x600 units.
  const setupCanvas = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return null

    const ratio = Math.min(3, Math.max(1, window.devicePixelRatio || 1))
    const pixelWidth = Math.round(CANVAS_WIDTH * ratio)
    const pixelHeight = Math.round(CANVAS_HEIGHT * ratio)

    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth
      canvas.height = pixelHeight
    }

    const ctx = canvas.getContext('2d')
    if (!ctx) return null

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    return ctx
  }, [])

  const render = useCallback(() => {
    const ctx = setupCanvas()
    if (!ctx) return
    const source = getSource()
    ctx.globalAlpha = 1
    ctx.fillStyle = BACKGROUND
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
    ctx.drawImage(source, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
  }, [getSource, setupCanvas])

  const replayAll = useCallback(() => {
    const ctx = resetSource()
    if (!ctx) return

    for (const stroke of strokesRef.current) {
      if (stroke?.type === 'fill') {
        floodFill(getSource(), stroke.x, stroke.y, stroke.color)
      } else {
        paintStroke(ctx, stroke)
      }
    }
    render()
  }, [getSource, render, resetSource])

  const expireStroke = useCallback(
    (strokeId) => {
      if (!strokeId) return
      strokesRef.current = strokesRef.current.filter((stroke) => stroke.strokeId !== strokeId)
      scheduledStrokesRef.current.delete(strokeId)
      const timer = strokeTimersRef.current.get(strokeId)
      if (timer) clearTimeout(timer)
      strokeTimersRef.current.delete(strokeId)
      replayAll()
    },
    [replayAll],
  )

  const scheduleInvisibleFade = useCallback(
    (strokeId) => {
      if (!isInvisibleInk || !strokeId) return
      if (scheduledStrokesRef.current.has(strokeId)) return
      scheduledStrokesRef.current.add(strokeId)
      const timer = setTimeout(() => expireStroke(strokeId), 1500)
      strokeTimersRef.current.set(strokeId, timer)
    },
    [isInvisibleInk, expireStroke],
  )

  // Paint one new stroke on the screen without a full replay.
  const paintLiveStroke = useCallback(
    (stroke) => {
      const canvas = canvasRef.current
      if (!canvas) return
      const ratio = Math.min(3, Math.max(1, window.devicePixelRatio || 1))
      const pixelWidth = Math.round(CANVAS_WIDTH * ratio)
      const pixelHeight = Math.round(CANVAS_HEIGHT * ratio)

      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        // The buffer changed size, so the old pixels are gone. Replay them.
        replayAll()
        return
      }

      const ctx = canvas.getContext('2d')
      if (ctx) paintStroke(ctx, stroke)
    },
    [replayAll],
  )

  // First paint, and again after a zoom or a screen rotation.
  useEffect(() => {
    render()

    const onResize = () => render()
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('orientationchange', onResize)
    }
  }, [render])

  // A new room starts on an empty board.
  useEffect(() => {
    strokesRef.current = []
    replayAll()
    return () => {
      for (const timer of strokeTimersRef.current.values()) clearTimeout(timer)
      strokeTimersRef.current.clear()
      scheduledStrokesRef.current.clear()
    }
  }, [roomCode, replayAll])

  useEffect(() => {
    if (!isInvisibleInk) {
      for (const timer of strokeTimersRef.current.values()) clearTimeout(timer)
      strokeTimersRef.current.clear()
      scheduledStrokesRef.current.clear()
    }
  }, [isInvisibleInk])

  // Live strokes, clear, undo, fill and history come from the server.
  useEffect(() => {
    if (!socket) return

    const onStroke = (stroke) => {
      if (!stroke) return
      strokesRef.current.push(stroke)
      const sourceCtx = getSource().getContext('2d')
      if (sourceCtx) paintStroke(sourceCtx, stroke)
      paintLiveStroke(stroke)
      if (isInvisibleInk) scheduleInvisibleFade(stroke.strokeId)
    }

    const onFill = (fill) => {
      if (!fill) return
      strokesRef.current.push(fill)
      floodFill(getSource(), fill.x, fill.y, fill.color)
      render()
    }

    const onUndo = (payload) => {
      const strokeId = payload?.strokeId
      if (!strokeId) return
      strokesRef.current = strokesRef.current.filter((stroke) => stroke.strokeId !== strokeId)
      replayAll()
    }

    const onHistory = (payload) => {
      strokesRef.current = Array.isArray(payload?.strokes) ? [...payload.strokes] : []
      replayAll()
      if (isInvisibleInk) {
        const ids = new Set(
          strokesRef.current.map((stroke) => stroke?.strokeId).filter(Boolean),
        )
        for (const id of ids) scheduleInvisibleFade(id)
      }
    }

    const onClear = () => {
      strokesRef.current = []
      for (const timer of strokeTimersRef.current.values()) clearTimeout(timer)
      strokeTimersRef.current.clear()
      scheduledStrokesRef.current.clear()
      replayAll()
    }

    socket.on('draw:stroke', onStroke)
    socket.on('draw:fill', onFill)
    socket.on('draw:undo', onUndo)
    socket.on('draw:history', onHistory)
    socket.on('draw:clear', onClear)
    socket.emit('draw:history:request')

    return () => {
      socket.off('draw:stroke', onStroke)
      socket.off('draw:fill', onFill)
      socket.off('draw:undo', onUndo)
      socket.off('draw:history', onHistory)
      socket.off('draw:clear', onClear)
    }
  }, [socket, roomCode, replayAll, render, getSource, paintLiveStroke, isInvisibleInk, scheduleInvisibleFade])

  // Stop a stroke when the turn ends in the middle of a line.
  useEffect(() => {
    if (!canDraw) {
      drawingRef.current = false
      lastPointRef.current = null
      strokeIdRef.current = null
    }
  }, [canDraw])

  const getPoint = (event) => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return null
    const x = (event.clientX - rect.left) / rect.width
    const y = (event.clientY - rect.top) / rect.height
    return {
      x: Math.min(1, Math.max(0, x)),
      y: Math.min(1, Math.max(0, y)),
    }
  }

  const brushFor = () => {
    if (tool === 'eraser') {
      return { color: BACKGROUND, size: size * 2.2, alpha: 1 }
    }
    if (tool === 'highlighter') {
      return {
        color,
        size: Math.max(18, size * HIGHLIGHTER_SCALE),
        alpha: HIGHLIGHTER_ALPHA,
      }
    }
    return { color, size, alpha: 1 }
  }

  const applyLocal = (item) => {
    if (item.type === 'fill') {
      floodFill(getSource(), item.x, item.y, item.color)
      render()
      return
    }
    const sourceCtx = getSource().getContext('2d')
    if (sourceCtx) paintStroke(sourceCtx, item)
    paintLiveStroke(item)
  }

  // Mirror Draw: mirror the stroke around the vertical center axis.
  const mirrorItem = (item) => {
    if (!isMirror) return item
    if (item.type === 'fill') return { ...item, x: 1 - item.x }
    return { ...item, x0: 1 - item.x0, x1: 1 - item.x1 }
  }

  const sendStroke = (item) => {
    const outgoing = mirrorItem(item)
    strokesRef.current.push(outgoing)
    applyLocal(outgoing)
    if (isInvisibleInk) scheduleInvisibleFade(outgoing.strokeId)
    socket?.emit('draw:stroke', outgoing)
  }

  const handlePointerDown = (event) => {
    if (!canDraw) return
    if (isOneLine && oneLineLocked) return
    if (event.pointerType === 'mouse' && event.button !== 0) return

    const point = getPoint(event)
    if (!point) return

    event.preventDefault()

    if (tool === 'fill') {
      const fill = mirrorItem({
        type: 'fill',
        strokeId: makeStrokeId(),
        x: point.x,
        y: point.y,
        color,
      })
      strokesRef.current.push(fill)
      floodFill(getSource(), fill.x, fill.y, fill.color)
      render()
      if (isInvisibleInk) scheduleInvisibleFade(fill.strokeId)
      socket?.emit('draw:fill', fill)
      return
    }

    canvasRef.current?.setPointerCapture?.(event.pointerId)
    drawingRef.current = true
    lastPointRef.current = point
    strokeIdRef.current = makeStrokeId()

    const brush = brushFor()
    // A short stub so a single tap leaves a dot on every screen.
    sendStroke({
      type: 'stroke',
      strokeId: strokeIdRef.current,
      x0: point.x,
      y0: point.y,
      x1: Math.min(1, point.x + 0.0008),
      y1: Math.min(1, point.y + 0.0008),
      color: brush.color,
      size: brush.size,
      alpha: brush.alpha,
    })
  }

  const handlePointerMove = (event) => {
    if (!canDraw || !drawingRef.current) return

    const last = lastPointRef.current
    const point = getPoint(event)
    if (!last || !point) return

    event.preventDefault()

    const brush = brushFor()
    sendStroke({
      type: 'stroke',
      strokeId: strokeIdRef.current ?? makeStrokeId(),
      x0: last.x,
      y0: last.y,
      x1: point.x,
      y1: point.y,
      color: brush.color,
      size: brush.size,
      alpha: brush.alpha,
    })
    lastPointRef.current = point
  }

  const endStroke = (event) => {
    if (!drawingRef.current) return
    drawingRef.current = false
    lastPointRef.current = null
    strokeIdRef.current = null
    canvasRef.current?.releasePointerCapture?.(event.pointerId)
    // One Line: after the finger or mouse lifts, the turn is locked.
    if (isOneLine) setOneLineLocked(true)
  }

  const handleUndo = () => {
    if (!canDraw || (isOneLine && oneLineLocked)) return
    socket?.emit('draw:undo')
  }

  const handleClear = () => {
    if (!canDraw || (isOneLine && oneLineLocked)) return
    strokesRef.current = []
    replayAll()
    socket?.emit('draw:clear')
  }

  return (
    <div className={`canvas-board ${canDraw ? 'can-draw' : 'is-readonly'}`}>
      {canDraw ? (
      <div className="toolbar">
        <div className="swatches">
          {COLORS.map((swatch) => {
            const active = tool !== 'eraser' && color === swatch
            return (
              <button
                key={swatch}
                type="button"
                className={`swatch ${active ? 'is-active' : ''} ${
                  swatch === '#ffffff' ? 'is-white' : ''
                }`}
                style={{ background: swatch }}
                aria-label={`Colour ${swatch}`}
                aria-pressed={active}
                disabled={!canDraw}
                onClick={() => {
                  setColor(swatch)
                  if (tool === 'eraser') setTool('pen')
                }}
              />
            )
          })}
        </div>

        <div className="tool-group">
          {TOOLS.map((option) => (
            <button
              key={option.id}
              type="button"
              className={`tool-button ${tool === option.id ? 'is-active' : ''}`}
              aria-pressed={tool === option.id}
              disabled={!canDraw}
              title={option.label}
              onClick={() => setTool(option.id)}
            >
              <span aria-hidden="true">{option.icon}</span>
              <span className="tool-label">{option.label}</span>
            </button>
          ))}
        </div>

        <div className="tool-group">
          {SIZES.map((option) => (
            <button
              key={option.label}
              type="button"
              className={`size-button ${size === option.value ? 'is-active' : ''}`}
              aria-label={`Size ${option.label}`}
              aria-pressed={size === option.value}
              disabled={!canDraw}
              onClick={() => setSize(option.value)}
            >
              <span
                className="size-dot"
                aria-hidden="true"
                style={{
                  width: `${Math.min(20, 4 + option.value * 0.7)}px`,
                  height: `${Math.min(20, 4 + option.value * 0.7)}px`,
                }}
              />
              <span className="size-label">{option.label}</span>
            </button>
          ))}

          <button
            type="button"
            className="tool-button"
            disabled={!canDraw || (isOneLine && oneLineLocked)}
            onClick={handleUndo}
            title="Undo the last stroke"
          >
            <span aria-hidden="true">↩️</span>
            <span className="tool-label">Undo</span>
          </button>

          <button
            type="button"
            className="tool-button"
            disabled={!canDraw || (isOneLine && oneLineLocked)}
            onClick={handleClear}
            title="Clear the whole board"
          >
            <span aria-hidden="true">🗑️</span>
            <span className="tool-label">Clear</span>
          </button>
        </div>
      </div>
      ) : null}

      <div className="canvas-frame">
        <canvas
          ref={canvasRef}
          className="drawing-surface"
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endStroke}
          onPointerCancel={endStroke}
        />
        {isBlackout ? (
          <div
            className={`canvas-blackout ${blackoutDark ? 'is-dark' : ''}`}
            aria-hidden="true"
          />
        ) : null}
        {isOneLine && oneLineLocked && canDraw ? (
          <p className="canvas-lock canvas-lock-one-line">
            <span aria-hidden="true">✏️</span> One Line: stroke locked
          </p>
        ) : null}
        {!canDraw ? (
          <p className="canvas-lock">
            <span aria-hidden="true">👀</span> Watch the drawing
          </p>
        ) : null}
      </div>
    </div>
  )
})

export default CanvasBoard
