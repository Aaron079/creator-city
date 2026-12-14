import { CAMERA_MOVE_OPTIONS, type CameraMoveId } from './camera-move-options'
import { normalizeRoomDimensions, type RoomDimensions, ACTOR_SOFA_SEAT_POSITION, hasActorFurnitureCollision, isActorSeatPosition, resolveActorPosition } from './room-layout'

export type SpatialVec3 = { x: number; y: number; z: number }

export type InteractionKind = 'shake' | 'carry' | 'embrace'
export type Interaction = { kind: InteractionKind; startSec: number; endSec: number }

export type SpatialActorKeyframe = {
  id: string
  timeSec: number
  position: SpatialVec3
  headingDeg: number
  manualHeading?: boolean
  lookAtPartner?: true
  actionClipId: string | null
}

export type SpatialCameraKeyframe = {
  id: string
  timeSec: number
  position: SpatialVec3
  target: SpatialVec3
  focalLengthMm: number
  cutToNext?: true
  moveId?: CameraMoveId
  moveBase?: { id: string; position: SpatialVec3; target: SpatialVec3; focalLengthMm: number }
}

export type SpatialPrevisState = {
  version: 2
  projectId: string
  durationSec: number
  room?: RoomDimensions
  interaction?: Interaction
  actor: { id: string; name: string; keyframes: SpatialActorKeyframe[] }
  partner?: SpatialPrevisState['actor']
  camera: { id: string; followActor: boolean; keyframes: SpatialCameraKeyframe[] }
}

const MIN_DURATION_SEC = 5
const MAX_DURATION_SEC = 30

function vector(x: number, y: number, z: number): SpatialVec3 {
  return { x, y, z }
}

export function spatialPrevisForProject(state: SpatialPrevisState | null, projectId?: string | null) {
  return projectId && state?.projectId === projectId ? state : undefined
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
    const base = asRecord(record.moveBase)
    const move = isCamera && record.cutToNext !== true && CAMERA_MOVE_OPTIONS.find((option) => option.id === record.moveId)
    const keyframe = (isCamera
      ? {
          id,
          timeSec: clampedTime,
          position,
          target: readVector(record.target, vector(0, 1, 0)),
          focalLengthMm: Math.max(18, Math.min(100, finite(record.focalLengthMm, 35))),
          ...(record.cutToNext === true ? { cutToNext: true } : {}),
          ...(move ? { moveId: move.id } : {}),
          ...(move && typeof base.id === 'string' ? { moveBase: {
            id: base.id,
            position: readVector(base.position, position),
            target: readVector(base.target, vector(0, 1, 0)),
            focalLengthMm: Math.max(18, Math.min(100, finite(base.focalLengthMm, 35))),
          } } : {}),
        }
      : {
          id,
          timeSec: clampedTime,
          position: actorPosition,
          headingDeg: finite(record.headingDeg, 0),
          ...(record.lookAtPartner === true ? { lookAtPartner: true } : {}),
          ...(record.manualHeading === true ? { manualHeading: true } : {}),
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
  const actorId = typeof actorRecord.id === 'string' ? actorRecord.id : fallback.actor.id
  const partner = asRecord(record.partner)
  const partnerFrames = Array.isArray(partner.keyframes) ? partner.keyframes.filter((point) => {
    const { x, y, z } = asRecord(asRecord(point).position)
    return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)
  }) : []
  const keyframes = normalizeKeyframes<SpatialActorKeyframe>(partnerFrames, durationSec, [], false)
  const { kind, startSec, endSec } = asRecord(record.interaction)
  const interaction: Interaction | undefined = (kind === 'shake' || kind === 'carry' || kind === 'embrace')
    && typeof startSec === 'number' && typeof endSec === 'number' && startSec >= 0 && startSec < endSec && endSec <= durationSec
    ? { kind, startSec, endSec } : undefined
  const cameraRecord = asRecord(record.camera)
  const fallbackScale = durationSec / fallback.durationSec
  const actorFallback = fallback.actor.keyframes.map((frame) => ({ ...frame, timeSec: frame.timeSec * fallbackScale }))
  const cameraFallback = fallback.camera.keyframes.map((frame) => ({ ...frame, timeSec: frame.timeSec * fallbackScale }))
  return {
    version: 2,
    projectId,
    durationSec,
    ...(record.room ? { room: normalizeRoomDimensions(asRecord(record.room)) } : {}),
    actor: {
      id: actorId,
      name: typeof actorRecord.name === 'string' ? actorRecord.name : fallback.actor.name,
      keyframes: normalizeKeyframes(actorRecord.keyframes, durationSec, actorFallback, false),
    },
    ...(typeof partner.id === 'string' && partner.id.trim() && partner.id !== actorId && keyframes.length
      ? { ...(interaction ? { interaction } : {}), partner: { id: partner.id, name: typeof partner.name === 'string' ? partner.name : '演员 B', keyframes } } : {}),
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
    ...(state.interaction ? { interaction: {
      kind: state.interaction.kind, startSec: state.interaction.startSec * scale, endSec: state.interaction.endSec * scale,
    } } : {}),
    actor: {
      ...state.actor,
      keyframes: state.actor.keyframes.map((frame) => ({ ...frame, timeSec: frame.timeSec * scale })),
    },
    ...(state.partner ? { partner: {
      ...state.partner,
      keyframes: state.partner.keyframes.map((frame) => ({ ...frame, timeSec: frame.timeSec * scale })),
    } } : {}),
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
  if (right.timeSec === timeSec) return { ...right }
  const span = right.timeSec - left.timeSec
  const rawT = span <= 0 ? 0 : (timeSec - left.timeSec) / span
  const t = rawT * rawT * (3 - 2 * rawT)
  const sample = { ...left, timeSec, position: lerpVector(left.position, right.position, t) }
  if ('manualHeading' in left && left.manualHeading && 'manualHeading' in right && right.manualHeading) {
    const delta = (right.headingDeg - left.headingDeg) * Math.PI / 180
    return { ...sample, headingDeg: left.headingDeg + t * Math.atan2(Math.sin(delta), Math.cos(delta)) * 180 / Math.PI }
  }
  if ('target' in left && 'target' in right) {
    if (left.cutToNext) return { ...left, timeSec }
    const target = lerpVector(left.target, right.target, t)
    if (left.moveId === 'orbit') {
      // Interpolate polar coordinates along the shortest arc so an orbit never cuts through its subject.
      const x0 = left.position.x - left.target.x
      const z0 = left.position.z - left.target.z
      const x1 = right.position.x - right.target.x
      const z1 = right.position.z - right.target.z
      const radius = lerp(Math.hypot(x0, z0), Math.hypot(x1, z1), t)
      const angle = Math.atan2(z0, x0) + t * Math.atan2(x0 * z1 - z0 * x1, x0 * x1 + z0 * z1)
      sample.position = { x: target.x + radius * Math.cos(angle), y: sample.position.y, z: target.z + radius * Math.sin(angle) }
    }
    return { ...sample, target, focalLengthMm: lerp(left.focalLengthMm, right.focalLengthMm, t) } as T
  }
  return sample as T
}
