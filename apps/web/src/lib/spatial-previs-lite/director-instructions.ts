import { interactionIssue, interactions } from './interaction'
import { cueLength, POSE_TRANSITION_SEC } from './actor-motion'
import { sampleActorPerformance } from './actor-performance'
import { buildActorRoute, sampleActorRoute } from './actor-routing'
import { CAMERA_MOVE_OPTIONS, sampleFollowCameraFrame } from './camera-moves'
import { castIdentities, clipDialogue, gazeTarget } from './cast-handoff'
import { actorLabel, type ActorTrack, type SpatialActorKeyframe, type SpatialPrevisState, type SpatialVec3 } from './state'

const xyz = (v: SpatialVec3) => `(${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)})`

const ACTION_INSTRUCTIONS: Record<string, string> = {
  idle: '人物保持自然站姿，重心稳定，手臂放松下垂',
  'walk-cycle': '人物沿地面路径自然行走，步幅适中，双脚交替承重并保持平衡',
  'sit-down': '人物减速靠近座位，屈膝并平稳坐下，臀部落在座面，双脚自然着地',
  seated: '人物保持坐姿，臀部落在座面，双脚自然着地',
  'stand-up': '人物身体前倾，双脚承重，伸膝起身站稳',
  gesture: '人物抬起右手示意一次，随后自然放下',
  nod: '人物轻轻点头一次，随后平视对方',
  kneel: '人物重心下沉，单膝缓慢跪地，另一脚稳定支撑，上身保持平衡',
  takeoff: '人物屈膝蓄力后自然起跳，躯干与四肢协调，落地时屈膝缓冲',
  combat: '人物保持护身架势，双脚稳定分开，躯干转向对手并进行克制、连贯的攻防动作',
  dance: '人物以身体重心带动四肢，连续完成有节奏的舞蹈律动，动作协调并保持落脚稳定',
}

function actionId(frame: SpatialActorKeyframe): string | null {
  return frame.actionClipId && ACTION_INSTRUCTIONS[frame.actionClipId] ? frame.actionClipId : null
}

function hasEnsembleCues(state: SpatialPrevisState) {
  return !!(state.third || state.fourth || state.lines?.length || state.camera.keyframes.some(key => key.focus))
}

function clipTimes(start: number, end: number, keys: number[]) {
  return [start, ...new Set(keys.filter(time => time > start && time < end).sort((a, b) => a - b)), end]
}

function actorCues(route: ReturnType<typeof buildActorRoute>, start: number, end: number) {
  const cues = route.frames.flatMap((frame, i) => {
    const stop = frame.timeSec + cueLength(frame.actionClipId)
    return stop < (route.frames[i + 1]?.timeSec ?? Infinity) ? [stop] : []
  })
  const actorTimes = clipTimes(start, end, [...cues, ...route.segments.flatMap((segment, i) => {
    const { startTime, movementStartTime, movementEndTime, endTime } = segment
    const rise = route.frames[i]!.actionClipId === 'sit-down' && segment.totalLength > 0.001
      ? Math.max(startTime, movementStartTime - POSE_TRANSITION_SEC) : startTime
    return [startTime, rise, movementStartTime, movementEndTime, endTime]
  })])
  const frames = actorTimes.map((time, index) => {
    const { frame } = sampleActorPerformance(route, time)
    const mid = (time + (actorTimes[index + 1] ?? time)) / 2
    const { action } = sampleActorPerformance(route, mid)
    const segment = route.segments.find(item => item.startTime <= mid && mid < item.endTime)
    const actionClipId = action !== 'sit-down' ? action
      : !segment || segment.totalLength < 0.001 ? 'seated'
      : mid >= segment.movementEndTime ? 'sit-down'
      : mid >= segment.movementStartTime - POSE_TRANSITION_SEC ? 'stand-up' : 'seated'
    return { ...frame, timeSec: time - start, actionClipId }
  })
  // Consecutive marks held in the same pose do not need repeated directives.
  return frames.filter((frame, i) => {
    const prev = frames[i - 1], next = frames[i + 1]
    return !prev || !next || (frame.actionClipId !== 'idle' && frame.actionClipId !== 'seated') ||
      prev.actionClipId !== frame.actionClipId || prev.lookAt !== frame.lookAt || prev.lookAtPartner !== frame.lookAtPartner ||
      prev.headingDeg !== frame.headingDeg || xyz(prev.position) !== xyz(frame.position) || xyz(frame.position) !== xyz(next.position)
  })
}

export function compileSpatialDirectorInstructions(state: SpatialPrevisState, original = state, offset = 0): string {
  const lines: string[] = []
  const cue = interactionIssue(original) ? undefined : original.interaction
  const endTime = offset + state.durationSec
  const cast = castIdentities(state)
  const dialogue = clipDialogue(original, offset, endTime)
  const ensemble = hasEnsembleCues(state)
  const identify = ensemble || cast.length > 1 || cast[0]!.name !== cast[0]!.label
  if (identify) {
    const roles = cast.map(({ label, color, name }) => `${label}${name === label ? '' : `（${name}）`}＝${color}`).join('、')
    lines.push(`角色对应白模：${roles}。颜色仅用于辨认角色，保持各自身份，勿交换动作和台词。`)
    if (ensemble) lines.push('坐标为场景 XYZ（米），Y 轴向上。')
  }
  if (cue) {
    const { kind, startSec, endSec } = cue
    const handoff = (startSec + endSec) / 2
    if (kind === 'carry') lines.push(`演员 ${offset >= handoff ? 'B 左' : 'A 右'}手持盒，全程只有一个金色盒子。`)
    if (startSec < endTime && endSec > offset) {
      const { label } = interactions[kind]
      const start = Math.max(0, startSec - offset), end = Math.min(state.durationSec, endSec - offset)
      const phases = {
        shake: ['双方伸出右手', '右手相握，轻轻上下摆动', '松开双手'],
        carry: ['A 递出金色盒子，B 伸手承托', '双手共同托稳盒底', 'A 松手，B 收回盒子'],
        embrace: ['双方张开手臂靠近', '双臂错开高低，侧头环抱', '松手分开'],
      }
      const approach = startSec + (endSec - startSec) * 0.32
      const release = endSec - (endSec - startSec) * 0.32
      const action = phases[kind].filter((_, i) => i === 0 ? offset < approach
        : i === 1 ? endTime > approach && offset < release : endTime > release)
      lines.push(`${start.toFixed(1)}–${end.toFixed(1)} 秒 · ${label}，${action.join('，随后')}。`)
      if (kind === 'carry' && offset < handoff && handoff < endTime) lines.push(`${(handoff - offset).toFixed(1)} 秒，演员 B 左手接过盒子。`)
    }
  }
  function addActor(frames: SpatialActorKeyframe[], track: ActorTrack) {
    const label = identify ? `${actorLabel(track)} · ` : ''
    const actorFrames = ensemble || state !== original
      ? actorCues(buildActorRoute(frames), offset, endTime)
      : [...frames].sort((a, b) => a.timeSec - b.timeSec)
    actorFrames.forEach((frame, index) => {
      const end = actorFrames[index + 1]?.timeSec ?? state.durationSec
      if (end <= frame.timeSec) return
      const next = actorFrames[index + 1]
      const direction = next
        ? [next.position.x - frame.position.x > 0.15 ? '向右' : next.position.x - frame.position.x < -0.15 ? '向左' : '', next.position.z - frame.position.z > 0.15 ? '向前' : next.position.z - frame.position.z < -0.15 ? '向后' : ''].filter(Boolean).join('、')
        : ''
      const action = actionId(frame)
      if (!action && !label) return
      const instruction = cue && action === 'idle' ? direction ? ACTION_INSTRUCTIONS['walk-cycle'] : '人物站定'
        : ACTION_INSTRUCTIONS[action ?? (direction ? 'walk-cycle' : 'idle')]
      const target = gazeTarget(frame, track)
      const gaze = target && state[target] && (!cue || track === 'third' || track === 'fourth')
        ? frame.lookAt || ensemble ? `，看向${actorLabel(target)}` : '，看向对方' : ''
      const route = ensemble ? `，位置${xyz(frame.position)}${next && xyz(frame.position) !== xyz(next.position) ? '→' + xyz(next.position) : ''}`
        : direction ? `，从当前点沿地面${direction}到下一点` : ''
      lines.push(`${label}${frame.timeSec.toFixed(1)}–${end.toFixed(1)} 秒：${instruction}${route}${gaze}；朝向 ${Math.round(frame.headingDeg)}°。`)
    })
  }
  for (const { track } of cast) addActor(state[track]!.keyframes, track)
  for (const { speaker, timeSec, endSec, continued, continues, text } of dialogue) {
    lines.push(`${timeSec.toFixed(1)}–${endSec.toFixed(1)} 秒 · ${actorLabel(speaker)} ${continued ? '接上镜续说' : '说'}：「${text}」${continues ? '（下镜接续）' : ''}`)
  }

  const cameraFrames = [...state.camera.keyframes].sort((a, b) => a.timeSec - b.timeSec)
  cameraFrames.forEach((frame, index) => {
    const end = cameraFrames[index + 1]?.timeSec ?? state.durationSec
    if (end <= frame.timeSec) return
    const interval = `${frame.timeSec.toFixed(1)}–${end.toFixed(1)} 秒`
    if (ensemble) {
      const focus = frame.focus === 'all' ? '，全员同框' : frame.focus && state[frame.focus] ? '，主拍' + actorLabel(frame.focus) : ''
      const next = cameraFrames[index + 1]
      const lens = (key: typeof frame) => `${xyz(key.position)} 朝${xyz(key.target)} ${Math.round(key.focalLengthMm)}mm`
      lines.push(`${interval} · 机位与焦距：${lens(frame)}${next && !frame.cutToNext ? '→' + lens(next) : ''}${focus}。`)
    }
    if (frame.cutToNext) {
      const cut = end < state.durationSec ? `，在 ${end.toFixed(1)} 秒直接切换到下一机位` : ''
      lines.push(`${interval}：摄影机保持机位、朝向和焦距${cut}。`)
      return
    }
    const movement = CAMERA_MOVE_OPTIONS.find((item) => item.id === frame.moveId)
    if (movement) lines.push(`${interval}：${movement.instruction}。`)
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
  const cameraFrames = clipTimes(start, end, state.camera.keyframes.map(frame => frame.timeSec)).map(time => {
    // The last displayed frame precedes the end boundary, even when the tail is frozen.
    const key = state.camera.keyframes.filter(key => time === end ? key.timeSec < time : key.timeSec <= time).at(-1)
    const frame = key?.cutToNext ? key : sampleFollowCameraFrame(state, time, sampleActorRoute(route, time), route)
    return { ...frame, timeSec: time - start, moveId: key?.moveId, cutToNext: key?.cutToNext, focus: key?.focus }
  })
  const clipped = { ...state, durationSec: end - start, camera: { ...state.camera, keyframes: cameraFrames } }
  const instructions = compileSpatialDirectorInstructions(clipped, state, start)
  const lens = hasEnsembleCues(clipped) ? '' : cameraFrames.map(frame => {
    const actor = sampleActorRoute(route, start + frame.timeSec)
    const distance = Math.hypot(frame.position.x - actor.x, frame.position.z - actor.z)
    return `${frame.timeSec.toFixed(1)} 秒 ${Math.round(frame.focalLengthMm)}mm，机高 ${frame.position.y.toFixed(1)} 米，水平距${state.partner ? '演员 A' : '人物'} ${distance.toFixed(1)} 米`
  }).join(' → ')
  const hold = end < start + 5 ? `${(end - start).toFixed(1)}–5.0 秒：保持末尾构图与姿态，避免突变。` : ''
  const mode = cameraFrames.slice(0, -2).some(frame => frame.cutToNext) ? '按指定时间硬切机位' : '单镜头拍摄'
  return [`${mode}，保持人物身份、空间和光线连续。`, lens && `机位与焦距：${lens}。`, instructions, hold].filter(Boolean).join('\n')
}
