import { sampleTrack, type SpatialCameraKeyframe, type SpatialPrevisState, type SpatialVec3 } from './state'

export const CAMERA_MOVE_OPTIONS = [
  { id: 'push-in', label: '推近', instruction: '摄影机缓慢推近主体' },
  { id: 'pull-out', label: '拉远', instruction: '摄影机平稳拉远，逐步扩大环境' },
  { id: 'pan', label: '横摇', instruction: '摄影机保持机位并平滑横摇' },
  { id: 'tilt', label: '俯仰', instruction: '摄影机保持机位并平滑俯仰' },
  { id: 'truck', label: '横移', instruction: '摄影机沿水平方向平稳横移并保持构图方向' },
  { id: 'follow', label: '跟随', instruction: '摄影机平稳跟随人物走位并保持相对构图' },
  { id: 'raise', label: '升高', instruction: '摄影机连同视线缓慢升高' },
  { id: 'lower', label: '降低', instruction: '摄影机连同视线平稳降低' },
] as const

export type CameraMoveId = (typeof CAMERA_MOVE_OPTIONS)[number]['id']

function subtract(a: SpatialVec3, b: SpatialVec3): SpatialVec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }
}

function add(a: SpatialVec3, b: SpatialVec3): SpatialVec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }
}

function scale(value: SpatialVec3, amount: number): SpatialVec3 {
  return { x: value.x * amount, y: value.y * amount, z: value.z * amount }
}

function length(value: SpatialVec3): number {
  return Math.hypot(value.x, value.y, value.z)
}

function rotateY(value: SpatialVec3, radians: number): SpatialVec3 {
  const cosine = Math.cos(radians)
  const sine = Math.sin(radians)
  return { x: value.x * cosine - value.z * sine, y: value.y, z: value.x * sine + value.z * cosine }
}

function rotateX(value: SpatialVec3, radians: number): SpatialVec3 {
  const cosine = Math.cos(radians)
  const sine = Math.sin(radians)
  return { x: value.x, y: value.y * cosine - value.z * sine, z: value.y * sine + value.z * cosine }
}

function moveEndpoint(start: SpatialCameraKeyframe, end: SpatialCameraKeyframe, moveId: CameraMoveId, multiplier = 1): SpatialCameraKeyframe {
  const direction = subtract(end.target, end.position)
  if (moveId === 'push-in' || moveId === 'pull-out') {
    const unit = scale(direction, 1 / Math.max(length(direction), 0.001))
    return { ...end, position: add(end.position, scale(unit, (moveId === 'push-in' ? 0.6 : -0.6) * multiplier)) }
  }
  if (moveId === 'pan' || moveId === 'tilt') {
    const rotatedTarget = moveId === 'pan' ? rotateY(direction, Math.PI / 12 * multiplier) : rotateX(direction, -Math.PI / 18 * multiplier)
    return { ...end, target: add(end.position, rotatedTarget) }
  }
  if (moveId === 'truck') {
    const horizontalLength = Math.hypot(direction.x, direction.z) || 1
    const right = { x: direction.z / horizontalLength, y: 0, z: -direction.x / horizontalLength }
    const offset = scale(right, 0.8 * multiplier)
    return { ...end, position: add(end.position, offset), target: add(end.target, offset) }
  }
  if (moveId === 'raise' || moveId === 'lower') {
    const offset = { x: 0, y: (moveId === 'raise' ? 0.7 : -0.7) * multiplier, z: 0 }
    return { ...end, position: add(end.position, offset), target: add(end.target, offset) }
  }
  return end
}

export function applyCameraMove(state: SpatialPrevisState, keyframeId: string, moveId: CameraMoveId): SpatialPrevisState {
  const frames = [...state.camera.keyframes].sort((left, right) => left.timeSec - right.timeSec)
  const index = frames.findIndex((frame) => frame.id === keyframeId)
  if (index < 0) throw new Error(`Camera keyframe not found: ${keyframeId}`)
  const current = frames[index]!
  const next = frames[index + 1]
  const togglingFollowOff = moveId === 'follow' && current.moveId === 'follow'
  const updatedCurrent = { ...current, moveId: togglingFollowOff ? undefined : moveId }
  const previousMove = current.moveId && current.moveId !== 'follow' ? current.moveId : null
  const baseNext = next && previousMove ? moveEndpoint(current, next, previousMove, -1) : next
  const updatedNext = baseNext && moveId !== 'follow' ? moveEndpoint(current, baseNext, moveId) : baseNext
  const updatedFrames = frames.map((frame, frameIndex) => frameIndex === index
    ? updatedCurrent
    : next && frameIndex === index + 1 ? updatedNext! : frame)
  return {
    ...state,
    camera: {
      ...state.camera,
      followActor: moveId === 'follow' ? togglingFollowOff ? updatedFrames.some((frame) => frame.moveId === 'follow') : true : state.camera.followActor,
      keyframes: updatedFrames,
    },
  }
}

export function sampleFollowCameraFrame(state: SpatialPrevisState, timeSec: number, actorPosition: SpatialVec3): SpatialCameraKeyframe {
  const camera = sampleTrack(state.camera.keyframes, timeSec)
  const activeCameraFrame = [...state.camera.keyframes].sort((left, right) => left.timeSec - right.timeSec).filter((frame) => frame.timeSec <= timeSec).at(-1)
  if (!state.camera.followActor || activeCameraFrame?.moveId !== 'follow') return camera
  const actor = sampleTrack(state.actor.keyframes, timeSec)
  const offset = subtract(actorPosition, actor.position)
  return { ...camera, position: add(camera.position, offset), target: add(camera.target, offset) }
}
