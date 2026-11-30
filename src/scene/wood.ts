import { BufferAttribute, CanvasTexture, Mesh, MeshStandardMaterial, SRGBColorSpace, Vector3, type Object3D } from 'three'

function noise(x: number, y: number) {
  function sample(i: number, j: number) {
    const value = Math.sin(i * 127.1 + j * 311.7) * 43758.5453
    return value - Math.floor(value)
  }
  const i = Math.floor(x), j = Math.floor(y)
  const dx = x - i, dy = y - j
  const u = dx * dx * (3 - 2 * dx), v = dy * dy * (3 - 2 * dy)
  const a = sample(i, j) * (1 - u) + sample(i + 1, j) * u
  const b = sample(i, j + 1) * (1 - u) + sample(i + 1, j + 1) * u
  return a * (1 - v) + b * v
}

export function textureTabletop(surface: Object3D) {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 512
  const ctx = canvas.getContext('2d')!
  const pixels = ctx.createImageData(canvas.width, canvas.height)
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const u = x / canvas.width, v = y / canvas.height
      const flow = v + 0.027 * noise(u * 4, v * 9) + 0.012 * noise(u * 9, v * 17)
      const growth = Math.pow(0.5 + 0.5 * Math.sin(flow * 156 * Math.PI), 9)
      const grain = 29 * noise(u * 5, flow * 84) + 20 * noise(u * 16, flow * 232) - 22 * growth
      const i = (y * canvas.width + x) * 4
      pixels.data[i] = 143 + grain
      pixels.data[i + 1] = 94 + grain * 0.91
      pixels.data[i + 2] = 54 + grain * 0.72
      pixels.data[i + 3] = 255
    }
  }
  ctx.putImageData(pixels, 0, 0)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  const material = new MeshStandardMaterial({ map: texture, roughness: 0.66 })
  const geometries = new Set<Mesh['geometry']>()
  const vertex = new Vector3()
  surface.traverse(object => {
    if (!(object instanceof Mesh)) return
    const geometry = object.geometry.clone()
    const points = geometry.attributes.position
    const uv = new Float32Array(points.count * 2)
    for (let i = 0; i < points.count; i++) {
      vertex.fromBufferAttribute(points, i).applyMatrix4(object.matrixWorld)
      uv[i * 2] = (vertex.x + 0.45) / 0.9
      uv[i * 2 + 1] = (vertex.z + 0.31) / 0.56
    }
    geometry.setAttribute('uv', new BufferAttribute(uv, 2))
    object.geometry = geometry
    object.material = material
    geometries.add(geometry)
  })
  return () => {
    geometries.forEach(geometry => geometry.dispose())
    material.dispose()
    texture.dispose()
  }
}
