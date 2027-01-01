import assert from 'node:assert/strict'
import test from 'node:test'
import { finishContacts } from './transfer-dynamics'
import { yogaRest } from './transfer-yoga'

const rest = yogaRest()
function sequence(quiet: boolean, move: (i: number, row: ReturnType<typeof yogaRest>) => void) {
  const rows = Array.from({length: 60}, (_, i) => {
    const row = rest.map(p => p.clone().setY(p.y + 2.46))
    for (const j of [23, 24]) row[j]!.y -= .45
    move(i, row)
    return row
  })
  const before = rows.map(p => p.map(v => v.clone()))
  finishContacts(rows, rest, {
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
