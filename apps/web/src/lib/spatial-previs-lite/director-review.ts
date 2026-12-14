import { PerspectiveCamera, Vector3 } from 'three'
import { sampleActorPerformance } from './actor-performance'
import { buildActorRoute } from './actor-routing'
import { cameraVerticalFovDegrees } from './camera-framing'
import { sampleFollowCameraFrame } from './camera-moves'
import type { SpatialPrevisState } from './state'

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

// Project the actor's torso into the same 16:9 camera as the exported preview.
// A close-up can crop the feet intentionally, so do not reject cropped limbs.
export function inspectBlocking(state: SpatialPrevisState, fps: 4 | 24 = 4): ReviewIssue[] {
  const route = buildActorRoute(state.actor.keyframes)
  const camera = new PerspectiveCamera(50, 16 / 9, 0.01, 100)
  const point = new Vector3()
  const issues: ReviewIssue[] = []
  let previous = ''
  for (let sample = 0; sample <= Math.ceil(state.durationSec * fps); sample++) {
    const time = Math.min(sample / fps, state.durationSec)
    const { frame, pose } = sampleActorPerformance(route, time)
    const actor = frame.position
    const { position, target, focalLengthMm } = sampleFollowCameraFrame(state, time, actor, route)
    camera.fov = cameraVerticalFovDegrees(focalLengthMm, camera.aspect)
    camera.position.copy(position)
    camera.lookAt(target.x, target.y, target.z)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    point.set(...pose.rootOffset).applyAxisAngle(new Vector3(0, 1, 0), frame.headingDeg * Math.PI / 180)
    point.add(new Vector3(actor.x, actor.y + 1 + pose.rootLift, actor.z))
    const near = camera.position.distanceTo(point) < 0.45
    point.project(camera)
    const label = near ? '机位过近，检查是否穿入人物'
      : !(Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1 && Math.abs(point.z) <= 1) ? '人物中心出画，检查镜头朝向' : ''
    if (label && label !== previous) issues.push({ time, label })
    previous = label
  }
  return issues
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
