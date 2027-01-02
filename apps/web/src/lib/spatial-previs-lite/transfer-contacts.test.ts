import assert from 'node:assert/strict'
import test from 'node:test'
import { bridgeSupport, finishContacts, pointRaisedFeet, preserveKickSupport, settleSupport } from './transfer-dynamics'
import { yogaRest } from './transfer-yoga'

const rest = yogaRest()
function sequence(quiet: boolean, move: (i: number, row: ReturnType<typeof yogaRest>) => void, repair = finishContacts) {
  const rows = Array.from({length: 60}, (_, i) => {
    const row = rest.map(p => p.clone().setY(p.y + 2.46))
    for (const j of [23, 24]) row[j]!.y -= .45
    move(i, row)
    return row
  })
  const before = rows.map(p => p.map(v => v.clone()))
  repair(rows, rest, {
    width: 640, height: 480, fps: 30, frames: [], stillFeet: Array(30).fill(quiet),
  })
  for (const [i, row] of rows.entries()) for (const j of [27, 28]) {
    const original = before[i]!
    if (row[j]!.equals(original[j]!)) continue
    for (const a of [j - 4, j - 2])
      assert.ok(Math.abs(row[a]!.distanceTo(row[a + 2]!) - rest[a]!.distanceTo(rest[a + 2]!)) < 1e-8)
    for (const a of [j, j + 2, j + 4]) assert.equal(row[a]!.y, original[a]!.y)
    for (const a of [j + 2, j + 4])
      assert.ok(Math.abs(row[j]!.distanceTo(row[a]!) - original[j]!.distanceTo(original[a]!)) < 1e-8)
  }
  return { rows, before }
}

test('a crossing toe clears the other ankle on either side without moving the support leg', () => {
  for (const s of [0, 1]) {
    const { rows, before } = sequence(false, (i, p) => {
      for (const j of [27, 29, 31]) {
        p[j + s]!.x = (i - 30) * .03
        p[j + 1 - s]!.x = 0
        p[j + 1 - s]!.z += .43
      }
    })
    for (const [i, p] of rows.entries()) {
      for (const j of [25, 27, 29, 31]) assert.deepEqual(p[j + 1 - s], before[i]![j + 1 - s])
      assert.ok(p[27 + s]!.distanceTo(before[i]![27 + s]!) <= .291)
    }
    const centre = rows[30]!
    assert.ok(centre[31 + s]!.distanceTo(centre[28 - s]!) > .3)
    assert.deepEqual(rows[0], before[0])
    assert.deepEqual(rows[59], before[59])
  }
})

test('stance correction requires visible stillness and a translating flat sole', () => {
  const run = (quiet: boolean, motion: 'slide' | 'pivot' | 'air') => sequence(quiet, (i, p) => {
    const travel = Math.min(1, i / 12) * .24
    for (const k of [27, 29, 31]) {
      if (motion === 'pivot') {
        if (k !== 31) p[k]!.x += travel
      } else p[k]!.x += travel
      if (motion === 'air') p[k]!.y += .32
    }
  })
  const {rows, before} = run(true, 'slide')
  assert.ok(rows[0]![27]!.distanceTo(rows[12]![27]!) < .01)
  assert.deepEqual(rows[45], before[45])
  for (const trial of [run(false, 'slide'), run(true, 'pivot'), run(true, 'air')])
    assert.deepEqual(trial.rows, trial.before)
})

test('a planted shoe releases smoothly near full knee extension', () => {
  const {rows, before} = sequence(true, (i, p) => {
    for (const j of [27, 29, 31]) p[j]!.x += .24 * Math.min(i / 12, 1)
    // A translating leg with constant bend. The ankle anchor would
    // pull past full reach, then suddenly let go on release.
    for (const [j, angle] of [[25, .11], [23, .43]] as const) {
      const length = rest[j]!.distanceTo(rest[j + 2]!)
      const a = p[j + 2]!
      p[j]!.set(a.x + length * Math.sin(angle), a.y + length * Math.cos(angle), a.z)
    }
  })
  const flex = rows.map(p => p[25]!.clone().sub(p[23]!).angleTo(p[27]!.clone().sub(p[25]!)))
  const delta = flex.slice(2).map((v, i) => Math.abs(v - 2 * flex[i + 1]! + flex[i]!))
  assert.ok(rows[12]![27]!.x < before[12]![27]!.x - .04)
  assert.ok(Math.max(...delta) < .04, 'knee velocity spikes on anchoring or release')
  assert.deepEqual(rows[30], before[30])
})

test('a corroborated small slide is caught before heel lift without holding back the step', () => {
  const {rows, before} = sequence(true, (i, p) => {
    for (const j of [27, 29, 31]) p[j]!.x += .14 * Math.min(i / 12, 1)
    if (i > 12) p[29]!.y += .1 * Math.min((i - 12) / 4, 1)
  })
  assert.ok(rows[12]![27]!.distanceTo(rows[0]![27]!) < .06)
  assert.deepEqual(rows[24], before[24])
})

test('short stance drift is removed before a roll without changing shoe pitch, height or the free step', () => {
  for (const side of [0, 1]) {
    const { rows, before } = sequence(true, (i, p) => {
      const drift = .07 * Math.min(1, Math.max(0, (i - 18) / 12))
      for (const k of [27, 29, 31]) p[k + side]!.z += drift
      p[29 + side]!.y += .03 * Math.min(1, Math.max(0, (i - 23) / 7))
    }, settleSupport)
    const toe = 31 + side
    assert.ok(rows[18]![toe]!.distanceTo(rows[30]![toe]!) < .014)
    for (const [i, p] of rows.entries()) {
      const original = before[i]!
      assert.ok(p[toe]!.clone().sub(p[toe - 2]!).distanceTo(original[toe]!.clone().sub(original[toe - 2]!)) < 1e-10)
      assert.deepEqual(p[32 - side], original[32 - side])
    }
  }
})

test('the last support pass leaves pivots, jumps, travelling steps and unseen feet alone', () => {
  for (const kind of ['pivot', 'air', 'step', 'hidden']) {
    const { rows, before } = sequence(kind !== 'hidden', (i, p) => {
      for (const k of [27, 29, 31]) {
        if (kind !== 'pivot' || k !== 31) p[k]!.x += (kind === 'step' ? .025 : .005) * i
        if (kind === 'air') p[k]!.y += .22
      }
    }, settleSupport)
    assert.deepEqual(rows, before)
  }
})

test('one image foot stays planted through a passing kick despite the paired stillness veto', () => {
  for (const s of [0, 1]) for (const mode of ['pass', 'travel', 'pivot', 'air', 'both', 'unseen']) {
    const frames = Array.from({ length: 30 }, (_, i) => {
      const p = Array.from({ length: 33 }, () => ({ x: .5, y: .2, z: 0 }))
      const distance = Math.max(0, i - 7) * .022
      for (const k of [27, 29, 31]) {
        p[k + s]!.y = mode === 'unseen' ? 1.1 : .8
        p[k + 1 - s]!.y = .8
        if (mode === 'travel') p[k + s]!.x += distance
        p[k + 1 - s]!.x -= distance
      }
      return p
    })
    const { rows, before } = sequence(false, (i, p) => {
      for (const k of [27, 29, 31]) {
        if (k !== 31 || mode !== 'pivot') p[k + s]!.z += .32 * Math.min(1, Math.max(0, (i - 20) / 12))
        if (mode === 'air') p[k + s]!.y += .25
        if (i > 28 && mode !== 'both') p[k + 1 - s]!.y += .2
      }
    }, (p, bind, clip) => settleSupport(p, bind, { ...clip, frames }))
    if (mode === 'pass') assert.ok(Math.abs(rows[20]![31 + s]!.z - rows[32]![31 + s]!.z) < .055)
    else assert.deepEqual(rows, before)
  }
})

test('a grounded slide following a kick travels on time and stays put afterwards', () => {
  const ramp = (x: number) => Math.max(0, Math.min(1, x))
  const pass = (i: number) => ramp((i - 14) / 32)
  const lift = (i: number) => ramp(1 - Math.abs(i - 37) / 9)
  for (const s of [0, 1]) for (const duration of [18, 32, 42]) {
    const slide = (i: number) => ramp((i - 56) / duration)
    const frames = Array.from({ length: 86 }, (_, k) => {
      const p = Array.from({ length: 33 }, () => ({ x: .5, y: .2, z: 0 }))
      for (const j of [27, 29, 31]) {
        p[j + s] = { x: .5 + .082 * slide(2 * k), y: .8, z: 0 }
        p[j + 1 - s] = { x: .5 + .22 * pass(2 * k), y: .8 - .046 * lift(2 * k), z: 0 }
      }
      return p
    })
    const rows = Array.from({ length: frames.length * 2 }, (_, i) => {
      const row = rest.map(p => p.clone().setY(p.y + 2.46))
      for (const j of [23, 24]) row[j]!.y -= .45
      for (const j of [27, 29, 31]) {
        row[j + s]!.z += .32 * ramp((i - 20) / 12)
        row[j + s]!.x += .43 * slide(i)
        row[j + 1 - s]!.y += .2 * lift(i)
        row[j + 1 - s]!.x += .98 * pass(i)
      }
      return row
    })
    settleSupport(rows, rest, { frames, width: 640, height: 480, fps: 30, stillFeet: frames.map((_, i) => i > 30 + duration / 2) })
    const toe = (i: number) => rows[i]![31 + s]!
    assert.ok(Math.abs(toe(32).z - toe(20).z) < .055)
    assert.ok(toe(56 + duration).x - toe(56).x > .33)
    assert.ok(Math.abs(toe(120).x - toe(62 + duration).x) < .06)
  }
})

test('a high kick keeps a visibly grounded support, but preserves real takeoffs and jumps', () => {
  for (const s of [0, 1]) for (const mode of ['hold', 'jump', 'rise', 'occluded']) {
    const frames = Array.from({ length: 90 }, (_, i) => {
      const p = Array.from({ length: 33 }, () => ({ x: .5, y: .2, z: 0 }))
      for (const j of [27, 29, 31]) {
        p[j + s]!.y = i >= (mode === 'rise' ? 31 : 40) && i < 48 ? .52 : .8
        p[j + 1 - s]!.y = mode === 'occluded' ? 1.1 : mode === 'jump' && i >= 40 && i < 48 ? .66 : .8
      }
      return p
    })
    const lift = [0, 1].map(side => Array.from({ length: 180 }, (_, i) =>
      side === s ? (i >= 80 && i < 96 ? 1 : i >= 60 && i < 80 ? .2 : 0) : i >= 48 && i < 100 ? .18 : 0))
    const before = lift.map(v => v.slice())
    const planted = preserveKickSupport({ frames, width: 640, height: 480, fps: 30 }, lift)
    if (mode === 'jump' || mode === 'occluded') assert.deepEqual(lift, before)
    else {
      assert.equal(lift[1 - s]![89], 0)
      assert.equal(planted[1 - s]![89], 1)
      assert.equal(lift[s]![89], 1)
      assert.equal(lift[s]![65], mode === 'rise' ? .2 : 0)
    }
  }
})

test('a pointed extension follows the shin only in flight with sustained video support', () => {
  for (const sign of [-1, 1]) for (const mode of ['raised', 'low', 'flex', 'single']) {
    const j = sign === 1 ? 27 : 28
    const frames = Array.from({ length: 30 }, (_, k) => {
      const p = Array.from({ length: 33 }, () => ({ x: .5, y: .5, z: 0 }))
      p[j - 2] = { x: .5 - sign * .12, y: .4, z: 0 }
      const flex = mode === 'flex' || (mode === 'single' && k !== 15)
      p[j + 4] = { x: .5 + sign * .045, y: flex ? .45 : .54, z: 0 }
      return p
    })
    const rows = Array.from({ length: 60 }, () => {
      const p = rest.map(v => v.clone())
      p[j]!.set(0, mode === 'low' ? .46 : 1.5, 0)
      p[j - 2]!.copy(p[j]!).addScalar(.6).setX(-sign)
      p[j + 4]!.set(0, -.4, .2).setLength(rest[j]!.distanceTo(rest[j + 4]!)).add(p[j]!)
      return p
    })
    const before = rows.map(row => row.map(v => v.clone()))
    pointRaisedFeet(rows, rest, { width: 640, height: 480, fps: 30, frames, stillFeet: frames.map(() => false) })
    if (mode !== 'raised') assert.deepEqual(rows, before)
    else {
      const p = rows[30]!
      assert.ok(p[j + 4]!.x * sign > .25)
      assert.ok(Math.abs(p[j + 4]!.distanceTo(p[j]!) - rest[j + 4]!.distanceTo(rest[j]!)) < 1e-6)
      for (const [i, v] of p.entries()) if (i !== j + 2 && i !== j + 4) assert.deepEqual(v, before[30]![i])
    }
  }
})

test('only bridge a brief low dropout between opposite supports', () => {
  const left = [0, 0, .015, .04, .08, .1], right = [...left].reverse()
  const low = [left.slice(), right.slice()]
  bridgeSupport(low, 60)
  assert.equal(low[0]![2], 0)
  assert.equal(low[1]![3], 0)
  for (const lift of [
    [[0, .02, .03, 0], [.1, .1, .1, .1]],
    [[0, .1, .2, .1], [.1, .2, .1, 0]],
    [[0, .02, .03, .04, .05, .05, .05, .05], [.05, .05, .05, .04, .03, .02, .02, 0]],
  ]) {
    const before = lift.map(track => track.slice())
    bridgeSupport(lift, 60)
    assert.deepEqual(lift, before)
  }
})
