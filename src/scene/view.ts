export const viewPosition: [number, number, number] = [0.12, 0.604, 1.42]
export const viewTarget: [number, number, number] = [0, 0.194, 0]

export function viewZoom(width: number, height: number) {
  return Math.min(width / 1.02, height / 0.66)
}
