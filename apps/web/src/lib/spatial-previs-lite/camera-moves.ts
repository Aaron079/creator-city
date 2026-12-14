import { buildActorRoute, sampleActorRoute, type ActorRoute } from './actor-routing'
import type { CameraMoveId } from './camera-move-options'
import { sampleTrack, type SpatialCameraKeyframe, type SpatialPrevisState, type SpatialVec3 } from './state'

export { CAMERA_MOVE_OPTIONS, type CameraMoveId } from './camera-move-options'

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

function moveEndpoint(start: SpatialCameraKeyframe, end: SpatialCameraKeyframe, moveId: CameraMoveId, state: SpatialPrevisState): SpatialCameraKeyframe {
  // A preset takes its pose from the outgoing shot. Keep the destination's identity and timing.
  const pose = { ...end, position: { ...start.position }, target: { ...start.target }, focalLengthMm: start.focalLengthMm }
  const { position, target, focalLengthMm } = pose
  if (moveId === 'follow') {
    const route = buildActorRoute(state.actor.keyframes)
    const offset = subtract(sampleActorRoute(route, end.timeSec), sampleActorRoute(route, start.timeSec))
    return { ...end, position: add(position, offset), target: add(target, offset), focalLengthMm }
  }
  if (moveId === 'orbit') {
    return { ...end, position: add(target, rotateY(subtract(position, target), Math.PI / 4)), target, focalLengthMm }
  }
  if (moveId === 'zoom' || moveId === 'dolly-zoom') {
    const ratio = moveId === 'zoom' ? (focalLengthMm <= 70 ? 1.4 : 0.7) : (focalLengthMm >= 24 ? 0.75 : 1.35)
    return {
      ...end, target, focalLengthMm: focalLengthMm * ratio,
      position: moveId === 'zoom' ? position : add(target, scale(subtract(position, target), ratio)),
    }
  }
  const direction = subtract(target, position)
  const radius = length(direction)
  const horizontal = Math.hypot(direction.x, direction.z)
  if (moveId === 'push-in' || moveId === 'pull-out') {
    const travel = moveId === 'push-in' ? Math.min(0.6, radius * 0.75) : -0.6
    return { ...pose, position: add(position, scale(direction, travel / Math.max(radius, 0.001))) }
  }
  if (moveId === 'pan') {
    return { ...pose, target: add(position, rotateY(direction, Math.PI / 12)) }
  }
  if (moveId === 'tilt') {
    // Rotate in the lens's vertical plane irrespective of its horizontal bearing.
    const pitch = Math.atan2(direction.y, horizontal)
    const nextPitch = pitch + (pitch < 1.37 ? 1 : -1) * Math.PI / 18
    const yaw = Math.atan2(direction.x, direction.z)
    const width = radius * Math.cos(nextPitch)
    return { ...pose, target: add(position, { x: width * Math.sin(yaw), y: radius * Math.sin(nextPitch), z: width * Math.cos(yaw) }) }
  }
  const offset = moveId === 'truck'
    ? horizontal === 0 ? { x: 0.8, y: 0, z: 0 } : scale({ x: -direction.z, y: 0, z: direction.x }, 0.8 / horizontal)
    : { x: 0, y: moveId === 'raise' ? 0.7 : -Math.min(0.7, Math.max(0, position.y - 0.15)), z: 0 }
  return { ...pose, position: add(position, offset), target: add(target, offset) }
}

function restoreDestination(start: SpatialCameraKeyframe, end: SpatialCameraKeyframe, state: SpatialPrevisState) {
  const saved = start.moveBase
  if (!start.moveId || saved?.id !== end.id) return end
  const applied = moveEndpoint(start, end, start.moveId, state)
  // Keep any explicit edits made after the preset was applied.
  return {
    ...end,
    position: length(subtract(applied.position, end.position)) < 1e-8 ? saved.position : end.position,
    target: length(subtract(applied.target, end.target)) < 1e-8 ? saved.target : end.target,
    focalLengthMm: applied.focalLengthMm === end.focalLengthMm ? saved.focalLengthMm : end.focalLengthMm,
  }
}

export function applyCameraMove(state: SpatialPrevisState, keyframeId: string, moveId: CameraMoveId): SpatialPrevisState {
  const frames = [...state.camera.keyframes].sort((left, right) => left.timeSec - right.timeSec)
  const index = frames.findIndex((frame) => frame.id === keyframeId)
  if (index < 0) throw new Error(`Camera keyframe not found: ${keyframeId}`)
  const current = frames[index]!
  const next = frames[index + 1]
  if (!next) return state
  const clearing = moveId === current.moveId
  const base = restoreDestination(current, next, state)
  const { id, position, target, focalLengthMm } = base
  const source = { ...current }
  if (clearing) {
    delete source.moveId
    delete source.moveBase
  } else {
    delete source.cutToNext
    source.moveId = moveId
    source.moveBase = { id, position, target, focalLengthMm }
  }
  frames[index] = source
  frames[index + 1] = clearing ? base : moveEndpoint(current, base, moveId, state)
  return { ...state, camera: { ...state.camera, followActor: frames.some((frame) => frame.moveId === 'follow'), keyframes: frames } }
}

export function sampleFollowCameraFrame(state: SpatialPrevisState, timeSec: number, actorPosition: SpatialVec3, route?: ActorRoute): SpatialCameraKeyframe {
  const frames = state.camera.keyframes
  const camera = sampleTrack(frames, timeSec)
  if (!state.camera.followActor || camera.cutToNext) return camera
  const index = frames.findIndex((frame) => frame.timeSec > timeSec)
  if (index < 1 || frames[index - 1]!.moveId !== 'follow') return camera
  // Interpolate the operator's framing relative to the routed actor, not an unrelated actor interval.
  const actorRoute = route ?? buildActorRoute(state.actor.keyframes)
  const reference = sampleTrack([frames[index - 1]!, frames[index]!].map((frame) => ({
    ...frame, position: sampleActorRoute(actorRoute, frame.timeSec), moveId: undefined,
  })), timeSec)
  const offset = subtract(actorPosition, reference.position)
  return { ...camera, position: add(camera.position, offset), target: add(camera.target, offset) }
}

export function sampleCameraPath(state: SpatialPrevisState, route: ActorRoute): SpatialVec3[] {
  return cameraPathSegments(state, route).flat()
}

export function cameraPathSegments(state: SpatialPrevisState, route: ActorRoute): SpatialVec3[][] {
  const frames = state.camera.keyframes
  let points = [frames[0]!.position]
  const paths = [points]
  for (let i = 1; i < frames.length; i++) {
    const start = frames[i - 1]!
    const end = frames[i]!
    if (start.cutToNext) {
      points = [end.position]
      paths.push(points)
      continue
    }
    const steps = start.moveId === 'orbit' || start.moveId === 'follow' ? 24 : 1
    for (let j = 1; j < steps; j++) {
      const t = start.timeSec + ((end.timeSec - start.timeSec) * j) / steps
      points.push(sampleFollowCameraFrame(state, t, sampleActorRoute(route, t), route).position)
    }
    points.push(end.position)
  }
  return paths
}
