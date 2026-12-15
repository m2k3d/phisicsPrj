export const viewPosition: [number, number, number] = [0.12, 0.604, 1.42]
export const viewTarget: [number, number, number] = [0, 0.194, 0]

// Center the 265 mm V3.1 front panel at a shallow angle to show the key travel.
export const scopeTarget: [number, number, number] = [-0.307325, 0.080875, 0.151]
export const scopePosition: [number, number, number] = [-0.265, 0.228, 1.24]

export function viewZoom(width: number, height: number) {
  return Math.min(width / 1.02, height / 0.66)
}

export function scopeZoom(width: number, height: number) {
  return Math.min((width - 16) / 0.281, (height - 16) / 0.175)
}
