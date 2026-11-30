import { Environment, Lightformer, OrbitControls } from '@react-three/drei'
import { Canvas, useThree } from '@react-three/fiber'
import { Component, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { OrthographicCamera } from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import preview from '../../assets/blender/v3/renders/v3-1/01_overview.png'
import type { Experiment } from '../useExperiment'
import { Apparatus } from './Apparatus'
import { viewPosition, viewTarget, viewZoom } from './view'

function Camera({ controls, version, fullscreen, leftInset }: {
  controls: React.RefObject<OrbitControlsImpl | null>
  version: number
  fullscreen: boolean
  leftInset: number
}) {
  const { camera, size, invalidate } = useThree()
  const zoom = viewZoom(size.width - leftInset, size.height)
  const previous = useRef<{ zoom: number; version: number; fullscreen: boolean }>(null)

  useLayoutEffect(() => {
    if (!(camera instanceof OrthographicCamera) || zoom <= 0) return
    // Keep the overview centered beside the instruments while rendering to the full canvas.
    camera.setViewOffset(size.width, size.height, -leftInset / 2, 0, size.width, size.height)
    const last = previous.current
    previous.current = { zoom, version, fullscreen }
    if (last?.version === version && last.fullscreen === fullscreen) {
      camera.zoom *= zoom / last.zoom
      camera.updateProjectionMatrix()
      invalidate()
      return
    }
    const orbit = controls.current
    const damping = orbit?.enableDamping ?? false
    if (orbit) {
      orbit.enableDamping = false
      orbit.update()
    }
    camera.zoom = zoom
    camera.position.set(...viewPosition)
    camera.updateProjectionMatrix()
    if (orbit) {
      orbit.target.set(...viewTarget)
      orbit.update()
      orbit.enableDamping = damping
    }
    invalidate()
  }, [camera, controls, fullscreen, invalidate, leftInset, size.height, size.width, version, zoom])

  return (
    <OrbitControls ref={controls} target={viewTarget}
      minZoom={zoom * 0.78} maxZoom={zoom * 2.45}
      minAzimuthAngle={-0.53} maxAzimuthAngle={0.53}
      minPolarAngle={Math.PI * 0.24} maxPolarAngle={Math.PI * 0.51} />
  )
}

function Stage({ lab, version, fullscreen, leftInset, onReady }: {
  lab: Experiment; version: number; fullscreen: boolean; leftInset: number; onReady: () => void
}) {
  const controls = useRef<OrbitControlsImpl>(null)
  useEffect(onReady, [onReady])
  return (
    <>
      <Camera controls={controls} version={version} fullscreen={fullscreen} leftInset={leftInset} />
      <hemisphereLight args={['#eaf3ff', '#8c97a4', 1.2]} />
      <directionalLight position={[-1, 2, 1.6]} color="#fff0de" intensity={2.1} />
      <directionalLight position={[0.5, 1, -1.4]} color="#d0e6ff" intensity={1.15} />
      <Environment resolution={64}>
        <color attach="background" args={['#444753']} />
        <Lightformer position={[0, 2.5, 1.4]} rotation-x={Math.PI / 3} scale={[4, 2, 1]} intensity={2.5} />
        <Lightformer position={[-2.5, 1, 0.5]} rotation-y={-Math.PI / 2} scale={[2, 3, 1]} intensity={1.6} />
        <Lightformer position={[0, 0.8, -2.5]} rotation-y={Math.PI} scale={[3, 1, 1]} intensity={1.15} />
      </Environment>
      <Apparatus lab={lab} controls={controls} />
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
  const onReady = useCallback(() => setReady(true), [])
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
              <Stage lab={lab} version={version} fullscreen={fullscreen} leftInset={leftInset} onReady={onReady} />
            </Suspense>
          </Canvas>
          {!ready && <p className="scene-loading" role="status">Загрузка установки…</p>}
        </GraphicsBoundary>
      </div>
      <button className="view-reset" type="button" title="Вернуть исходный ракурс" onClick={() => setVersion(v => v + 1)}>
        <span aria-hidden="true">↶</span> Сбросить ракурс
      </button>
    </div>
  )
}
