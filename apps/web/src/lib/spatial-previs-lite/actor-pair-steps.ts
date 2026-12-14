import { MathUtils, Vector3 } from 'three'
import { placeFoot } from './actor-legs'
import { blendActorPoses, sampleActorPose } from './actor-motion'
import type { sampleActorPerformance } from './actor-performance'
import { sampleActorRoute, type ActorRoute } from './actor-routing'

// Pair rehearsals approach and back away on a straight mark, keeping both actors
// face to face. Leave edited turns, obstacle detours and other actions alone.
export function plantPairSteps(actor: ReturnType<typeof sampleActorPerformance>, route: ActorRoute, time: number) {
  if (actor.action !== 'walk-cycle' || !actor.frame.manualHeading) return
  const segment = route.segments.find(s => time >= s.movementStartTime && time < s.movementEndTime)
  if (!segment || segment.points.length !== 2) return
  const { movementStartTime: start, movementEndTime: end, totalLength: length } = segment
  const forward = new Vector3(0, 0, 1).applyAxisAngle(new Vector3(0, 1, 0), MathUtils.degToRad(actor.frame.headingDeg))
  const travel = new Vector3().copy(segment.points[1]!).sub(segment.points[0]!).dot(forward)
  if (Math.abs(travel) < length - 0.0001) return

  const steps = Math.max(3, Math.ceil(length / 0.32) + 1)
  const clock = (time - start) * steps / (end - start)
  const step = Math.min(steps - 1, Math.floor(clock))
  const phase = clock - step
  const direction = Math.sign(travel)
  const support = step % 2 ? -1 : 1
  const lift = Math.sin(Math.PI * phase) ** 2
  const stride = Math.min(1.3, 2 * length / (steps - 1))
  const swing = sampleActorPose('walk-cycle', 1, direction > 0 ? clock / 2 % 1 : (1.5 - clock / 2 % 1) % 1, stride)
  const weight = MathUtils.smoothstep(Math.min(clock, steps - clock), 0, 1)
  const pose = blendActorPoses(sampleActorPose('idle', 0, 0), swing, weight)
  pose.rootLift = 0
  pose.rootOffset = [support * 0.038 * lift, -0.034 * weight + 0.018 * weight * lift, 0]

  // Each ankle has a fixed world anchor for its support interval. The swinging
  // foot leaves the previous anchor and lands at the next before weight transfers.
  const anchor = (index: number) => {
    const atStart = index <= 0, atEnd = index >= steps - 1
    const mark = atStart ? segment.points[0]! : atEnd ? segment.points[1]!
      : sampleActorRoute(route, start + (index + 0.5) * (end - start) / steps)
    const z = new Vector3().copy(mark).sub(actor.frame.position).dot(forward)
    return new Vector3(atStart || atEnd ? 0.202502 : 0.096, 0.073995, z + 0.013825)
  }
  const foot = anchor(step - 1).lerp(anchor(step + 1), MathUtils.smoothstep(phase, 0.12, 0.88))
  foot.y += 0.081 * lift
  const fixed = anchor(step)
  for (const side of ['L', 'R'] as const) {
    const moving = (side === 'L' ? 1 : -1) !== support
    const pitch = moving ? 0.31 * direction * lift * Math.cos(Math.PI * phase) : 0
    placeFoot(pose, side, moving ? foot : fixed, pitch)
    delete pose.joints['lowerleg02.' + side]
    delete pose.joints['toe1-1.' + side]
  }
  actor.pose = pose
}
