import { useGLTF } from '@react-three/drei'
import { useMemo, type RefObject } from 'react'
import { Quaternion, Vector3, type Object3D } from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { getStringParameters, massesG, strings } from '../physics/string'
import type { Experiment } from '../useExperiment'
import { ScopeDisplay, StopwatchDisplay } from './Displays'
import { Wire } from './Wire'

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
    const name = `STR_0${i + 1}`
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
    const hookObject = anchor('HOOK_SEAT')
    const hook = pose(hookObject)
    hook.position.sub(top)
    hookObject.removeFromParent()
    hookObject.position.set(0, 0, 0)
    hookObject.quaternion.identity()
    return { diameter, top, end, hook, hookObject }
  })

  const weights = massesG.map(mass => ({
    mass,
    object: requiredNode(weightSource, `WEIGHT_${mass}`),
    slot: pose(requiredNode(apparatus, `RACK_SLOT_${mass}`)),
  }))
  return { apparatus, channels, weights, scope, stopwatch }
}

function Weight({ lab, mass, object }: { lab: Experiment; mass: (typeof massesG)[number]; object: Object3D }) {
  const weight = useMemo(() => object.clone(), [object])
  return (
    <group onClick={event => { event.stopPropagation(); lab.mountWeight(lab.mass === mass ? null : mass) }}
      onPointerOver={event => { if (event.nativeEvent.target instanceof HTMLElement) event.nativeEvent.target.style.cursor = 'pointer' }}
      onPointerOut={event => { if (event.nativeEvent.target instanceof HTMLElement) event.nativeEvent.target.style.cursor = '' }}>
      <primitive object={weight} />
    </group>
  )
}

export function Apparatus({ lab, controls }: {
  lab: Experiment
  controls: RefObject<OrbitControlsImpl | null>
}) {
  const [{ scene: apparatus }, { scene: weights }] = useGLTF([
    `${modelsPath}lab-apparatus.glb`, `${modelsPath}lab-weights.glb`,
  ], false, true)
  const model = useMemo(() => getApparatus(apparatus, weights), [apparatus, weights])
  const mounted = model.weights.find(weight => weight.mass === lab.mass)

  return (
    <>
      <primitive object={model.apparatus} />
      <group {...model.scope}>
        <group rotation-x={displayRotation}><ScopeDisplay lab={lab} /></group>
      </group>
      <group {...model.stopwatch}>
        <group rotation-x={displayRotation}><StopwatchDisplay seconds={lab.watchS} /></group>
      </group>
      {model.channels.map(({ diameter, top, end, hook, hookObject }) => (
        <Wire key={diameter} top={top} end={end} diameter={diameter} lab={lab} controls={controls}>
          <group {...hook}>
            <primitive object={hookObject} />
            {diameter === lab.diameter && mounted && <Weight lab={lab} {...mounted} />}
          </group>
        </Wire>
      ))}
      {model.weights.filter(weight => weight !== mounted).map(weight => (
        <group key={weight.mass} {...weight.slot}>
          <Weight lab={lab} {...weight} />
        </group>
      ))}
    </>
  )
}
