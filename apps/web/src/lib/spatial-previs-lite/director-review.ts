import { interactionIssue } from './interaction'
import { PerspectiveCamera, Vector3 } from 'three'
import { sampleActorPerformance, stationaryTurn } from './actor-performance'
import { prepareCast } from './cast-performance'
import { cameraVerticalFovDegrees } from './camera-framing'
import { sampleFollowCameraFrame } from './camera-moves'
import { actorLabel, type SpatialPrevisState } from './state'

export type ReviewIssue = { time: number; label: string }
export type ProjectVideo = {
  id: string
  projectId: string
  type: string
  name: string
  title?: string | null
  resolvedUrl?: string | null
  storageKey?: string | null
  url?: string | null
  prompt?: string | null
}

export function videoReviewSource(video: ProjectVideo): string {
  if (video.storageKey) return `/api/assets/${encodeURIComponent(video.id)}/file`
  return video.resolvedUrl || video.url || ''
}

export function projectVideoChoices(assets: unknown[], projectId: string): ProjectVideo[] {
  return assets.filter((asset): asset is ProjectVideo => {
    const row = asset as Partial<ProjectVideo> | null
    return Boolean(row?.id && row.projectId === projectId && row.type === 'VIDEO')
  })
}

export function reviewLinks(video: ProjectVideo) {
  const id = encodeURIComponent(video.id)
  return { delivery: `/projects/${encodeURIComponent(video.projectId)}/delivery?assetId=${id}`, licensing: `/assets/${id}` }
}

function torso({ frame, pose }: ReturnType<typeof sampleActorPerformance>) {
  const { x, y, z } = frame.position
  return new Vector3(...pose.rootOffset)
    .applyAxisAngle(new Vector3(0, 1, 0), frame.headingDeg * Math.PI / 180)
    .add(new Vector3(x, y + 1 + pose.rootLift, z))
}

function framingIssue(point: Vector3, camera: PerspectiveCamera, name = '') {
  const distance = camera.position.distanceTo(point)
  if (distance < 0.45) return name + '机位过近，检查是否穿入人物'
  const visible = (p: Vector3) => Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && Math.abs(p.z) <= 1
  const projected = point.clone().project(camera)
  if (visible(projected)) return ''
  // A close foreground shoulder can be deliberately framed above the bottom crop.
  if (name && distance < 1.85 && projected.y < -1 && visible(point.clone().setY(point.y + 0.4).project(camera))) return ''
  return name + '人物中心出画，检查镜头朝向'
}

// Trace a ray to the rear performer's upper chest through an approximate torso cylinder.
function occlusion(eye: Vector3, a: Vector3, b: Vector3, aName: string, bName: string, focus?: string) {
  const frontA = eye.distanceToSquared(a) < eye.distanceToSquared(b)
  const [near, far] = frontA ? [aName, bName] : [bName, aName]
  if (focus && far !== focus) return ''
  const [front, back] = frontA ? [a, b] : [b, a]
  const dx = back.x - eye.x, dz = back.z - eye.z
  const depth = dx * dx + dz * dz
  if (depth < 0.01) return ''
  const t = ((front.x - eye.x) * dx + (front.z - eye.z) * dz) / depth
  if (t <= 0 || t >= 1) return ''
  const height = eye.y + (back.y + 0.2 - eye.y) * t - front.y
  if (height < -0.12 || height > 0.62 || Math.hypot(eye.x + dx * t - front.x, eye.z + dz * t - front.z) > 0.19) return ''
  return near + ' 可能遮挡' + far
}

// Project the actor's torso into the same 16:9 camera as the exported preview.
// A close-up can crop the feet intentionally, so do not reject cropped limbs.
export function inspectBlocking(state: SpatialPrevisState, fps: 4 | 24 = 4): ReviewIssue[] {
  const routes = prepareCast(state)
  const camera = new PerspectiveCamera(50, 16 / 9, 0.01, 100)
  const issues: ReviewIssue[] = []
  const warning = interactionIssue(state)
  if (warning && state.interaction) issues.push({ time: state.interaction.startSec, label: warning })
  for (const { route: track, track: role } of routes) {
    const name = routes.length > 1 ? actorLabel(role) : '人物'
    track.segments.forEach((segment, i) => {
      const pivot = stationaryTurn(track, i)
      if (pivot && Math.abs(pivot.delta) >= 45 && pivot.duration < pivot.recommended - 0.001) {
        const seconds = (Math.ceil(pivot.recommended * 10) / 10).toFixed(1)
        issues.push({ time: segment.startTime, label: name + '转身过快，建议预留 ' + seconds + ' 秒' })
      }
    })
  }
  let previous: string[] = []
  const close = new Set<string>()
  for (let sample = 0; sample <= Math.ceil(state.durationSec * fps); sample++) {
    const time = Math.min(sample / fps, state.durationSec)
    const actors = routes.map(r => sampleActorPerformance(r.route, time))
    const { position, target, focalLengthMm, focus } = sampleFollowCameraFrame(state, time, actors[0]!.frame.position, routes[0]!.route)
    const subject = focus && focus !== 'all' ? actorLabel(focus) : undefined
    camera.fov = cameraVerticalFovDegrees(focalLengthMm, camera.aspect)
    camera.position.copy(position)
    camera.lookAt(target.x, target.y, target.z)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    const bodies = actors.map(torso)
    const labels: string[] = []
    for (const [i, a] of bodies.entries()) {
      const name = actorLabel(routes[i]!.track)
      if (!subject || subject === name || camera.position.distanceTo(a) < 0.45) {
        labels.push(framingIssue(a, camera, bodies.length > 1 ? name + ' · ' : ''))
      }
      for (let j = 0; j < i; j++) {
        const b = bodies[j]!, other = actorLabel(routes[j]!.track)
        const pair = other + '、' + name.slice(-1)
        if (a.distanceTo(b) < (close.has(pair) ? 0.5 : 0.4)) {
          close.add(pair)
          labels.push(pair + ' 间距过近，检查身体接触')
        } else {
          close.delete(pair)
          labels.push(occlusion(camera.position, b, a, other, name, subject))
        }
      }
    }
    const started = labels.filter(label => label && !previous.includes(label))
    if (started.length) issues.push({ time, label: started.join(' · ') })
    previous = labels
  }
  return issues.sort((a, b) => a.time - b.time)
}

export function inspectFrame(frame: Uint8ClampedArray, previous?: Uint8ClampedArray): string | undefined {
  let bright = 0
  let difference = 0
  for (let i = 0; i < frame.length; i += 4) {
    if (Math.max(frame[i]!, frame[i + 1]!, frame[i + 2]!) > 15) bright++
    if (previous) {
      for (let channel = i; channel < i + 3; channel++) difference += Math.abs(frame[channel]! - previous[channel]!)
    }
  }
  if (bright < frame.length / 4 * 0.01) return '疑似黑帧，检查曝光或转场'
  if (previous && difference < frame.length / 4 * 3) return '画面近乎静止，检查是否卡帧'
}
