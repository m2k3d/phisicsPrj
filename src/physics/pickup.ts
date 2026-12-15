import { lengthM } from './string'

// Keep a visible sideways throw with a component toward the rear-mounted pole.
const pluckYaw = Math.PI / 6
export const pluckX = Math.cos(pluckYaw)
export const pluckZ = -Math.sin(pluckYaw)

// Same mounting datums as the Blender model. The pole faces forward and 14° down.
const faceOffsetM = 0.0082
const mountBelowTopM = 0.025
const pitch = 14 * Math.PI / 180
export const pickupPosition = (mountBelowTopM + faceOffsetM * Math.tan(pitch)) / lengthM
export const pickupProjection = -pluckZ * Math.cos(pitch)
