import { useEffect, useMemo, useState } from 'react'
import horiz from '../../assets/blender/v3/horiz.json'
import vert from '../../assets/blender/v3/vert.json'
import { createFrequencyMeter, sampleRateHz } from '../physics/meter'
import { pickupPosition, pickupProjection } from '../physics/pickup'
import { getVelocity, strings, type MassG, type Pluck } from '../physics/string'
import type { Experiment } from '../useExperiment'
import { format } from '../Results'

export const scopeTimeDivisions = 10
export const scopeTimeLabelDivisions = 2
const timeSpansMs = horiz.map(stop => stop.msPerDiv * scopeTimeDivisions)
const captureMs = timeSpansMs[0]
export const scopeWindowS = captureMs / 1000
export const amplitudeDivisions = 8
export const scopeKnobs = ['HORIZONTAL', 'VERTICAL', 'SELECT'] as const
export type ScopeKnob = (typeof scopeKnobs)[number]
export const scopeColors = ['#ffc16b', '#7cdbff', '#a8ceff', '#f4a8d1']
export const scopeKeys = [
  'cursor', 'measure', 'auto', 'single', 'menu', 'run', 'ch1', 'ch2', 'ch3', 'ch4', 'power',
] as const
export type ScopeKey = (typeof scopeKeys)[number]

type Capture = {
  channel: number
  mass: MassG
  pluck: Pluck
  samples: Float32Array
  frequencyHz: number | undefined
}

type ScopeView = { index: number; startMs: number; timesMs: number[]; active: number }
const initialView: ScopeView = { index: 0, startMs: 0, timesMs: [], active: 0 }

function centeredStartMs(timeMs: number, spanMs: number) {
  const stepMs = spanMs / scopeTimeDivisions * scopeTimeLabelDivisions
  const startMs = Math.round((timeMs - spanMs / 2) / stepMs) * stepMs
  return Math.max(0, Math.min(captureMs - spanMs, startMs))
}

function revealCursor(view: ScopeView, timeMs: number) {
  const spanMs = timeSpansMs[view.index]
  return timeMs < view.startMs || timeMs > view.startMs + spanMs ? centeredStartMs(timeMs, spanMs) : view.startMs
}

function record(pluck: Pluck, channel: number, mass: MassG): Capture {
  // Use one relative scale for the velocity-proportional pickup signal.
  const count = Math.floor(scopeWindowS * sampleRateHz) + 1
  const samples = Float32Array.from({ length: count }, (_, i) =>
    getVelocity(pluck, i / sampleRateHz, pickupPosition) * pickupProjection)
  const meter = createFrequencyMeter(t => samples[Math.round(t * sampleRateHz)])
  return { channel, mass, pluck, samples, frequencyHz: meter.advance(scopeWindowS)?.frequencyHz }
}

export function useScope(lab: Experiment) {
  const [powered, setPowered] = useState(true)
  const [selected, setSelected] = useState<number | null>(null)
  const [mode, setMode] = useState<'run' | 'single' | 'stop'>('run')
  const [after, setAfter] = useState<Pluck | null>(null)
  const [capture, setCapture] = useState<Capture | null>(null)
  const [showMeasure, setShowMeasure] = useState(true)
  const [showCursors, setShowCursors] = useState(false)
  const [showMenu, setShowMenu] = useState(false)
  const [view, setView] = useState(initialView)
  const [vertIndex, setVertIndex] = useState(0)

  const activeChannel = strings.indexOf(lab.diameter)
  const channel = selected ?? activeChannel
  const connected = channel < strings.length && !lab.disconnected[strings[channel]]?.length
  const eligible = connected && channel === activeChannel
  const { mass, motion, phase } = lab
  const pluck = motion.current.pluck
  const trace = eligible && capture?.channel === channel && capture.mass === mass ? capture : null
  const acquiring = Boolean(mode !== 'stop' && eligible && mass && pluck && pluck !== after && pluck !== capture?.pluck && phase !== 'idle')

  useEffect(() => {
    if (!acquiring || !powered || !mass || !pluck) return
    function check() {
      if (!pluck || !mass || motion.current.pluck !== pluck ||
          motion.current.clock.elapsedSeconds(performance.now()) < scopeWindowS) return
      window.clearInterval(timer)
      setCapture(record(pluck, channel, mass))
      setView(previous => ({ ...previous, startMs: 0, timesMs: [], active: 0 }))
      if (mode === 'single') setMode('stop')
    }
    const timer = window.setInterval(check, 20)
    check()
    return () => window.clearInterval(timer)
  }, [acquiring, channel, mass, mode, motion, pluck, powered])

  useEffect(() => {
    if (capture && !trace) {
      setCapture(null)
      setView(previous => ({ ...previous, startMs: 0, timesMs: [], active: 0 }))
    }
  }, [capture, trace])

  function clearTrace() {
    setCapture(null)
    setView(previous => ({ ...previous, startMs: 0, timesMs: [], active: 0 }))
    setAfter(motion.current.pluck)
  }

  function press(key: ScopeKey) {
    if (key === 'power') {
      clearTrace()
      setPowered(!powered)
      setMode('run')
      setShowMenu(false)
      return
    }
    if (!powered) return
    switch (key) {
      case 'ch1': case 'ch2': case 'ch3': case 'ch4': {
        const next = Number(key[2]) - 1
        if (next !== channel) clearTrace()
        setSelected(next)
        break
      }
      case 'single':
        clearTrace()
        setShowMenu(false)
        setMode('single')
        break
      case 'run':
        setAfter(motion.current.pluck)
        setMode(mode === 'stop' ? 'run' : 'stop')
        break
      case 'measure':
        setShowMenu(false)
        setShowMeasure(visible => !visible)
        break
      case 'cursor':
        setShowMenu(false)
        setShowCursors(visible => !visible)
        break
      case 'menu':
        setShowMenu(visible => !visible)
        break
      case 'auto': {
        let peak = 0
        for (const sample of trace?.samples ?? []) peak = Math.max(peak, Math.abs(sample))
        // Choose the highest gain that leaves 15% headroom above the peak.
        let index = 0
        while (peak > 0 && index + 1 < vert.length &&
          vert[index + 1].unitsPerDiv * (amplitudeDivisions / 2) >= peak * 1.15) index++
        setVertIndex(index)
        setShowMenu(false)
        break
      }
    }
  }

  function placeCursor(portion: number, tolerance: number) {
    if (!powered || !showCursors || !trace || showMenu) return
    setView(previous => {
      const spanMs = timeSpansMs[previous.index]
      const timeMs = Math.round((previous.startMs + portion * spanMs) * 10) / 10
      const { timesMs } = previous
      if (timesMs.length < 2) return { ...previous, timesMs: [...timesMs, timeMs], active: timesMs.length }
      const distances = timesMs.map(value => Math.abs(value - timeMs))
      const nearest = distances[0] === distances[1] ? previous.active : distances[0] < distances[1] ? 0 : 1
      if (distances[nearest] <= tolerance * spanMs) return { ...previous, active: nearest }
      const next = [...timesMs]
      next[previous.active] = timeMs
      return { ...previous, timesMs: next }
    })
  }

  function selectCursor() {
    if (!powered || !showCursors || !trace || showMenu) return
    setView(previous => {
      if (previous.timesMs.length < 2) return previous
      const active = previous.active === 0 ? 1 : 0
      return { ...previous, active, startMs: revealCursor(previous, previous.timesMs[active]) }
    })
  }

  function turn(knob: ScopeKnob, steps: number) {
    if (!powered || showMenu) return
    if (knob === 'HORIZONTAL') {
      setView(previous => {
        const index = Math.max(0, Math.min(timeSpansMs.length - 1, previous.index + steps))
        if (index === previous.index) return previous
        const cursorMs = showCursors ? previous.timesMs[previous.active] : undefined
        const centerMs = cursorMs ?? previous.startMs + timeSpansMs[previous.index] / 2
        return { ...previous, index, startMs: centeredStartMs(centerMs, timeSpansMs[index]) }
      })
    } else if (knob === 'VERTICAL') {
      setVertIndex(previous => Math.max(0, Math.min(vert.length - 1, previous + steps)))
    } else if (showCursors && trace) {
      setView(previous => {
        const timeMs = previous.timesMs[previous.active]
        if (timeMs === undefined) return previous
        const nextMs = Math.max(0, Math.min(captureMs, (Math.round(timeMs * 10) + steps) / 10))
        if (nextMs === timeMs) return previous
        const timesMs = [...previous.timesMs]
        timesMs[previous.active] = nextMs
        return { ...previous, timesMs, startMs: revealCursor(previous, nextMs) }
      })
    }
  }

  const status = !powered ? 'Выключен'
    : !connected ? 'Нет сигнала'
    : !eligible ? 'Выбери канал струны'
    : acquiring ? 'Захват…'
    : mode === 'single' ? 'Ожидание щипка'
    : mode === 'stop' ? 'Остановлен'
    : !mass ? 'Подвесь груз'
    : trace ? 'Готов к щипку' : 'Ждёт щипка'
  const frequency = trace?.frequencyHz
  const intervalMs = view.timesMs.length === 2 ? Math.abs(view.timesMs[1] - view.timesMs[0]) : null
  const measurement = showMeasure && frequency !== undefined ? `${format(frequency)} Гц` : null
  const cursorInterval = showCursors && intervalMs !== null ? `Δt ${format(intervalMs, 1)} мс` : null
  const activeMs = view.timesMs[view.active]
  const cursorPosition = showCursors && activeMs !== undefined
    ? `${view.active === 0 ? 'A' : 'B'} ${format(activeMs, 1)} мс` : null
  const spanMs = timeSpansMs[view.index]
  const timebase = `${format(spanMs / scopeTimeDivisions, 0)} мс/дел`

  const amplitudeStep = vert[vertIndex].unitsPerDiv
  const verticalScale = `${amplitudeStep.toLocaleString('ru-RU')} отн. ед./дел`
  const display = useMemo(() => ({
    powered, channel, mode, showMenu, showCursors, trace, vertIndex, amplitudeStep, verticalScale, status,
    view, spanMs, timebase, measurement, cursorInterval, cursorPosition,
  }), [powered, channel, mode, showMenu, showCursors, trace, vertIndex, amplitudeStep, verticalScale, status,
    view, spanMs, timebase, measurement, cursorInterval, cursorPosition])
  return { display, press, placeCursor, selectCursor, turn }
}

export type Scope = ReturnType<typeof useScope>
