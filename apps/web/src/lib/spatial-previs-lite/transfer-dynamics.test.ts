import assert from 'node:assert/strict'
import test from 'node:test'
import { BufferAttribute, BufferGeometry, Quaternion, Vector3 } from 'three'
import { transferFrames } from './transfer-capture'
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

test('a flutter at the knees cannot drive a held leg or change the beat of a squat', () => {
  const clip = squat(.48)
  const clean = solveDynamics(clip, rest, sole)
  for (const [i, frame] of clip.frames.entries()) {
    const flutter = Math.sin(2 * Math.PI * 5 * i / clip.fps)
    frame[25]!.x += .009 * flutter
    frame[25]!.z += .055 * flutter
    frame[26]!.y -= .009 * flutter
  }
  const result = solveDynamics(clip, rest, sole)
  const motion = result.slice(12, -12).map((p, i) => p[25]!.clone().sub(clean[i + 12]![25]!))
  const speed = Math.max(...motion.slice(1).map((v, i) => v.distanceTo(motion[i]!)))
  assert.ok(speed < .00035, String(speed))
  const lowest = (rows: typeof result) => {
    const y = rows.map(p => p[33]!.y)
    return y.indexOf(Math.min(...y))
  }
  assert.ok(Math.abs(lowest(clean) - lowest(result)) <= 2)
})

test('a side lean with a level head distributes the bend through the waist', () => {
  const clip = squat(.04)
  for (const [i, frame] of clip.frames.entries()) {
    const lean = Math.sin(Math.PI * i / 60) ** 2
    for (const k of [2, 5]) frame[k]!.y -= .012
    for (const k of [9, 10]) frame[k]!.y += .012
    frame[0]!.z -= .06
    for (const point of frame.slice(0, 23)) point.x += .076 * lean
    frame[11]!.y += .018 * lean
    frame[12]!.y -= .018 * lean
  }
  const p = solveDynamics(clip, rest, sole)[60]!
  const lower = p[34]!.clone().sub(p[33]!)
  const upper = p[35]!.clone().sub(p[34]!)
  const bend = lower.angleTo(upper)
  assert.ok(bend > .04 && bend < .22, String(bend))
  assert.ok(upper.x > lower.x)
})

test('profile occlusion repairs short, isolated label reversals but keeps a travelling cross', () => {
  const clip = squat(0)
  for (const p of clip.frames) {
    for (const j of [11, 23, 25, 27, 29, 31]) {
      p[j]!.z += .12
      p[j + 1]!.z -= .12
    }
  }
  const clean = solveDynamics(clip, rest, sole)
  for (const dim of ['x', 'z'] as const) {
    const trial = structuredClone(clip)
    for (const p of trial.frames.slice(28, 33)) {
      for (const j of [25, 27, 29, 31]) {
        const temp = p[j]![dim]
        p[j]![dim] = p[j + 1]![dim]
        p[j + 1]![dim] = temp
      }
    }
    const result = solveDynamics(trial, rest, sole)
    for (const [i, row] of result.entries()) for (const j of [25, 26, 27, 28])
      assert.ok(row[j]!.distanceTo(clean[i]![j]!) < 1e-5, String([dim, i, j]))
  }
  for (const [i, p] of clip.frames.entries()) {
    const cross = .15 * Math.sin(Math.PI * i / 60) ** 2
    for (const j of [27, 29, 31]) {
      p[j]!.x -= cross
      p[j + 1]!.x += cross
    }
    clip.stillFeet[i] = false
  }
  const crossed = solveDynamics(clip, rest, sole)[60]!
  assert.ok(crossed[27]!.x < crossed[28]!.x)
})

test('a deep bow with a stationary shoe absorbs an occluded ankle wobble', () => {
  const clip = squat(.1)
  for (const [i, frame] of clip.frames.entries()) {
    const tilt = 2.1 * Math.sin(Math.PI * i / 60) ** 2
    for (const v of frame.slice(0, 23)) {
      const h = frame[23]!.y - v.y
      v.y = frame[23]!.y - h * Math.cos(tilt)
      v.z -= h * Math.sin(tilt)
    }
    const bias = Math.exp(-((i - 30) ** 2) / 22)
    for (const j of [28, 30, 32]) {
      frame[j]!.z += .08 * bias
      frame[j]!.x += .025 * bias + .08 * Math.max(0, (i - 50) / 10)
    }
    clip.stillFeet[i] = i > 9 && i < 51 && (i <= 27 || i >= 33)
  }
  const result = solveDynamics(clip, rest, sole)
  const held = result.slice(42, 78)
  for (const k of [27, 28]) {
    const drift = held.map(p => p[k]!.distanceTo(held[0]![k]!))
    assert.ok(Math.max(...drift) < .004, String(Math.max(...drift)))
  }
  assert.ok(result.at(-1)![28]!.distanceTo(held[0]![28]!) > .15)
})

test('a short airborne scissor step keeps its real crossover at both frame rates', () => {
  for (const fps of [24, 30]) {
    const samples = Array.from({length: fps * 2 + 1}, (_, i) => {
      const t = i / fps - 1
      const kick = Math.abs(t) < .16 ? .76 * Math.cos(Math.PI * t / .32) ** 2 : 0
      const p = rest.map(v => v.clone().applyAxisAngle(new Vector3(0, 1, 0), .8))
      for (const j of [23, 24]) {
        const d = p[j + 4]!.clone().sub(p[j]!)
        const target = d.clone()
        target.x += j === 23 ? -kick : kick
        target.y = -Math.sqrt(d.lengthSq() - target.x ** 2 - target.z ** 2)
        const q = new Quaternion().setFromUnitVectors(d.normalize(), target.normalize())
        for (let k = j + 2; k <= 32; k += 2) p[k]!.sub(p[j]!).applyQuaternion(q).add(p[j]!)
      }
      const lift = Math.max(0, .27 - 12.7 * t * t) + rest[27]!.y - p[27]!.y
      return [p.slice(0, 33).map(({x, y, z}) => ({
        x: .5 + .15 * x, y: .5 - .15 * (y + lift + .32), z: -.15 * z / .36, visibility: 1,
      }))]
    })
    const frames = transferFrames(samples, 720, 720, 'studio')
    const rows = solveDynamics({fps, width: 720, height: 720, frames, stillFeet: frames.map(() => false)}, rest, sole)
    const apex = rows[2 * fps]!
    assert.ok(apex[27]!.x < apex[28]!.x - .1, String([fps, apex[27]!.x - apex[28]!.x]))
  }
})

test('a brief loss of stillness evidence between planted steps cannot inject a heel lift', () => {
  const clip = squat(.1)
  for (const [i, frame] of clip.frames.entries())
    for (const j of [28, 30, 32]) frame[j]!.z += .06 * Math.exp(-((i - 30) ** 2) / 20)
  const clean = solveDynamics(clip, rest, sole)
  clip.stillFeet.fill(false, 29, 32)
  const dropout = solveDynamics(clip, rest, sole)
  for (const [i, p] of dropout.entries())
    for (const j of [28, 30, 32]) assert.ok(p[j]!.distanceTo(clean[i]![j]!) < 1e-6)
})

test('a take beginning on planted feet skips the artificial toe-to-heel lead-in', () => {
  const clip = squat(.06)
  for (const [i, frame] of clip.frames.entries())
    for (const j of [31, 32]) {
      frame[j]!.y += .04
      frame[j]!.z += .05 * Math.max(0, 1 - i / 12)
    }
  const rows = solveDynamics(clip, rest, sole)
  for (const k of [27, 28, 29, 30])
    assert.ok(rows[0]![k]!.distanceTo(rows[24]![k]!) < .01)
})
