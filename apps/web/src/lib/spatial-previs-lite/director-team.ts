import { POSE_TRANSITION_SEC } from './actor-motion'
import { buildActorRoute } from './actor-routing'
import { applyDirectorPlan, reviewDirectorPlan, scopeDirectorPlan, type DirectorPlan, type DirectorRole, type DirectorScope } from './director-plan'
import { inspectBlocking } from './director-review'
import { ACTOR_SOFA_SEAT_POSITION } from './room-layout'
import type { SpatialActorKeyframe, SpatialCameraKeyframe, SpatialPrevisState } from './state'

export const REHEARSALS = ['走位跟拍', '沙发落座'] as const
type Rehearsal = (typeof REHEARSALS)[number]

function currentCues(state: SpatialPrevisState) {
  const keys = state.actor.keyframes
  return keys.length === 1
    ? [{ ...keys[0]!, id: 'hold-start', timeSec: 0 }, { ...keys[0]!, id: 'hold-end', timeSec: state.durationSec }]
    : keys
}

function direct(state: SpatialPrevisState, task: Rehearsal) {
  const frames = currentCues(state)
  if (task === '走位跟拍') {
    return { cues: frames, explanation: '保留人物落点与动作，按实际路程分配节奏。' }
  }
  const seat = { position: ACTOR_SOFA_SEAT_POSITION, headingDeg: 0, actionClipId: 'sit-down' }
  const start = { ...frames[0]!, id: 'start', timeSec: 0 }
  const end = { ...seat, id: 'hold', timeSec: state.durationSec }
  const approach = buildActorRoute([start, end]).segments[0]!
  const naturalTime = Math.max(0.9, approach.totalLength / 1.15) + POSE_TRANSITION_SEC + approach.movementStartTime
  const arrival = Math.min(state.durationSec - 1, Number(naturalTime.toFixed(2)))
  const cues = [start, { ...seat, id: 'seat', timeSec: arrival }, end]
  return { cues, explanation: `从当前起点走向沙发，第 ${arrival} 秒落座并保持坐姿。` }
}

// Only redistribute moving sections. Leave the original duration of pauses and seated beats intact.
function choreograph(cues: SpatialActorKeyframe[]) {
  const { segments, frames } = buildActorRoute(cues)
  const weights = segments.map(s => {
    if (s.totalLength < 0.001) return 0
    const settle = s.endTime - s.movementEndTime + s.movementStartTime - s.startTime
    return Math.max(0.4, s.totalLength / 1.15) + Math.min(POSE_TRANSITION_SEC * 2, settle)
  })
  const weight = weights.reduce((sum, value) => sum + value, 0)
  const seconds = segments.reduce((sum, s, i) => sum + (weights[i] ? s.endTime - s.startTime : 0), 0)
  let time = frames[0]!.timeSec
  return frames.map((frame, i) => {
    const segment = segments[i]
    if (!segment) return frame
    const actionClipId = !frame.actionClipId || frame.actionClipId === 'walk-cycle' || frame.actionClipId === 'idle'
      ? weights[i] ? 'walk-cycle' : 'idle'
      : frame.actionClipId
    const point = { ...frame, timeSec: Number(time.toFixed(4)), actionClipId }
    time += weights[i] ? seconds * weights[i]! / weight : segment.endTime - segment.startTime
    return point
  })
}

// Keep a constant camera offset on the open side of the set. The existing follow sampler handles detours.
function photograph(state: SpatialPrevisState): SpatialCameraKeyframe[] {
  const frames = currentCues(state)
  return frames.map((frame, index) => {
    const { x, y, z } = frame.position
    const lowered = frame.actionClipId === 'sit-down' || frame.actionClipId === 'kneel'
    return {
      id: `follow-${index}`, timeSec: frame.timeSec,
      position: { x: x + 1.2, y: y + (lowered ? 1.15 : 1.55), z: z + 4.2 },
      target: { x, y: y + (lowered ? 0.7 : 1), z },
      focalLengthMm: 35, ...(index < frames.length - 1 ? { moveId: 'follow' } : {}),
    }
  })
}

export function localRehearsal(state: SpatialPrevisState, task: Rehearsal, scope: DirectorScope): DirectorPlan {
  const direction = direct(state, scope === '仅改机位' ? '走位跟拍' : task)
  const plan: DirectorPlan = {
    version: 1, warnings: [],
    explanation: scope === '仅改机位' ? '根据当前人物轨迹安排全程跟拍。' : direction.explanation,
  }
  if (scope !== '仅改机位') plan.actor = { keyframes: choreograph(direction.cues) }
  if (scope !== '仅改人物') plan.camera = { keyframes: photograph(applyDirectorPlan(state, plan)) }
  return plan
}

export function mergeRolePlan(previous: DirectorPlan | null, next: DirectorPlan, role: Exclude<DirectorRole, '审片'>) {
  if (role === '导演') return next
  const actor = role === '动作指导'
  const update = scopeDirectorPlan(next, actor ? '仅改人物' : '仅改机位')
  return {
    ...update,
    actor: actor ? update.actor : previous?.actor,
    camera: actor ? previous?.camera : update.camera,
  }
}

export function reviewRehearsal(plan: DirectorPlan, draft: SpatialPrevisState, fps: 4 | 24) {
  return {
    blocking: inspectBlocking(draft, fps),
    advice: reviewDirectorPlan(plan, draft),
  }
}
