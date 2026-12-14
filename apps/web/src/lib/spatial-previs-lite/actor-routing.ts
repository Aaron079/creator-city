import { castTracks, type ActorTrack, type SpatialActorKeyframe, type SpatialPrevisState, type SpatialVec3 } from './state'
import { isActorPositionClear, isActorSeatPosition, resolveActorPosition } from './room-layout'
import { POSE_TRANSITION_SEC } from './actor-motion'

const GRID_STEP = 0.1
const GRID_MIN_X = -4.1
const GRID_MIN_Z = -2.6
const GRID_WIDTH = 83
const GRID_HEIGHT = 53
const NEIGHBORS = [
  [-1, -1], [0, -1], [1, -1],
  [-1, 0], [1, 0],
  [-1, 1], [0, 1], [1, 1],
] as const

type RouteSegment = { startTime: number; endTime: number; movementStartTime: number; movementEndTime: number; points: SpatialVec3[]; lengths: number[]; totalLength: number }
export type ActorRoute = { frames: SpatialActorKeyframe[]; segments: RouteSegment[] }

function distance(a: SpatialVec3, b: SpatialVec3): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
}

function clearSegment(a: SpatialVec3, b: SpatialVec3): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.01))
  for (let index = 0; index <= steps; index += 1) {
    const t = index / steps
    if (!isActorPositionClear({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t })) return false
  }
  return true
}

function gridPosition(x: number, z: number, y: number): SpatialVec3 {
  return { x: GRID_MIN_X + x * GRID_STEP, y, z: GRID_MIN_Z + z * GRID_STEP }
}

function nearestGridIndex(position: SpatialVec3): number | null {
  const centerX = Math.round((position.x - GRID_MIN_X) / GRID_STEP)
  const centerZ = Math.round((position.z - GRID_MIN_Z) / GRID_STEP)
  const options: Array<{ index: number; position: SpatialVec3; distance: number }> = []
  for (let radius = 0; radius <= 3; radius += 1) {
    for (let z = centerZ - radius; z <= centerZ + radius; z += 1) {
      for (let x = centerX - radius; x <= centerX + radius; x += 1) {
        if (x < 0 || x >= GRID_WIDTH || z < 0 || z >= GRID_HEIGHT) continue
        if (radius > 0 && Math.abs(x - centerX) !== radius && Math.abs(z - centerZ) !== radius) continue
        const candidate = gridPosition(x, z, position.y)
        if (!isActorPositionClear(candidate) || !clearSegment(position, candidate)) continue
        options.push({ index: z * GRID_WIDTH + x, position: candidate, distance: distance(position, candidate) })
      }
    }
    if (options.length) break
  }
  options.sort((left, right) => left.distance - right.distance)
  return options[0]?.index ?? null
}

function findGridPath(start: SpatialVec3, end: SpatialVec3): SpatialVec3[] | null {
  const startIndex = nearestGridIndex(start)
  const endIndex = nearestGridIndex(end)
  if (startIndex === null || endIndex === null) return null
  const previous = new Int32Array(GRID_WIDTH * GRID_HEIGHT).fill(-1)
  const visited = new Uint8Array(GRID_WIDTH * GRID_HEIGHT)
  const queue = new Int32Array(GRID_WIDTH * GRID_HEIGHT)
  let head = 0
  let tail = 0
  queue[tail++] = startIndex
  visited[startIndex] = 1

  while (head < tail && !visited[endIndex]) {
    const current = queue[head++]!
    const x = current % GRID_WIDTH
    const z = Math.floor(current / GRID_WIDTH)
    for (const [dx, dz] of NEIGHBORS) {
      const nextX = x + dx
      const nextZ = z + dz
      if (nextX < 0 || nextX >= GRID_WIDTH || nextZ < 0 || nextZ >= GRID_HEIGHT) continue
      if (dx !== 0 && dz !== 0) {
        if (!isActorPositionClear(gridPosition(x + dx, z, start.y)) || !isActorPositionClear(gridPosition(x, z + dz, start.y))) continue
      }
      const nextIndex = nextZ * GRID_WIDTH + nextX
      if (visited[nextIndex] || !isActorPositionClear(gridPosition(nextX, nextZ, start.y))) continue
      visited[nextIndex] = 1
      previous[nextIndex] = current
      queue[tail++] = nextIndex
    }
  }
  if (!visited[endIndex]) return null

  const path: SpatialVec3[] = []
  for (let index = endIndex; index !== -1; index = previous[index]!) {
    path.push(gridPosition(index % GRID_WIDTH, Math.floor(index / GRID_WIDTH), start.y))
    if (index === startIndex) break
  }
  path.reverse()
  return path
}

function routeBetween(startValue: SpatialVec3, endValue: SpatialVec3): SpatialVec3[] {
  const start = resolveActorPosition(startValue)
  const end = resolveActorPosition(endValue)
  if (clearSegment(start, end)) return [start, end]
  const path = findGridPath(start, end)
  if (!path) return [start, end]
  const detailed = [start, ...path, end]
  const simplified = [detailed[0]!]
  let anchor = 0
  while (anchor < detailed.length - 1) {
    let next = detailed.length - 1
    while (next > anchor + 1 && !clearSegment(detailed[anchor]!, detailed[next]!)) next -= 1
    simplified.push(detailed[next]!)
    anchor = next
  }
  return simplified
}

function routeBetweenFrames(start: SpatialActorKeyframe, end: SpatialActorKeyframe): SpatialVec3[] {
  const startIsSeat = start.actionClipId === 'sit-down' && isActorSeatPosition(start.position)
  const endIsSeat = end.actionClipId === 'sit-down' && isActorSeatPosition(end.position)
  if (startIsSeat && endIsSeat && distance(start.position, end.position) === 0) return [start.position, end.position]
  const access = (position: SpatialVec3): SpatialVec3 => ({ ...position, z: 0.9 })
  const points = routeBetween(startIsSeat ? access(start.position) : start.position, endIsSeat ? access(end.position) : end.position)
  if (startIsSeat) points.unshift(start.position)
  if (endIsSeat) points.push(end.position)
  return points
}

function createSegment(start: SpatialActorKeyframe, end: SpatialActorKeyframe): RouteSegment {
  const points = routeBetweenFrames(start, end)
  const lengths = points.slice(1).map((point, index) => distance(points[index]!, point))
  const totalLength = lengths.reduce((sum, length) => sum + length, 0)
  const span = end.timeSec - start.timeSec
  const isHold = (frame: SpatialActorKeyframe) => frame.actionClipId === 'sit-down' || frame.actionClipId === 'kneel'
  const needsTravel = totalLength > 0.001
  const gesture = start.actionClipId === 'takeoff' || start.actionClipId === 'combat' || start.actionClipId === 'dance'
  const parts = Number(isHold(start) || gesture) + Number(isHold(end)) + Number(needsTravel)
  const settle = Math.min(POSE_TRANSITION_SEC, span / Math.max(1, parts))
  const movementEndTime = end.timeSec - (isHold(end) ? settle : 0)
  // Hold the pose when time allows, but budget a separate standing and walking interval.
  const travel = needsTravel ? Math.max(0.9, totalLength / 1.15) : 0
  let movementStartTime = start.timeSec
  if (isHold(start)) {
    const hold = needsTravel ? Math.min(0.65, Math.max(0, movementEndTime - start.timeSec - settle - travel / 1.5)) : 0
    movementStartTime = Math.max(start.timeSec + settle + hold, movementEndTime - travel)
  }
  if (gesture && needsTravel) movementStartTime += settle
  return { startTime: start.timeSec, endTime: end.timeSec, movementStartTime, movementEndTime, points, lengths, totalLength }
}

export function buildActorRoute(keyframes: SpatialActorKeyframe[]): ActorRoute {
  const frames = [...keyframes].sort((left, right) => left.timeSec - right.timeSec)
  return {
    frames,
    segments: frames.slice(1).map((frame, index) => createSegment(frames[index]!, frame)),
  }
}

function sampleSegment(segment: RouteSegment, progress: number): SpatialVec3 {
  if (progress <= 0) return segment.points[0]!
  if (progress >= 1) return segment.points.at(-1)!
  let remaining = segment.totalLength * progress
  for (let index = 0; index < segment.lengths.length; index += 1) {
    const length = segment.lengths[index]!
    if (remaining <= length || index === segment.lengths.length - 1) {
      const t = length === 0 ? 0 : Math.min(1, remaining / length)
      const start = segment.points[index]!
      const end = segment.points[index + 1]!
      return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t, z: start.z + (end.z - start.z) * t }
    }
    remaining -= length
  }
  return segment.points.at(-1)!
}

function segmentProgressAtTime(segment: RouteSegment, timeSec: number): number {
  const span = segment.movementEndTime - segment.movementStartTime
  const rawT = span <= 0 ? 0 : (timeSec - segment.movementStartTime) / span
  const clampedT = Math.max(0, Math.min(1, rawT))
  return clampedT * clampedT * (3 - 2 * clampedT)
}

export function sampleActorRoute(route: ActorRoute, timeSec: number): SpatialVec3 {
  if (!route.frames.length) throw new Error('An actor route needs at least one keyframe.')
  const first = route.frames[0]!
  if (timeSec <= first.timeSec) return first.actionClipId === 'sit-down' && isActorSeatPosition(first.position) ? first.position : resolveActorPosition(first.position)
  const last = route.frames.at(-1)!
  if (timeSec >= last.timeSec) return last.actionClipId === 'sit-down' && isActorSeatPosition(last.position) ? last.position : resolveActorPosition(last.position)
  const segment = route.segments.find((item) => timeSec >= item.startTime && timeSec <= item.endTime)
  if (!segment) return resolveActorPosition(route.frames[0]!.position)
  return sampleSegment(segment, segmentProgressAtTime(segment, timeSec))
}

export function sampleActorRouteDistance(route: ActorRoute, timeSec: number): number {
  if (!route.frames.length || timeSec <= route.frames[0]!.timeSec) return 0
  const last = route.frames.at(-1)!
  if (timeSec >= last.timeSec) return route.segments.reduce((total, segment) => total + segment.totalLength, 0)
  const segmentIndex = route.segments.findIndex((segment) => timeSec >= segment.startTime && timeSec <= segment.endTime)
  if (segmentIndex < 0) return 0
  const segment = route.segments[segmentIndex]!
  return route.segments.slice(0, segmentIndex).reduce((total, item) => total + item.totalLength, 0) + segment.totalLength * segmentProgressAtTime(segment, timeSec)
}

// Keep the performers' floor space separate between marks as well as at their endpoints.
export function firstCastConflict(state: SpatialPrevisState): { time: number; tracks: [ActorTrack, ActorTrack] } | undefined {
  const tracks = castTracks(state)
  if (tracks.length < 2) return
  const routes = tracks.map(track => buildActorRoute(state[track]!.keyframes))
  const times = new Set([state.durationSec])
  for (let i = 0; i < state.durationSec * 24; i++) times.add(i / 24)
  // Very close marks can sweep through another actor between video frames.
  // The eased curve peaks at 1.5× average speed. Limit each step to 0.25 m.
  for (const route of routes) {
    for (const segment of route.segments) {
      const span = segment.movementEndTime - segment.movementStartTime
      const steps = Math.min(128, Math.ceil(segment.totalLength * 1.5 / 0.25))
      if (!steps || steps <= span * 24) continue
      for (let i = 0; i <= steps; i++) times.add(segment.movementStartTime + span * i / steps)
    }
  }
  for (const time of [...times].sort((a, b) => a - b)) {
    const positions = routes.map(route => sampleActorRoute(route, time))
    for (let a = 0; a < tracks.length; a++) {
      for (let b = a + 1; b < tracks.length; b++) {
        const p = positions[a]!, q = positions[b]!
        if (Math.hypot(p.x - q.x, p.z - q.z) < 0.5) return { time, tracks: [tracks[a]!, tracks[b]!] }
      }
    }
  }
}

export function firstOverlap(state: SpatialPrevisState): number | undefined {
  return firstCastConflict(state)?.time
}
