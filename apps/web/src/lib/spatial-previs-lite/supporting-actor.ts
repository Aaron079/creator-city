import { PerspectiveCamera, Vector3 } from 'three'
import { buildActorRoute, sampleActorRoute } from './actor-routing'
import { cameraVerticalFovDegrees } from './camera-framing'
import { sampleCameraPath, sampleFollowCameraFrame } from './camera-moves'
import { isActorPositionClear } from './room-layout'
import type { SpatialPrevisState, SpatialVec3 } from './state'

// Check whole ground segments, including routes that turn around furniture between marks.
function nearPath(point: SpatialVec3, path: SpatialVec3[], radius: number) {
  return path.some((a, i) => {
    const b = path[i + 1] ?? a
    const dx = b.x - a.x
    const dz = b.z - a.z
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz || 1)))
    return Math.hypot(point.x - a.x - t * dx, point.z - a.z - t * dz) < radius
  })
}

export function withPartner(state: SpatialPrevisState): SpatialPrevisState {
  if (state.partner) return state
  const route = buildActorRoute(state.actor.keyframes)
  const start = sampleActorRoute(route, 0)
  const path = [start, ...route.segments.flatMap(segment => segment.points)]
  const cameras = sampleCameraPath(state, route)
  const views = Array.from({ length: 13 }, (_, i) => {
    const time = state.durationSec * i / 12
    const actor = sampleActorRoute(route, time)
    const { position, target, focalLengthMm } = sampleFollowCameraFrame(state, time, actor, route)
    const lens = new PerspectiveCamera(cameraVerticalFovDegrees(focalLengthMm, 16 / 9), 16 / 9, 0.01, 100)
    lens.position.copy(position)
    lens.lookAt(target.x, target.y, target.z)
    lens.updateMatrixWorld()
    return { lens, actor, leadX: new Vector3(actor.x, actor.y + 1, actor.z).project(lens).x }
  })
  const head = new Vector3()
  const feet = new Vector3()
  let best: SpatialVec3 | undefined
  let high = -Infinity
  for (let x = -3.75; x <= 3.75; x += 0.25) {
    for (let z = -2.25; z <= 2.25; z += 0.25) {
      const point = { x, y: 0, z }
      if (!isActorPositionClear(point) || nearPath(point, path, 1.3) || nearPath(point, cameras, 1.1)) continue
      let score = 0
      for (const { lens, actor, leadX } of views) {
        head.set(x, 1.8, z).project(lens)
        feet.set(x, 0, z).project(lens)
        // Favour a readable two-shot over silhouettes overlapping in the viewfinder.
        if (Math.abs(head.x) < 0.9 && Math.abs(head.y) < 0.95 && Math.abs(head.z) < 1 && Math.abs(feet.y) < 0.99) {
          score += Math.abs(head.x - leadX) > 0.22 ? 1 : 0.25
        } else score -= 2
        score -= 0.12 * Math.hypot(actor.x - x, actor.z - z)
      }
      if (score > high) { high = score; best = point }
    }
  }
  if (!best) return state
  const position = best
  const id = state.actor.id === 'actor-2' ? 'actor-b' : 'actor-2'
  const keyframes = [0, state.durationSec / 2, state.durationSec].map((timeSec, index) => {
    const lead = sampleActorRoute(route, timeSec)
    return {
      id: `${id}-mark-${index}`, timeSec, position: { ...position }, actionClipId: 'idle',
      headingDeg: Math.atan2(lead.x - position.x, lead.z - position.z) * 180 / Math.PI,
    }
  })
  return { ...state, partner: { id, name: '演员 B', keyframes } }
}
