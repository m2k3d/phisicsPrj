import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { LabHelp } from './LabHelp'
import { massesG, strings } from './physics/string'
import { Bench } from './scene/Bench'
import { Results, format } from './Results'
import { useExperiment, type CableEnd, type Experiment } from './useExperiment'
import './style.css'

function Instruments({ lab }: { lab: Experiment }) {
  const { phase, reading, watchS, watchRunning, watchMarkS, toggleWatch, resetWatch } = lab
  const disconnected = Boolean(lab.disconnected[lab.diameter]?.length)
  const status = disconnected ? 'Кабель струны отключён' : phase === 'measuring'
    ? 'Измеряет пять периодов…'
    : phase === 'measured' ? 'Измерение завершено' : lab.mass === null ? 'Ожидает груз на струне' : 'Готов к измерению'

  return (
    <aside className="instruments" aria-label="Измерительные приборы">
      <div className="instrument">
        <h2>Частотомер</h2>
        <div className="readout" role="status" aria-label="Измеренная частота">
          <span data-testid="frequency">{reading ? format(reading.frequencyHz) : '—'}</span>
          <span className="unit">Гц</span>
        </div>
        <p className="sensor-status" data-phase={disconnected ? 'disconnected' : phase} aria-live="polite">
          <i aria-hidden="true" />{status}
        </p>
      </div>
      <div className="instrument">
        <h2>Секундомер</h2>
        <div className="readout watch" aria-label="Время модели">
          <span data-testid="stopwatch">{format(watchMarkS ?? watchS, 3)}</span><span className="unit">с</span>
        </div>
        <div className="watch-actions">
          <button type="button" onClick={toggleWatch}>{watchRunning ? 'Стоп' : 'Пуск'}</button>
          <button type="button" onClick={resetWatch}>Сброс</button>
        </div>
        <p className="watch-note" role="status">{watchMarkS === null
          ? 'Время модели учитывает замедление' : 'Метка зафиксирована · отсчёт идёт'}</p>
      </div>
    </aside>
  )
}

const cableEnds = [
  ['PICKUP_HI', 'Датчик +'],
  ['PICKUP_LO', 'Датчик −'],
  ['AMP_IN_HI', 'Вход предусилителя +'],
  ['AMP_IN_LO', 'Вход предусилителя −'],
  ['AMP_OUT', 'Выход предусилителя'],
  ['SCOPE', 'Осциллограф'],
] as const satisfies readonly (readonly [CableEnd, string])[]

function CableControls({ lab }: { lab: Experiment }) {
  return (
    <details>
      <summary>Разъёмы выбранной струны</summary>
      <div className="choices">
        {cableEnds.map(([side, label]) => {
          const connected = !lab.disconnected[lab.diameter]?.includes(side)
          return <button key={side} type="button" aria-pressed={connected}
            onClick={() => lab.setCableEnd(lab.diameter, side, !connected)}>{label}</button>
        })}
      </div>
    </details>
  )
}

function App() {
  const lab = useExperiment()
  const laboratory = useRef<HTMLElement>(null)
  const fullscreenButton = useRef<HTMLButtonElement>(null)
  const [screenMode, setScreenMode] = useState<'native' | 'expanded' | null>(null)
  const expanded = screenMode === 'expanded'
  const fullscreenLabel = screenMode ? 'Выйти из полноэкранного режима' : 'На весь экран'

  useEffect(() => {
    let wasFullscreen = false
    function syncFullscreen() {
      const active = document.fullscreenElement === laboratory.current
      if (active === wasFullscreen) return
      wasFullscreen = active
      setScreenMode(active ? 'native' : null)
      if (!active) fullscreenButton.current?.focus({ preventScroll: true })
    }
    document.addEventListener('fullscreenchange', syncFullscreen)
    return () => document.removeEventListener('fullscreenchange', syncFullscreen)
  }, [])

  function closeExpanded() {
    setScreenMode(null)
    fullscreenButton.current?.focus({ preventScroll: true })
  }

  async function toggleFullscreen() {
    const section = laboratory.current
    if (!section) return
    if (expanded) {
      closeExpanded()
      return
    }
    if (document.fullscreenElement === section) {
      await document.exitFullscreen().catch(() => {})
      if (document.fullscreenElement !== section) setScreenMode(null)
      return
    }
    if (document.fullscreenEnabled) {
      try {
        await section.requestFullscreen()
        return
      } catch {
        // Some browser and iframe settings block native fullscreen.
      }
    }
    setScreenMode('expanded')
    fullscreenButton.current?.focus({ preventScroll: true })
  }

  return (
    <main className="page" data-enter>
      <header className="page-header" inert={expanded}>
        <p className="context">Виртуальная лаборатория</p>
        <LabHelp />
        <h1>Стоячие волны<br className="title-break" /> на струне</h1>
        <p className="purpose">Исследуй, как масса груза и толщина струны влияют на частоту колебаний.</p>
      </header>
      <section ref={laboratory} className={expanded ? 'laboratory is-expanded' : 'laboratory'}
        aria-label="Лабораторная установка" data-moment="instrument"
        onKeyDown={event => {
          if (expanded && event.key === 'Escape') {
            event.preventDefault()
            closeExpanded()
          }
        }}>
        <div className="lab-tools">
          <span className="stage-title">Установка</span>
          <div className="toggles">
            <button type="button" role="switch" aria-checked={lab.slow} onClick={lab.changeSpeed}>
              <span className="toggle-indicator" aria-hidden="true" /> Замедление ×40
            </button>
            <button type="button" role="switch" aria-checked={lab.sound} onClick={lab.changeSound}
              title={lab.slow ? 'Звук воспроизводится только в реальном времени' : undefined}>
              <span className="toggle-indicator" aria-hidden="true" /> Звук
            </button>
            <button type="button" className="fullscreen-toggle" ref={fullscreenButton} onClick={toggleFullscreen}
              aria-label={fullscreenLabel} title={fullscreenLabel}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={screenMode ? 'M2 5h3V2m9 3h-3V2M2 11h3v3m9-3h-3v3' : 'M5 2H2v3m9-3h3v3M2 11v3h3m9-3v3h-3'} />
              </svg>
              <span className="fullscreen-label">{screenMode ? 'Выйти' : fullscreenLabel}</span>
            </button>
          </div>
        </div>
        <div className="stage">
          <Instruments lab={lab} />
          <Bench lab={lab} fullscreen={screenMode !== null} />
        </div>
        <div className="experiment-controls">
          <fieldset>
            <legend>Диаметр стальной струны</legend>
            <div className="choices">
              {strings.map(diameter => (
                <button key={diameter} type="button" aria-pressed={lab.diameter === diameter}
                  onClick={() => lab.selectString(diameter)}>{format(diameter, 1)} мм</button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Груз на крючке</legend>
            <div className="choices">
              {massesG.map(mass => (
                <button key={mass} type="button" aria-pressed={lab.mass === mass} aria-label={`Груз ${mass} г`}
                  onClick={() => lab.mountWeight(lab.mass === mass ? null : mass)}>{mass} г</button>
              ))}
            </div>
          </fieldset>
          <button type="button" className="pluck-button" disabled={lab.mass === null} onClick={() => lab.pluck()}>
            Щипнуть струну <span aria-hidden="true">↗</span>
          </button>
        </div>
        <div className="instructions">
          <p>Перетащи груз из лотка на крючок, затем потяни струну вбок за середину и отпусти.
            Вынь штекер сигнального кабеля и верни его в подсвеченное гнездо, чтобы восстановить сигнал.</p>
          <CableControls lab={lab} />
        </div>
      </section>
      <Results lab={lab} inert={expanded} />
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
