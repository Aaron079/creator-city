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

test('crossing hands turn through both forearms without changing the finger axes', () => {
  const rest = dancerRest()
  const take = Array.from({length: 121}, (_, i) => {
    const p = dancerRest()
    for (const s of [0, 1]) {
      const sign = s ? -1 : 1
      p[13+s]!.set(sign * .8, .68, .34)
      p[15+s]!.set(sign * .36 * Math.tanh((60-i)/20), .82 + .04 * sign, .53)
      const axis = new Vector3(-sign, .46, .35).setLength(rest[15+s]!.distanceTo(rest[17+s]!))
      p[17+s]!.copy(p[15+s]!).add(axis)
    }
    return p
  })
  const studio = skinTrack(rest, take, true), flat = skinTrack(rest, take)
  for (const [i, p] of take.entries()) for (const s of [0, 1]) {
    const id = 7 + 4*s, turn = studio.get(p)![id]!.turn
    if (i === 60) assert.ok(turn.angleTo(flat.get(p)![id]!.turn) > 1)
    if (i) assert.ok(turn.angleTo(studio.get(take[i-1]!)![id]!.turn) < .22)
    const tip = rest[17+s]!.clone().sub(rest[15+s]!).applyQuaternion(turn).add(p[15+s]!)
    assert.ok(tip.distanceTo(p[17+s]!) < 1e-7)
  }
})
