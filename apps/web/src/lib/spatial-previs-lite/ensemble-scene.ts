import { Vector3 } from 'three'
import { applyCameraMove } from './camera-moves'
import { sampleActorRoute } from './actor-routing'
import { prepareCast, sampleCast } from './cast-performance'
import { DEFAULT_ROOM, hasActorFurnitureCollision, SOFA_SEATS } from './room-layout'
import { actorLabel, castTracks, type ActorTrack, type DialogueLine, type SpatialActorKeyframe, type SpatialCameraKeyframe, type SpatialPrevisState } from './state'

type Shot = { timeSec: number; focus: ActorTrack | 'all' }
type Subject = { track: ActorTrack; point: Vector3; heading: number }
const vertical = new Vector3(0, 1, 0)
const xyz = ({ x, y, z }: Vector3) => ({ x, y, z })

// Keep the camera on the open side of the set. Fit each cut over its entire
// interval so that a speaker getting up from the sofa stays in the frame.
function frameShot(shot: Shot, samples: Subject[][], room: typeof DEFAULT_ROOM): SpatialCameraKeyframe {
  const wide = shot.focus === 'all'
  const subjects = samples.flat().filter(subject => wide || subject.track === shot.focus)
  const points = subjects.map(s => s.point)
  const angle = wide ? 0 : subjects[Math.floor(subjects.length / 2)]!.heading
  const centre = new Vector3().lerpVectors(
    points.reduce((a, b) => a.min(b), points[0]!.clone()),
    points.reduce((a, b) => a.max(b), points[0]!.clone()), 0.5,
  )
  centre.y = wide ? 0.815 : centre.y + 0.39
  const focalLengthMm = wide ? 33 : 48
  let best: SpatialCameraKeyframe | undefined
  let score = -Infinity
  for (const degrees of [0, 22, -22, 42, -42, 60, -60, 76, -76]) {
    const yaw = degrees * Math.PI / 180
    const axis = new Vector3(Math.sin(yaw), 0, Math.cos(yaw))
    const right = new Vector3().crossVectors(vertical, axis)
    const target = centre.clone().addScaledVector(right, 0.15 * Math.sin(angle - yaw))
    let distance = wide ? 4.2 : 2.45
    for (const p of points) {
      const delta = p.clone().sub(target)
      const horizontal = Math.abs(delta.dot(right)) + 0.38
      const height = wide ? Math.max(p.y + 0.9 - target.y, target.y + 0.12) : Math.abs(p.y + 0.4 - target.y) + 0.5
      distance = Math.max(distance, delta.dot(axis) + focalLengthMm * Math.max(horizontal / 18, height / 10.125))
    }
    const eye = target.clone().addScaledVector(axis, distance)
    eye.y += wide ? 0.54 : 0.16
    // Only X− and Z− have walls. The open wings expand with the camera path.
    const wallX = -room.width / 2 + 0.62, wallZ = -room.depth / 2 + 0.62
    if (degrees && (eye.x < wallX || eye.z < wallZ)) continue
    eye.x = Math.max(wallX, eye.x)
    eye.z = Math.max(wallZ, eye.z)
    // Favour a three-quarter view, but reject a foreground silhouette covering the face.
    let clearance = 1
    let occupied = hasActorFurnitureCollision(eye)
    for (const frame of samples) {
      for (const s of frame) {
        if (Math.hypot(s.point.x - eye.x, s.point.z - eye.z) < 0.65) occupied = true
        if (!wide && s.track !== shot.focus) continue
        const ray = s.point.clone().addScaledVector(vertical, 0.58).sub(eye)
        for (const other of frame) {
          if (other === s) continue
          const relative = other.point.clone().sub(eye)
          const t = relative.dot(ray) / ray.lengthSq()
          if (t < 0 || t > 1) continue
          const gap = relative.addScaledVector(ray, -t)
          if (gap.y > -0.84) clearance = Math.min(clearance, Math.hypot(gap.x, gap.z))
        }
      }
    }
    const value = Math.min(clearance, 0.52) * 12 + Math.cos(yaw - angle) - 0.22 * Math.abs(yaw) - 0.08 * distance - (occupied ? 12 : 0)
    if (value > score) {
      score = value
      best = { id: 'line-' + shot.timeSec, ...shot, position: xyz(eye), target: xyz(target), focalLengthMm }
    }
  }
  return best!
}

export function dialogueCoverage(state: SpatialPrevisState, script: DialogueLine[]): SpatialPrevisState {
  const cast = prepareCast(state)
  const lines = script.filter(l => state[l.speaker] && l.timeSec >= 0 && l.timeSec < state.durationSec && l.text.trim())
    .sort((a, b) => a.timeSec - b.timeSec)
  // Simultaneous voices share a wide shot. Never insert a zero-length cut.
  const cues = new Map<number, Shot['focus']>()
  for (const { timeSec, speaker } of lines) {
    const other = cues.get(timeSec)
    cues.set(timeSec, other && other !== speaker ? 'all' : speaker)
  }
  const shots: Shot[] = [{ timeSec: 0, focus: 'all' }]
  for (const [timeSec, focus] of cues) {
    if (timeSec < 0.8) shots[0]!.focus = focus
    else if (shots.at(-1)!.focus !== focus) shots.push({ timeSec, focus })
  }
  const last = lines.at(-1)
  if (last && shots.at(-1)!.focus !== 'all' && last.timeSec + 3 <= state.durationSec - 0.8) {
    shots.push({ timeSec: last.timeSec + 3, focus: 'all' })
  }
  const keyframes = shots.map((shot, i) => {
    const span = (shots[i + 1]?.timeSec ?? state.durationSec) - shot.timeSec
    const steps = Math.ceil(span * 6)
    const samples = Array.from({ length: steps + 1 }, (_, step) => {
      const { players } = sampleCast(cast, shot.timeSec + span * step / steps, state.interaction, lines)
      return players.map(({ track, performance: { frame, pose } }) => {
        const heading = frame.headingDeg * Math.PI / 180
        const point = new Vector3(...pose.rootOffset).applyAxisAngle(vertical, heading).add(frame.position)
        point.y += 1 + pose.rootLift
        return { track, heading, point }
      })
    })
    const key = frameShot(shot, samples, state.room ?? DEFAULT_ROOM)
    if (i < shots.length - 1) key.cutToNext = true
    return key
  })
  return { ...state, lines, camera: { ...state.camera, followActor: false, keyframes } }
}

export function ensembleRehearsal(state: SpatialPrevisState): SpatialPrevisState {
  const seat = SOFA_SEATS[1]!
  const mark = (timeSec: number, x: number, z: number, headingDeg: number, actionClipId = 'idle', lookAt?: ActorTrack): SpatialActorKeyframe =>
    ({ id: 'scene-' + timeSec, timeSec, position: { x, y: 0, z }, headingDeg, manualHeading: true, actionClipId, lookAt })
  const seated = (t: number, gaze: ActorTrack) => mark(t, seat.x, seat.z, 0, 'sit-down', gaze)
  const existing = new Set(castTracks(state).map(track => state[track]!.id))
  const part = (track: ActorTrack, keyframes: SpatialActorKeyframe[]) => {
    let id = 'scene-' + track
    while (existing.has(id)) id += '-new'
    return { id: state[track]?.id ?? id, name: state[track]?.name ?? actorLabel(track), keyframes }
  }
  const left = (t: number, action = 'idle') => mark(t, -3.77, 1.33, 105, action, 'actor')
  const right = (t: number, action = 'idle') => mark(t, -0.76, 1.38, -105, action, 'actor')
  const take: SpatialPrevisState = {
    ...state, durationSec: 18, interaction: undefined,
    actor: part('actor', [
      mark(0, -1.52, 0.95, -90), mark(2, seat.x, 0.95, -90), mark(2.9, seat.x, 0.95, 0, 'idle', 'partner'),
      seated(5.7, 'partner'), seated(9.6, 'third'), seated(13.8, 'third'),
      mark(16.45, seat.x, 0.95, 0), mark(18, seat.x, 2.34, 0),
    ]),
    partner: part('partner', [left(0), left(6.2, 'gesture'), left(8.4), left(11.8, 'nod')]),
    third: part('third', [right(0), right(7.9, 'nod'), right(9.6, 'gesture'), right(12)]),
  }
  return dialogueCoverage(take, [
    { speaker: 'partner', timeSec: 6.2, text: '那封信，你拆了？' },
    { speaker: 'actor', timeSec: 7.9, text: '信封里是空的。' },
    { speaker: 'third', timeSec: 9.6, text: '再看背面。' },
    { speaker: 'actor', timeSec: 10.8, text: '是码头的地址。现在走。' },
  ])
}

// Offer one emphasis in a sustained speech. Start farther back so the closest
// composition is exactly the planned single and the next hard cut stays intact.
export function suggestDialoguePush(state: SpatialPrevisState) {
  const keys = state.camera.keyframes
  const room = state.room ?? DEFAULT_ROOM
  const routes = prepareCast(state)
  for (let i = keys.length - 1; i >= 0; i--) {
    const shot = keys[i]!
    const { timeSec, focus } = shot
    if (!focus || focus === 'all' || (keys[i + 1]?.timeSec ?? state.durationSec) - timeSec < 2.8) continue
    if (!state.lines?.some(l => l.speaker === focus && l.timeSec === timeSec)) continue
    const end = Number((timeSec + 2.2).toFixed(3))
    const origin = new Vector3().copy(shot.position)
    const eye = origin.clone().sub(shot.target).setLength(0.6).add(origin)
    if (eye.x < -room.width / 2 + 0.62 || eye.z < -room.depth / 2 + 0.62) continue
    const start = { ...shot, position: xyz(eye) }
    const keyframes = keys.slice()
    keyframes.splice(i, 1, start, { ...start, timeSec: end, id: shot.id + '-land' })
    const scene = applyCameraMove({ ...state, camera: { ...state.camera, keyframes } }, start.id, 'push-in')
    const safe = Array.from({ length: 54 }, (_, n) => {
      const u = n / 53
      const point = eye.clone().lerp(origin, u * u * (3 - 2 * u))
      return !hasActorFurnitureCollision(point) && routes.every(({ route }) => {
        const p = sampleActorRoute(route, timeSec + u * (end - timeSec))
        return Math.hypot(p.x - point.x, p.z - point.z) >= 0.65
      })
    }).every(Boolean)
    if (safe) return { scene, timeSec }
  }
}
