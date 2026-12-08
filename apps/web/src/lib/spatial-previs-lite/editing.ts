import { sampleTrack, type SpatialActorKeyframe, type SpatialCameraKeyframe, type SpatialPrevisState } from './state'
import { resolveActorPosition } from './room-layout'

type ActorKeyframePatch = Partial<Omit<SpatialActorKeyframe, 'id'>>
type CameraKeyframePatch = Partial<Omit<SpatialCameraKeyframe, 'id'>>

function clampTime(state: SpatialPrevisState, timeSec: number): number {
  if (!Number.isFinite(timeSec)) throw new Error('Keyframe time must be finite.')
  return Math.max(0, Math.min(state.durationSec, timeSec))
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
): SpatialPrevisState {
  const frames = state.actor.keyframes
  assertUniqueIds(frames)
  const index = findFrameIndex(frames, id)
  const current = frames[index]!
  const updated = {
    ...current,
    ...patch,
    id: current.id,
    position: patch.position === undefined ? current.position : resolveActorPosition(patch.position),
    timeSec: patch.timeSec === undefined ? current.timeSec : clampTime(state, patch.timeSec),
  }
  return {
    ...state,
    actor: {
      ...state.actor,
      keyframes: frames.map((frame, frameIndex) => frameIndex === index ? updated : frame)
        .sort((left, right) => left.timeSec - right.timeSec),
    },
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

export function moveActorKeyframeOnFloor(state: SpatialPrevisState, id: string, x: number, z: number): SpatialPrevisState {
  const frame = state.actor.keyframes.find((point) => point.id === id)
  if (!frame) throw new Error(`Keyframe not found: ${id}`)
  return patchActorKeyframe(state, id, { position: { ...frame.position, x, z } })
}

export function moveCameraKeyframeOnFloor(state: SpatialPrevisState, id: string, x: number, z: number): SpatialPrevisState {
  const frame = state.camera.keyframes.find((point) => point.id === id)
  if (!frame) throw new Error(`Keyframe not found: ${id}`)
  return patchCameraKeyframe(state, id, { position: { ...frame.position, x, z } })
}

export function insertActorKeyframe(state: SpatialPrevisState, id: string, timeSec: number): SpatialPrevisState {
  const frames = state.actor.keyframes
  assertUniqueIds(frames, id)
  const time = clampTime(state, timeSec)
  const sampled = sampleTrack(frames, time)
  const inserted = { ...sampled, position: resolveActorPosition(sampled.position), id, timeSec: time }
  return {
    ...state,
    actor: { ...state.actor, keyframes: [...frames, inserted].sort((left, right) => left.timeSec - right.timeSec) },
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

export function removeActorKeyframe(state: SpatialPrevisState, id: string): SpatialPrevisState {
  const frames = state.actor.keyframes
  assertUniqueIds(frames)
  findFrameIndex(frames, id)
  if (frames.length <= 1) throw new Error('A spatial track must have at least one keyframe.')
  return {
    ...state,
    actor: { ...state.actor, keyframes: frames.filter((frame) => frame.id !== id) },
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
