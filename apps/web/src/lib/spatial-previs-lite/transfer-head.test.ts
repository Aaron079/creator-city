import assert from 'node:assert/strict'
import test from 'node:test'
import { Quaternion, Vector3 } from 'three'
import { headBasis, headTrack } from './transfer-head'

function pose(turn = 0, pitch = 0) {
  const p = Array.from({ length: 33 }, () => new Vector3())
  p[11]!.set(.3, 1, 0)
  p[12]!.set(-.3, 1, 0)
  const head = (x: number, y: number, z: number) => new Vector3(x, y, z)
    .applyAxisAngle(new Vector3(1, 0, 0), pitch)
    .applyAxisAngle(new Vector3(0, 1, 0), turn)
    .add(new Vector3(0, 1.4, 0))
  p[7] = head(.1, 0, 0)
  p[8] = head(-.1, 0, 0)
  p[2] = head(.05, .04, .1)
  p[5] = head(-.05, .04, .1)
  p[9] = head(.03, -.09, .1)
  p[10] = head(-.03, -.09, .1)
  p[0] = head(0, -.03, .12)
  return p
}

test('head turn and nod are independent from the torso and leave the original joints untouched', () => {
  const left = pose(-1), right = pose(1)
  const copy = left.map(v => v.clone())
  assert.ok(headTrack([left])[0]!.right.z > .8)
  assert.ok(headTrack([right])[0]!.right.z < -.8)
  assert.ok(headTrack([pose(0, .7)])[0]!.up.z > .45)
  assert.ok(headTrack([pose(0, -.7)])[0]!.up.z < -.45)
  assert.deepEqual(left, copy)
})

test('back-facing turns stay continuous across the angle boundary and support a missing face', () => {
  const frames = [2.9, 3, 3.1, -3.1, -3, -2.9].map(yaw => {
    const p = pose(yaw)
    p[11]!.x *= -1
    p[12]!.x *= -1
    return p
  })
  for (let i = 0; i <= 10; i++) frames[2]![i] = new Vector3()
  const track = headTrack(frames)
  for (const { up, right } of track) {
    assert.ok(right.x < -.95)
    assert.ok(Math.abs(up.dot(right)) < 1e-8)
  }
})

test('a deep bow with hidden facial detail follows the ear and neck instead of facing upright', () => {
  const p = pose()
  p[11]!.y = p[12]!.y = .2
  for (let i = 0; i <= 10; i++) p[i]!.y = .06
  assert.ok(headTrack([p])[0]!.up.y < -.2)
})

test('basis rotates both head axes, handles coincident points and does not reflect', () => {
  const p = pose()
  p[36] = new Vector3()
  p[37] = new Vector3(0, 1, 0)
  assert.ok(headBasis(p).angleTo(new Quaternion()) < 1e-6)
  p[37].set(0, 0, 1)
  const q = headBasis(p)
  assert.ok(new Vector3(0, 1, 0).applyQuaternion(q).distanceTo(p[37]) < 1e-6)
  p[37].set(0, 0, 0)
  p[7] = p[8]!
  assert.equal(headBasis(p).length(), 1)
  assert.deepEqual(headTrack([]), [])
})

test('losing the nose mid-bow cannot lift the chin while the torso is still folding', () => {
  const frames = Array.from({ length: 36 }, (_, i) => {
    const fold = Math.max(0, (i - 12) / 23)
    const p = pose()
    p[11]!.y = p[12]!.y = 1 - .78 * fold
    const height = p[11]!.y + .4 * (1 - 1.35 * fold)
    for (let j = 0; j <= 10; j++) {
      p[j]!.y = height + (p[j]!.y - 1.4) * (1 - fold)
      p[j]!.z += .14 * Math.sin(2 * Math.PI * fold)
    }
    // The detector regresses to a neutral nose after the eyes disappear.
    p[0]!.y -= .09 * Math.max(0, 1 - Math.abs(fold - .35) / .18)
    return p
  })
  const pitch = headTrack(frames).map(({ up }) => Math.atan2(up.z, up.y))
  assert.ok(pitch[24]! > 1.35)
  for (let i = 13; i < pitch.length; i++) {
    assert.ok(pitch[i]! >= pitch[i - 1]! - .03)
    assert.ok(pitch[i]! < pitch[i - 1]! + .25)
  }
})

test('a brief missing face keeps turning through the occlusion instead of snapping to the torso', () => {
  const frames = Array.from({ length: 16 }, (_, i) => pose(.5 + i * .06))
  for (const p of frames.slice(5, 11)) for (let i = 0; i <= 10; i++) p[i] = new Vector3()
  const track = headTrack(frames)
  for (let i = 5; i <= 10; i++) {
    const { right } = track[i]!
    assert.ok(Math.abs(Math.atan2(-right.z, right.x) - (.5 + i * .06)) < .06)
  }
})

test('foreshortening with a visibly raised nose is not a forward bow', () => {
  const p = pose(0, -1.1)
  p[11]!.y = p[12]!.y = .65
  for (let j = 0; j <= 10; j++) p[j]!.y -= .57
  assert.ok(headTrack([p])[0]!.up.z < -.7)
})

test('lifting the face out of a fold follows the returning nose even while shoulders stay low', () => {
  const p = pose(0, 1.05)
  p[11]!.y = p[12]!.y = .3
  for (let j = 0; j <= 10; j++) {
    p[j]!.y -= 1.2
    p[j]!.z += .1
  }
  const { up } = headTrack([p])[0]!
  assert.ok(up.y > .2 && up.z > .7)
})

test('rolling a lowered head keeps the yaw of a visible nose', () => {
  for (const side of [-1, 1]) {
    const p = pose(.4 * side, .98)
    for (const [left, right] of [[7, 8], [2, 5]] as const) {
      p[left]!.y -= .035 * side
      p[right]!.y += .035 * side
    }
    const { right, up } = headTrack([p])[0]!
    const forward = right.clone().cross(up)
    assert.ok(forward.x * side > .04 && forward.y < -.6)
  }
})
