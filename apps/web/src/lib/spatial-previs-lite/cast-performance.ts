import { MathUtils, Vector3 } from 'three'
import { directGaze } from './actor-gaze'
import { plantPairSteps } from './actor-pair-steps'
import { sampleActorPerformance } from './actor-performance'
import { buildActorRoute } from './actor-routing'
import { sampleEnsemble } from './interaction'
import { castTracks, type ActorTrack, type DialogueLine, type Interaction, type SpatialPrevisState } from './state'

export function prepareCast(state: SpatialPrevisState) {
  return castTracks(state).map(track => ({ track, route: buildActorRoute(state[track]!.keyframes) }))
}

export function activeLine(lines: DialogueLine[] | undefined, time: number) {
  return lines?.findLast(line => line.timeSec <= time && time < line.timeSec + 3)
}

const up = new Vector3(0, 1, 0)
type Performance = ReturnType<typeof sampleActorPerformance>
const yaw = (p: Performance) => MathUtils.degToRad(p.frame.headingDeg)

function eyes(p: Performance) {
  const v = new Vector3(...p.pose.rootOffset)
  v.y += 1.676 + p.pose.rootLift
  v.z += 0.129
  return v.applyAxisAngle(up, yaw(p)).add(p.frame.position)
}

export function sampleCast(routes: ReturnType<typeof prepareCast>, time: number, cue?: Interaction, lines?: DialogueLine[]) {
  const b = routes.find(r => r.track === 'partner')
  const pair = b && (cue || (routes.length === 2 && !lines?.length && !routes.some(r => r.route.frames.some(k => k.lookAt))))
    ? sampleEnsemble(routes[0]!.route, b.route, time, cue) : undefined
  const players = routes.map(({ track, route }) => {
    const paired = pair && (track === 'actor' || track === 'partner') && pair[track]
    const performance = paired || sampleActorPerformance(route, time)
    if (!paired && routes.length > 1) plantPairSteps(performance, route, time)
    return { track, performance }
  })
  const line = activeLine(lines, time)
  for (const [i, { track, performance: p }] of players.entries()) {
    if (line?.speaker === track) {
      const elapsed = time - line.timeSec
      const end = Math.min(line.timeSec + 3, lines?.find(l => l.timeSec > time)?.timeSec ?? Infinity)
      const weight = MathUtils.smoothstep(elapsed, 0, 0.13) * MathUtils.smoothstep(end - time, 0, 0.16)
      p.pose.joints.jaw = [0.085 * weight * Math.abs(Math.sin(elapsed * 12) * Math.cos(elapsed * 2)), 0, 0]
    }
    if (pair && (track === 'actor' || track === 'partner') && !p.frame.lookAt) continue
    const frames = routes[i]!.route.frames
    const target = (at: number) => {
      const k = frames.findLast(mark => mark.timeSec <= at) ?? frames[0]!
      const other: ActorTrack | undefined = k.lookAt ?? (k.lookAtPartner ? track === 'actor' ? 'partner' : 'actor' : activeLine(lines, at)?.speaker)
      const player = other !== track && players.find(v => v.track === other)
      return player ? eyes(player.performance).sub(p.frame.position).applyAxisAngle(up, -yaw(p)) : undefined
    }
    // Sample the two ends of an eyeline change, even on a backwards scrub.
    const next = Math.min(frames.find(k => k.timeSec > time)?.timeSec ?? Infinity,
      lines?.find(l => l.timeSec > time)?.timeSec ?? Infinity, line ? line.timeSec + 3 : Infinity)
    const from = target(time)
    const mix = MathUtils.smoothstep(time, next - 0.45, next)
    const to = mix > 0 ? target(next) : undefined
    if (from && to) directGaze(p.pose, from.lerp(to, mix), 1)
    else if (from) directGaze(p.pose, from, 1 - mix)
    else if (to) directGaze(p.pose, to, mix)
  }
  return { players, prop: pair?.prop, speaker: line?.speaker }
}
