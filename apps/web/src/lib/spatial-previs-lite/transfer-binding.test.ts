import assert from 'node:assert/strict'
import test from 'node:test'
import { prepareTransfer } from './transfer-pose'
import { moveRig } from './transfer-render'
import { bindTemplate, chains, registeredPose } from './transfer-template'

const digest = 'cdc5ad294a7627b2275828af9ae1c180b1aa8226e28f983d9f1f54db458b9040'
const width = 224, height = 280
const points = registeredPose(digest)!

// Draw connected strokes on transparent pixels, without loading any artwork.
function figure() {
  const data = new Uint8ClampedArray(width * height * 4)
  for (const path of [[17, 15, 13, 11, 12, 14, 16, 18], [31, 27, 25, 23, 24, 26, 28, 32], [7, 8, 11, 24], [12, 23]]) {
    for (let i = 1; i < path.length; i++) {
      const a = points[path[i - 1]!]!, b = points[path[i]!]!
      for (let k = 0; k <= 100; k++) {
        const x = Math.round(width * (a.x + (b.x - a.x) * k / 100))
        const y = Math.round(height * (a.y + (b.y - a.y) * k / 100))
        for (let j = -3; j <= 3; j++) for (let dx = -3; dx <= 3; dx++) data[4 * ((y + j) * width + x + dx) + 3] = 255
      }
    }
  }
  return { width, height, data } as ImageData
}

test('only the registered image returns its own independent set of landmarks', () => {
  assert.equal(points.length, 33)
  assert.equal(registeredPose(digest.slice(0, -1) + '1'), undefined)
  const copy = registeredPose(digest)!
  copy[11]!.x = 0
  assert.notEqual(points[11]!.x, copy[11]!.x)
})

test('binding rejects incomplete landmarks, empty silhouettes and detached wrists', () => {
  const image = figure()
  assert.throws(() => bindTemplate(image, points.slice(1)), /完整人物/)
  assert.throws(() => bindTemplate(image, points.map(p => ({ ...p, x: NaN }))), /完整人物/)
  const wrist = points[15]!
  const y = Math.round(wrist.y * height) + 6
  image.data.fill(0, y * width * 4, (y + 1) * width * 4)
  assert.throws(() => bindTemplate(image, points), /完整人物/)
  image.data.fill(0)
  assert.throws(() => bindTemplate(image, points), /完整人物/)
})

test('front and back have real thickness and share image coordinates and four normalized bone weights', () => {
  const { xyz, uv, ids, weights, indices } = bindTemplate(figure(), points)
  const n = xyz.length / 6
  assert.ok(n > 0 && xyz.every(Number.isFinite))
  assert.deepEqual([uv.length, ids.length, weights.length], [4 * n, 8 * n, 8 * n])
  assert.ok(indices.length > 0 && indices.length % 3 === 0 && indices.every(i => i >= 0 && i < 2 * n))
  assert.ok(uv.every(v => v >= 0 && v <= 1))
  assert.ok(ids.every(id => Number.isInteger(id) && id >= 0 && id < chains.length))
  assert.ok(weights.every(w => w >= 0 && w <= 1))
  for (const values of [uv, ids, weights]) assert.deepEqual(values.slice(0, values.length / 2), values.slice(values.length / 2))
  let thickness = 0
  for (let i = 0; i < n; i++) {
    assert.equal(xyz[i * 3], xyz[(i + n) * 3])
    assert.equal(xyz[i * 3 + 1], xyz[(i + n) * 3 + 1])
    thickness = Math.max(thickness, xyz[i * 3 + 2]! - xyz[(i + n) * 3 + 2]!)
    const sum = weights.subarray(i * 4, i * 4 + 4).reduce((a, b) => a + b, 0)
    assert.ok(Math.abs(sum - 1) < 1e-6)
  }
  assert.ok(thickness > 0)
})

test('rest yields identity transforms and all bone lengths stay fixed throughout the moving take', () => {
  const binding = bindTemplate(figure(), points)
  const { rest } = binding
  const transforms = moveRig(rest, rest)
  assert.equal(transforms.length, chains.length)
  for (const { turn, dual } of transforms) {
    assert.ok(Math.abs(turn.w - 1) < 1e-10 && dual.length() < 1e-10)
  }
  const frames = [0, .06, .12, .18].map(t => points.map((p, i) => ({
    x: p.x + t * .2, y: p.y + (i === 15 ? t : 0), z: i === 27 ? t : 0,
  })))
  const { take } = prepareTransfer({ width, height, frames, fps: 30 }, binding)
  assert.equal(take.length, frames.length)
  assert.ok(take[0]![15]!.distanceTo(take.at(-1)![15]!) > .01)
  for (const pose of take) for (const [a, b] of chains) {
    assert.ok(Math.abs(pose[a]!.distanceTo(pose[b]!) - rest[a]!.distanceTo(rest[b]!)) < 1e-7)
  }
})

test('reject incomplete, non-finite and collapsed motion before rendering', () => {
  const binding = bindTemplate(figure(), points)
  const prepare = (frames: typeof points[]) => prepareTransfer({ width, height, frames, fps: 30 }, binding)
  assert.throws(() => prepare([]), /不完整/)
  assert.throws(() => prepare([points, points.slice(1)]), /不完整/)
  assert.throws(() => prepare([points.map(p => ({ ...p, z: Infinity }))]), /不完整/)
  assert.throws(() => prepare([points.map(() => points[0]!)]), /全身动作/)
})
