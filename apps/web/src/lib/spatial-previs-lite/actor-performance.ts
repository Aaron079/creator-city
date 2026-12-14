import { plantTurn } from './actor-legs'
import { blendActorPoses, POSE_TRANSITION_SEC, sampleActorAction, sampleActorPose, type ActorActionId } from './actor-motion'
import { sampleActorRoute, sampleActorRouteDistance, type ActorRoute } from './actor-routing'
import { sampleTrack } from './state'

const clamp = (t: number) => Math.max(0, Math.min(1, t))
const held = (id: string | null): id is 'sit-down' | 'kneel' => id === 'sit-down' || id === 'kneel'
const turn = (from: number, to: number, amount: number) =>
  from + Math.atan2(Math.sin((to - from) * Math.PI / 180), Math.cos((to - from) * Math.PI / 180)) * 180 / Math.PI * clamp(amount)

// Review and playback must agree on the angle even when neither mark has an explicit heading.
export function stationaryTurn(route: ActorRoute, index: number) {
  const segment = route.segments[index]!
  const frame = route.frames[index]!, next = route.frames[index + 1]!
  if (segment.totalLength > 0.001 || (frame.manualHeading && !next.manualHeading) ||
      (frame.actionClipId && frame.actionClipId !== 'idle') || (next.actionClipId && next.actionClipId !== 'idle')) return
  const before = sampleActorRoute(route, segment.startTime - 0.26)
  const after = sampleActorRoute(route, segment.endTime + 0.26)
  const position = segment.points[0]!
  const previous = route.frames[index - 1]
  const entered = before.x !== position.x || before.z !== position.z
  const leaves = after.x !== position.x || after.z !== position.z
  const arrival = frame.manualHeading ? frame.headingDeg : previous?.manualHeading ? previous.headingDeg
    : entered ? Math.atan2(position.x - before.x, position.z - before.z) * 180 / Math.PI : frame.headingDeg
  const departure = next.manualHeading || !leaves ? next.headingDeg
    : Math.atan2(after.x - position.x, after.z - position.z) * 180 / Math.PI
  const span = segment.endTime - segment.startTime
  const delta = turn(arrival, departure, 1) - arrival
  const recommended = Math.abs(delta) / 120
  const duration = (!entered && !leaves) || frame.manualHeading ? span : Math.min(span, Math.max(1.1, recommended))
  return { arrival, delta, duration, recommended }
}

// The stage, viewfinder and video export use one clock and one pose, including at a seek.
export function sampleActorPerformance(route: ActorRoute, time: number) {
  const frame = { ...sampleTrack(route.frames, time), position: sampleActorRoute(route, time) }
  const index = route.segments.findIndex(s => time >= s.startTime && time < s.endTime)
  const segment = route.segments[index]
  const next = index < 0 ? undefined : route.frames[index + 1]
  const from = frame.actionClipId
  const moving = !!segment && segment.totalLength > 0.001
  const hold = (action: ActorActionId, t: number) => ({
    frame: action === 'sit-down' ? { ...frame, headingDeg: 0 } : frame,
    action, pose: sampleActorPose(action, t, t),
  })
  if (segment && next) {
    const { movementStartTime: start, movementEndTime: end } = segment
    const to = next.actionClipId
    const pivot = !moving && stationaryTurn(route, index)
    if (pivot) {
      const { arrival, delta, duration } = pivot
      const t = clamp(1 - (segment.endTime - time) / duration)
      frame.headingDeg = arrival + delta * t * t * (3 - 2 * t)
      if (Math.abs(delta) >= 15 && t > 0) {
        const rest = hold('idle', 0)
        plantTurn(rest.pose, delta, t)
        return rest
      }
    }
    if (!moving && held(from) && from === to) return hold(from, 1)
    if (held(from) && time < start) {
      return hold(from, clamp((start - time) / Math.min(POSE_TRANSITION_SEC, start - segment.startTime)))
    }
    if (held(to) && time >= end) {
      return hold(to, clamp((time - end) / (segment.endTime - end)))
    }
    if (moving && time < start && (from === 'takeoff' || from === 'dance' || from === 'combat')) {
      const t = (time - segment.startTime) / (start - segment.startTime)
      const phase = sampleActorAction([route.frames[index]!], time).phase
      const pose = sampleActorPose(from, t, from === 'takeoff' ? t : phase)
      return { frame, action: from, pose: blendActorPoses(pose, sampleActorPose('idle', 0, 0), clamp((t - 0.8) / 0.2)) }
    }
    if (moving) {
      if (!frame.manualHeading) {
        // Do not look through a short pause into a segment travelling in the opposite direction.
        const a = sampleActorRoute(route, route.segments[index - 1]?.totalLength === 0 ? Math.max(start, time - 0.26) : time - 0.26)
        const b = sampleActorRoute(route, route.segments[index + 1]?.totalLength === 0 ? Math.min(end, time + 0.26) : time + 0.26)
        // At the approach to the seat, atan2(0, -z) returns +180 even
        // after a left turn. Keep the same side of the seam until seated.
        const leftApproach = to === 'sit-down' && b.x === a.x && route.frames[index]!.position.x > next.position.x
        const tangent = leftApproach && b.z < a.z ? -180 : Math.atan2(b.x - a.x, b.z - a.z) * 180 / Math.PI
        const heading = start > segment.startTime ? turn(frame.headingDeg, tangent, (time - start) / 0.32) : tangent
        frame.headingDeg = (to !== null && to !== 'walk-cycle' && to !== 'idle') || index === route.segments.length - 1 || next.manualHeading
          ? turn(heading, to === 'sit-down' ? 0 : next.headingDeg, 1 - (end - time) / Math.min(to === 'sit-down' ? 1.05 : 0.65, end - start)) : heading
      }
      // Shorten the stride on slow marks. The feet and gait clock must use the same travel length.
      const distance = sampleActorRouteDistance(route, time) - sampleActorRouteDistance(route, start)
      const length = Math.min(1.3, Math.max(0.42, 1.6 * segment.totalLength / (end - start)))
      const first = segment.points[0]!, last = segment.points.at(-1)!
      const yaw = route.frames[index]!.headingDeg * Math.PI / 180
      const backwards = frame.manualHeading && (last.x - first.x) * Math.sin(yaw) + (last.z - first.z) * Math.cos(yaw) < -0.5 * segment.totalLength
      const phase = backwards ? (1.25 - (distance / length) % 1) % 1 : (distance / length + 0.25) % 1
      const stride = sampleActorPose('walk-cycle', 1, phase, length)
      const ramp = Math.min(0.32, (end - start) / 3)
      const weight = clamp(Math.min(time - start, end - time) / ramp)
      const entering = time < start + ramp
      const target = !entering && to && !held(to) && to !== 'walk-cycle' ? sampleActorAction([next], end).action : 'idle'
      const rest = sampleActorPose(target, 0, 0)
      return { frame, action: 'walk-cycle' as const, pose: blendActorPoses(rest, stride, weight) }
    }
  }
  if (!segment && from === 'walk-cycle' && route.segments.at(-1)?.totalLength && time >= route.frames.at(-1)!.timeSec) {
    return hold('idle', 0)
  }
  const action = sampleActorAction(route.frames, time, sampleActorRouteDistance(route, time))
  const target = sampleActorPose(action.action, action.progress, action.phase)
  const transition = action.transition
  const pose = transition
    ? blendActorPoses(sampleActorPose(transition.fromAction, transition.fromProgress, transition.fromPhase), target, transition.amount)
    : target
  return { frame, action: action.action, pose }
}
