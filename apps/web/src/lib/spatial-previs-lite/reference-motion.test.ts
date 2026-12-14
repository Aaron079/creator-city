import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDefaultSpatialPrevis } from './state'
import { parseDirectorPlan } from './director-plan'
import { buildReferencePlan, measureFrameMotion } from './reference-motion'

function frame(dx: number, dy: number, actorX: number) {
  const width = 160, height = 96
  const pixels = new Uint8Array(width * height)
  const texture = (x: number, y: number) => Math.floor(Math.abs(Math.sin(x * 129 + y * 7) * 9973)) % 256
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      pixels[y * width + x] = Math.abs(x - actorX) < 11 && Math.abs(y - 48) < 14
        ? texture(x - actorX + 24, y)
        : texture(x - dx, y - dy)
    }
  }
  return { width, height, pixels }
}

test('distinguishes background and a selected foreground moving in opposite directions', () => {
  const motion = measureFrameMotion(frame(0, 0, 72), frame(-4, 2, 78), { x: 72, y: 48 })
  assert.deepEqual(motion.background, { x: -4, y: 2 })
  assert.deepEqual(motion.subject, { x: 78, y: 48 })
})

test('refuses ambiguous flat frames instead of generating a made-up trajectory', () => {
  const flat = frame(0, 0, 72)
  flat.pixels.fill(90)
  assert.throws(() => measureFrameMotion(flat, flat), /背景/)
  const backgroundOnly = frame(0, 0, 72)
  for (let y = 34; y < 62; y++) backgroundOnly.pixels.fill(90, y * 160 + 61, y * 160 + 83)
  assert.throws(() => measureFrameMotion(backgroundOnly, backgroundOnly, { x: 72, y: 48 }), /人物/)
})

test('retains time of a reversal and produces a parseable editable draft without changing state', () => {
  const state = createDefaultSpatialPrevis('local')
  const before = JSON.stringify(state)
  const samples = Array.from({ length: 21 }, (_, i) => ({
    timeSec: i / 5, backgroundX: -i * 0.005, backgroundY: 0, actorX: Math.min(i, 20 - i) * 0.02,
  }))
  const result = buildReferencePlan(state, samples, 1)
  const plan = parseDirectorPlan(JSON.stringify(result), state.durationSec)
  assert.deepEqual(plan.actor?.keyframes.map((frame) => frame.timeSec), [0, 6, 12])
  assert.equal(plan.actor?.keyframes[0]?.actionClipId, 'walk-cycle')
  assert.equal(plan.camera?.keyframes[0]?.moveId, 'pan')
  assert.ok(plan.camera!.keyframes[1]!.target.x > plan.camera!.keyframes[0]!.target.x)
  assert.equal(JSON.stringify(state), before)
  const cameraOnly = buildReferencePlan(state, samples.map(sample => ({ ...sample, actorX: undefined })), 1)
  assert.equal(cameraOnly.actor, undefined)
})

test('a pause preserves the walking direction and keeps the camera stationary when the background is fixed', () => {
  const state = createDefaultSpatialPrevis('local')
  const result = buildReferencePlan(state, [0, 0.12, 0.12].map((actorX, i) => ({
    actorX, timeSec: i, backgroundX: 0, backgroundY: 0,
  })), 0)
  const keys = result.actor!.keyframes
  assert.deepEqual(keys.map((key) => key.actionClipId), ['walk-cycle', 'idle', 'idle'])
  assert.equal(keys[1]!.headingDeg, keys[0]!.headingDeg)
  assert.equal(keys[2]!.headingDeg, keys[0]!.headingDeg)
  assert.ok(result.camera!.keyframes.every((key) => !key.moveId))
})
