import type { SpatialActorKeyframe } from './state'

export const ACTOR_ACTIONS = [
  { id: 'idle', label: '自然站立' },
  { id: 'walk-cycle', label: '行走' },
  { id: 'sit-down', label: '坐姿' },
  { id: 'kneel', label: '单膝跪姿' },
  { id: 'takeoff', label: '起跳' },
  { id: 'combat', label: '格斗预备' },
  { id: 'dance', label: '舞蹈律动' },
] as const

export type ActorActionId = (typeof ACTOR_ACTIONS)[number]['id']
export type ActorPose = { rootLift: number; rootOffset: [number, number, number]; joints: Record<string, [number, number, number]> }
export type ActorActionTransition = { fromAction: ActorActionId; fromProgress: number; fromPhase: number; amount: number }
export type ActorActionSample = { action: ActorActionId; progress: number; phase: number; transition?: ActorActionTransition }

export function actorMotionJointNameForRigBone(name: string): string {
  const side = name.at(-1)
  if (side !== 'L' && side !== 'R') return name
  return `${name.slice(0, -1).replace(/[._]$/, '')}.${side}`
}

export function isActorRenderableMesh(name: string): boolean {
  return !name.toLowerCase().includes('high-poly')
}

export const POSE_TRANSITION_SEC = 1.4
const STATIC_POSES = new Set<ActorActionId>(['sit-down', 'kneel'])

export function movingTransitionFloorLift(from: ActorActionId, to: ActorActionId, amount: number): number {
  if (from !== 'walk-cycle' || to !== 'combat') return 0
  return 0.022 * Math.sin(Math.PI * Math.max(0, Math.min(1, amount)))
}

function actorAction(value: string | null): ActorActionId {
  return ACTOR_ACTIONS.some((item) => item.id === value) ? value as ActorActionId : 'idle'
}

function actionProgress(action: ActorActionId, elapsed: number, duration: number): number {
  return STATIC_POSES.has(action) ? 1 : action === 'takeoff'
    ? Math.max(0, Math.min(1, elapsed / POSE_TRANSITION_SEC))
    : duration > 0 ? Math.max(0, Math.min(1, elapsed / duration)) : action === 'idle' ? 1 : 0
}

function actionPhase(action: ActorActionId, elapsed: number, progress: number, traveledDistance?: number): number {
  const cyclesPerSecond = action === 'walk-cycle' ? 1 : action === 'dance' ? 1.1 : action === 'combat' ? 0.35 : 0
  if (action === 'walk-cycle') {
    const cycles = (traveledDistance !== undefined && traveledDistance > 0 ? traveledDistance / 1.3 : elapsed) + 0.25
    return cycles - Math.floor(cycles)
  }
  return cyclesPerSecond ? ((elapsed * cyclesPerSecond) % 1 + 1) % 1 : progress
}

function walkingLeg(phase: number): { hip: number; knee: number; ankle: number; toe: number } {
  if (phase < 0.6) {
    const stance = phase / 0.6
    const toeOff = Math.max(0, Math.min(1, (phase - 0.42) / 0.18))
    return { hip: -0.5 + stance, knee: 0.04 + 0.12 * Math.sin(Math.PI * stance), ankle: -0.12 + 0.16 * stance, toe: 0.2 * toeOff }
  }
  const swing = (phase - 0.6) / 0.4
  const eased = swing * swing * (3 - 2 * swing)
  return { hip: 0.5 - eased, knee: 0.04 + 0.48 * Math.sin(Math.PI * swing), ankle: -0.16 * Math.sin(Math.PI * swing), toe: -0.08 * Math.sin(Math.PI * swing) }
}

export function sampleActorAction(keyframes: SpatialActorKeyframe[], timeSec: number, traveledDistance?: number): ActorActionSample {
  const frames = [...keyframes].sort((left, right) => left.timeSec - right.timeSec)
  if (!frames.length) return { action: 'idle', progress: 0, phase: 0 }
  const nextIndex = frames.findIndex((frame) => frame.timeSec > timeSec)
  const index = nextIndex < 0 ? frames.length - 1 : Math.max(0, nextIndex - 1)
  const frame = frames[index]!
  const next = frames[index + 1]
  const duration = next ? next.timeSec - frame.timeSec : 0
  const action = actorAction(frame.actionClipId)
  const elapsed = Math.max(0, timeSec - frame.timeSec)
  const nextAction = next ? actorAction(next.actionClipId) : null
  const transitionDuration = Math.min(POSE_TRANSITION_SEC, duration)
  const transitionStart = next ? next.timeSec - transitionDuration : Number.POSITIVE_INFINITY
  const progress = actionProgress(action, elapsed, duration)
  const phase = actionPhase(action, elapsed, progress, traveledDistance)

  if (next && nextAction && nextAction !== action && timeSec >= transitionStart) {
    const transitionProgress = duration > 0 ? Math.round(Math.max(0, Math.min(1, (timeSec - transitionStart) / transitionDuration)) * 1e6) / 1e6 : 1
    if (STATIC_POSES.has(nextAction)) return { action: nextAction, progress: transitionProgress, phase: transitionProgress }
    if (STATIC_POSES.has(action)) return { action, progress: 1 - transitionProgress, phase: 1 - transitionProgress }
    const transitionElapsed = timeSec - next.timeSec
    const nextProgress = actionProgress(nextAction, transitionElapsed, transitionDuration)
    const nextPhase = actionPhase(nextAction, transitionElapsed, nextProgress, traveledDistance)
    return {
      action: nextAction,
      progress: nextProgress,
      phase: nextPhase,
      transition: { fromAction: action, fromProgress: progress, fromPhase: phase, amount: transitionProgress },
    }
  }
  return { action, progress, phase }
}

export function blendActorPoses(from: ActorPose, to: ActorPose, amount: number): ActorPose {
  const t = Math.max(0, Math.min(1, amount))
  const mix = (start: number, end: number) => start + (end - start) * t
  const jointNames = new Set([...Object.keys(from.joints), ...Object.keys(to.joints)])
  const joints: ActorPose['joints'] = {}
  for (const name of jointNames) {
    const start = from.joints[name] ?? [0, 0, 0]
    const end = to.joints[name] ?? [0, 0, 0]
    joints[name] = [mix(start[0], end[0]), mix(start[1], end[1]), mix(start[2], end[2])]
  }
  return {
    rootLift: mix(from.rootLift, to.rootLift),
    rootOffset: [mix(from.rootOffset[0], to.rootOffset[0]), mix(from.rootOffset[1], to.rootOffset[1]), mix(from.rootOffset[2], to.rootOffset[2])],
    joints,
  }
}

export function sampleActorPose(action: ActorActionId, progress: number, phase: number): ActorPose {
  const joints: ActorPose['joints'] = {}
  let rootLift = 0
  const rootOffset: ActorPose['rootOffset'] = [0, 0, 0]
  const add = (name: string, x = 0, y = 0, z = 0) => { joints[name] = [x, y, z] }
  // The rig already has bent elbows. Flexion is around local X on both arms.
  const arm = (side: 'L' | 'R', swing: number, elbow: number, spread = 0, twist = 0) => {
    const sign = side === 'L' ? 1 : -1
    add('shoulder01.' + side, 0, 0, -0.08 * sign)
    add('upperarm01.' + side, swing, twist * sign, (-0.56 + spread) * sign)
    add('lowerarm01.' + side, elbow)
  }
  const wave = Math.sin(phase * Math.PI * 2)
  const step = wave
  switch (action) {
    case 'walk-cycle': {
      rootLift = 0.015 + Math.abs(Math.sin(phase * Math.PI * 2)) * 0.02
      rootOffset[0] = 0.04 * step
      {
        const left = walkingLeg(phase)
        const right = walkingLeg((phase + 0.5) % 1)
        add('upperleg01.L', left.hip); add('upperleg01.R', right.hip)
        add('lowerleg01.L', left.knee); add('lowerleg01.R', right.knee)
        add('lowerleg02.L', 0.015 * left.knee); add('lowerleg02.R', 0.015 * right.knee)
        add('foot.L', left.ankle); add('foot.R', right.ankle)
        add('toe1-1.L', left.toe); add('toe1-1.R', right.toe)
      }
      const swing = -Math.cos((phase - 0.05) * Math.PI * 2)
      arm('L', 0.34 * swing - 0.07, -0.59 + 0.13 * swing)
      arm('R', -0.34 * swing - 0.07, -0.59 - 0.13 * swing)
      add('upperarm02.L', 0.035 * swing); add('upperarm02.R', -0.035 * swing)
      add('lowerarm02.L', 0.04 * swing); add('lowerarm02.R', -0.04 * swing)
      add('wrist.L', 0, 0, 0.035 * step); add('wrist.R', 0, 0, -0.035 * step)
      add('pelvis.L', 0, 0, 0.025 * step); add('pelvis.R', 0, 0, -0.025 * step)
      add('spine03', 0, 0.035 * step, 0.025 * step)
      add('neck03', 0, -0.035 * step); add('head', 0, 0.035 * step)
      break
    }
    case 'sit-down': {
      const t = progress * progress * (3 - 2 * progress)
      const lower = Math.max(0, Math.min(1, (progress - 0.35) / 0.65))
      rootOffset[1] = -0.4 * lower * lower * (3 - 2 * lower)
      rootOffset[2] = -0.5 * t
      add('upperleg01.L', -1.45 * t); add('upperleg01.R', -1.45 * t)
      add('lowerleg01.L', 1 * t); add('lowerleg01.R', 1 * t)
      add('foot.L', 0.38 * t); add('foot.R', 0.38 * t)
      add('spine03', -0.12 * t); add('spine04', -0.06 * t)
      for (const side of ['L', 'R'] as const) arm(side, -0.09 + 0.33 * t, -0.65 + 0.91 * t, 0, 0.12 * t)
      break
    }
    case 'kneel': {
      const t = progress * progress * (3 - 2 * progress)
      const lower = Math.max(0, Math.min(1, (progress - 0.35) / 0.65))
      const settle = lower * lower * (3 - 2 * lower)
      const rise = Math.max(0, Math.min(1, progress / 0.2))
      const soften = Math.max(0, Math.min(1, (progress - 0.55) / 0.22))
      const footClearance = 0.07 * rise * rise * (3 - 2 * rise) * (1 - soften * soften * (3 - 2 * soften))
      rootLift = footClearance - 0.41 * settle
      add('upperleg01.L', 0.08 * t); add('lowerleg01.L', 1.5 * t)
      add('upperleg01.R', -1.62 * t); add('lowerleg01.R', 1.55 * t)
      add('foot.L', 1.15 * t); add('foot.R', 0.07 * t)
      add('spine03', -0.08 * t); add('spine04', -0.04 * t)
      arm('L', -0.09 + 0.12 * t, -0.65 + 0.24 * t)
      arm('R', -0.09 + 0.44 * t, -0.65 + 0.65 * t)
      break
    }
    case 'takeoff': {
      const smooth = (value: number) => value * value * (3 - 2 * value)
      const crouch = progress < 0.2 ? smooth(progress / 0.2)
        : progress < 0.38 ? 1 - smooth((progress - 0.2) / 0.18)
        : progress > 0.76 ? 0.55 * Math.sin(Math.PI * (progress - 0.76) / 0.24) ** 2 : 0
      const airborne = Math.max(0, Math.min(1, (progress - 0.29) / 0.46))
      const flight = 4 * airborne * (1 - airborne)
      rootLift = 0.5 * flight
      add('upperleg01.L', -0.6 * crouch - 0.8 * flight); add('upperleg01.R', -0.6 * crouch - 0.8 * flight)
      add('lowerleg01.L', 0.85 * crouch + 2 * flight); add('lowerleg01.R', 0.85 * crouch + 2 * flight)
      for (const side of ['L', 'R'] as const) arm(side, -0.09 - 0.34 * crouch + 1.24 * flight, -0.65 + 0.26 * flight, 0.25 * flight)
      add('spine03', -0.08 * crouch + 0.04 * flight)
      break
    }
    case 'combat':
      rootLift = 0.024
      add('upperleg01.L', 0.12 + 0.05 * wave); add('upperleg01.R', -0.12 - 0.05 * wave)
      add('lowerleg01.L', 0.09 + 0.03 * wave); add('lowerleg01.R', 0.12)
      arm('L', 0.47 + 0.09 * wave, 1.15 - 0.09 * wave, 0.05, -0.32)
      arm('R', 0.47 - 0.09 * wave, 1.15 + 0.09 * wave, 0.05, -0.32)
      add('spine03', 0, 0.12 * wave, 0)
      break
    case 'dance':
      rootLift = 0.03 + Math.max(0, Math.sin(phase * Math.PI * 4)) * 0.025
      add('upperleg01.L', 0.18 * wave); add('upperleg01.R', -0.18 * wave)
      add('lowerleg01.L', 0.06 + 0.22 * Math.max(0, -wave)); add('lowerleg01.R', 0.06 + 0.22 * Math.max(0, wave))
      arm('L', 0.18 + 0.5 * wave, 0.2 + 0.45 * wave, 0.52 + 0.44 * wave, 0.2)
      arm('R', 0.18 - 0.5 * wave, 0.2 - 0.45 * wave, 0.52 - 0.44 * wave, 0.2)
      add('spine03', 0, 0.04 * wave, 0.05 * wave)
      break
    default:
      arm('L', -0.09, -0.65); arm('R', -0.09, -0.65)
      add('spine03', -0.01 * Math.sin(phase * Math.PI * 2))
  }
  return { rootLift, rootOffset, joints }
}
