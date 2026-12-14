import { Vector3, type SkinnedMesh } from 'three'

// Cache the lower-body surface once. Sample the sole and forward knee at each cell,
// so scrubbing does not require skinning all 60,000 vertices on the CPU.
export function createGroundSampler(mesh: SkinnedMesh) {
  const positions = mesh.geometry.getAttribute('position')
  const soles = new Map<number, number>()
  const knees = new Map<number, number>()
  const point = new Vector3()
  for (let i = 0; i < positions.count; i++) {
    point.fromBufferAttribute(positions, i)
    if (point.y > 0.64) continue
    const x = Math.round(point.x * 70) * 100
    const cell = x + Math.round(point.z * 70)
    const slice = x + Math.round(point.y * 70)
    const bottom = soles.get(cell)
    const front = knees.get(slice)
    if (bottom === undefined || point.y < positions.getY(bottom)) soles.set(cell, i)
    if (front === undefined || point.z > positions.getZ(front)) knees.set(slice, i)
  }
  const samples = Array.from(new Set([...soles.values(), ...knees.values()]))
  return () => {
    let minimum = Infinity
    for (const i of samples) minimum = Math.min(minimum, mesh.getVertexPosition(i, point).y)
    return Number.isFinite(minimum) ? minimum : 0
  }
}
