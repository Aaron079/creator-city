import { CAMERA_MOVE_OPTIONS, type CameraMoveId } from './camera-move-options'
import { normalizeRoomDimensions, type RoomDimensions, ACTOR_SOFA_SEAT_POSITION, hasActorFurnitureCollision, isActorSeatPosition, resolveActorPosition } from './room-layout'

export type SpatialVec3 = { x: number; y: number; z: number }

export const actorTracks = ['actor', 'partner', 'third', 'fourth'] as const
export type ActorTrack = typeof actorTracks[number]
export type DialogueLine = { speaker: ActorTrack; timeSec: number; text: string }

export function castTracks(state: SpatialPrevisState): ActorTrack[] {
  return actorTracks.filter(track => state[track])
}

export function actorLabel(track: ActorTrack): string {
  return '演员 ' + 'ABCD'[actorTracks.indexOf(track)]
}

function isActorTrack(value: unknown): value is ActorTrack {
  return actorTracks.some(track => track === value)
}

export type InteractionKind = 'shake' | 'carry' | 'embrace'
export type Interaction = { kind: InteractionKind; startSec: number; endSec: number }

export type SpatialActorKeyframe = {
  id: string
  timeSec: number
  position: SpatialVec3
  headingDeg: number
  manualHeading?: boolean
  lookAtPartner?: true
  lookAt?: ActorTrack
  actionClipId: string | null
}

export type SpatialCameraKeyframe = {
  id: string
  timeSec: number
  position: SpatialVec3
  target: SpatialVec3
  focalLengthMm: number
  cutToNext?: true
  focus?: ActorTrack | 'all'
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
  third?: SpatialPrevisState['actor']
  fourth?: SpatialPrevisState['actor']
  lines?: DialogueLine[]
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
          ...(record.focus === 'all' || isActorTrack(record.focus) ? { focus: record.focus } : {}),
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
          ...(isActorTrack(record.lookAt) ? { lookAt: record.lookAt } : record.lookAtPartner === true ? { lookAtPartner: true } : {}),
          ...(record.manualHeading === true ? { manualHeading: true } : {}),
          actionClipId,
        }) as T
    normalized.set(clampedTime, keyframe)
  }
  if (!normalized.size) return fallback
  const frames = [...normalized.values()].sort((left, right) => left.timeSec - right.timeSec)
  const ids = new Set<string>()
  for (const frame of frames) {
    while (ids.has(frame.id)) frame.id += '-' + frame.timeSec
    ids.add(frame.id)
  }
  return frames
}

export function normalizeSpatialPrevis(value: unknown, projectId: string): SpatialPrevisState {
  const fallback = createDefaultSpatialPrevis(projectId)
  const record = asRecord(value)
  const durationSec = Math.max(MIN_DURATION_SEC, Math.min(MAX_DURATION_SEC, finite(record.durationSec, fallback.durationSec)))
  const actorRecord = asRecord(record.actor)
  const actorId = typeof actorRecord.id === 'string' ? actorRecord.id : fallback.actor.id
  const { kind, startSec, endSec } = asRecord(record.interaction)
  const interaction: Interaction | undefined = (kind === 'shake' || kind === 'carry' || kind === 'embrace')
    && typeof startSec === 'number' && typeof endSec === 'number' && startSec >= 0 && startSec < endSec && endSec <= durationSec
    ? { kind, startSec, endSec } : undefined
  const cameraRecord = asRecord(record.camera)
  const fallbackScale = durationSec / fallback.durationSec
  const actorFallback = fallback.actor.keyframes.map((frame) => ({ ...frame, timeSec: frame.timeSec * fallbackScale }))
  const cameraFallback = fallback.camera.keyframes.map((frame) => ({ ...frame, timeSec: frame.timeSec * fallbackScale }))
  const state: SpatialPrevisState = {
    version: 2,
    projectId,
    durationSec,
    ...(record.room ? { room: normalizeRoomDimensions(asRecord(record.room)) } : {}),
    actor: {
      id: actorId,
      name: typeof actorRecord.name === 'string' ? actorRecord.name : fallback.actor.name,
      keyframes: normalizeKeyframes(actorRecord.keyframes, durationSec, actorFallback, false),
    },
    camera: {
      id: typeof cameraRecord.id === 'string' ? cameraRecord.id : fallback.camera.id,
      followActor: record.version === 2 && cameraRecord.followActor === true,
      keyframes: normalizeKeyframes(cameraRecord.keyframes, durationSec, cameraFallback, true),
    },
  }
  const ids = new Set([actorId])
  for (const track of actorTracks) {
    if (track === 'actor') continue
    const raw = asRecord(record[track])
    if (typeof raw.id !== 'string' || !raw.id.trim() || ids.has(raw.id) || !Array.isArray(raw.keyframes)) continue
    const frames = raw.keyframes.filter(point => {
      const { x, y, z } = asRecord(asRecord(point).position)
      return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)
    })
    const keyframes = normalizeKeyframes<SpatialActorKeyframe>(frames, durationSec, [], false)
    if (!keyframes.length) continue
    ids.add(raw.id)
    state[track] = { id: raw.id, name: typeof raw.name === 'string' ? raw.name : actorLabel(track), keyframes }
  }
  if (state.partner && interaction) state.interaction = interaction
  if (Array.isArray(record.lines)) {
    const lines: DialogueLine[] = []
    for (const value of record.lines) {
      const { speaker, timeSec, text } = asRecord(value)
      if (isActorTrack(speaker) && typeof timeSec === 'number' && timeSec >= 0 && timeSec < durationSec
        && typeof text === 'string' && text.trim()) lines.push({ speaker, timeSec, text })
    }
    if (lines.length) state.lines = lines.sort((a, b) => a.timeSec - b.timeSec)
  }
  return pruneCastReferences(state)
}

// Removing a performer must not transfer their cues to the next occupant of that track.
export function pruneCastReferences(state: SpatialPrevisState): SpatialPrevisState {
  const next = { ...state }
  for (const track of castTracks(state)) {
    const actor = state[track]!
    const stale = (k: SpatialActorKeyframe) => k.lookAt ? k.lookAt === track || !state[k.lookAt]
      : k.lookAtPartner && (!state.partner || (track !== 'actor' && track !== 'partner'))
    if (!actor.keyframes.some(stale)) continue
    next[track] = { ...actor, keyframes: actor.keyframes.map(k => {
      if (!stale(k)) return k
      const key = { ...k }
      delete key.lookAt
      delete key.lookAtPartner
      return key
    }) }
  }
  const missing = (k: SpatialCameraKeyframe) => k.focus && k.focus !== 'all' && !state[k.focus]
  if (state.camera.keyframes.some(missing)) {
    next.camera = { ...state.camera, keyframes: state.camera.keyframes.map(k => {
      if (!missing(k)) return k
      const key = { ...k }
      delete key.focus
      return key
    }) }
  }
  if (!state.partner) delete next.interaction
  if (state.lines) {
    next.lines = state.lines.filter(line => state[line.speaker])
    if (!next.lines.length) delete next.lines
  }
  return next
}

export function resizeSpatialPrevisDuration(state: SpatialPrevisState, durationSec: number): SpatialPrevisState {
  const nextDuration = Math.max(MIN_DURATION_SEC, Math.min(MAX_DURATION_SEC, durationSec))
  const scale = nextDuration / state.durationSec
  const next = { ...state, durationSec: nextDuration }
  for (const track of castTracks(state)) {
    const actor = state[track]!
    next[track] = { ...actor, keyframes: actor.keyframes.map(frame => ({ ...frame, timeSec: frame.timeSec * scale })) }
  }
  if (state.lines) next.lines = state.lines.map(line => ({ ...line, timeSec: line.timeSec * scale }))
  if (state.interaction) {
    const { kind, startSec, endSec } = state.interaction
    next.interaction = { kind, startSec: startSec * scale, endSec: endSec * scale }
  }
  next.camera = { ...state.camera, keyframes: state.camera.keyframes.map(frame => ({ ...frame, timeSec: frame.timeSec * scale })) }
  return normalizeSpatialPrevis(next, state.projectId)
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
