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
  p[9] = p[10] = head(0, -.09, .1)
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
