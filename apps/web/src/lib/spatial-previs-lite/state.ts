import { ACTOR_SOFA_SEAT_POSITION, hasActorFurnitureCollision, isActorSeatPosition, resolveActorPosition } from './room-layout'

export type SpatialVec3 = { x: number; y: number; z: number }

export type SpatialActorKeyframe = {
  id: string
  timeSec: number
  position: SpatialVec3
  headingDeg: number
  actionClipId: string | null
}

export type SpatialCameraKeyframe = {
  id: string
  timeSec: number
  position: SpatialVec3
  target: SpatialVec3
  focalLengthMm: number
  moveId?: 'push-in' | 'pull-out' | 'pan' | 'tilt' | 'truck' | 'follow' | 'raise' | 'lower'
}

export type SpatialPrevisState = {
  version: 2
  projectId: string
  durationSec: number
  actor: { id: string; name: string; keyframes: SpatialActorKeyframe[] }
  camera: { id: string; followActor: boolean; keyframes: SpatialCameraKeyframe[] }
}

const MIN_DURATION_SEC = 5
const MAX_DURATION_SEC = 30

function vector(x: number, y: number, z: number): SpatialVec3 {
  return { x, y, z }
}

export function createDefaultSpatialPrevis(projectId: string): SpatialPrevisState {
  return {
    version: 2,
    projectId,
    durationSec: 12,
    actor: {
      id: 'actor-1',
      name: '演员 1',
      keyframes: [
        { id: 'actor-0', timeSec: 0, position: vector(-2, 0, 1), headingDeg: 58, actionClipId: 'walk-cycle' },
        { id: 'actor-1-mid', timeSec: 6, position: vector(0, 0, 0), headingDeg: 0, actionClipId: null },
        { id: 'actor-1-end', timeSec: 12, position: vector(2, 0, 1), headingDeg: 0, actionClipId: null },
      ],
    },
    camera: {
      id: 'camera-1',
      followActor: false,
      keyframes: [
        { id: 'camera-0', timeSec: 0, position: vector(3.2, 2.1, 4.2), target: vector(-2, 1, 1), focalLengthMm: 35 },
        { id: 'camera-1-mid', timeSec: 6, position: vector(3.2, 2.3, 4), target: vector(0, 1, 0), focalLengthMm: 35 },
        { id: 'camera-1-end', timeSec: 12, position: vector(2.4, 2.1, 3.2), target: vector(2, 1.05, 1), focalLengthMm: 18 },
      ],
    },
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function readVector(value: unknown, fallback: SpatialVec3): SpatialVec3 {
  const record = asRecord(value)
  return {
    x: finite(record.x, fallback.x),
    y: finite(record.y, fallback.y),
    z: finite(record.z, fallback.z),
  }
}

function normalizeKeyframes<T extends SpatialActorKeyframe | SpatialCameraKeyframe>(
  value: unknown,
  durationSec: number,
  fallback: T[],
  isCamera: boolean,
): T[] {
  if (!Array.isArray(value)) return fallback
  const normalized = new Map<number, T>()
  for (const raw of value) {
    const record = asRecord(raw)
    const timeSec = finite(record.timeSec, Number.NaN)
    const position = readVector(record.position, vector(0, 0, 0))
    if (!Number.isFinite(timeSec)) continue
    const clampedTime = Math.max(0, Math.min(durationSec, timeSec))
    const id = typeof record.id === 'string' && record.id ? record.id : `key-${clampedTime}`
    const actionClipId = typeof record.actionClipId === 'string' ? record.actionClipId : null
    const isSeatKeyframe = !isCamera && actionClipId === 'sit-down'
    const actorPosition = isSeatKeyframe
      ? isActorSeatPosition(position) ? position : ACTOR_SOFA_SEAT_POSITION
      : hasActorFurnitureCollision(position) ? resolveActorPosition(position) : position
    const keyframe = (isCamera
      ? {
          id,
          timeSec: clampedTime,
          position,
          target: readVector(record.target, vector(0, 1, 0)),
          focalLengthMm: Math.max(18, Math.min(100, finite(record.focalLengthMm, 35))),
          ...(typeof record.moveId === 'string' && ['push-in', 'pull-out', 'pan', 'tilt', 'truck', 'follow', 'raise', 'lower'].includes(record.moveId)
            ? { moveId: record.moveId as SpatialCameraKeyframe['moveId'] }
            : {}),
        }
      : {
          id,
          timeSec: clampedTime,
          position: actorPosition,
          headingDeg: finite(record.headingDeg, 0),
          actionClipId,
        }) as T
    normalized.set(clampedTime, keyframe)
  }
  if (!normalized.size) return fallback
  return [...normalized.values()].sort((left, right) => left.timeSec - right.timeSec)
}

export function normalizeSpatialPrevis(value: unknown, projectId: string): SpatialPrevisState {
  const fallback = createDefaultSpatialPrevis(projectId)
  const record = asRecord(value)
  const durationSec = Math.max(MIN_DURATION_SEC, Math.min(MAX_DURATION_SEC, finite(record.durationSec, fallback.durationSec)))
  const actorRecord = asRecord(record.actor)
  const cameraRecord = asRecord(record.camera)
  const fallbackScale = durationSec / fallback.durationSec
  const actorFallback = fallback.actor.keyframes.map((frame) => ({ ...frame, timeSec: frame.timeSec * fallbackScale }))
  const cameraFallback = fallback.camera.keyframes.map((frame) => ({ ...frame, timeSec: frame.timeSec * fallbackScale }))
  return {
    version: 2,
    projectId,
    durationSec,
    actor: {
      id: typeof actorRecord.id === 'string' ? actorRecord.id : fallback.actor.id,
      name: typeof actorRecord.name === 'string' ? actorRecord.name : fallback.actor.name,
      keyframes: normalizeKeyframes(actorRecord.keyframes, durationSec, actorFallback, false),
    },
    camera: {
      id: typeof cameraRecord.id === 'string' ? cameraRecord.id : fallback.camera.id,
      followActor: record.version === 2 && cameraRecord.followActor === true,
      keyframes: normalizeKeyframes(cameraRecord.keyframes, durationSec, cameraFallback, true),
    },
  }
}

export function resizeSpatialPrevisDuration(state: SpatialPrevisState, durationSec: number): SpatialPrevisState {
  const nextDuration = Math.max(MIN_DURATION_SEC, Math.min(MAX_DURATION_SEC, durationSec))
  const scale = nextDuration / state.durationSec
  return normalizeSpatialPrevis({
    ...state,
    durationSec: nextDuration,
    actor: {
      ...state.actor,
      keyframes: state.actor.keyframes.map((frame) => ({ ...frame, timeSec: frame.timeSec * scale })),
    },
    camera: {
      ...state.camera,
      keyframes: state.camera.keyframes.map((frame) => ({ ...frame, timeSec: frame.timeSec * scale })),
    },
  }, state.projectId)
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t
}

function lerpVector(a: SpatialVec3, b: SpatialVec3, t: number): SpatialVec3 {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) }
}

export function sampleTrack<T extends SpatialActorKeyframe | SpatialCameraKeyframe>(keyframes: T[], timeSec: number): T {
  const frames = [...keyframes].sort((left, right) => left.timeSec - right.timeSec)
  if (!frames.length) throw new Error('A spatial track must have at least one keyframe.')
  if (timeSec <= frames[0]!.timeSec) return { ...frames[0]! }
  const last = frames[frames.length - 1]!
  if (timeSec >= last.timeSec) return { ...last }
  const rightIndex = frames.findIndex((frame) => frame.timeSec >= timeSec)
  const left = frames[rightIndex - 1]!
  const right = frames[rightIndex]!
  const span = right.timeSec - left.timeSec
  const rawT = span <= 0 ? 0 : (timeSec - left.timeSec) / span
  const t = rawT * rawT * (3 - 2 * rawT)
  const sample = { ...left, timeSec, position: lerpVector(left.position, right.position, t) }
  if ('target' in left && 'target' in right) {
    return { ...sample, target: lerpVector(left.target, right.target, t), focalLengthMm: lerp(left.focalLengthMm, right.focalLengthMm, t) } as T
  }
  return sample as T
}
