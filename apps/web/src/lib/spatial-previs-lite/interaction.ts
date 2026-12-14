import { MathUtils, Vector3 } from 'three'
import { embracePose, reachPalm } from './actor-arms'
import { plantPairSteps } from './actor-pair-steps'
import { directGaze, gazeWeight } from './actor-gaze'
import { sampleActorPerformance } from './actor-performance'
import { buildActorRoute, type ActorRoute } from './actor-routing'
import { resizeSpatialPrevisDuration, type Interaction, type InteractionKind, type SpatialPrevisState } from './state'

export const interactions = {
  shake: { label: '握手', distance: 0.96, relation: '初次见面', direction: '两人相向站定，右手相握后松开。侧面双人中景保留双方表情和手势。' },
  carry: { label: '递盒', distance: 1, relation: '交付物品', direction: 'A 右手托盒，B 左手接稳后 A 再松手。侧面中景看清交接，视线随盒子移动。' },
  embrace: { label: '拥抱', distance: 0.5, relation: '久别重逢', direction: '两人靠近，双臂错开高低环抱，再松手后退。斜侧面保留肩背轮廓。' },
}

export function interactionRehearsal(state: SpatialPrevisState, kind: InteractionKind): SpatialPrevisState {
  const x = interactions[kind].distance / 2
  const part = (side: number) => {
    const mark = (timeSec: number, distance: number) => ({
      id: `pair-${side}-${timeSec}`, timeSec, position: { x: distance * side, y: 0, z: 0.85 },
      manualHeading: true, headingDeg: -side * 90, lookAtPartner: true as const, actionClipId: 'idle',
    })
    return [mark(0, 1.9), mark(2.8, x), mark(7.2, x), mark(9.8, 1.05)]
  }
  const closeUp = kind === 'embrace' ? { x: -1.6, y: 1.53, z: 2.8 } : { x: 0.24, y: 1.4, z: 3.25 }
  const keyframes = [
    { id: 'pair-enter', timeSec: 0, position: { x: 0.5, y: 1.50, z: 6 }, target: { x: 0, y: 0.98, z: 0.85 }, focalLengthMm: 34, cutToNext: true as const },
    { id: 'pair-close', timeSec: 2.5, position: closeUp, target: { x: 0, y: 1.27, z: 0.85 }, focalLengthMm: 40, cutToNext: true as const },
    { id: 'pair-leave', timeSec: 7.5, position: { x: 0, y: 1.36, z: 5 }, target: { x: 0, y: 0.98, z: 0.85 }, focalLengthMm: 38 },
  ]
  const take = {
    ...state, interaction: { kind, startSec: 3, endSec: 7 },
    actor: { ...state.actor, keyframes: part(-1) },
    partner: { id: state.partner?.id ?? (state.actor.id === 'actor-2' ? 'actor-b' : 'actor-2'), name: state.partner?.name ?? '演员 B', keyframes: part(1) },
    camera: { ...state.camera, followActor: false, keyframes },
  }
  return state.durationSec < 12 ? resizeSpatialPrevisDuration({ ...take, durationSec: 12 }, state.durationSec) : take
}

type Performance = ReturnType<typeof sampleActorPerformance>
const up = new Vector3(0, 1, 0)
const yaw = (p: Performance) => MathUtils.degToRad(p.frame.headingDeg)
const world = (p: Performance, v: Vector3) => v.applyAxisAngle(up, yaw(p)).add(p.frame.position)
const local = (p: Performance, v: Vector3) => v.clone().sub(p.frame.position).applyAxisAngle(up, -yaw(p))

// A moved mark must never drag the other actor or stretch a limb to compensate.
export function interactionIssue(state: SpatialPrevisState) {
  if (!state.interaction) return
  const { kind, startSec, endSec } = state.interaction
  const { label, distance } = interactions[kind]
  const warning = label + '暂停。请让两人面对面站定，相距 ' + distance + ' 米，或重新试排。'
  if (!state.partner) return warning
  const a = buildActorRoute(state.actor.keyframes), b = buildActorRoute(state.partner.keyframes)
  const marks = [...a.frames, ...b.frames].map(k => k.timeSec).filter(t => t > startSec && t < endSec)
  const times = [startSec, ...marks, endSec].sort((a,b) => a - b)
  for (const t of [...times, ...times.slice(1).map((t,i) => (t + times[i]!) / 2)]) {
    const first = sampleActorPerformance(a, t), second = sampleActorPerformance(b, t)
    for (const [p, q] of [[first, second], [second, first]] as const) {
      const offset = local(p, new Vector3().copy(q.frame.position))
      if (p.action !== 'idle' || Math.hypot(offset.x, offset.y, offset.z - distance) > 0.005) return warning
    }
  }
}

function eye(p: Performance) {
  const pos = p.action === 'sit-down' ? new Vector3(0, 1.23, -0.34)
    : p.action === 'kneel' ? new Vector3(0, 1.21, 0.06) : new Vector3(0, 1.676 + p.pose.rootLift, 0.129)
  return world(p, pos)
}

// Stateless sampling keeps scrubbing, live playback and frame-by-frame export identical.
export function sampleEnsemble(a: ActorRoute, b: ActorRoute | undefined, time: number, cue?: Interaction) {
  const actor = sampleActorPerformance(a, time)
  const partner = b && sampleActorPerformance(b, time)
  let prop: { position: Vector3; yaw: number; owner: 'actor' | 'partner' } | undefined
  if (partner && b) {
    if (cue) {
      plantPairSteps(actor, a, time)
      plantPairSteps(partner, b, time)
    }
    const t = cue ? (time - cue.startSec) / (cue.endSec - cue.startSec) : 0
    const ramp = (from: number, to: number) => MathUtils.smoothstep(t, from, to)
    const reach = ramp(0, 0.32) * (1 - ramp(0.68, 1))
    if (cue?.kind === 'shake') {
      const y = 1.17 + 0.026 * Math.sin(10 * Math.PI * (t - 0.3)) * ramp(0.3, 0.4) * (1 - ramp(0.6, 0.7))
      for (const p of [actor, partner]) reachPalm(p.pose, 'R', { x: -0.031, y, z: 0.48 }, 'shake', reach)
    } else if (cue?.kind === 'embrace') {
      // Keep the hands planted. Each actor settles their head and looks up at a different beat.
      for (const p of [actor, partner]) {
        embracePose(p.pose, reach)
        if (reach > 0) {
          const delay = p === actor ? 0 : 0.075
          const settle = ramp(0.28 + delay, 0.48 + delay) * (1 - ramp(0.48 + delay, 0.79 + delay))
          p.pose.joints.head![0] += 0.09 * settle
          p.pose.joints.head![1] -= 0.05 * settle
        }
      }
    } else if (cue?.kind === 'carry') {
      const owner = t < 0.5 ? actor : partner
      const y = 1.07 + 0.09 * reach
      const z = 0.34 + 0.16 * reach
      prop = {
        owner: owner === actor ? 'actor' : 'partner',
        position: world(owner, new Vector3(owner === actor ? -0.14 : 0.14, y, z)),
        yaw: yaw(owner) + (owner === actor ? 0 : Math.PI),
      }
      // Slide a single supporting hand under the centre, leaving room for the other hand at transfer.
      const support = z - 0.14
      reachPalm(actor.pose, 'R', { x: -0.14, y: y - 0.09, z: support + 0.075 * (1 - ramp(0.13, 0.36)) }, 'carry', 1 - ramp(0.53, 0.68))
      reachPalm(partner.pose, 'L', { x: 0.14, y: y - 0.09, z: support + 0.075 * ramp(0.59, 0.79) }, 'carry', ramp(0.14, 0.42))
    }
    for (const [p, other] of [[actor, partner], [partner, actor]] as const) {
      const gaze = gazeWeight(p === actor ? a : b, time)
      if (!gaze) continue
      const target = eye(other)
      if (prop) target.lerp(prop.position, ramp(-0.04, 0.23) * (1 - ramp(0.62, 0.93)))
      const weight = cue?.kind === 'embrace' ? 1 - MathUtils.smoothstep(reach, 0.3, 0.9) : 1
      directGaze(p.pose, local(p, target), gaze * weight)
    }
  }
  return { actor, partner, prop }
}
