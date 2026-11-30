import { Billboard } from '@react-three/drei'
import type { Vector3 } from 'three'

export function DropRing({ position, radius, active = false }: {
  position: Vector3
  radius: number
  active?: boolean
}) {
  return (
    <Billboard position={position}>
      <mesh renderOrder={2}>
        <ringGeometry args={[radius * 0.87, radius, 32]} />
        <meshBasicMaterial color={active ? '#b7f8ba' : '#ffd48d'} transparent
          opacity={active ? 1 : 0.78} depthTest={false} depthWrite={false} toneMapped={false} />
      </mesh>
    </Billboard>
  )
}
