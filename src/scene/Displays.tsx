import { useLayoutEffect, useMemo } from 'react'
import { useThree, type ThreeEvent } from '@react-three/fiber'
import { CanvasTexture, SRGBColorSpace } from 'three'
import { sampleRateHz } from '../physics/meter'
import { format } from '../Results'
import { amplitudeDivisions, scopeColors, scopeTimeDivisions, scopeTimeLabelDivisions, type Scope } from './useScope'

function useDisplayTexture(width: number, height: number) {
  const display = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const texture = new CanvasTexture(canvas)
    texture.colorSpace = SRGBColorSpace
    return { ctx: canvas.getContext('2d')!, texture }
  }, [width, height])
  useLayoutEffect(() => () => display.texture.dispose(), [display])
  return display
}

const left = 62, right = 488, top = 70, bottom = 225
const center = (top + bottom) / 2

function drawScopeGrid(ctx: CanvasRenderingContext2D, startMs: number, spanMs: number, amplitudeStep: number) {
  const dx = (right - left) / scopeTimeDivisions
  const dy = (bottom - top) / amplitudeDivisions
  ctx.lineWidth = 1
  ctx.strokeStyle = '#45616b'
  ctx.beginPath()
  for (let i = 1; i < scopeTimeDivisions; i++) {
    ctx.moveTo(left + i * dx, top)
    ctx.lineTo(left + i * dx, bottom)
  }
  for (let i = 1; i < amplitudeDivisions; i++) {
    if (i === amplitudeDivisions / 2) continue
    ctx.moveTo(left, top + i * dy)
    ctx.lineTo(right, top + i * dy)
  }
  ctx.stroke()
  ctx.strokeStyle = '#69828b'
  ctx.strokeRect(left, top, right - left, bottom - top)
  ctx.beginPath()
  ctx.moveTo(left, center)
  ctx.lineTo(right, center)
  for (let i = 1; i < scopeTimeDivisions * 5; i++) {
    const x = left + i * dx / 5
    const height = i % 5 === 0 ? 4 : 2
    ctx.moveTo(x, center - height)
    ctx.lineTo(x, center + height)
  }
  ctx.stroke()

  ctx.font = '15px system-ui'
  ctx.fillStyle = '#c2dce3'
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  for (let i = 0; i <= amplitudeDivisions; i += 2) {
    const value = (amplitudeDivisions / 2 - i) * amplitudeStep
    ctx.fillText(formatGridValue(value), left - 7, top + i * dy)
  }
  ctx.textBaseline = 'alphabetic'
  for (let i = 0; i <= scopeTimeDivisions; i += scopeTimeLabelDivisions) {
    const last = i === scopeTimeDivisions
    ctx.textAlign = last ? 'right' : i === 0 ? 'left' : 'center'
    const value = startMs + i / scopeTimeDivisions * spanMs
    ctx.fillText(`${formatGridValue(value)}${last ? ' мс' : ''}`, left + i * dx, 247)
  }
  ctx.textAlign = 'left'
}

function formatGridValue(value: number) {
  return value.toLocaleString('ru-RU', { maximumSignificantDigits: 4, useGrouping: false }).replace('-', '−')
}

function drawScope(ctx: CanvasRenderingContext2D, scope: Scope['display']) {
  ctx.fillStyle = scope.powered ? '#111e25' : '#090e12'
  ctx.fillRect(0, 0, 512, 300)
  if (!scope.powered) return

  const color = scopeColors[scope.channel]
  const { spanMs, view, amplitudeStep } = scope
  const endMs = view.startMs + spanMs
  const plotX = (timeMs: number) => left + (timeMs - view.startMs) / spanMs * (right - left)

  ctx.textAlign = 'left'
  ctx.fillStyle = color
  ctx.font = '600 23px system-ui'
  ctx.fillText(`CH${scope.channel + 1}`, left, 30)
  ctx.fillStyle = '#c2dce3'
  ctx.font = '18px system-ui'
  ctx.fillText(scope.status, left + 67, 30)
  ctx.textAlign = 'right'
  ctx.fillText(scope.mode === 'run' ? 'RUN' : scope.mode === 'single' ? 'SINGLE' : 'STOP', right, 30)
  ctx.textAlign = 'left'

  if (scope.showMenu) {
    ctx.fillStyle = '#e0edee'
    ctx.font = '20px system-ui'
    for (const [index, line] of [
      'CH1–CH3 · выбор датчика',
      'SINGLE · затем щипни струну',
      'CURSOR · поставь две метки на графике',
      'HORIZ · время на деление',
      'VERT · высота сигнала, AUTO · подбор',
      'SELECT · щелчок A/B, колесо для сдвига',
      'MENU · вернуться к осциллограмме',
    ].entries()) ctx.fillText(line, 24, 70 + 34 * index)
    return
  }
  ctx.font = '16px system-ui'
  ctx.fillText(`U · ${scope.verticalScale}`, 24, 54)
  ctx.textAlign = 'right'
  ctx.fillText(scope.timebase, right, 54)
  ctx.textAlign = 'left'

  drawScopeGrid(ctx, view.startMs, spanMs, amplitudeStep)

  if (scope.trace) {
    const { samples } = scope.trace
    const first = Math.floor(view.startMs * sampleRateHz / 1000)
    const last = Math.min(samples.length - 1, Math.ceil(endMs * sampleRateHz / 1000))
    ctx.save()
    ctx.beginPath()
    ctx.rect(left, top, right - left, bottom - top)
    ctx.clip()
    ctx.strokeStyle = color
    ctx.lineWidth = 2.5
    ctx.beginPath()
    for (let i = first; i <= last; i++) {
      const y = center - samples[i] / amplitudeStep * (bottom - top) / amplitudeDivisions
      const x = plotX(i * 1000 / sampleRateHz)
      if (i === first) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
    ctx.restore()
  }

  ctx.font = '16px system-ui'
  if (scope.showCursors && scope.trace) {
    for (const [i, timeMs] of view.timesMs.entries()) {
      if (timeMs < view.startMs || timeMs > endMs) continue
      const active = i === view.active
      ctx.strokeStyle = active ? '#fbd487' : '#eefbff'
      ctx.fillStyle = ctx.strokeStyle
      ctx.lineWidth = active ? 2 : 1.5
      ctx.setLineDash(active ? [] : [5, 5])
      const x = plotX(timeMs)
      ctx.beginPath()
      ctx.moveTo(x, top)
      ctx.lineTo(x, bottom)
      ctx.stroke()
      ctx.fillText(i === 0 ? 'A' : 'B', Math.min(x + 4, right - 12), top + 18)
    }
    ctx.setLineDash([])
    ctx.fillStyle = '#c2dce3'
    const caption = [scope.cursorPosition, scope.cursorInterval].filter(Boolean).join(' · ')
    ctx.fillText(view.timesMs.length === 2 ? caption : 'Поставь курсор ' + (view.timesMs.length ? 'B' : 'A'),
      24, 279, 320)
  }
  if (scope.measurement) {
    ctx.textAlign = 'right'
    ctx.font = '600 23px system-ui'
    ctx.fillStyle = color
    ctx.fillText(scope.measurement, right, 280)
    ctx.textAlign = 'left'
  }
}

export function ScopeDisplay({ scope, onPointerDown, onPointerOver, onPointerOut }: {
  scope: Scope
  onPointerDown: (event: ThreeEvent<PointerEvent>, place: (x: number) => void) => void
  onPointerOver: () => void
  onPointerOut: () => void
}) {
  const { ctx, texture } = useDisplayTexture(512, 300)
  const invalidate = useThree(state => state.invalidate)
  const { display } = scope
  useLayoutEffect(() => {
    drawScope(ctx, display)
    texture.needsUpdate = true
    invalidate()
  }, [ctx, display, invalidate, texture])

  const enableCursors = display.powered && display.showCursors && !!display.trace && !display.showMenu
  function pointerDown(event: ThreeEvent<PointerEvent>) {
    if (!event.uv || event.uv.x * 512 < left || event.uv.x * 512 > right ||
      (1 - event.uv.y) * 300 < top || (1 - event.uv.y) * 300 > bottom) return
    onPointerDown(event, x => {
      const portion = Math.max(0, Math.min(1, (x * 512 - left) / (right - left)))
      scope.placeCursor(portion, 8 / (right - left))
    })
  }

  return (
    <mesh position-z={0.00015} onPointerDown={enableCursors ? pointerDown : undefined}
      onPointerOver={enableCursors ? onPointerOver : undefined} onPointerOut={onPointerOut}>
      <planeGeometry args={[0.15345, 0.08991]} />
      <meshBasicMaterial map={texture} toneMapped={false} />
    </mesh>
  )
}

export function StopwatchDisplay({ seconds, marked }: { seconds: number; marked: boolean }) {
  const { ctx, texture } = useDisplayTexture(256, 112)
  const invalidate = useThree(state => state.invalidate)
  const reading = `${format(seconds, 2)} с`

  useLayoutEffect(() => {
    ctx.fillStyle = '#b9c6a6'
    ctx.fillRect(0, 0, 256, 112)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#27372d'
    if (marked) {
      ctx.font = '600 21px system-ui'
      ctx.fillText('МЕТКА', 128, 22)
    }
    ctx.font = '600 55px monospace'
    ctx.fillText(reading, 128, marked ? 72 : 57, 240)
    texture.needsUpdate = true
    invalidate()
  }, [ctx, invalidate, marked, reading, texture])

  return (
    <mesh position-z={0.00045}>
      <planeGeometry args={[0.041, 0.0175]} />
      <meshBasicMaterial map={texture} toneMapped={false} />
    </mesh>
  )
}
