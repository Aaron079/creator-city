import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { dancerRest } from './transfer-figure'
import { skinTrack } from './transfer-render'

test('the studio palms face the thighs during a sustained brace and release smoothly', () => {
  const rest = dancerRest()
  const take = Array.from({length: 120}, (_, i) => {
    const p = rest.map(v => v.clone())
    for (const j of [0, 1]) {
      const delta = new Vector3((j ? -1 : 1) * (.05 + Math.max(0, Math.abs(i - 60) - 20) * .016), -.36, .35)
      p[17+j]!.copy(p[23+j]!).add(delta)
      p[15+j]!.copy(p[17+j]!).add(new Vector3(0, rest[15+j]!.distanceTo(rest[17+j]!), 0))
    }
    return p
  })
  const studio = skinTrack(rest, take, true)
  const flat = skinTrack(rest, take)
  for (const [i, p] of take.entries()) {
    const turn = studio.get(p)![11]!.turn
    const tip = rest[18]!.clone().sub(rest[16]!).applyQuaternion(turn).add(p[16]!)
    assert.ok(tip.distanceTo(p[18]!) < 1e-7)
    if (i === 60) assert.ok(new Vector3(.33, 0, .94).applyQuaternion(turn).z < -.7)
    if (i) assert.ok(turn.angleTo(studio.get(take[i-1]!)![11]!.turn) < .2)
    if (!i || i === take.length-1) assert.ok(turn.angleTo(flat.get(p)![11]!.turn) < 1e-6)
  }
})
