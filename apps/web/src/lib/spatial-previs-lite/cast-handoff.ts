import { sampleFollowCameraFrame } from './camera-moves'
import { prepareCast, sampleCast } from './cast-performance'
import { interactionIssue } from './interaction'
import { previewFrameRange, SPATIAL_PREVIEW_VIDEO } from './preview-video'
import { actorLabel, castTracks, type ActorTrack, type SpatialActorKeyframe, type SpatialPrevisState } from './state'

const colors = { actor: '青色', partner: '陶红色', third: '蓝色', fourth: '紫色' }

export function castIdentities(state: SpatialPrevisState) {
  return castTracks(state).map(track => {
    const label = actorLabel(track)
    const name = state[track]!.name.trim()
    return { track, label, color: colors[track], name: !name || name === '演员 1' ? label : name }
  })
}

export function gazeTarget(frame: SpatialActorKeyframe, track: ActorTrack) {
  return frame.lookAt ?? (frame.lookAtPartner ? track === 'actor' ? 'partner' : 'actor' : undefined)
}

export function clipDialogue(state: SpatialPrevisState, start: number, end: number) {
  const lines = (state.lines ?? []).filter(line => state[line.speaker]).sort((a, b) => a.timeSec - b.timeSec)
  return lines.flatMap(({ speaker, timeSec, text }, i) => {
    const naturalEnd = Math.min(lines[i + 1]?.timeSec ?? Infinity, timeSec + 3, state.durationSec)
    const stop = Math.min(end, naturalEnd)
    if (stop <= Math.max(timeSec, start)) return []
    return [{ speaker, timeSec: Math.max(0, timeSec - start), endSec: stop - start, continued: timeSec < start, continues: naturalEnd > end, text }]
  })
}

// Local review sidecar only. The provider receives the existing video and text fields.
export function buildCastHandoff(state: SpatialPrevisState, startSec: number) {
  const { framesPerSecond } = SPATIAL_PREVIEW_VIDEO
  const { frameCount, timeAt } = previewFrameRange(state.durationSec, startSec)
  const durationSec = frameCount / framesPerSecond
  const end = Math.min(state.durationSec, startSec + durationSec)
  const routes = prepareCast(state)
  const cue = interactionIssue(state) ? undefined : state.interaction
  const frames = Array.from({ length: frameCount }, (_, index) => {
    const time = timeAt(index)
    const timeSec = index / framesPerSecond
    const { players, prop, speaker } = sampleCast(routes, time, cue, state.lines)
    const actors = players.map(({ track, performance: { frame, action, pose } }) => ({
      track, position: frame.position, headingDeg: frame.headingDeg,
      lookAt: gazeTarget(frame, track) ?? (track !== speaker ? speaker : undefined), action, pose,
    }))
    const { position, target, focalLengthMm, focus, moveId, cutToNext } =
      sampleFollowCameraFrame(state, time, actors[0]!.position, routes[0]!.route)
    const cut = index > 0 && state.camera.keyframes.some((key, i, keys) =>
      keys[i - 1]?.cutToNext && key.timeSec > timeAt(index - 1) && key.timeSec <= time)
    return {
      action: {
        timeSec, actors, speaker: timeSec < end - startSec ? speaker : undefined,
        prop: prop && { owner: prop.owner, position: { ...prop.position }, yaw: prop.yaw },
      },
      camera: { timeSec, position, target, focalLengthMm, focus, moveId: cutToNext ? undefined : moveId, cut },
    }
  })
  return {
    version: 1, startSec, durationSec, framesPerSecond, holdSec: startSec + durationSec - end,
    cast: castIdentities(state), lines: clipDialogue(state, startSec, end),
    actions: frames.map(frame => frame.action), camera: frames.map(frame => frame.camera),
  }
}
