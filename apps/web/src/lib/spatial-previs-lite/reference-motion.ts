import type { DirectorPlan } from './director-plan'
import type { SpatialActorKeyframe, SpatialCameraKeyframe, SpatialPrevisState } from './state'

export type GrayFrame = { width: number; height: number; pixels: Uint8Array }
export type Pixel = { x: number; y: number }
export type ReferenceSample = {
  timeSec: number
  backgroundX: number
  backgroundY: number
  actorX?: number
}

// Find a textured patch's translation by minimizing absolute luminance error.
// A low-contrast surface or a poor match cannot establish motion.
function match(a: GrayFrame, b: GrayFrame, point: Pixel, size: number, search: number) {
  const { width, height } = a
  const { x, y } = point
  if (x < size || x >= width - size || y < size || y >= height - size) return
  let min = 255, max = 0
  for (let j = -size; j <= size; j++) {
    for (let i = -size; i <= size; i++) {
      const value = a.pixels[(y + j) * width + x + i]!
      min = Math.min(min, value)
      max = Math.max(max, value)
    }
  }
  if (max - min < 18) return
  let best = 24 * (size * 2 + 1) ** 2
  let move: Pixel | undefined
  for (let dy = Math.max(-search, size - y); dy <= Math.min(search, height - size - y - 1); dy++) {
    for (let dx = Math.max(-search, size - x); dx <= Math.min(search, width - size - x - 1); dx++) {
      let error = Math.abs(dx) + Math.abs(dy)
      for (let j = -size; j <= size && error < best; j++) {
        const row = (y + j) * width + x
        for (let i = -size; i <= size; i++) {
          error += Math.abs(a.pixels[row + i]! - b.pixels[row + i + dy * width + dx]!)
        }
      }
      if (error < best) {
        best = error
        move = { x: dx, y: dy }
      }
    }
  }
  return move
}

export function measureFrameMotion(a: GrayFrame, b: GrayFrame, point?: Pixel) {
  const vectors: Pixel[] = []
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 5; col++) {
      const x = Math.round((col + 0.5) * a.width / 5)
      const y = Math.round((row + 0.5) * a.height / 4)
      if (point && Math.hypot(x - point.x, y - point.y) < 20) continue
      const vector = match(a, b, { x, y }, 6, 12)
      if (vector) vectors.push(vector)
    }
  }
  const median = (axis: keyof Pixel) => vectors.map((v) => v[axis]).sort((x, y) => x - y)[Math.floor(vectors.length / 2)]!
  const background = { x: median('x'), y: median('y') }
  const inliers = vectors.filter((v) => Math.hypot(v.x - background.x, v.y - background.y) <= 2)
  if (inliers.length < Math.max(4, vectors.length / 2)) throw new Error('背景纹理不足或镜头发生切换，请选取连续镜头。')
  if (!point) return { background }
  const delta = match(a, b, point, 7, 20)
  if (!delta) throw new Error('人物标记丢失，请换一个清晰、有纹理且无遮挡的标记。')
  return { background, subject: { x: point.x + delta.x, y: point.y + delta.y } }
}

// Keep endpoints, then add the largest deviation from time-linear interpolation on each track.
function keySamples(samples: ReferenceSample[], axes: ('actorX' | 'backgroundX' | 'backgroundY')[]) {
  const keys = [samples[0]!, samples[samples.length - 1]!]
  while (keys.length < 10) {
    let largest = 0.015, insert = 0
    let candidate: ReferenceSample | undefined
    for (let i = 1; i < keys.length; i++) {
      const start = keys[i - 1]!, end = keys[i]!
      for (const sample of samples) {
        if (sample.timeSec <= start.timeSec || sample.timeSec >= end.timeSec) continue
        const t = (sample.timeSec - start.timeSec) / (end.timeSec - start.timeSec)
        for (const axis of axes) {
          const delta = Math.abs(sample[axis]! - ((1 - t) * start[axis]! + t * end[axis]!))
          if (delta > largest) {
            largest = delta
            insert = i
            candidate = sample
          }
        }
      }
    }
    if (!candidate) break
    keys.splice(insert, 0, candidate)
  }
  return keys
}

export function buildReferencePlan(state: SpatialPrevisState, samples: ReferenceSample[], startSec: number): DirectorPlan {
  const duration = samples[samples.length - 1]!.timeSec
  const camera = state.camera.keyframes[0]!
  const actor = state.actor.keyframes[0]!
  const dx = camera.target.x - camera.position.x
  const dz = camera.target.z - camera.position.z
  const depth = Math.hypot(dx, dz)
  if (depth < 0.01) throw new Error('起始机位垂直向下或向上，请先调整机位方向。')
  const right = { x: -dz / depth, z: dx / depth }
  const width = 36 * depth / camera.focalLengthMm
  const round = (n: number) => Number(n.toFixed(2))
  const time = (s: ReferenceSample) => round(s.timeSec / duration * state.durationSec)
  let clipped = false
  function limit(n: number, min: number, max: number) {
    if (n < min || n > max) clipped = true
    return round(Math.min(max, Math.max(min, n)))
  }
  const shots = keySamples(samples, ['backgroundX', 'backgroundY'])
  const keyframes = shots.map((s, i): SpatialCameraKeyframe => {
    const next = shots[i + 1] ?? s
    const x = Math.abs(next.backgroundX - s.backgroundX)
    const y = Math.abs(next.backgroundY - s.backgroundY)
    return {
      id: `reference-camera-${i}`, timeSec: time(s), position: { ...camera.position }, focalLengthMm: camera.focalLengthMm,
      target: {
        x: limit(camera.target.x - right.x * width * s.backgroundX, -5, 5),
        y: limit(camera.target.y + width * s.backgroundY, 0, 3.6),
        z: limit(camera.target.z - right.z * width * s.backgroundX, -3.5, 3.5),
      },
      ...(Math.max(x, y) > 0.01 ? { moveId: x >= y ? 'pan' : 'tilt' } : {}),
    }
  })
  const plan: DirectorPlan = {
    version: 1,
    explanation: `本地估算 · 原片 ${round(startSec)}–${round(startSec + duration)} 秒 → 预演 ${state.durationSec} 秒。按背景位移估算横摇和俯仰。`,
    warnings: [],
    camera: { keyframes },
  }
  if (samples[0]!.actorX !== undefined) {
    const path = keySamples(samples, ['actorX'])
    let headingDeg = actor.headingDeg
    plan.actor = { keyframes: path.map((s, i): SpatialActorKeyframe => {
      const travel = ((path[i + 1] ?? s).actorX! - s.actorX!) * width
      const walking = Math.abs(travel) > 0.05
      if (walking) headingDeg = round(Math.atan2(right.x * travel, right.z * travel) * 180 / Math.PI)
      return {
        id: `reference-actor-${i}`, timeSec: time(s),
        actionClipId: walking ? 'walk-cycle' : 'idle',
        headingDeg,
        position: {
          x: limit(actor.position.x + right.x * width * s.actorX!, -4.45, 4.45),
          y: 0,
          z: limit(actor.position.z + right.z * width * s.actorX!, -3, 2.9),
        },
      }
    }) }
    plan.explanation += '扣除背景运动后，把标记的横移映射为行走或停留。'
  }
  plan.warnings.push('单目估计无法还原真实空间深度、关节、推拉或变焦。请核对轨迹和动作。')
  if (clipped) plan.warnings.push('部分位移已限制在场景范围内。')
  return plan
}
