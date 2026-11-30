import { useEffect, useRef, type RefObject } from 'react'
import { useThree, type ThreeEvent } from '@react-three/fiber'
import { Plane, Raycaster, Vector2, Vector3 } from 'three'
import type { OrbitControls } from 'three-stdlib'

type DragHandlers = {
  move: (position: Vector3, ray: Raycaster['ray']) => void
  finish: (cancelled: boolean) => void
}

export function useSceneDrag(controls: RefObject<OrbitControls | null>) {
  const { camera, gl, invalidate } = useThree()
  const active = useRef<((cancelled: boolean) => void) | null>(null)
  useEffect(() => () => active.current?.(true), [])

  return (event: ThreeEvent<PointerEvent>, origin: Vector3, handlers: DragHandlers) => {
    if (event.button !== 0 || !event.isPrimary || active.current || controls.current?.enabled === false) return false
    const normal = camera.getWorldDirection(new Vector3())
    const plane = new Plane().setFromNormalAndCoplanarPoint(normal, origin)
    const grab = event.ray.intersectPlane(plane, new Vector3())
    if (!grab) return false

    event.stopPropagation()
    const offset = origin.clone().sub(grab)
    const canvas = gl.domElement
    const id = event.pointerId
    const orbit = controls.current
    const caster = new Raycaster()
    const pointer = new Vector2()
    const position = new Vector3()
    const startX = event.clientX
    const startY = event.clientY
    let moved = false

    function move(pointerEvent: PointerEvent) {
      if (pointerEvent.pointerId !== id) return
      moved ||= Math.hypot(pointerEvent.clientX - startX, pointerEvent.clientY - startY) >= 3
      const bounds = canvas.getBoundingClientRect()
      pointer.set((pointerEvent.clientX - bounds.left) / bounds.width * 2 - 1,
        1 - (pointerEvent.clientY - bounds.top) / bounds.height * 2)
      caster.setFromCamera(pointer, camera)
      if (caster.ray.intersectPlane(plane, position)) handlers.move(position.add(offset), caster.ray)
      invalidate()
    }

    function up(pointerEvent: PointerEvent) {
      if (pointerEvent.pointerId !== id) return
      move(pointerEvent)
      finish(!moved)
    }

    function cancel(pointerEvent: PointerEvent) {
      if (pointerEvent.pointerId === id) finish(true)
    }

    function finish(cancelled: boolean) {
      active.current = null
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', cancel)
      canvas.removeEventListener('lostpointercapture', cancel)
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
      if (orbit) orbit.enabled = true
      canvas.style.cursor = ''
      handlers.finish(cancelled)
      invalidate()
    }

    active.current = finish
    if (orbit) orbit.enabled = false
    canvas.setPointerCapture(id)
    canvas.style.cursor = 'grabbing'
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', cancel)
    canvas.addEventListener('lostpointercapture', cancel)
    return true
  }
}

export function grabCursor(event: ThreeEvent<PointerEvent>, hovering: boolean) {
  const element = event.nativeEvent.target
  if (element instanceof HTMLCanvasElement && !element.hasPointerCapture(event.pointerId)) {
    element.style.cursor = hovering ? 'grab' : ''
  }
}
