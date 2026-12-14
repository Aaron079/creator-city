import assert from 'node:assert/strict'
import test from 'node:test'
import { buildActorRoute, sampleActorRoute } from './actor-routing'
import { applyCameraMove, CAMERA_MOVE_OPTIONS, sampleCameraPath, sampleFollowCameraFrame } from './camera-moves'
import { createDefaultSpatialPrevis, normalizeSpatialPrevis, sampleTrack, type SpatialVec3 } from './state'

test('exposes the complete director camera-move vocabulary', () => {
  assert.deepEqual(CAMERA_MOVE_OPTIONS.map((move) => move.id), ['push-in', 'pull-out', 'pan', 'tilt', 'truck', 'follow', 'raise', 'lower', 'orbit', 'zoom', 'dolly-zoom'])
  assert.deepEqual(CAMERA_MOVE_OPTIONS.map((move) => move.label), ['推近', '拉远', '横摇', '俯仰', '横移', '跟随', '升高', '降低', '环绕', '变焦', '滑动变焦'])
})

test('push in changes only the next camera position and preserves the selected target', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const actorBefore = structuredClone(state.actor)
  const source = state.camera.keyframes[0]!
  const moved = applyCameraMove(state, source.id, 'push-in')

  assert.deepEqual(moved.actor, actorBefore)
  assert.equal(moved.camera.keyframes[0]?.moveId, 'push-in')
  assert.deepEqual(moved.camera.keyframes[1]?.target, source.target)
  assert.ok(Math.hypot(
    moved.camera.keyframes[1]!.position.x - source.target.x,
    moved.camera.keyframes[1]!.position.y - source.target.y,
    moved.camera.keyframes[1]!.position.z - source.target.z,
  ) < Math.hypot(source.position.x - source.target.x, source.position.y - source.target.y, source.position.z - source.target.z))
  assert.deepEqual(moved.camera.keyframes.map((frame) => [frame.id, frame.timeSec]), state.camera.keyframes.map((frame) => [frame.id, frame.timeSec]))
})

test('pan keeps camera position fixed and truck and crane preserve the viewing direction', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const source = state.camera.keyframes[0]!
  const beforeDirection = { x: source.target.x - source.position.x, y: source.target.y - source.position.y, z: source.target.z - source.position.z }
  const pan = applyCameraMove(state, source.id, 'pan')
  assert.deepEqual(pan.camera.keyframes[1]?.position, source.position)
  assert.notDeepEqual(pan.camera.keyframes[1]?.target, source.target)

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
  const pull = applyCameraMove(state, start.id, 'pull-out').camera.keyframes[1]!
  const tilt = applyCameraMove(state, start.id, 'tilt').camera.keyframes[1]!
  const lower = applyCameraMove(state, start.id, 'lower').camera.keyframes[1]!
  const distance = (position: SpatialVec3, target: SpatialVec3) => Math.hypot(position.x - target.x, position.y - target.y, position.z - target.z)

  assert.ok(distance(pull.position, pull.target) > distance(start.position, start.target))
  assert.notDeepEqual(tilt.target, start.target)
  assert.equal(lower.position.y, start.position.y - 0.7)
  assert.equal(lower.target.y, start.target.y - 0.7)
})

test('reselecting or replacing a move does not compound its geometry', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const start = state.camera.keyframes[0]!
  const pushed = applyCameraMove(state, start.id, 'push-in')
  const pushedAgain = applyCameraMove(pushed, start.id, 'push-in')
  const pannedAfterPush = applyCameraMove(pushed, start.id, 'pan')
  const pannedFromBase = applyCameraMove(state, start.id, 'pan')

  assert.deepEqual(pushedAgain, state)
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

test('orbit takes an arc around the aim point and the stage path agrees with preview', () => {
  const state = applyCameraMove(createDefaultSpatialPrevis('test'), 'camera-0', 'orbit')
  const start = state.camera.keyframes[0]!
  const mid = sampleTrack(state.camera.keyframes, 3)
  const end = state.camera.keyframes[1]!
  const radius = (p: SpatialVec3) => Math.hypot(p.x - start.target.x, p.z - start.target.z)
  assert.deepEqual(mid.target, start.target)
  assert.ok(Math.abs(radius(mid.position) - radius(start.position)) < 1e-8)
  assert.notDeepEqual(mid.position, start.position)
  assert.notDeepEqual(mid.position, end.position)
  const path = sampleCameraPath(state, buildActorRoute(state.actor.keyframes))
  assert.ok(path.some((p) => p.x === mid.position.x && p.z === mid.position.z))
  assert.deepEqual(path.at(-1), state.camera.keyframes.at(-1)!.position)
})

test('zoom locks the head while dolly zoom maintains projected scale at all times', () => {
  const state = createDefaultSpatialPrevis('test')
  for (const lens of [18, 35, 100]) {
    const start = state.camera.keyframes[0]!
    start.focalLengthMm = lens
    const zoom = applyCameraMove(state, start.id, 'zoom')
    const dolly = applyCameraMove(state, start.id, 'dolly-zoom')
    const scale = (pos: SpatialVec3, focal: number) => focal / Math.hypot(pos.x - start.target.x, pos.y - start.target.y, pos.z - start.target.z)
    for (const time of [1, 3, 5, 6]) {
      const fixed = sampleTrack(zoom.camera.keyframes, time)
      const moving = sampleTrack(dolly.camera.keyframes, time)
      assert.deepEqual(fixed.position, start.position)
      assert.deepEqual(fixed.target, start.target)
      assert.notEqual(fixed.focalLengthMm, lens)
      assert.ok(fixed.focalLengthMm >= 18 && fixed.focalLengthMm <= 100)
      assert.notDeepEqual(moving.position, start.position)
      assert.ok(Math.abs(scale(moving.position, moving.focalLengthMm) - scale(start.position, lens)) < 1e-8)
    }
  }
})

test('follow holds a constant relative frame even with independent actor timing and a turn', () => {
  const state = createDefaultSpatialPrevis('test')
  state.actor.keyframes[1]!.timeSec = 2
  state.actor.keyframes[1]!.position = { x: -1, y: 0, z: 2 }
  const route = buildActorRoute(state.actor.keyframes)
  const followed = applyCameraMove(state, 'camera-0', 'follow')
  for (const time of [0, 1.5, 2, 4, 5.99, 6]) {
    const actor = sampleActorRoute(route, time)
    const camera = sampleFollowCameraFrame(followed, time, actor, route)
    assert.ok(Math.abs(camera.target.x - actor.x) < 1e-8)
    assert.ok(Math.abs(camera.target.z - actor.z) < 1e-8)
    assert.ok(Math.abs(camera.position.x - actor.x - 5.2) < 1e-8)
  }
})

test('switching presets after saving restores the original destination and clears obsolete follow', () => {
  const state = createDefaultSpatialPrevis('test')
  for (const id of ['orbit', 'zoom', 'dolly-zoom', 'follow'] as const) {
    const moved = applyCameraMove(state, 'camera-0', id)
    const saved = normalizeSpatialPrevis(JSON.parse(JSON.stringify(moved)), 'test')
    assert.equal(saved.camera.keyframes[0]!.moveId, id)
    assert.deepEqual(applyCameraMove(saved, 'camera-0', 'pan'), applyCameraMove(state, 'camera-0', 'pan'))
  }
})

test('every preset starts from the selected camera, respects its locked channels and can be cleared', () => {
  const state = createDefaultSpatialPrevis('test')
  const start = state.camera.keyframes[0]!
  const untouched = state.camera.keyframes[2]!
  for (const { id } of CAMERA_MOVE_OPTIONS) {
    const moved = applyCameraMove(state, start.id, id)
    assert.deepEqual(moved.camera.keyframes[2], untouched)
    assert.deepEqual(moved.actor, state.actor)
    assert.deepEqual(applyCameraMove(moved, start.id, id), state)
    for (const t of [0.01, 1.75, 3, 4.88, 6]) {
      const frame = sampleTrack(moved.camera.keyframes, t)
      if (id !== 'zoom' && id !== 'dolly-zoom') assert.equal(frame.focalLengthMm, start.focalLengthMm)
      if (id === 'pan' || id === 'tilt' || id === 'zoom') assert.deepEqual(frame.position, start.position)
      if (id === 'push-in' || id === 'pull-out' || id === 'dolly-zoom' || id === 'orbit') assert.deepEqual(frame.target, start.target)
      if (id === 'raise' || id === 'lower') {
        assert.equal(frame.position.x, start.position.x)
        assert.equal(frame.position.z, start.position.z)
        assert.equal(frame.target.x, start.target.x)
        assert.equal(frame.target.z, start.target.z)
      }
      if (id === 'truck') {
        assert.equal(frame.position.y, start.position.y)
        const dot = (frame.position.x - start.position.x) * (start.target.x - start.position.x)
          + (frame.position.z - start.position.z) * (start.target.z - start.position.z)
        assert.ok(Math.abs(dot) < 1e-8)
      }
    }
  }
})

test('clearing the preset keeps an independently edited camera position', () => {
  const moved = applyCameraMove(createDefaultSpatialPrevis('test'), 'camera-0', 'pan')
  const manual = { x: 1, y: 2, z: 3 }
  moved.camera.keyframes[1]!.position = manual
  const cleared = applyCameraMove(moved, 'camera-0', 'pan')
  assert.deepEqual(cleared.camera.keyframes[1]!.position, manual)
})
