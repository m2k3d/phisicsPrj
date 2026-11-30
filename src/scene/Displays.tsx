import { useLayoutEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import { CanvasTexture, SRGBColorSpace } from 'three'
import { getDisplacement, strings } from '../physics/string'
import { format } from '../Results'
import type { Experiment } from '../useExperiment'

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

function drawScope(ctx: CanvasRenderingContext2D, lab: Pick<Experiment, 'reading' | 'phase' | 'diameter' | 'motion'>, connected: boolean) {
  const { reading, phase, diameter } = lab
  const pluck = lab.motion.current.pluck
  const channel = strings.indexOf(diameter) + 1
  const color = ['#ffc16b', '#7cdbff', '#a8e69d'][channel - 1]
  const left = 24, right = 488, top = 48, bottom = 245
  const center = (top + bottom) / 2
  const duration = reading ? Math.ceil(reading.endS * 100) / 100 : 0.10
  const plotX = (time: number) => left + time / duration * (right - left)

  ctx.fillStyle = '#111e25'
  ctx.fillRect(0, 0, 512, 300)
  ctx.strokeStyle = '#38505a'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let i = 0; i <= 10; i++) {
    const x = left + i / 10 * (right - left)
    ctx.moveTo(x, top)
    ctx.lineTo(x, bottom)
  }
  for (let i = 0; i <= 6; i++) {
    const y = top + i / 6 * (bottom - top)
    ctx.moveTo(left, y)
    ctx.lineTo(right, y)
  }
  ctx.stroke()

  ctx.fillStyle = color
  ctx.font = '600 21px system-ui'
  ctx.fillText(`CH${channel} · Смещение, мм`, left, 32)
  ctx.fillText(!connected ? 'Нет сигнала' : reading ? `${format(reading.frequencyHz)} Гц` : phase === 'measuring' ? 'Измерение…' : '— Гц', left, 276)
  ctx.fillStyle = '#c2dce3'
  ctx.font = '17px system-ui'
  ctx.fillText(`${Math.round(duration * 1000)} мс`, 416, 276)

  if (reading && pluck) {
    ctx.strokeStyle = '#9db9c1'
    ctx.setLineDash([5, 5])
    ctx.beginPath()
    for (const time of [reading.startS, reading.endS]) {
      ctx.moveTo(plotX(time), top)
      ctx.lineTo(plotX(time), bottom)
    }
    ctx.stroke()
    ctx.setLineDash([])
  }

  ctx.strokeStyle = color
  ctx.lineWidth = 2.5
  ctx.beginPath()
  const scale = Math.max(0.005, Math.abs(pluck?.initialDisplacementM ?? 0))
  for (let i = 0; i <= 280; i++) {
    const time = i / 280 * duration
    const displacement = reading && pluck ? getDisplacement(pluck, time, 0.5) : 0
    const y = center - displacement / scale * (center - top) * 0.88
    if (i === 0) ctx.moveTo(plotX(time), y)
    else ctx.lineTo(plotX(time), y)
  }
  ctx.stroke()
}

export function ScopeDisplay({ lab }: { lab: Experiment }) {
  const { ctx, texture } = useDisplayTexture(512, 300)
  const invalidate = useThree(state => state.invalidate)
  const { diameter, phase, reading, motion } = lab
  const connected = !lab.disconnected[diameter]?.length

  useLayoutEffect(() => {
    drawScope(ctx, { diameter, phase, reading, motion }, connected)
    texture.needsUpdate = true
    invalidate()
  }, [connected, ctx, diameter, invalidate, motion, phase, reading, texture])

  return (
    <mesh position-z={0.00015}>
      <planeGeometry args={[0.15345, 0.08991]} />
      <meshBasicMaterial map={texture} toneMapped={false} />
    </mesh>
  )
}

export function StopwatchDisplay({ seconds }: { seconds: number }) {
  const { ctx, texture } = useDisplayTexture(256, 112)
  const invalidate = useThree(state => state.invalidate)
  const reading = `${format(seconds, 2)} с`

  useLayoutEffect(() => {
    ctx.fillStyle = '#b9c6a6'
    ctx.fillRect(0, 0, 256, 112)
    ctx.font = '600 55px monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#27372d'
    ctx.fillText(reading, 128, 57, 240)
    texture.needsUpdate = true
    invalidate()
  }, [ctx, invalidate, reading, texture])

  return (
    <mesh position-z={0.00045}>
      <planeGeometry args={[0.041, 0.0175]} />
      <meshBasicMaterial map={texture} toneMapped={false} />
    </mesh>
  )
}
