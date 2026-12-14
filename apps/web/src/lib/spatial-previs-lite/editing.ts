import { castTracks, sampleTrack, type ActorTrack, type SpatialActorKeyframe, type SpatialCameraKeyframe, type SpatialPrevisState, type SpatialVec3 } from './state'
import { firstOverlap } from './actor-routing'
import { ACTOR_SOFA_SEAT_POSITION, SOFA_SEATS, isActorSeatPosition, resolveActorPosition } from './room-layout'

export type { ActorTrack } from './state'

function getActor(state: SpatialPrevisState, track: ActorTrack) {
  const actor = state[track]
  if (!actor) throw new Error('No actor on the selected track.')
  return actor
}

type ActorKeyframePatch = Partial<Omit<SpatialActorKeyframe, 'id'>>
type CameraKeyframePatch = Partial<Omit<SpatialCameraKeyframe, 'id'>>

function clampTime(state: SpatialPrevisState, timeSec: number): number {
  if (!Number.isFinite(timeSec)) throw new Error('Keyframe time must be finite.')
  return Math.max(0, Math.min(state.durationSec, timeSec))
}

export function suggestKeyframeTime(frames: Array<{ timeSec: number }>, durationSec: number, preferredTime: number): number {
  const time = Math.max(0, Math.min(durationSec, preferredTime))
  const sorted = frames.map((frame) => frame.timeSec).sort((left, right) => left - right)
  if (!sorted.some((value) => Math.abs(value - time) < 0.05)) return time
  const bounds = [...new Set([0, ...sorted, durationSec])]
  return bounds.slice(1)
    .map((end, index) => (bounds[index]! + end) / 2)
    .filter((candidate) => Math.abs(candidate - time) >= 0.05 && !sorted.some((value) => Math.abs(value - candidate) < 0.05))
    .sort((left, right) => Math.abs(left - time) - Math.abs(right - time) || left - right)[0] ?? time
}

function assertUniqueIds(frames: Array<{ id: string }>, id?: string): void {
  const ids = new Set<string>()
  for (const frame of frames) {
    if (ids.has(frame.id)) throw new Error(`Duplicate keyframe id: ${frame.id}`)
    ids.add(frame.id)
  }
  if (id !== undefined && ids.has(id)) throw new Error(`Duplicate keyframe id: ${id}`)
}

function findFrameIndex(frames: Array<{ id: string }>, id: string): number {
  const index = frames.findIndex((frame) => frame.id === id)
  if (index < 0) throw new Error(`Keyframe not found: ${id}`)
  return index
}

export function patchActorKeyframe(
  state: SpatialPrevisState,
  id: string,
  patch: ActorKeyframePatch,
  track: ActorTrack = 'actor',
): SpatialPrevisState {
  const actor = getActor(state, track)
  const frames = actor.keyframes
  assertUniqueIds(frames)
  const index = findFrameIndex(frames, id)
  const current = frames[index]!
  const actionClipId = patch.actionClipId === undefined ? current.actionClipId : patch.actionClipId
  const proposed = patch.position ?? current.position
  const position = { ...proposed, y: Math.max(0, proposed.y) }
  const leavingSeat = current.actionClipId === 'sit-down' && actionClipId !== 'sit-down' && isActorSeatPosition(current.position)
  const updated = {
    ...current,
    ...patch,
    id: current.id,
    position: actionClipId === 'sit-down'
      ? isActorSeatPosition(position) ? { ...position, y: 0 } : ACTOR_SOFA_SEAT_POSITION
      : leavingSeat ? resolveActorPosition({ ...position, z: 0.9 }) : patch.position ? resolveActorPosition(position) : current.position,
    timeSec: patch.timeSec === undefined ? current.timeSec : clampTime(state, patch.timeSec),
  }
  const apply = (seat: SpatialVec3) => ({
    ...state,
    [track]: {
      ...actor,
      keyframes: frames.map((frame, frameIndex) => frameIndex === index ? { ...updated, position: seat } : frame)
        .sort((left, right) => left.timeSec - right.timeSec),
    },
  })
  const result = apply(updated.position)
  // Only auto-place on entry. Never move a manually selected seat or the other performer.
  if (castTracks(state).length > 1 && actionClipId === 'sit-down' && current.actionClipId !== 'sit-down' &&
      !isActorSeatPosition(position) && firstOverlap(result) !== undefined) {
    const sides = SOFA_SEATS.filter(p => p.x !== ACTOR_SOFA_SEAT_POSITION.x)
    for (const seat of sides.sort((a, b) => Math.abs(a.x - position.x) - Math.abs(b.x - position.x))) {
      const candidate = apply(seat)
      if (firstOverlap(candidate) === undefined) return candidate
    }
  }
  return result
}

// An occupied aisle can be clear half a second later. Keep the suggestion
// inside the adjacent marks, with enough time left to lower and rise again.
export function suggestSeatTiming(state: SpatialPrevisState, track: ActorTrack, id: string) {
  const frames = getActor(state, track).keyframes
  const index = findFrameIndex(frames, id)
  const previous = frames[index - 1], next = frames[index + 1]
  if (!previous || !next || castTracks(state).length < 2) return
  for (const offset of [0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2]) {
    const timeSec = frames[index]!.timeSec + offset
    if (timeSec < previous.timeSec + 2.5 || timeSec > next.timeSec - 2.5) continue
    const candidate = patchActorKeyframe(state, id, { actionClipId: 'sit-down', timeSec, headingDeg: 0 }, track)
    if (firstOverlap(candidate) === undefined) return { timeSec, position: candidate[track]!.keyframes[index]!.position }
  }
}

export function patchCameraKeyframe(
  state: SpatialPrevisState,
  id: string,
  patch: CameraKeyframePatch,
): SpatialPrevisState {
  const frames = state.camera.keyframes
  assertUniqueIds(frames)
  const index = findFrameIndex(frames, id)
  const current = frames[index]!
  const updated = {
    ...current,
    ...patch,
    id: current.id,
    position: patch.position ? { ...patch.position, y: Math.max(0.2, patch.position.y) } : current.position,
    focalLengthMm: patch.focalLengthMm === undefined ? current.focalLengthMm : Math.max(18, Math.min(100, patch.focalLengthMm)),
    timeSec: patch.timeSec === undefined ? current.timeSec : clampTime(state, patch.timeSec),
  }
  return {
    ...state,
    camera: {
      ...state.camera,
      keyframes: frames.map((frame, frameIndex) => frameIndex === index ? updated : frame)
        .sort((left, right) => left.timeSec - right.timeSec),
    },
  }
}

export function moveActorKeyframeOnFloor(state: SpatialPrevisState, id: string, x: number, z: number, track: ActorTrack = 'actor'): SpatialPrevisState {
  const frame = getActor(state, track).keyframes.find((point) => point.id === id)
  if (!frame) throw new Error(`Keyframe not found: ${id}`)
  return patchActorKeyframe(state, id, { position: { ...frame.position, x, z } }, track)
}

export function moveCameraKeyframeOnFloor(state: SpatialPrevisState, id: string, x: number, z: number): SpatialPrevisState {
  const frame = state.camera.keyframes.find((point) => point.id === id)
  if (!frame) throw new Error(`Keyframe not found: ${id}`)
  return patchCameraKeyframe(state, id, { position: { ...frame.position, x, z } })
}

export function insertActorKeyframe(state: SpatialPrevisState, id: string, timeSec: number, track: ActorTrack = 'actor'): SpatialPrevisState {
  const actor = getActor(state, track)
  const frames = actor.keyframes
  assertUniqueIds(frames, id)
  const time = clampTime(state, timeSec)
  const sampled = sampleTrack(frames, time)
  const position = sampled.actionClipId === 'sit-down' && isActorSeatPosition(sampled.position) ? sampled.position : resolveActorPosition(sampled.position)
  const inserted = { ...sampled, position, id, timeSec: time }
  return {
    ...state,
    [track]: { ...actor, keyframes: [...frames, inserted].sort((left, right) => left.timeSec - right.timeSec) },
  }
}

export function insertCameraKeyframe(state: SpatialPrevisState, id: string, timeSec: number): SpatialPrevisState {
  const frames = state.camera.keyframes
  assertUniqueIds(frames, id)
  const time = clampTime(state, timeSec)
  const sampled = sampleTrack(frames, time)
  const inserted = { ...sampled, id, timeSec: time }
  return {
    ...state,
    camera: { ...state.camera, keyframes: [...frames, inserted].sort((left, right) => left.timeSec - right.timeSec) },
  }
}

export function removeActorKeyframe(state: SpatialPrevisState, id: string, track: ActorTrack = 'actor'): SpatialPrevisState {
  const actor = getActor(state, track)
  const frames = actor.keyframes
  assertUniqueIds(frames)
  findFrameIndex(frames, id)
  if (frames.length <= 1) throw new Error('A spatial track must have at least one keyframe.')
  return {
    ...state,
    [track]: { ...actor, keyframes: frames.filter((frame) => frame.id !== id) },
  }
}

export function removeCameraKeyframe(state: SpatialPrevisState, id: string): SpatialPrevisState {
  const frames = state.camera.keyframes
  assertUniqueIds(frames)
  findFrameIndex(frames, id)
  if (frames.length <= 1) throw new Error('A spatial track must have at least one keyframe.')
  return {
    ...state,
    camera: { ...state.camera, keyframes: frames.filter((frame) => frame.id !== id) },
  }
}
