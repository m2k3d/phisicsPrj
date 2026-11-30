import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { useThree, type ThreeEvent } from '@react-three/fiber'
import { BufferAttribute, Mesh, OrthographicCamera, Vector3, type Object3D } from 'three'
import type { DiameterMm } from '../physics/string'
import type { CableEnd, Experiment } from '../useExperiment'
import { DropRing } from './DropRing'
import { grabCursor, useSceneDrag } from './useSceneDrag'

export type Connector = {
  id: CableEnd
  object: Object3D
  position: Vector3
  outward: Vector3
  length: number
}

export function SignalCable({ cable, connectors, diameter, lab, controls }: {
  cable: Object3D
  connectors: Connector[]
  diameter: DiameterMm
  lab: Experiment
  controls: Parameters<typeof useSceneDrag>[0]
}) {
  const camera = useThree(state => state.camera)
  const invalidate = useThree(state => state.invalidate)
  const beginDrag = useSceneDrag(controls)
  const [drag, setDrag] = useState<{ id: CableEnd; position: Vector3; overPort: boolean } | null>(null)

  const meshes = useMemo(() => {
    const parts: { mesh: Mesh; rest: Float32Array; influence: Float32Array[] }[] = []
    const tails = connectors.map(({ position, outward, length }) => position.clone().addScaledVector(outward, length))
    cable.traverse(object => {
      if (!(object instanceof Mesh)) return
      const geometry = object.geometry.clone()
      const points = geometry.attributes.position
      const rest = new Float32Array(points.count * 3)
      const influence = tails.map(() => new Float32Array(points.count))
      const vertex = new Vector3()
      for (let i = 0; i < points.count; i++) {
        vertex.fromBufferAttribute(points, i).applyMatrix4(object.matrixWorld).toArray(rest, i * 3)
        for (const [index, tail] of tails.entries()) {
          const falloff = 0.014 + 1.6 * connectors[index].length
          const t = Math.max(0, 1 - Math.max(0, vertex.distanceTo(tail) - 0.002) / falloff)
          influence[index][i] = t * t * (3 - 2 * t)
        }
      }
      geometry.setAttribute('position', new BufferAttribute(rest.slice(), 3))
      geometry.deleteAttribute('normal')
      geometry.computeVertexNormals()
      const mesh = new Mesh(geometry, object.material)
      mesh.frustumCulled = false
      parts.push({ mesh, rest, influence })
    })
    return parts
  }, [cable, connectors])

  const disconnected = lab.disconnected[diameter]
  const positions = useMemo(() => connectors.map(({ id, position, outward, length }) => {
      if (drag?.id === id) return drag.position
      return disconnected?.includes(id)
        ? position.clone().addScaledVector(outward, length * 2.05).add(new Vector3(0, -0.009, 0))
        : position
  }), [connectors, disconnected, drag])

  useLayoutEffect(() => {
    const offsets = positions.map((position, i) => position.clone().sub(connectors[i].position))
    const vertex = new Vector3()
    for (const { mesh, rest, influence } of meshes) {
      const points = mesh.geometry.attributes.position
      for (let i = 0; i < points.count; i++) {
        vertex.fromArray(rest, i * 3)
        for (const [index, offset] of offsets.entries()) vertex.addScaledVector(offset, influence[index][i])
        points.setXYZ(i, vertex.x, vertex.y, vertex.z)
      }
      points.needsUpdate = true
      mesh.geometry.computeVertexNormals()
    }
    invalidate()
  }, [connectors, invalidate, meshes, positions])

  useEffect(() => () => meshes.forEach(({ mesh }) => mesh.geometry.dispose()), [meshes])

  function start(event: ThreeEvent<PointerEvent>, connector: Connector, origin: Vector3) {
    const { id, position, length } = connector
    let overPort = origin === position
    beginDrag(event, origin, {
      move(next, ray) {
        const displacement = next.clone().sub(position)
        const depth = displacement.dot(ray.direction)
        const screenDistanceSq = displacement.lengthSq() - depth ** 2
        const zoom = camera instanceof OrthographicCamera ? camera.zoom : 1000
        overPort = screenDistanceSq < Math.min(0.003 + length * 0.6, 13 / zoom) ** 2
        setDrag({
          id, overPort,
          position: overPort ? position : position.clone().add(displacement.clampLength(0, length * 3.25)),
        })
      },
      finish(cancelled) {
        setDrag(null)
        if (!cancelled) lab.setCableEnd(diameter, id, overPort)
      },
    })
  }

  return (
    <>
      {meshes.map(({ mesh }) => <primitive key={mesh.uuid} object={mesh} />)}
      {connectors.map((connector, i) => {
        const { id, object, outward, position, length } = connector
        const tip = positions[i].clone().addScaledVector(outward, length * 0.55)
        const radius = 0.003 + length * 0.35
        return (
          <group key={id}>
            <group position={positions[i]}>
              <primitive object={object} />
            </group>
            <mesh position={tip} visible={false} onPointerDown={event => start(event, connector, positions[i])}
              onPointerOver={event => grabCursor(event, true)} onPointerOut={event => grabCursor(event, false)}>
              <sphereGeometry args={[radius, 12, 8]} />
            </mesh>
            {(disconnected?.includes(id) || drag?.id === id) &&
              <DropRing position={position.clone().addScaledVector(outward, length * 0.25)}
                radius={radius} active={drag?.id === id && drag.overPort} />}
          </group>
        )
      })}
    </>
  )
}
