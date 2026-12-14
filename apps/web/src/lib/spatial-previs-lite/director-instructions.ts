import { sampleActorPerformance } from './actor-performance'
import { buildActorRoute, sampleActorRoute } from './actor-routing'
import { CAMERA_MOVE_OPTIONS, sampleFollowCameraFrame } from './camera-moves'
import type { SpatialActorKeyframe, SpatialPrevisState } from './state'

const ACTION_INSTRUCTIONS: Record<string, string> = {
  idle: '人物保持自然站姿，重心稳定，手臂放松下垂',
  'walk-cycle': '人物沿地面路径自然行走，步幅适中，双脚交替承重并保持平衡',
  'sit-down': '人物减速靠近座位，屈膝并平稳坐下，臀部落在座面，双脚自然着地',
  kneel: '人物重心下沉，单膝缓慢跪地，另一脚稳定支撑，上身保持平衡',
  takeoff: '人物屈膝蓄力后自然起跳，躯干与四肢协调，落地时屈膝缓冲',
  combat: '人物保持护身架势，双脚稳定分开，躯干转向对手并进行克制、连贯的攻防动作',
  dance: '人物以身体重心带动四肢，连续完成有节奏的舞蹈律动，动作协调并保持落脚稳定',
}

function actionId(frame: SpatialActorKeyframe): string | null {
  return frame.actionClipId && ACTION_INSTRUCTIONS[frame.actionClipId] ? frame.actionClipId : null
}

export function compileSpatialDirectorInstructions(state: SpatialPrevisState): string {
  const lines: string[] = []
  const actorFrames = [...state.actor.keyframes].sort((a, b) => a.timeSec - b.timeSec)
  actorFrames.forEach((frame, index) => {
    const action = actionId(frame)
    if (!action) return
    const end = actorFrames[index + 1]?.timeSec ?? state.durationSec
    if (end <= frame.timeSec) return
    const next = actorFrames[index + 1]
    const direction = next
      ? [next.position.x - frame.position.x > 0.15 ? '向右' : next.position.x - frame.position.x < -0.15 ? '向左' : '', next.position.z - frame.position.z > 0.15 ? '向前' : next.position.z - frame.position.z < -0.15 ? '向后' : ''].filter(Boolean).join('、')
      : ''
    const route = direction ? `，从当前点沿地面${direction}到下一点` : ''
    lines.push(`${frame.timeSec.toFixed(1)}–${end.toFixed(1)} 秒：${ACTION_INSTRUCTIONS[action]}${route}；朝向 ${Math.round(frame.headingDeg)}°。`)
  })

  const cameraFrames = [...state.camera.keyframes].sort((a, b) => a.timeSec - b.timeSec)
  cameraFrames.forEach((frame, index) => {
    const movement = CAMERA_MOVE_OPTIONS.find((item) => item.id === frame.moveId)
    const end = cameraFrames[index + 1]?.timeSec ?? state.durationSec
    if (movement && end > frame.timeSec) lines.push(`${frame.timeSec.toFixed(1)}–${end.toFixed(1)} 秒：${movement.instruction}。`)
  })

  if (lines.length === 0) return ''
  return `导演台动作与镜头调度（供视频模型参考）：\n${lines.join('\n')}\n动作和镜头的具体执行取决于视频模型能力。`
}

export function buildSpatialDirectorPrompt(creatorPrompt: string, state: SpatialPrevisState): string {
  const instructions = compileSpatialDirectorInstructions(state)
  if (!instructions) return creatorPrompt
  return `${creatorPrompt}\n\n${instructions}`
}

// The canvas video node currently submits five seconds. Give each draft its
// own zero-based timeline, keeping the action which was active at the cut.
export function buildSpatialVideoDraft(state: SpatialPrevisState, start: number): string {
  const end = Math.min(start + 5, state.durationSec)
  const route = buildActorRoute(state.actor.keyframes)
  const times = (keys: number[]) =>
    [start, ...new Set(keys.filter(time => time > start && time < end).sort((a, b) => a - b)), end]
  const actorTimes = times(route.segments.flatMap(segment => [segment.startTime, segment.movementStartTime, segment.movementEndTime, segment.endTime]))
  const actorFrames = actorTimes.map((time, index) => {
    const { frame } = sampleActorPerformance(route, time)
    const { action } = sampleActorPerformance(route, (time + (actorTimes[index + 1] ?? time)) / 2)
    return { ...frame, timeSec: time - start, actionClipId: action }
  })
  const cameraFrames = times(state.camera.keyframes.map(frame => frame.timeSec)).map(time => {
    const frame = sampleFollowCameraFrame(state, time, sampleActorRoute(route, time), route)
    return { ...frame, timeSec: time - start, moveId: state.camera.keyframes.filter(key => key.timeSec <= time).at(-1)?.moveId }
  })
  const instructions = compileSpatialDirectorInstructions({
    ...state, durationSec: end - start,
    actor: { ...state.actor, keyframes: actorFrames },
    camera: { ...state.camera, keyframes: cameraFrames },
  })
  const lens = cameraFrames.map(frame => {
    const actor = sampleActorRoute(route, start + frame.timeSec)
    const distance = Math.hypot(frame.position.x - actor.x, frame.position.z - actor.z)
    return `${frame.timeSec.toFixed(1)} 秒 ${Math.round(frame.focalLengthMm)}mm，机高 ${frame.position.y.toFixed(1)} 米，水平距人物 ${distance.toFixed(1)} 米`
  }).join(' → ')
  const hold = end - start < 5 ? `${(end - start).toFixed(1)}–5.0 秒：保持末尾构图与姿态，避免突变。` : ''
  return ['单镜头拍摄，保持人物身份、空间和光线连续。', `机位与焦距：${lens}。`, instructions, hold].filter(Boolean).join('\n')
}
