import { Environment, Lightformer, OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Component, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { MathUtils, OrthographicCamera, Spherical, Vector3 } from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import preview from '../../assets/blender/v3/renders/v3-1/01_overview.png'
import type { Experiment } from '../useExperiment'
import { Apparatus } from './Apparatus'
import { useScope, type Scope } from './useScope'
import { scopePosition, scopeTarget, scopeZoom, viewPosition, viewTarget, viewZoom } from './view'

type ViewPose = { position: Vector3; target: Vector3; zoom: number }

function stopOrbitMomentum(orbit: OrbitControlsImpl) {
  const damping = orbit.enableDamping
  orbit.enableDamping = false
  orbit.update()
  orbit.enableDamping = damping
}

function Camera({ controls, version, fullscreen, leftInset, focused }: {
  controls: React.RefObject<OrbitControlsImpl | null>
  version: number
  fullscreen: boolean
  leftInset: number
  focused: boolean
}) {
  const { camera, size, invalidate } = useThree()
  const overviewZoom = viewZoom(size.width - leftInset, size.height)
  const zoom = focused ? scopeZoom(size.width - leftInset, size.height) : overviewZoom
  const previous = useRef<{ zoom: number; version: number; fullscreen: boolean; focused: boolean }>(null)
  const overview = useRef<{ position: Vector3; target: Vector3; zoomRatio: number }>(null)
  const transition = useRef<{
    from: ViewPose; to: ViewPose; fromOrbit: Spherical; toOrbit: Spherical; start: number; wasEnabled: boolean
  }>(null)

  useFrame(() => {
    const motion = transition.current
    const orbit = controls.current
    if (!motion || !orbit || !(camera instanceof OrthographicCamera)) return
    const elapsed = performance.now() - motion.start
    const t = MathUtils.smoothstep(elapsed, 0, 360)
    orbit.target.lerpVectors(motion.from.target, motion.to.target, t)
    const { fromOrbit, toOrbit } = motion
    camera.position.setFromSphericalCoords(
      MathUtils.lerp(fromOrbit.radius, toOrbit.radius, t),
      MathUtils.lerp(fromOrbit.phi, toOrbit.phi, t),
      MathUtils.lerp(fromOrbit.theta, toOrbit.theta, t),
    ).add(orbit.target)
    camera.lookAt(orbit.target)
    camera.zoom = MathUtils.lerp(motion.from.zoom, motion.to.zoom, t)
    camera.updateProjectionMatrix()
    if (t < 1) {
      invalidate()
    } else {
      transition.current = null
      if (!focused) overview.current = null
      orbit.enabled = motion.wasEnabled
      orbit.update()
    }
  }, -2)

  useLayoutEffect(() => {
    if (!(camera instanceof OrthographicCamera) || zoom <= 0) return
    // Keep the overview centered beside the instruments while rendering to the full canvas.
    camera.setViewOffset(size.width, size.height, -leftInset / 2, 0, size.width, size.height)
    const last = previous.current
    previous.current = { zoom, version, fullscreen, focused }
    if (last?.version === version && last.fullscreen === fullscreen && last.focused === focused) {
      const ratio = zoom / last.zoom
      camera.zoom *= ratio
      if (transition.current) {
        transition.current.from.zoom *= ratio
        transition.current.to.zoom *= ratio
      }
      camera.updateProjectionMatrix()
      invalidate()
      return
    }
    const orbit = controls.current
    const changedView = last?.version === version && last.fullscreen === fullscreen && last.focused !== focused
    if (orbit && focused && changedView && !overview.current) {
      overview.current = { position: camera.position.clone(), target: orbit.target.clone(), zoomRatio: camera.zoom / last.zoom }
    }
    const saved = !focused && changedView ? overview.current : null
    const destination = {
      position: saved?.position ?? new Vector3(...(focused ? scopePosition : viewPosition)),
      target: saved?.target ?? new Vector3(...(focused ? scopeTarget : viewTarget)),
      zoom: saved ? saved.zoomRatio * overviewZoom : zoom,
    }
    const wasEnabled = transition.current?.wasEnabled ?? orbit?.enabled ?? true
    if (orbit && changedView && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const from = { position: camera.position.clone(), target: orbit.target.clone(), zoom: camera.zoom }
      const fromOrbit = new Spherical().setFromVector3(from.position.clone().sub(from.target))
      const toOrbit = new Spherical().setFromVector3(destination.position.clone().sub(destination.target))
      // Take the short arc around the bench when switching views from behind it.
      const azimuthChange = MathUtils.euclideanModulo(toOrbit.theta - fromOrbit.theta + Math.PI, 2 * Math.PI) - Math.PI
      toOrbit.theta = fromOrbit.theta + azimuthChange
      stopOrbitMomentum(orbit)
      transition.current = {
        from,
        to: destination,
        fromOrbit,
        toOrbit,
        start: performance.now(),
        wasEnabled,
      }
      orbit.enabled = false
      invalidate()
      return
    }
    transition.current = null
    if (!focused) overview.current = null
    if (orbit) stopOrbitMomentum(orbit)
    camera.zoom = destination.zoom
    camera.position.copy(destination.position)
    camera.updateProjectionMatrix()
    if (orbit) {
      orbit.target.copy(destination.target)
      orbit.update()
      orbit.enabled = wasEnabled
    }
    invalidate()
  }, [camera, controls, focused, fullscreen, invalidate, leftInset, overviewZoom, size.height, size.width, version, zoom])

  return (
    <OrbitControls ref={controls} target={viewTarget}
      minZoom={zoom * (focused ? 0.88 : 0.78)} maxZoom={zoom * (focused ? 1.8 : 2.45)} />
  )
}

function Stage({ lab, scope, version, fullscreen, leftInset, focused, onFocus, onReady }: {
  lab: Experiment; scope: Scope; version: number; fullscreen: boolean; leftInset: number; focused: boolean
  onFocus: () => void; onReady: () => void
}) {
  const controls = useRef<OrbitControlsImpl>(null)
  useEffect(onReady, [onReady])
  return (
    <>
      <Camera controls={controls} version={version} fullscreen={fullscreen} leftInset={leftInset} focused={focused} />
      <hemisphereLight args={['#eaf3ff', '#8c97a4', 1.2]} />
      <directionalLight position={[-1, 2, 1.6]} color="#fff0de" intensity={2.1} />
      <directionalLight position={[0.5, 1, -1.4]} color="#d0e6ff" intensity={1.15} />
      <Environment resolution={64}>
        <color attach="background" args={['#444753']} />
        <Lightformer position={[0, 2.5, 1.4]} rotation-x={Math.PI / 3} scale={[4, 2, 1]} intensity={2.5} />
        <Lightformer position={[-2.5, 1, 0.5]} rotation-y={-Math.PI / 2} scale={[2, 3, 1]} intensity={1.6} />
        <Lightformer position={[0, 0.8, -2.5]} rotation-y={Math.PI} scale={[3, 1, 1]} intensity={1.15} />
      </Environment>
      <Apparatus lab={lab} scope={scope} controls={controls} onFocusScope={focused ? undefined : onFocus} />
    </>
  )
}

function StaticBench() {
  return (
    <div className="scene-fallback">
      <img src={preview} alt="Установка V3.1 с тремя струнами, приборами и грузами" />
      <p>Не удалось загрузить 3D-установку. Для опыта используй кнопки под изображением.</p>
    </div>
  )
}

class GraphicsBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? <StaticBench /> : this.props.children }
}

export function Bench({ lab, fullscreen }: { lab: Experiment; fullscreen: boolean }) {
  const bench = useRef<HTMLDivElement>(null)
  const [leftInset, setLeftInset] = useState(0)
  const [version, setVersion] = useState(0)
  const [ready, setReady] = useState(false)
  const [focused, setFocused] = useState(false)
  const scope = useScope(lab)
  const { powered, channel, status, measurement, showCursors, cursorInterval, cursorPosition, timebase } = scope.display
  const onReady = useCallback(() => setReady(true), [])
  const focusScope = useCallback(() => setFocused(true), [])
  useLayoutEffect(() => {
    const element = bench.current!
    setLeftInset(parseFloat(getComputedStyle(element).paddingLeft))
    const observer = new ResizeObserver(([entry]) => setLeftInset(entry.contentRect.left))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={bench} className="bench" data-testid="bench">
      <div className="viewport" aria-label="Трёхмерная установка">
        <GraphicsBoundary>
          <Canvas orthographic camera={{ position: viewPosition, near: 0.1, far: 100 }}
            dpr={[1, 1.6]} frameloop="demand" fallback={<StaticBench />}>
            <Suspense fallback={null}>
              <Stage lab={lab} scope={scope} version={version} fullscreen={fullscreen}
                leftInset={leftInset} focused={focused} onFocus={focusScope} onReady={onReady} />
            </Suspense>
          </Canvas>
          {!ready && <p className="scene-loading" role="status">Загрузка установки…</p>}
        </GraphicsBoundary>
      </div>
      <div className="view-actions">
        {ready && <button className="view-reset" type="button" onClick={() => setFocused(value => !value)}>
          {focused ? 'Общий вид' : 'Осциллограф крупнее'}
        </button>}
        {!focused && <button className="view-reset" type="button" title="Вернуть исходный ракурс" onClick={() => setVersion(v => v + 1)}>
          <span aria-hidden="true">↶</span> Сбросить ракурс
        </button>}
      </div>
      {ready && <output className="scope-status" aria-label="Состояние осциллографа">
        {powered ? `CH${channel + 1} · ${status}` : status}
        {measurement && powered && ` · ${measurement}`}
        {powered && ` · ${timebase} · ${scope.display.verticalScale}`}
        {showCursors && powered && ' · Курсоры'}
        {cursorPosition && powered && ` · ${cursorPosition}`}
        {cursorInterval && powered && ` · ${cursorInterval}`}
      </output>}
    </div>
  )
}
