import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCameraMove, CAMERA_MOVE_OPTIONS, sampleFollowCameraFrame } from './camera-moves'
import { createDefaultSpatialPrevis, type SpatialVec3 } from './state'

test('exposes the complete director camera-move vocabulary', () => {
  assert.deepEqual(CAMERA_MOVE_OPTIONS.map((move) => move.id), ['push-in', 'pull-out', 'pan', 'tilt', 'truck', 'follow', 'raise', 'lower'])
  assert.deepEqual(CAMERA_MOVE_OPTIONS.map((move) => move.label), ['推近', '拉远', '横摇', '俯仰', '横移', '跟随', '升高', '降低'])
})

test('push in changes only the next camera position and preserves the selected target', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const actorBefore = structuredClone(state.actor)
  const source = state.camera.keyframes[0]!
  const next = state.camera.keyframes[1]!
  const moved = applyCameraMove(state, source.id, 'push-in')

  assert.deepEqual(moved.actor, actorBefore)
  assert.equal(moved.camera.keyframes[0]?.moveId, 'push-in')
  assert.deepEqual(moved.camera.keyframes[1]?.target, next.target)
  assert.ok(Math.hypot(
    moved.camera.keyframes[1]!.position.x - next.target.x,
    moved.camera.keyframes[1]!.position.y - next.target.y,
    moved.camera.keyframes[1]!.position.z - next.target.z,
  ) < Math.hypot(next.position.x - next.target.x, next.position.y - next.target.y, next.position.z - next.target.z))
  assert.deepEqual(moved.camera.keyframes.map((frame) => [frame.id, frame.timeSec]), state.camera.keyframes.map((frame) => [frame.id, frame.timeSec]))
})

test('pan keeps camera position fixed and truck and crane preserve the viewing direction', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const source = state.camera.keyframes[0]!
  const next = state.camera.keyframes[1]!
  const beforeDirection = { x: next.target.x - next.position.x, y: next.target.y - next.position.y, z: next.target.z - next.position.z }
  const pan = applyCameraMove(state, source.id, 'pan')
  assert.deepEqual(pan.camera.keyframes[1]?.position, next.position)
  assert.notDeepEqual(pan.camera.keyframes[1]?.target, next.target)

  for (const move of ['truck', 'raise'] as const) {
    const moved = applyCameraMove(state, source.id, move)
    const end = moved.camera.keyframes[1]!
    const afterDirection = { x: end.target.x - end.position.x, y: end.target.y - end.position.y, z: end.target.z - end.position.z }
    assert.ok(Math.abs(afterDirection.x - beforeDirection.x) < 1e-9)
    assert.ok(Math.abs(afterDirection.y - beforeDirection.y) < 1e-9)
    assert.ok(Math.abs(afterDirection.z - beforeDirection.z) < 1e-9)
  }
})

test('pull out, tilt, and lower each change only the next camera pose', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const start = state.camera.keyframes[0]!
  const end = state.camera.keyframes[1]!
  const pull = applyCameraMove(state, start.id, 'pull-out').camera.keyframes[1]!
  const tilt = applyCameraMove(state, start.id, 'tilt').camera.keyframes[1]!
  const lower = applyCameraMove(state, start.id, 'lower').camera.keyframes[1]!
  const distance = (position: SpatialVec3, target: SpatialVec3) => Math.hypot(position.x - target.x, position.y - target.y, position.z - target.z)

  assert.ok(distance(pull.position, pull.target) > distance(end.position, end.target))
  assert.notDeepEqual(tilt.target, end.target)
  assert.equal(lower.position.y, end.position.y - 0.7)
  assert.equal(lower.target.y, end.target.y - 0.7)
})

test('reselecting or replacing a move does not compound its geometry', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const start = state.camera.keyframes[0]!
  const pushed = applyCameraMove(state, start.id, 'push-in')
  const pushedAgain = applyCameraMove(pushed, start.id, 'push-in')
  const pannedAfterPush = applyCameraMove(pushed, start.id, 'pan')
  const pannedFromBase = applyCameraMove(state, start.id, 'pan')

  assert.deepEqual(pushedAgain.camera.keyframes[1], pushed.camera.keyframes[1])
  assert.deepEqual(pannedAfterPush.camera.keyframes[1], pannedFromBase.camera.keyframes[1])
})

test('follow preview offsets camera and target with the sampled actor without mutating state', () => {
  const state = createDefaultSpatialPrevis('project-1')
  state.camera.followActor = true
  state.camera.keyframes[0]!.moveId = 'follow'
  const originalCamera = structuredClone(state.camera.keyframes)
  const camera = state.camera.keyframes[0]!
  const actorStart = state.actor.keyframes[0]!.position
  const actorPosition = { x: actorStart.x + 2, y: actorStart.y, z: actorStart.z + 1 }
  const followed = sampleFollowCameraFrame(state, 0, actorPosition)

  assert.deepEqual(followed.position, { ...camera.position, x: camera.position.x + 2, z: camera.position.z + 1 })
  assert.deepEqual(followed.target, { ...camera.target, x: camera.target.x + 2, z: camera.target.z + 1 })
  assert.deepEqual(state.camera.keyframes, originalCamera)
})

test('following is scoped to its selected interval and can be toggled off', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const selected = state.camera.keyframes[0]!
  const followed = applyCameraMove(state, selected.id, 'follow')
  const cleared = applyCameraMove(followed, selected.id, 'follow')

  assert.equal(followed.camera.followActor, true)
  assert.equal(followed.camera.keyframes[0]?.moveId, 'follow')
  assert.equal(followed.camera.keyframes[1]?.moveId, undefined)
  assert.equal(cleared.camera.followActor, false)
  assert.equal(cleared.camera.keyframes[0]?.moveId, undefined)
})
