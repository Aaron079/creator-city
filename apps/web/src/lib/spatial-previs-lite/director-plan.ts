import type { SpatialActorKeyframe, SpatialCameraKeyframe, SpatialPrevisState, SpatialVec3 } from './state'
import { resolveActorPosition } from './room-layout'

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
  return result
}

export function parseDirectorPlan(text: string, durationSec: number): DirectorPlan {
  let parsed: unknown
  try { parsed = JSON.parse(text) } catch { throw new Error('导演 Agent 返回的不是有效 JSON。') }
  const input = record(parsed)
  if (input.version !== 1 || typeof input.explanation !== 'string' || !input.explanation.trim() || input.explanation.length > 600) {
    throw new Error('导演方案版本或说明无效。')
  }
  if (!Array.isArray(input.warnings) || input.warnings.some((warning) => typeof warning !== 'string')) throw new Error('导演方案提示信息无效。')

  const plan: DirectorPlan = { version: 1, explanation: input.explanation.trim(), warnings: input.warnings.slice(0, 8) as string[] }
  if (input.actor !== undefined) {
    const actor = record(input.actor)
    plan.actor = { keyframes: frames(actor.keyframes, durationSec, '人物', (frame, index) => {
      if (typeof frame.id !== 'string' || !frame.id.trim() || frame.actionClipId !== null) throw new Error('人物点 ID 或动作引用无效。')
      return {
        id: frame.id,
        timeSec: finite(frame.timeSec, `人物点 ${index + 1} 时间`),
        position: vector(frame.position, `人物点 ${index + 1} 位置`, { x: [-4.45, 4.45], y: [0, 0.2], z: [-3, 2.9] }),
        headingDeg: finite(frame.headingDeg, `人物点 ${index + 1} 朝向`),
        actionClipId: null,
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
      return {
        id: frame.id,
        timeSec,
        position: vector(frame.position, `摄影机点 ${index + 1} 位置`, { x: [-10, 10], y: [0, 10], z: [-10, 10] }),
        target: vector(frame.target, `摄影机点 ${index + 1} 目标`, { x: [-5, 5], y: [0, 3.6], z: [-3.5, 3.5] }),
        focalLengthMm,
      }
    }, (frame) => frame.timeSec) }
  }
  if (!plan.actor && !plan.camera) throw new Error('方案没有可应用的人物或摄影机轨道。')
  return plan
}

export function applyDirectorPlan(state: SpatialPrevisState, plan: DirectorPlan): SpatialPrevisState {
  return {
    ...state,
    actor: plan.actor ? { ...state.actor, keyframes: plan.actor.keyframes.map((frame) => ({ ...frame, position: resolveActorPosition(frame.position) })) } : state.actor,
    camera: plan.camera ? { ...state.camera, keyframes: plan.camera.keyframes.map((frame) => ({ ...frame, position: { ...frame.position }, target: { ...frame.target } })) } : state.camera,
  }
}
