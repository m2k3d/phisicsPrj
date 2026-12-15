import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { useEffect, useEffectEvent, useMemo, useRef, type RefObject } from 'react'
import { MathUtils, Quaternion, Raycaster, Vector2, Vector3, type Intersection, type Mesh, type Object3D } from 'three'
import type { OrbitControls } from 'three-stdlib'
import horiz from '../../assets/blender/v3/horiz.json'
import vert from '../../assets/blender/v3/vert.json'
import { ScopeDisplay } from './Displays'
import { scopeKeys, scopeKnobs, type Scope, type ScopeKey, type ScopeKnob } from './useScope'

export type ScopeButton = { key: ScopeKey; object: Object3D }
export type ScopeDial = { name: ScopeKnob; object: Object3D }
const watchKeys = ['reset', 'toggle', 'mark'] as const
type WatchKey = (typeof watchKeys)[number]
type WatchButton = { key: WatchKey; object: Object3D }
const watchLabels: Record<WatchKey, string> = {
  reset: 'Сброс секундомера', toggle: 'Пуск / стоп секундомера', mark: 'Метка промежуточного времени',
}
const panelRotation = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2)
const scales = { HORIZONTAL: horiz, VERTICAL: vert }

export function getScopeButtons(apparatus: Object3D): ScopeButton[] {
  return scopeKeys.flatMap((key, index) => {
    const name = key === 'power' ? 'SCOPE_POWER_KEY' : `SCOPE_KEY_${String(index + 1).padStart(2, '0')}`
    const object = apparatus.getObjectByName(name)
    return object ? [{ key, object }] : []
  })
}

export function getScopeDials(apparatus: Object3D): ScopeDial[] {
  return scopeKnobs.flatMap(name => {
    const object = apparatus.getObjectByName(`SCOPE_KNOB_${name}`)
    return object ? [{ name, object }] : []
  })
}

export function getWatchButtons(apparatus: Object3D): WatchButton[] {
  return watchKeys.flatMap((key, index) => {
    const object = apparatus.getObjectByName(`STOPWATCH_KEY_0${index + 1}`)
    return object ? [{ key, object }] : []
  })
}

export function InstrumentControls({ buttons, dials, pose, controls, scope, onFocus,
  watchButtons, watchQuaternion, onWatch }: {
  buttons: ScopeButton[]
  dials: ScopeDial[]
  pose: { position: Vector3; quaternion: Quaternion }
  controls: RefObject<OrbitControls | null>
  scope: Scope
  onFocus?: () => void
  watchButtons: WatchButton[]
  watchQuaternion: Quaternion
  onWatch: Record<WatchKey, () => void>
}) {
  const { camera, gl, invalidate } = useThree()
  const release = useRef<((cancelled: boolean) => void) | null>(null)
  const pressed = useRef<ScopeKey | WatchKey | null>(null)
  const knobHits = useRef(new Map<ScopeKnob, Mesh>())
  const wheelRay = useMemo(() => new Raycaster(), [])
  const wheelPointer = useMemo(() => new Vector2(), [])
  const reducedMotion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  const aim = useMemo(() => pose.quaternion.clone().multiply(panelRotation), [pose])
  const watchAim = useMemo(() => watchQuaternion.clone().multiply(panelRotation), [watchQuaternion])
  const front = useMemo(() => new Vector3(0, 0, 1).applyQuaternion(aim), [aim])
  // The GLB pointer rests at the first tick. Viewed from the front,
  // positive local Y rotation is counterclockwise.
  const indices = { HORIZONTAL: scope.display.view.index, VERTICAL: scope.display.vertIndex }
  const knobs = useMemo(() => dials.map(dial => ({
    ...dial,
    rest: dial.object.quaternion.clone(),
    angle: 0,
    target: 0,
    hitCenter: dial.object.getWorldPosition(new Vector3())
      .addScaledVector(front, dial.name === 'SELECT' ? 0.009 : 0.0076),
  })), [dials, front])
  const keys = useMemo(() => [
    ...buttons.map(button => ({
      ...button, device: 'scope' as const, face: aim, depth: 0.003, height: 0.0125,
      width: button.key.startsWith('ch') || button.key === 'power' ? 0.012 : 0.0215,
    })),
    ...watchButtons.map(button => ({
      ...button, device: 'watch' as const, face: watchAim, depth: 0.0032, height: 0.012,
      width: button.key === 'mark' ? 0.014 : 0.018,
    })),
  ].map(button => {
    const inverseParent = button.object.parent!.getWorldQuaternion(new Quaternion()).invert()
    const normal = new Vector3(0, 0, 1).applyQuaternion(button.face)
    return {
      ...button, rest: button.object.position.clone(), offset: 0,
      outward: normal.clone().applyQuaternion(inverseParent),
      hitCenter: button.object.getWorldPosition(new Vector3()).addScaledVector(normal, button.depth),
    }
  }), [aim, buttons, watchAim, watchButtons])

  useEffect(() => () => {
    release.current?.(true)
    for (const key of keys) key.object.position.copy(key.rest)
    for (const knob of knobs) knob.object.quaternion.copy(knob.rest)
  }, [keys, knobs])

  function turn(knob: (typeof knobs)[number], steps: number) {
    if (knob.name === 'SELECT') knob.target -= steps * Math.PI / 10
    scope.turn(knob.name, steps)
    invalidate()
  }

  const wheelDial = useEffectEvent((event: WheelEvent) => {
    if (event.ctrlKey || event.deltaY === 0) return
    const bounds = gl.domElement.getBoundingClientRect()
    wheelPointer.set(
      (event.clientX - bounds.left) / bounds.width * 2 - 1,
      1 - (event.clientY - bounds.top) / bounds.height * 2,
    )
    wheelRay.setFromCamera(wheelPointer, camera)
    const hit = wheelRay.intersectObjects([...knobHits.current.values()], false)[0]
    if (!hit) return
    const knob = knobs.find(item => knobHits.current.get(item.name) === hit.object)
    if (!knob) return

    // Handle a knob before OrbitControls and leave other wheel events alone.
    event.preventDefault()
    event.stopImmediatePropagation()
    if (!release.current && controls.current?.enabled !== false) turn(knob, -Math.sign(event.deltaY))
  })

  useEffect(() => {
    if (onFocus) return
    const canvas = gl.domElement
    const wheel = (event: WheelEvent) => wheelDial(event)
    canvas.addEventListener('wheel', wheel, { capture: true, passive: false })
    return () => canvas.removeEventListener('wheel', wheel, true)
  }, [gl, onFocus])

  useFrame((_, delta) => {
    for (const key of keys) {
      const desired = pressed.current === key.key ? -0.0007 : 0
      const current = key.offset
      const next = Math.abs(desired - current) < 0.000005 || reducedMotion.matches
        ? desired : MathUtils.damp(current, desired, 40, Math.min(delta, 1 / 30))
      if (next === current) continue
      key.offset = next
      key.object.position.copy(key.rest).addScaledVector(key.outward, next)
      if (next !== desired) invalidate()
    }
    for (const knob of knobs) {
      let target = knob.target
      if (knob.name !== 'SELECT') {
        const stops = scales[knob.name]
        target = MathUtils.degToRad(stops[0].clockwiseDeg - stops[indices[knob.name]].clockwiseDeg)
      }
      if (knob.angle === target) continue
      const step = reducedMotion.matches || Math.abs(knob.angle - target) < 0.001
        ? target : MathUtils.damp(knob.angle, target, 30, Math.min(delta, 1 / 30))
      knob.angle = step
      // The local glTF +Y axis points out of the knob's cap.
      knob.object.quaternion.copy(knob.rest)
      knob.object.rotateY(step)
      if (step !== target) invalidate()
    }
  })

  function interact(event: ThreeEvent<PointerEvent>, options: {
    click?: (hit: Intersection) => void; key?: ScopeKey | WatchKey; knob?: (typeof knobs)[number]
  }) {
    const orbit = controls.current
    if (event.button !== 0 || !event.isPrimary || release.current || orbit?.enabled === false) return
    event.stopPropagation()
    const canvas = gl.domElement
    const id = event.pointerId
    const object = event.object
    const wasEnabled = orbit?.enabled
    const raycaster = new Raycaster()
    const { click, key, knob } = options
    const startX = event.clientX
    const startY = event.clientY
    const stepPx = knob?.name === 'SELECT' ? 6 : 14
    let detents = 0
    let moved = false

    function finish(cancelled: boolean) {
      release.current = null
      pressed.current = null
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', cancel)
      canvas.removeEventListener('lostpointercapture', cancel)
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
      if (orbit && wasEnabled !== undefined) orbit.enabled = wasEnabled
      if (cancelled) canvas.style.cursor = ''
      invalidate()
    }

    function move(pointer: PointerEvent) {
      if (!knob || pointer.pointerId !== id) return
      const dx = pointer.clientX - startX
      moved ||= Math.hypot(dx, pointer.clientY - startY) >= 6
      const offset = Math.trunc(dx / stepPx)
      let next = offset
      if (knob.name !== 'SELECT') {
        const origin = indices[knob.name]
        next = MathUtils.clamp(origin + offset, 0, scales[knob.name].length - 1) - origin
      }
      const steps = next - detents
      if (steps === 0) return
      detents = next
      turn(knob, steps)
    }

    function up(pointer: PointerEvent) {
      if (pointer.pointerId !== id) return
      move(pointer)
      if (!click || moved) {
        finish(false)
        return
      }
      const bounds = canvas.getBoundingClientRect()
      raycaster.setFromCamera(new Vector2(
        (pointer.clientX - bounds.left) / bounds.width * 2 - 1,
        1 - (pointer.clientY - bounds.top) / bounds.height * 2,
      ), camera)
      const hit = raycaster.intersectObject(object, false)[0]
      finish(!hit)
      if (hit) click(hit)
    }

    function cancel(pointer: PointerEvent) {
      if (pointer.pointerId === id) finish(true)
    }

    if (orbit) orbit.enabled = false
    release.current = finish
    pressed.current = key ?? null
    canvas.style.cursor = knob ? 'ew-resize' : 'pointer'
    canvas.setPointerCapture(id)
    if (knob) canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', cancel)
    canvas.addEventListener('lostpointercapture', cancel)
    invalidate()
  }

  function hover(inside: boolean, cursor = 'pointer') {
    if (!release.current) gl.domElement.style.cursor = inside ? cursor : ''
  }

  return (
    <>
      <group position={pose.position} quaternion={aim}>
        <ScopeDisplay scope={scope}
          onPointerDown={(event, place) => !onFocus && interact(event, {
            click: hit => { if (hit.uv) place(hit.uv.x) },
          })}
          onPointerOver={() => hover(true)} onPointerOut={() => hover(false)} />
        {onFocus && <mesh position={[0.039, -0.012825, -0.037]}
          onClick={event => {
            if (event.delta > 4 || controls.current?.enabled === false) return
            event.stopPropagation()
            hover(false)
            onFocus()
          }}
          onPointerOver={() => hover(true)}
          onPointerOut={() => hover(false)}>
          <boxGeometry args={[0.26535, 0.15175, 0.084]} />
          <meshBasicMaterial visible={false} />
        </mesh>}
      </group>
      {keys.filter(button => button.device === 'watch' || !onFocus).map(button => (
        <mesh key={button.key} position={button.hitCenter} quaternion={button.face}
          onPointerDown={event => interact(event, {
            key: button.key,
            click: () => button.device === 'watch' ? onWatch[button.key]() : scope.press(button.key),
          })}
          onPointerOver={event => {
            event.stopPropagation()
            hover(true)
            if (button.device === 'watch') gl.domElement.title = watchLabels[button.key]
          }}
          onPointerOut={() => {
            hover(false)
            if (button.device === 'watch') gl.domElement.removeAttribute('title')
          }}>
          <planeGeometry args={[button.width, button.height]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      ))}
      {!onFocus && knobs.map(knob => (
        <mesh key={knob.name} position={knob.hitCenter} quaternion={aim}
          ref={mesh => {
            if (mesh) knobHits.current.set(knob.name, mesh)
            else knobHits.current.delete(knob.name)
          }}
          onPointerDown={event => interact(event, { knob, click: knob.name === 'SELECT' ? scope.selectCursor : undefined })}
          onPointerOver={event => { event.stopPropagation(); hover(true, 'ew-resize') }}
          onPointerOut={() => hover(false)}>
          <circleGeometry args={[0.0105, 28]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      ))}
    </>
  )
}
