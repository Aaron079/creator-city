import { castTracks, type SpatialActorKeyframe, type SpatialCameraKeyframe, type SpatialPrevisState, type SpatialVec3 } from './state'
import { gazeTarget } from './cast-handoff'
import { ACTOR_ACTIONS } from './actor-motion'
import { CAMERA_MOVE_OPTIONS } from './camera-moves'
import { ACTOR_SOFA_SEAT_POSITION, isActorSeatPosition, resolveActorPosition } from './room-layout'

export const DIRECTOR_ROLES = ['导演', '动作指导', '摄影指导', '审片'] as const
export type DirectorRole = (typeof DIRECTOR_ROLES)[number]

export type DirectorPlan = {
  version: 1
  explanation: string
  warnings: string[]
  actor?: { keyframes: SpatialActorKeyframe[] }
  camera?: { keyframes: SpatialCameraKeyframe[] }
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('方案结构无效。')
  return value as Record<string, unknown>
}

function finite(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${name} 必须是有限数字。`)
  return value
}

function vector(value: unknown, name: string, bounds: { x: [number, number]; y: [number, number]; z: [number, number] }): SpatialVec3 {
  const input = record(value)
  const result = { x: finite(input.x, `${name}.x`), y: finite(input.y, `${name}.y`), z: finite(input.z, `${name}.z`) }
  for (const axis of ['x', 'y', 'z'] as const) {
    const [min, max] = bounds[axis]
    if (result[axis] < min || result[axis] > max) throw new Error(`${name}.${axis} 超出当前场景范围。`)
  }
  return result
}

function frames<T>(value: unknown, durationSec: number, name: string, parse: (frame: Record<string, unknown>, index: number) => T, getTime: (frame: T) => number): T[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > 32) throw new Error(`${name} 至少需要 2 个、最多 32 个关键点。`)
  const result = value.map((item, index) => parse(record(item), index)).sort((a, b) => getTime(a) - getTime(b))
  const ids = new Set<string>()
  for (const frame of result as Array<{ id: string }>) {
    if (ids.has(frame.id)) throw new Error(`${name}关键点 ID 重复。`)
    ids.add(frame.id)
  }
  if (result.some((frame) => getTime(frame) < 0 || getTime(frame) > durationSec)) throw new Error(`${name}关键点超出当前预演时长。`)
  if (new Set(result.map(getTime)).size !== result.length) throw new Error(`${name}关键点时间重复。`)
  return result
}

function directorEnvelope(text: string) {
  let parsed: unknown
  try { parsed = JSON.parse(text) } catch { throw new Error('导演 Agent 返回的不是有效 JSON。') }
  const input = record(parsed)
  if (input.version !== 1 || typeof input.explanation !== 'string' || !input.explanation.trim() || input.explanation.length > 600) {
    throw new Error('导演方案版本或说明无效。')
  }
  if (!Array.isArray(input.warnings) || input.warnings.some((warning) => typeof warning !== 'string')) throw new Error('导演方案提示信息无效。')

  const plan: DirectorPlan = { version: 1, explanation: input.explanation.trim(), warnings: input.warnings.slice(0, 8) as string[] }
  return { input, plan }
}

export function parseReviewNotes(text: string) {
  const { input, plan } = directorEnvelope(text)
  if (input.actor !== undefined || input.camera !== undefined) throw new Error('审片结果包含轨迹，已拒绝。')
  return plan
}

export function parseDirectorPlan(text: string, durationSec: number): DirectorPlan {
  const { input, plan } = directorEnvelope(text)
  if (input.actor !== undefined) {
    const actor = record(input.actor)
    plan.actor = { keyframes: frames(actor.keyframes, durationSec, '人物', (frame, index) => {
      if (typeof frame.id !== 'string' || !frame.id.trim() || (frame.actionClipId !== null && !ACTOR_ACTIONS.some((item) => item.id === frame.actionClipId))) throw new Error('人物点 ID 或动作引用无效。')
      return {
        id: frame.id,
        timeSec: finite(frame.timeSec, `人物点 ${index + 1} 时间`),
        position: vector(frame.position, `人物点 ${index + 1} 位置`, { x: [-4.45, 4.45], y: [0, 0.2], z: [-3, 2.9] }),
        headingDeg: finite(frame.headingDeg, `人物点 ${index + 1} 朝向`),
        ...(frame.manualHeading === true ? { manualHeading: true } : {}),
        actionClipId: frame.actionClipId as string | null,
      }
    }, (frame) => frame.timeSec) }
  }
  if (input.camera !== undefined) {
    const camera = record(input.camera)
    plan.camera = { keyframes: frames(camera.keyframes, durationSec, '摄影机', (frame, index) => {
      if (typeof frame.id !== 'string' || !frame.id.trim()) throw new Error('摄影机点 ID 无效。')
      const timeSec = finite(frame.timeSec, `摄影机点 ${index + 1} 时间`)
      const focalLengthMm = finite(frame.focalLengthMm, `摄影机点 ${index + 1} 焦段`)
      if (focalLengthMm < 18 || focalLengthMm > 100) throw new Error('摄影机焦段需在 18–100mm 内。')
      const position = vector(frame.position, `摄影机点 ${index + 1} 位置`, { x: [-10, 10], y: [0, 10], z: [-10, 10] })
      const target = vector(frame.target, `摄影机点 ${index + 1} 目标`, { x: [-5, 5], y: [0, 3.6], z: [-3.5, 3.5] })
      if (distance(position, target) < 0.01) throw new Error('镜头目标与机位过近。')
      const move = CAMERA_MOVE_OPTIONS.find((item) => item.id === frame.moveId)
      if (frame.moveId !== undefined && !move) throw new Error('未知运镜手法。')
      if (move && frame.cutToNext === true) throw new Error('同一段不能同时定机切镜和运镜。')
      return { id: frame.id, timeSec, position, target, focalLengthMm, ...(frame.cutToNext === true ? { cutToNext: true as const } : {}), ...(move ? { moveId: move.id } : {}) }
    }, (frame) => frame.timeSec) }
  }
  if (!plan.actor && !plan.camera) throw new Error('方案没有可应用的人物或摄影机轨道。')
  return plan
}

export const DIRECTOR_SCOPES = ['联合编排', '仅改人物', '仅改机位'] as const
export type DirectorScope = (typeof DIRECTOR_SCOPES)[number]

export function scopeDirectorPlan(plan: DirectorPlan, scope: DirectorScope): DirectorPlan {
  const actor = scope === '仅改机位' ? undefined : plan.actor
  const camera = scope === '仅改人物' ? undefined : plan.camera
  if (!actor && !camera) throw new Error('未返回所选轨迹，原方案保留。')
  return { ...plan, actor, camera }
}

export function applyDirectorPlan(state: SpatialPrevisState, plan: DirectorPlan): SpatialPrevisState {
  return {
    ...state,
    actor: plan.actor ? { ...state.actor, keyframes: plan.actor.keyframes.map((frame) => frame.actionClipId === 'sit-down'
      ? { ...frame, position: isActorSeatPosition(frame.position) ? frame.position : ACTOR_SOFA_SEAT_POSITION, headingDeg: 0 }
      : { ...frame, position: resolveActorPosition(frame.position) }) } : state.actor,
    camera: plan.camera ? { ...state.camera, followActor: plan.camera.keyframes.some((frame) => frame.moveId === 'follow'), keyframes: plan.camera.keyframes.map((frame) => ({ ...frame, position: { ...frame.position }, target: { ...frame.target } })) } : state.camera,
  }
}

function distance(a: SpatialVec3, b: SpatialVec3) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}

export function reviewDirectorPlan(plan: DirectorPlan, preview: SpatialPrevisState): string[] {
  const advice = new Set<string>()
  plan.actor?.keyframes.forEach((frame, i) => {
    const current = preview.actor.keyframes[i]!
    const previous = preview.actor.keyframes[i - 1]
    if (distance(frame.position, current.position) > 0.01) {
      advice.add(frame.actionClipId === 'sit-down' ? '场务 · 坐姿已吸附到沙发座位。' : '场务 · 靠近家具或边界的落点已移至空地。')
    }
    if (previous && distance(current.position, previous.position) > 2.5 * (frame.timeSec - previous.timeSec)) {
      advice.add('动作 · 部分路段超过 2.5 米/秒，建议延长步行时间。')
    }
  })
  plan.camera?.keyframes.forEach((frame, i, frames) => {
    const previous = frames[i - 1]
    if (previous && !previous.cutToNext && Math.abs(frame.focalLengthMm - previous.focalLengthMm) > 20 * (frame.timeSec - previous.timeSec)) {
      advice.add('摄影 · 焦距变化超过 20 毫米/秒，请检查变焦节奏。')
    }
    if (distance(frame.position, frame.target) < 0.5) advice.add('摄影 · 镜头离目标不足半米，请检查遮挡。')
  })
  return [...advice]
}

// The text route truncates nodeContext at 2,000 characters. Send only sampled coordinates and shot cues.
export function directorContext(state: SpatialPrevisState): string {
  const tracks = castTracks(state)
  const xyz = (v: SpatialVec3) => [v.x, v.y, v.z]
  for (let limit = tracks.length > 1 ? 8 : 10; limit >= 2; limit--) {
    let sampled = false
    const sample = <T>(keys: T[]) => {
      if (keys.length <= limit) return keys
      sampled = true
      return Array.from({ length: limit }, (_, i) => keys[Math.round(i * (keys.length - 1) / (limit - 1))]!)
    }
    const context = JSON.stringify({
      durationSec: state.durationSec,
      interaction: state.interaction,
      ...Object.fromEntries(tracks.map(track => [track, sample(state[track]!.keyframes).map(key => {
        const action = ACTOR_ACTIONS.find(item => item.id === key.actionClipId)?.id ?? null
        const gaze = gazeTarget(key, track)
        return [key.timeSec, ...xyz(key.position), key.headingDeg, action, ...gaze ? [gaze] : []]
      })])),
      camera: sample(state.camera.keyframes).map(key => [
        key.timeSec, ...xyz(key.position), ...xyz(key.target), key.focalLengthMm,
        key.cutToNext ? 'cut' : key.moveId ?? null, ...key.focus ? [key.focus] : [],
      ]),
      lines: state.lines && sample(state.lines).map(({ timeSec, speaker }) => [timeSec, speaker]),
      sampled,
    }, (_, value) => typeof value === 'number' ? Number(value.toFixed(2)) : value)
    if (context.length <= 2000) return context
  }
  return JSON.stringify({ durationSec: state.durationSec, sampled: true })
}
