import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { CylinderGeometry, Group, Mesh, Plane, PlaneGeometry, Vector3 } from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { pluckX, pluckZ } from '../physics/pickup'
import { getAmplitude, getDisplacement, getSuspensionAngle, type DiameterMm } from '../physics/string'
import type { Experiment } from '../useExperiment'
const intersection = new Vector3()
const swingAxis = new Vector3(-pluckZ, 0, pluckX)
const vertexShader = `
  varying vec2 surfaceUv;
  void main() {
    surfaceUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const fragmentShader = `
  varying vec2 surfaceUv;
  void main() {
    float center = 1.0 - abs(surfaceUv.x * 2.0 - 1.0);
    float taper = smoothstep(0.0, 0.16, surfaceUv.y) * smoothstep(0.0, 0.16, 1.0 - surfaceUv.y);
    gl_FragColor = vec4(1.0, 0.63, 0.28, (0.14 + 0.35 * center) * taper * smoothstep(0.0, 0.17, center));
  }
`

export function Wire({ top, end, diameter, lab, controls, children }: {
  top: Vector3
  end: Vector3
  diameter: DiameterMm
  lab: Experiment
  controls: RefObject<OrbitControlsImpl | null>
  children: ReactNode
}) {
  const selected = lab.diameter === diameter
  const dragging = useRef<{ id: number; fromX: number } | null>(null)
  const envelope = useRef<Mesh>(null)
  const suspension = useRef<Group>(null)
  const length = top.distanceTo(end)
  const midpoint = useMemo(() => end.clone().sub(top).multiplyScalar(0.5), [top, end])
  const wirePlane = useMemo(() => new Plane(new Vector3(0, 0, 1), -top.z), [top])
  // Keep sub-pixel steel wires visible at the initial viewing distance.
  const radius = 0.00042 + diameter * 0.00065
  const cylinder = useMemo(() => new CylinderGeometry(radius, radius, length, 8, 40), [radius, length])
  const ribbon = useMemo(() => new PlaneGeometry(2, length, 16, 32), [length])
  const cylinderBase = useMemo(() => cylinder.attributes.position.clone(), [cylinder])
  const ribbonBase = useMemo(() => ribbon.attributes.position.clone(), [ribbon])
  const lastWidth = useRef(0)
  const lastDisplacement = useRef(0)
  const invalidate = useThree(state => state.invalidate)
  const canvas = useThree(state => state.gl.domElement)
  const motionRef = lab.motion

  useEffect(() => () => { cylinder.dispose(); ribbon.dispose() }, [cylinder, ribbon])
  useEffect(() => {
    function cancel(event: PointerEvent) {
      if (dragging.current?.id !== event.pointerId) return
      dragging.current = null
      motionRef.current.dragM = null
      if (controls.current) controls.current.enabled = true
      invalidate()
    }
    canvas.addEventListener('pointercancel', cancel)
    canvas.addEventListener('lostpointercapture', cancel)
    return () => {
      canvas.removeEventListener('pointercancel', cancel)
      canvas.removeEventListener('lostpointercapture', cancel)
    }
  }, [canvas, controls, invalidate, motionRef])

  useFrame(() => {
    const motion = lab.motion.current
    const pluck = selected ? motion.pluck : null
    const time = motion.clock.elapsedSeconds(performance.now())
    const amplitudeM = pluck ? getAmplitude(pluck, time) : 0
    const oscillating = amplitudeM > 0.00038
    const dragM = selected ? motion.dragM : null
    const angle = dragM !== null
      ? getSuspensionAngle(dragM, 0)
      : pluck ? getSuspensionAngle(pluck.initialDisplacementM, time) : 0
    suspension.current?.quaternion.setFromAxisAngle(swingAxis, angle)
    if (oscillating || (pluck && angle !== 0)) invalidate()
    const displacementM = dragM ?? (pluck && lab.slow && oscillating ? getDisplacement(pluck, time, 0.5) : 0)
    const widthM = lab.slow ? 0 : amplitudeM
    const bend = displacementM

    if (Math.abs(bend - lastDisplacement.current) > 0.000004 || (bend === 0 && lastDisplacement.current !== 0)) {
      const points = cylinder.attributes.position
      for (let i = 0; i < points.count; i++) {
        const offset = bend * Math.cos(Math.PI * cylinderBase.getY(i) / length)
        points.setX(i, cylinderBase.getX(i) + offset * pluckX)
        points.setZ(i, cylinderBase.getZ(i) + offset * pluckZ)
      }
      points.needsUpdate = true
      lastDisplacement.current = bend
    }

    if (envelope.current) envelope.current.visible = widthM > 0.00038
    if (widthM <= 0.00038 || Math.abs(widthM - lastWidth.current) < 0.000012) return
    const points = ribbon.attributes.position
    for (let i = 0; i < points.count; i++) {
      const offset = ribbonBase.getX(i) * widthM * Math.cos(Math.PI * ribbonBase.getY(i) / length)
      points.setX(i, offset * pluckX)
      points.setZ(i, offset * pluckZ)
    }
    points.needsUpdate = true
    lastWidth.current = widthM
  })

  function start(event: ThreeEvent<PointerEvent>) {
    if (event.button !== 0 || !event.isPrimary || dragging.current || controls.current?.enabled === false) return
    event.stopPropagation()
    if (!event.ray.intersectPlane(wirePlane, intersection) || !lab.startDrag(diameter)) return
    dragging.current = { id: event.pointerId, fromX: intersection.x }
    if (controls.current) controls.current.enabled = false
    const capture = event.target as unknown as Element
    capture.setPointerCapture(event.pointerId)
  }

  function move(event: ThreeEvent<PointerEvent>) {
    const drag = dragging.current
    if (!drag || drag.id !== event.pointerId || lab.motion.current.dragM === null) return
    event.stopPropagation()
    if (!event.ray.intersectPlane(wirePlane, intersection)) return
    lab.motion.current.dragM = Math.min(0.023, Math.max(-0.023, (intersection.x - drag.fromX) / pluckX))
    invalidate()
  }

  function finish(event: ThreeEvent<PointerEvent>) {
    if (dragging.current?.id !== event.pointerId) return
    event.stopPropagation()
    const displacement = lab.motion.current.dragM
    dragging.current = null
    lab.motion.current.dragM = null
    if (controls.current) controls.current.enabled = true
    const capture = event.target as unknown as Element
    if (capture.hasPointerCapture(event.pointerId)) capture.releasePointerCapture(event.pointerId)
    if (displacement !== null) lab.pluck(displacement)
    invalidate()
  }

  return (
    <group ref={suspension} position={top}>
      {children}
      <group position={midpoint}>
        <mesh geometry={cylinder} frustumCulled={false}>
          <meshStandardMaterial color={selected ? '#f0af59' : '#c8d5dd'}
            emissive={selected ? '#a26022' : '#52626b'} emissiveIntensity={0.48} metalness={0.19} roughness={0.34} />
        </mesh>
        <mesh ref={envelope} geometry={ribbon} visible={false} frustumCulled={false}>
          <shaderMaterial transparent depthWrite={false} vertexShader={vertexShader} fragmentShader={fragmentShader} />
        </mesh>
        <mesh visible={false} onPointerDown={start} onPointerMove={move} onPointerUp={finish}
          onPointerOver={event => {
            if (event.nativeEvent.target instanceof HTMLElement) {
              event.nativeEvent.target.style.cursor = lab.mass === null ? 'pointer' : selected ? 'grab' : ''
            }
          }}
          onPointerOut={event => { if (event.nativeEvent.target instanceof HTMLElement) event.nativeEvent.target.style.cursor = '' }}>
          <boxGeometry args={[0.044, length * 0.62, 0.026]} />
        </mesh>
      </group>
    </group>
  )
}
