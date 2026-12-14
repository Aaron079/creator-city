import { buildActorRoute, sampleActorRoute } from './actor-routing'
import { sampleActorPerformance } from './actor-performance'
import { applyCameraMove } from './camera-moves'
import { patchActorKeyframe, patchCameraKeyframe, type ActorTrack } from './editing'
import type { SpatialPrevisState } from './state'

export function facePartner(state: SpatialPrevisState, track: ActorTrack, id: string) {
  const point = state[track]?.keyframes.find(key => key.id === id)
  if (!point || !state.partner || point.actionClipId === 'sit-down') return state
  const other = track === 'actor' ? state.partner : state.actor
  const p = sampleActorRoute(buildActorRoute(other.keyframes), point.timeSec)
  const headingDeg = Math.atan2(p.x - point.position.x, p.z - point.position.z) * 180 / Math.PI
  return patchActorKeyframe(state, id, { manualHeading: true, headingDeg }, track)
}

// Keep the performers' floor space separate between marks as well as at their endpoints.
export function firstOverlap(state: SpatialPrevisState): number | undefined {
  if (!state.partner) return
  const a = buildActorRoute(state.actor.keyframes)
  const b = buildActorRoute(state.partner.keyframes)
  for (let i = 0; i <= Math.ceil(state.durationSec * 24); i++) {
    const time = Math.min(state.durationSec, i / 24)
    const p = sampleActorRoute(a, time)
    const q = sampleActorRoute(b, time)
    if (Math.hypot(p.x - q.x, p.z - q.z) < 0.5) return time
  }
}

export function setCameraCut(state: SpatialPrevisState, id: string, cut: boolean) {
  const frame = state.camera.keyframes.find(key => key.id === id)
  if (!frame || frame === state.camera.keyframes.at(-1)) return state
  const base = frame.moveId && cut ? applyCameraMove(state, id, frame.moveId) : state
  const updated = patchCameraKeyframe(base, id, { cutToNext: true })
  if (!cut) delete updated.camera.keyframes.find(k => k.id === id)!.cutToNext
  return updated
}

export type DialogueView = 'wide' | 'overA' | 'overB'

export function dialogueAngle(state: SpatialPrevisState, id: string, view: DialogueView) {
  const key = state.camera.keyframes.find(k => k.id === id)
  if (!key || !state.partner) return state
  function subject(actor: SpatialPrevisState['actor']) {
    const { frame, pose } = sampleActorPerformance(buildActorRoute(actor.keyframes), key!.timeSec)
    const { x, y, z } = frame.position
    return { x, y: y + pose.rootOffset[1] + pose.rootLift, z: z + (frame.actionClipId === 'sit-down' ? pose.rootOffset[2] : 0) }
  }
  const a = subject(state.actor)
  const b = subject(state.partner)
  const length = Math.hypot(b.x - a.x, b.z - a.z)
  if (length < 0.5) return state
  const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length
  // Keep both reverses on the same side of the line, favouring the two open walls.
  const side = dx - dz >= 0 ? 1 : -1
  const point = (from: typeof a, along: number, out: number, height: number) => ({
    x: from.x + along * dx - side * out * dz, y: from.y + height, z: from.z + along * dz + side * out * dx,
  })
  const base = setCameraCut(state, id, true)
  if (view === 'wide') {
    const middle = { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y), z: (a.z + b.z) / 2 }
    const distance = Math.max(3.8, length * 1.2)
    return patchCameraKeyframe(base, id, {
      position: point(middle, 0, distance, 1.45), target: point(middle, 0, 0, 0.96), focalLengthMm: 30,
    })
  }
  const forward = view === 'overA'
  const near = forward ? a : b
  const far = forward ? b : a
  return patchCameraKeyframe(base, id, {
    position: point(near, forward ? -1 : 1, 0.82, 1.52),
    target: point(far, 0, -0.11 * (1 + length), 1.36), focalLengthMm: 34,
  })
}

// Build a separate take. The panel only commits it after the director chooses to use it.
export function dialogueRehearsal(state: SpatialPrevisState): SpatialPrevisState {
  const beat = state.durationSec / 3
  const enter = Math.min(2.8, beat * 0.8)
  const part = (name: 'A' | 'B', side: number) => {
    const mark = (timeSec: number, x: number, actionClipId: string) => ({
      id: `duet-${name}-${timeSec}`, timeSec, position: { x: side * x, y: 0, z: 1 },
      manualHeading: true, headingDeg: -side * 90, actionClipId,
    })
    return [
      mark(0, 2.35, 'walk-cycle'), mark(enter, 1, 'idle'),
      mark(beat * (name === 'A' ? 2 : 1), 1, name === 'A' ? 'nod' : 'gesture'),
    ]
  }
  const keyframes = [0, beat, beat * 2].map((timeSec, i) => ({
    id: 'duet-camera-' + i, timeSec, position: { x: 0, y: 1.5, z: 4 }, target: { x: 0, y: 1, z: 0 }, focalLengthMm: 35,
  }))
  let take: SpatialPrevisState = {
    ...state,
    actor: { ...state.actor, keyframes: part('A', -1) },
    partner: { id: state.actor.id === 'actor-2' ? 'actor-b' : 'actor-2', name: '演员 B', keyframes: part('B', 1) },
    camera: { ...state.camera, followActor: false, keyframes },
  }
  for (const [index, view] of (['wide', 'overA', 'overB'] as const).entries()) {
    take = dialogueAngle(take, keyframes[index]!.id, view)
  }
  return take
}
