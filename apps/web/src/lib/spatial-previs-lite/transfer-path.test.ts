import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dancerRest } from './transfer-figure'
import { chains } from './transfer-template'
import { chooseMotion } from './transfer-path'

const rest = dancerRest()
function stroke(height: number) {
  const p = rest.map(v => v.clone())
  for (const k of [13, 15, 17]) p[k]!.x += height
  return p
}

test('tracks a sharp hand accent but suppresses an isolated unsupported jerk', () => {
  const clean = Array.from({length: 23}, (_, i) => stroke(i >= 7 && i <= 11 ? .15 : 0))
  const noisy = clean.map((_, i) => stroke(i === 16 ? .12 : i >= 7 && i <= 11 ? .105 : 0))
  const chosen = chooseMotion(noisy, clean, rest)
  assert.ok(chosen[16]![15]!.x < noisy[16]![15]!.x - .015)
  assert.ok(chosen[7]![15]!.x > noisy[7]![15]!.x)
  for (const row of chosen) for (const [a,b] of chains) {
    assert.ok(Math.abs(row[a]!.distanceTo(row[b]!) - rest[a]!.distanceTo(rest[b]!)) < 1e-9)
  }
})

test('does not average the ends of a one-frame or stationary take with invented poses', () => {
  for (const n of [1,2,14]) {
    const rows = Array.from({length:n}, () => stroke(0))
    const chosen = chooseMotion(rows,rows,rest)
    for(const row of chosen) for (const [j,v] of row.entries()) assert.ok(v.distanceTo(rest[j]!) < 1e-10)
  }
})

test('a noisy swing cannot drag the other leg or detach the head anchors', () => {
  const source = Array.from({length:25}, () => stroke(0))
  const poses = source.map((p,i) => {
    const q = p.map(v => v.clone())
    q[25]!.x += .06 * (i%2 ? -1 : 1)
    q[37]!.x += .025 * Math.sin(i)
    return q
  })
  const chosen = chooseMotion(poses,source,rest)
  for (const [i,row] of chosen.entries()) {
    for (const k of [24,26,28,32]) assert.ok(row[k]!.distanceTo(rest[k]!) < 1e-10)
    for (const k of [7,8]) assert.ok(row[k]!.clone().sub(row[37]!).distanceTo(
      poses[i]![k]!.clone().sub(poses[i]![37]!)) < 1e-10)
  }
  assert.ok(chosen[10]![25]!.distanceTo(rest[25]!) < .05)
})
