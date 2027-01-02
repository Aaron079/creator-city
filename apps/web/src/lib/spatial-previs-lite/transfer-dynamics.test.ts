import assert from 'node:assert/strict'
import test from 'node:test'
import { BufferAttribute, BufferGeometry, Quaternion, Vector3 } from 'three'
import { transferFrames } from './transfer-capture'
import { solveDynamics, sweepArms } from './transfer-dynamics'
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

test('a brief ankle error above a stationary shoe cannot shift a squat or delay its recovery', () => {
  const source = solveDynamics(squat(.48), rest, sole)
  for (const side of [0, 1]) for (const count of [1, 2, 3]) {
    const clip = squat(.48)
    for (const row of clip.frames.slice(30, 30 + count)) {
      const ankle = row[27 + side]!
      ankle.y -= .044
      ankle.x += .013
      ankle.z += .066
    }
    const result = solveDynamics(clip, rest, sole)
    for (const [i, row] of result.entries()) {
      for (const j of [33, 25 + side, 27 + side, 29 + side, 31 + side]) {
        const error = row[j]!.distanceTo(source[i]![j]!)
        assert.ok(error < .001, `side ${side}, duration ${count}, joint ${j}, frame ${i}: ${error}`)
      }
    }
  }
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

test('a forearm folding across the chest clears the shoulder without losing the beat', () => {
  const clip = squat(0)
  for (const [i, frame] of clip.frames.entries()) {
    const { x, y } = frame[11]!
    const wristY = y + .1 - .08 * Math.sin(Math.PI * i / 60) ** 2
    frame[13] = { x: x + .07, y: y + .045, z: .1 }
    frame[15] = { x, y: wristY, z: -.05 }
    for (const j of [17, 19, 21]) frame[j] = { x, y: wristY - .04, z: -.125 }
  }
  const rows = solveDynamics(clip, rest, sole)
  const gaps = rows.map(p => p[15]!.distanceTo(p[11]!))
  const closest = Math.min(...gaps)
  assert.ok(closest > .30 && closest < .40, String(closest))
  assert.ok(Math.abs(gaps.indexOf(closest) - 60) <= 1)
})

test('a false depth reversal cannot swap the calves during a sustained crossed stance', () => {
  const clip = squat(.12)
  clip.stillFeet.fill(false)
  for (const [i, p] of clip.frames.entries()) {
    const turn = Math.cos(Math.PI * i / 60)
    for (let k = 0; k < 25; k++) p[k]!.y += .044
    for (const s of [0, 1]) {
      const side = s ? -1 : 1
      p[23 + s]!.x = .5 + .022 * side
      p[23 + s]!.z = -.16 * side * turn
      p[25 + s]!.x = .5 + .013 * side
      p[25 + s]!.y += .022
      p[25 + s]!.z = -.16 * side * turn
      for (const j of [27, 29, 31]) {
        p[j + s]!.x = .5 - .036 * side
        p[j + s]!.z -= .6 * side * turn
      }
    }
  }
  for (const p of solveDynamics(clip, rest, sole)) {
    const left = p[25]!.clone().lerp(p[27]!, .5)
    const right = p[26]!.clone().lerp(p[28]!, .5)
    assert.ok(left.z > right.z)
    assert.ok(left.distanceTo(right) > .20)
    for (const [a, b] of chains)
      assert.ok(Math.abs(p[a]!.distanceTo(p[b]!) - rest[a]!.distanceTo(rest[b]!)) < 1e-6)
  }
})

test('brief simultaneous shoulder and hip swaps leave a front-facing dancer upright', () => {
  const clean = squat(.18)
  const noisy = structuredClone(clean)
  for (const frame of noisy.frames.slice(28, 33)) {
    for (const j of [7, 11, 13, 23]) {
      const x = frame[j]!.x
      frame[j]!.x = frame[j + 1]!.x
      frame[j + 1]!.x = x
    }
  }
  const target = solveDynamics(clean, rest, sole)
  for (const [i, row] of solveDynamics(noisy, rest, sole).entries())
    for (const j of [7, 11, 13, 23, 27, 28])
      assert.ok(row[j]!.distanceTo(target[i]![j]!) < .001)
})

test('an occluded ankle jumping to the knee cannot lift a planted shoe in profile', () => {
  const clip = squat(0)
  for (const p of clip.frames) {
    for (const j of [27, 29, 31]) p[j]!.x = p[j + 1]!.x = .5
  }
  const expected = solveDynamics(clip, rest, sole)
  for (const p of clip.frames.slice(24, 31))
    for (const j of [27, 29, 31]) p[j]!.y -= .15
  for (const [i, p] of solveDynamics(clip, rest, sole).entries())
    assert.ok(p[27]!.distanceTo(expected[i]![27]!) < .001)
})

test('a wrist lost inside the rib cage follows the outside of a turning body without stretching the arm', () => {
  for (const s of [0, 1]) {
    const rows = Array.from({length: 61}, (_, i) => {
      const row = rest.map(p => p.clone())
      const shoulder = row[11+s]!, elbow = row[13+s]!, wrist = row[15+s]!
      const upper = shoulder.distanceTo(elbow), lower = elbow.distanceTo(wrist)
      elbow.copy(shoulder).add(new Vector3(s ? -.18 : .18, -.53, .05).setLength(upper))
      wrist.copy(row[35]!).add(new Vector3(0, -.5, .09 * (i-30))).sub(elbow).setLength(lower).add(elbow)
      row[17+s]!.copy(wrist).add(new Vector3(0, -.24, 0))
      const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), i*.024)
      return row.map(v => v.applyQuaternion(turn))
    })
    const before = rows.map(row => row.map(p => p.clone()))
    sweepArms(rows, 60)
    for (const [i, row] of rows.entries()) {
      const up = row[35]!.clone().sub(row[34]!)
      assert.ok(row[15+s]!.clone().sub(row[35]!).projectOnPlane(up).length() > .32)
      for (const b of [13+s, 15+s, 17+s]) {
        const orig = before[i]!
        assert.ok(Math.abs(row[b]!.distanceTo(row[b-2]!) - orig[b]!.distanceTo(orig[b-2]!)) < 1e-8)
        assert.deepEqual(row[b+1-2*s], orig[b+1-2*s])
      }
    }
    assert.deepEqual(rows[0], before[0])
    assert.deepEqual(rows[60], before[60])
  }
})

test('a wrist crossing the opposite elbow clears it without opening the stance', () => {
  const rows = Array.from({length: 60}, (_, i) => {
    const row = rest.map(p => p.clone())
    row[13]!.copy(row[11]!).add(new Vector3(-.34, -.23, .48))
    row[14]!.copy(row[12]!).add(new Vector3(-.2, -.12, .52))
    row[15]!.copy(row[14]!).add(new Vector3(.05, (30-i)*.09, 0))
    row[15]!.sub(row[13]!).setLength(rest[13]!.distanceTo(rest[15]!)).add(row[13]!)
    return row
  })
  const hips = rows.map(row => row[33]!.clone())
  sweepArms(rows, 60)
  assert.ok(rows.every(row => row[15]!.distanceTo(row[14]!) > .19))
  assert.deepEqual(rows.map(row => row[33]), hips)
})

test('a hidden hand cannot copy a raised wrist after passing through the chest', () => {
  for (const s of [0, 1]) {
    const clip = (lost: boolean) => Array.from({length: 85}, (_, i) => {
      const p = rest.map(v => v.clone())
      if (lost && i === 26) p[15 + s]!.copy(p[35]!).y -= .45
      if (i >= 32 && i <= 44) {
        p[15 + s]!.set(0, 1.9, -.85)
        p[16 - s]!.set(0, 1.9, .85)
      }
      return p
    })
    const hidden = clip(true), raised = clip(false), before = clip(false)
    sweepArms(hidden, 60)
    sweepArms(raised, 60)
    assert.deepEqual(raised, before)
    for (let i = 32; i <= 44; i++) {
      const p = hidden[i]!
      assert.ok(p[15 + s]!.y < p[35]!.y)
      assert.deepEqual(p[16 - s], before[i]![16 - s])
      for (const j of [13 + s, 15 + s, 17 + s]) {
        const length = before[i]![j]!.distanceTo(before[i]![j-2]!)
        assert.ok(Math.abs(p[j]!.distanceTo(p[j-2]!) - length) < 1e-8)
      }
    }
  }
})
