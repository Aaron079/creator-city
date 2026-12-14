import { buildUploadFormData, uploadAssetWithTimeout, validateLocalMediaFile } from '../canvas/localImageImport'
import { isVideoReferenceAssetId } from '../generation/video-reference'
import { isPlaceholderProjectId } from '../routing/placeholders'
import { normalizeSpatialPrevis, spatialPrevisForProject, type SpatialPrevisState } from './state'

export type SpatialShot = {
  version: 1
  projectId: string
  workflowId: string
  startSec: number
  referenceVideoAssetId: string
  snapshot: SpatialPrevisState
  note: string
}

export function shotStarts(duration: number, playhead: number, savedStart?: number, interactionStart?: number) {
  const starts = new Set(Array.from({ length: Math.ceil(duration / 5) }, (_, i) => i * 5))
  for (const time of [playhead, savedStart, interactionStart]) {
    if (time !== undefined && time >= 0 && time < duration) starts.add(time)
  }
  return [...starts].sort((a, b) => a - b)
}

type ShotInput = {
  state: SpatialPrevisState
  workflowId: string
  startSec: number
  note: string
  file: Blob
  signal?: AbortSignal
}

export async function saveShot(input: ShotInput, upload = uploadAssetWithTimeout): Promise<SpatialShot> {
  const { state, startSec, workflowId, note, signal } = input
  const { projectId } = state
  if (!projectId || isPlaceholderProjectId(projectId) || !workflowId || !(startSec >= 0 && startSec < state.durationSec)) {
    throw new Error('请重新打开项目并选择有效的片段。')
  }
  const file = new File([input.file], `白模-${startSec}s.mp4`, { type: input.file.type })
  if (!file.size || file.type !== 'video/mp4' || !validateLocalMediaFile(file).ok) {
    throw new Error('需要 20 MB 以内的 MP4 白模片段。')
  }
  signal?.throwIfAborted()
  const snapshot = structuredClone(state)
  const asset = await upload(buildUploadFormData(file, projectId, workflowId, undefined, 'video'))
  signal?.throwIfAborted()
  if (!isVideoReferenceAssetId(asset.id)) throw new Error('白模未保存为有效的项目素材。')
  return { version: 1, projectId, workflowId, startSec, snapshot, referenceVideoAssetId: asset.id, note }
}

function readSnapshot(value: unknown, projectId?: string) {
  const s = value as Partial<SpatialPrevisState> | null
  if (!projectId || s?.projectId !== projectId || s.version !== 2 || !s.durationSec
    || !Array.isArray(s.actor?.keyframes) || !s.actor.keyframes.length
    || !Array.isArray(s.camera?.keyframes) || !s.camera.keyframes.length) return null
  return normalizeSpatialPrevis(s, projectId)
}

export function readShot(value: unknown, projectId?: string, workflowId?: string): SpatialShot | null {
  const shot = value as Partial<SpatialShot> | null
  if (!projectId || !workflowId || shot?.version !== 1 || shot.projectId !== projectId || shot.workflowId !== workflowId
    || !isVideoReferenceAssetId(shot.referenceVideoAssetId) || typeof shot.startSec !== 'number') return null
  const snapshot = readSnapshot(shot.snapshot, projectId)
  if (!snapshot || !(shot.startSec >= 0 && shot.startSec < snapshot.durationSec)) return null
  return {
    version: 1, projectId, workflowId, snapshot, startSec: shot.startSec,
    referenceVideoAssetId: shot.referenceVideoAssetId, note: typeof shot.note === 'string' ? shot.note : '',
  }
}

export type VideoShotInput = { referenceVideoAssetId?: string; previs?: SpatialPrevisState; error?: string }

// Both entry points must make the same decision. Older text drafts already include their own directions.
export function resolveVideoShot(args: {
  projectId?: string; workflowId?: string; spatialHandoff?: unknown
  current: SpatialPrevisState | null; pinned?: unknown; isRetry?: boolean
}): VideoShotInput {
  const { projectId, workflowId, spatialHandoff, current, pinned, isRetry } = args
  if (spatialHandoff != null) {
    const shot = readShot(spatialHandoff, projectId, workflowId)
    if (shot) return { referenceVideoAssetId: shot.referenceVideoAssetId }
    const legacy = spatialHandoff as Partial<SpatialShot>
    if (legacy.projectId === projectId && Object.keys(legacy).every(key => ['projectId', 'sourceAssetId'].includes(key))) return {}
    return { error: '白模参考缺失或不属于当前画布，请从导演台重新创建草稿。' }
  }
  if (pinned != null) {
    const previs = readSnapshot(pinned, projectId)
    return previs ? { previs } : { error: '镜头版本无效，请检查来源项目。' }
  }
  // Never borrow today's project blocking for a historical take with no saved snapshot.
  const previs = !isRetry && spatialPrevisForProject(current, projectId)
  return previs ? { previs } : {}
}

export function comparisonUrl(original: Pick<SpatialShot, 'startSec' | 'referenceVideoAssetId'> | undefined, start: number) {
  return original?.startSec === start && isVideoReferenceAssetId(original.referenceVideoAssetId)
    ? `/api/assets/${original.referenceVideoAssetId}/file` : null
}
