import { useGLTF } from '@react-three/drei'
import { useEffect, useMemo, useState, type RefObject } from 'react'
import { OrthographicCamera, Quaternion, Vector3, type Object3D } from 'three'
import { useThree, type ThreeEvent } from '@react-three/fiber'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { pickupPosition } from '../physics/pickup'
import { getStringParameters, massesG, strings, type DiameterMm, type MassG } from '../physics/string'
import type { Experiment } from '../useExperiment'
import { StopwatchDisplay } from './Displays'
import { getScopeButtons, getScopeDials, getWatchButtons, InstrumentControls } from './InstrumentControls'
import type { Scope } from './useScope'
import { DropRing } from './DropRing'
import { SignalCable, type Connector } from './SignalCable'
import { Wire } from './Wire'
import { grabCursor, useSceneDrag } from './useSceneDrag'
import { textureTabletop } from './wood'

const modelsPath = `${import.meta.env.BASE_URL}models/`
// The Blender display anchors use local +Z as the normal and +Y as up.
// In the exported anchors those axes are +Y and −Z, respectively.
const displayRotation = -Math.PI / 2

function requiredNode(scene: Object3D, name: string) {
  const node = scene.getObjectByName(name)
  if (!node) throw new Error(`В модели установки отсутствует ${name}`)
  return node
}

function pose(node: Object3D) {
  return { position: node.getWorldPosition(new Vector3()), quaternion: node.getWorldQuaternion(new Quaternion()) }
}

function getApparatus(source: Object3D, weightSource: Object3D) {
  const apparatus = source.clone()
  apparatus.updateMatrixWorld(true)
  const scope = pose(requiredNode(apparatus, 'OSCILLOSCOPE_DISPLAY'))
  const stopwatch = pose(requiredNode(apparatus, 'STOPWATCH_DISPLAY'))

  const channels = strings.map((diameter, i) => {
    const tag = `0${i + 1}`
    const name = `STR_${tag}`
    const anchor = (suffix: string) => requiredNode(apparatus, `${name}_${suffix}`)
    const top = anchor('TOP').getWorldPosition(new Vector3())
    const end = anchor('END').getWorldPosition(new Vector3())
    const mid = anchor('MID').getWorldPosition(new Vector3())
    const length = getStringParameters(diameter, massesG[0]).lengthM
    if (Math.abs(top.distanceTo(end) - length) > 0.0005 ||
        Math.abs(top.x - end.x) > 0.0005 || Math.abs(top.z - end.z) > 0.0005 ||
        top.y <= end.y || mid.distanceTo(top.clone().lerp(end, 0.5)) > 0.0005) {
      throw new Error(`Неверные точки крепления струны ${name}`)
    }
    const pole = pose(requiredNode(apparatus, `PU_${tag}_POLE_FACE`))
    // Blender local −Y looks out of the pole and maps to glTF local +Z.
    const poleAxis = new Vector3(0, 0, 1).applyQuaternion(pole.quaternion)
    const axialGap = (top.z - pole.position.z) / poleAxis.z
    const expected = top.clone().lerp(end, pickupPosition)
    if (poleAxis.z < 0.9 || axialGap <= 0 ||
        pole.position.addScaledVector(poleAxis, axialGap).distanceTo(expected) > 0.0002) {
      throw new Error(`Полюс датчика не совмещён со струной ${name}`)
    }
    const hookObject = anchor('HOOK_SEAT')
    const seat = pose(hookObject)
    const hook = { ...seat, position: seat.position.clone().sub(top) }
    hookObject.removeFromParent()
    hookObject.position.set(0, 0, 0)
    hookObject.quaternion.identity()
    function connector(id: Connector['id'], node: string, length: number): Connector {
      const object = requiredNode(apparatus, node)
      const { position, quaternion } = pose(object)
      // The Blender plug's local +Z is local +Y in glTF.
      const outward = new Vector3(0, 1, 0).applyQuaternion(quaternion)
      object.removeFromParent()
      object.position.set(0, 0, 0)
      return { id, object, position, outward, length }
    }
    function signalCable(node: string, connectors: Connector[]) {
      const cable = requiredNode(apparatus, node)
      cable.removeFromParent()
      return { cable, connectors }
    }
    const cables = [
      signalCable(`CABLE_COAX_CH_${tag}`, [
        connector('AMP_OUT', `COAX_${tag}_AMP_PLUG`, 0.020),
        connector('SCOPE', `COAX_${tag}_SCOPE_PLUG`, 0.020),
      ]),
      ...([1, 2] as const).flatMap(lead => [
        signalCable(`CABLE_PU_${tag}_TAIL_${lead}`, [
          connector(lead === 1 ? 'PICKUP_HI' : 'PICKUP_LO', `LEAD_${tag}_SENSOR_${lead}`, 0.0102),
        ]),
        signalCable(`CABLE_PREAMP_${tag}_TAIL_${lead}`, [
          connector(lead === 1 ? 'AMP_IN_HI' : 'AMP_IN_LO', `LEAD_${tag}_AMP_${lead}`, 0.0102),
        ]),
      ]),
    ]
    return { diameter, top, end, hook, seat, hookObject, cables }
  })

  const weights = massesG.map(mass => ({
    mass,
    object: requiredNode(weightSource, `WEIGHT_${mass}`),
    slot: pose(requiredNode(apparatus, `RACK_SLOT_${mass}`)),
  }))
  const disposeTabletop = textureTabletop(requiredNode(apparatus, 'BENCH_SURFACE'))
  const scopeButtons = getScopeButtons(apparatus)
  const scopeDials = getScopeDials(apparatus)
  const watchButtons = getWatchButtons(apparatus)
  return { apparatus, channels, weights, scope, scopeButtons, scopeDials, stopwatch, watchButtons, disposeTabletop }
}

function Weight({ object, dragging, onGrab }: {
  object: Object3D
  dragging: boolean
  onGrab: (event: ThreeEvent<PointerEvent>) => void
}) {
  const weight = useMemo(() => object.clone(), [object])
  return (
    <group onPointerDown={onGrab}
      onPointerOver={event => grabCursor(event, true)} onPointerOut={event => grabCursor(event, false)}>
      <primitive object={weight} visible={!dragging} />
    </group>
  )
}

export function Apparatus({ lab, controls, scope, onFocusScope }: {
  lab: Experiment
  controls: RefObject<OrbitControlsImpl | null>
  scope: Scope
  onFocusScope?: () => void
}) {
  const [{ scene: apparatus }, { scene: weights }] = useGLTF([
    `${modelsPath}lab-apparatus.glb`, `${modelsPath}lab-weights.glb`,
  ], false, true)
  const model = useMemo(() => getApparatus(apparatus, weights), [apparatus, weights])
  useEffect(() => () => model.disposeTabletop(), [model])
  const camera = useThree(state => state.camera)
  const beginDrag = useSceneDrag(controls)
  const [drag, setDrag] = useState<{
    mass: MassG; object: Object3D; position: Vector3; quaternion: Quaternion; target: DiameterMm | 'rack' | null
  } | null>(null)
  const mounted = model.weights.find(weight => weight.mass === lab.mass)

  function grabWeight(event: ThreeEvent<PointerEvent>, weight: (typeof model.weights)[number]) {
    const { mass, object, slot } = weight
    const { position, quaternion } = pose(event.eventObject)
    const floating = object.clone()
    let target: DiameterMm | 'rack' | null = null
    const started = beginDrag(event, position, {
      move(next, ray) {
        const zoom = camera instanceof OrthographicCamera ? camera.zoom : 1000
        // Compare both the cursor and the weight's eye in screen space.
        const radius = Math.min(0.045, 28 / zoom)
        const eyeOffset = next.clone().sub(ray.closestPointToPoint(next, new Vector3()))
        const contact = new Vector3()
        const distanceTo = (point: Vector3) => Math.min(ray.distanceSqToPoint(point),
          ray.distanceSqToPoint(contact.copy(point).sub(eyeOffset)))
        let closest = radius ** 2
        target = null
        for (const { diameter, seat } of model.channels) {
          const distance = distanceTo(seat.position)
          if (distance >= closest) continue
          closest = distance
          target = diameter
        }
        if (weight === mounted && distanceTo(slot.position) < radius ** 2) target = 'rack'
        setDrag({ mass, object: floating, position: next.clone(), quaternion, target })
      },
      finish(cancelled) {
        setDrag(null)
        if (cancelled || target === null) return
        if (target === 'rack') lab.mountWeight(null)
        else lab.mountWeight(mass, target)
      },
    })
    if (started) setDrag({ mass, object: floating, position, quaternion, target })
  }

  return (
    <>
      <primitive object={model.apparatus} />
      <InstrumentControls pose={model.scope} buttons={model.scopeButtons} dials={model.scopeDials}
        scope={scope} controls={controls} onFocus={onFocusScope}
        watchButtons={model.watchButtons} watchQuaternion={model.stopwatch.quaternion}
        onWatch={{ toggle: lab.toggleWatch, mark: lab.toggleWatchMark, reset: lab.resetWatch }} />
      <group {...model.stopwatch}>
        <group rotation-x={displayRotation}>
          <StopwatchDisplay seconds={lab.watchMarkS ?? lab.watchS} marked={lab.watchMarkS !== null} />
        </group>
      </group>
      {model.channels.map(({ diameter, top, end, hook, seat, hookObject, cables }) => (
        <group key={diameter}>
          <Wire top={top} end={end} diameter={diameter} lab={lab} controls={controls}>
            <group {...hook}>
              <primitive object={hookObject} />
              {diameter === lab.diameter && mounted && <Weight object={mounted.object}
                dragging={drag?.mass === mounted.mass} onGrab={event => grabWeight(event, mounted)} />}
            </group>
          </Wire>
          {drag && <DropRing position={seat.position} radius={0.013} active={drag.target === diameter} />}
          {cables.map(cable => <SignalCable key={cable.cable.name} {...cable} diameter={diameter} lab={lab} controls={controls} />)}
        </group>
      ))}
      {model.weights.filter(weight => weight !== mounted).map(weight => (
        <group key={weight.mass} {...weight.slot}>
          <Weight object={weight.object} dragging={drag?.mass === weight.mass}
            onGrab={event => grabWeight(event, weight)} />
        </group>
      ))}
      {drag && <group position={drag.position} quaternion={drag.quaternion}><primitive object={drag.object} /></group>}
      {drag && mounted?.mass === drag.mass &&
        <DropRing position={mounted.slot.position} radius={0.018} active={drag.target === 'rack'} />}
    </>
  )
}
