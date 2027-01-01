import assert from 'node:assert/strict'
import test from 'node:test'
import { BufferAttribute, BufferGeometry } from 'three'
import { solveDynamics } from './transfer-dynamics'
import { chains } from './transfer-template'
import { yogaRest } from './transfer-yoga'

const rest = yogaRest()
const sole = new BufferGeometry()
sole.setAttribute('position', new BufferAttribute(Float32Array.from(
  [29, 31, 30, 32].flatMap(k => rest[k]!.toArray())), 3))
sole.setAttribute('joints', new BufferAttribute(Float32Array.of(15, 15, 19, 19), 1))
sole.setAttribute('surface', new BufferAttribute(Float32Array.of(4, 4, 4, 4), 1))

function squat(depth: number) {
  const frames = Array.from({length: 61}, (_, i) => {
    const dip = depth * Math.sin(Math.PI * i / 60) ** 2
    return rest.slice(0, 33).map(({x, y, z}, j) => ({
      x: .5 + x * .15,
      y: .5 - (y + .32 - (j < 25 ? dip : j < 27 ? .5 * dip : 0)) * .15,
      z: -.15 * (z + (j === 25 || j === 26 ? dip : 0)),
    }))
  })
  return { frames, width: 720, height: 720, fps: 30, stillFeet: frames.map(() => true) }
}

test('squat and recovery preserve fixed lengths, shoe contact and source timing', () => {
  const clip = squat(.52)
  const source = JSON.stringify(clip)
  const result = solveDynamics(clip, rest, sole)
  assert.equal(JSON.stringify(clip), source)
  assert.equal(result.length, 2 * clip.frames.length)
  for (const row of result) {
    for (const [a, b] of chains)
      assert.ok(Math.abs(row[a]!.distanceTo(row[b]!) - rest[a]!.distanceTo(rest[b]!)) < 1e-6)
    for (const k of [29, 30]) {
      const height = Math.min(row[k]!.y, row[k + 2]!.y)
      assert.ok(Math.abs(height) < .01, String(height))
    }
  }
  const y = result.map(p => p[33]!.y)
  assert.ok(y[60]! < Math.min(y[0]!, y.at(-1)!) - .28)
})

test('different motion changes the take and missing sole data cannot silently float', () => {
  const a = solveDynamics(squat(.1), rest, sole)
  const b = solveDynamics(squat(.5), rest, sole)
  assert.ok(a[60]![33]!.y > b[60]![33]!.y + .2)
  const missing = sole.clone()
  missing.getAttribute('surface').array.fill(0)
  assert.throws(() => solveDynamics(squat(.2), rest, missing), /足底/)
})

test('a reversed palm observation cannot fold the hand through the forearm', () => {
  const clip = squat(.23)
  for (const [i, row] of clip.frames.entries()) {
    const tilt = Math.sin(Math.PI * i / 60)
    for (const k of [17, 19, 21]) {
      row[k]!.y -= .16 * tilt
      row[k]!.x += .02 * (i % 2 ? 1 : -1)
    }
  }
  const result = solveDynamics(clip, rest, sole)
  for (const p of result) {
    const forearm = p[15]!.clone().sub(p[13]!)
    const palm = p[17]!.clone().sub(p[15]!)
    assert.ok(forearm.angleTo(palm) < 1.1)
    assert.ok(Math.abs(rest[15]!.distanceTo(rest[17]!) - palm.length()) < 1e-6)
  }
})

test('both shoes lift together during a jump and replant after the descent', () => {
  const clip = squat(.06)
  for (const [i, row] of clip.frames.entries()) {
    const height = Math.max(0, 1 - ((i - 30) / 7) ** 2)
    for (const v of row) v.y -= .08 * height
    clip.stillFeet[i] = !height
  }
  const result = solveDynamics(clip, rest, sole)
  const feet = result.map(p => Math.min(...[29, 30, 31, 32].map(k => p[k]!.y)))
  assert.ok(feet[60]! > .25)
  assert.ok(Math.max(...feet.slice(90)) < .01)
  assert.ok(Math.min(...feet) > -.01)
})
