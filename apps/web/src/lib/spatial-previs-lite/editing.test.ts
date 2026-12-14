import assert from 'node:assert/strict'
import test from 'node:test'
import { createDefaultSpatialPrevis } from './state'
import { isActorPositionClear } from './room-layout'
import {
  insertActorKeyframe,
  insertCameraKeyframe,
  moveActorKeyframeOnFloor,
  moveCameraKeyframeOnFloor,
  patchActorKeyframe,
  patchCameraKeyframe,
  removeActorKeyframe,
  removeCameraKeyframe,
  suggestKeyframeTime,
} from './editing'

test('moving one actor point on the floor avoids furniture without changing other points', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const moved = moveActorKeyframeOnFloor(state, 'actor-1-mid', 2.4, -1.3)

  assert.ok(isActorPositionClear(moved.actor.keyframes[1]!.position))
  assert.notDeepEqual(moved.actor.keyframes[1]?.position, { x: 2.4, y: 0, z: -1.3 })
  assert.equal(moved.actor.keyframes[0], state.actor.keyframes[0])
  assert.equal(moved.camera, state.camera)
})

test('moving one camera point on the floor preserves its aim and the entire actor track', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const moved = moveCameraKeyframeOnFloor(state, 'camera-1-mid', 2.4, -1.3)

  assert.deepEqual(moved.camera.keyframes[1]?.position, { x: 2.4, y: 2.3, z: -1.3 })
  assert.deepEqual(moved.camera.keyframes[1]?.target, state.camera.keyframes[1]?.target)
  assert.equal(moved.actor, state.actor)
})

test('patchActorKeyframe preserves stable ids and clones only the edited point and track', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const patched = patchActorKeyframe(state, 'actor-0', {
    timeSec: 40, position: { x: 8, y: 1, z: 2 }, headingDeg: 90, actionClipId: 'clip-1',
  })

  const edited = patched.actor.keyframes.find((frame) => frame.id === 'actor-0')
  assert.equal(edited?.timeSec, 12)
  assert.equal(edited?.headingDeg, 90)
  assert.equal(edited?.actionClipId, 'clip-1')
  assert.equal(patched.actor.keyframes.find((frame) => frame.id === 'actor-1-mid'), state.actor.keyframes[1])
  assert.equal(patched.camera, state.camera)
  assert.notEqual(patched.actor, state.actor)
  assert.notEqual(patched.actor.keyframes, state.actor.keyframes)
  assert.notEqual(patched.actor.keyframes[0], state.actor.keyframes[0])
})

test('editing a sit-down keyframe preserves a valid sofa seat position', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const selectedPose = patchActorKeyframe(state, 'actor-1-mid', { actionClipId: 'sit-down' })
  const movedX = patchActorKeyframe(selectedPose, 'actor-1-mid', { position: { x: -2.75, y: 0, z: 0.1 } })
  const patched = patchActorKeyframe(movedX, 'actor-1-mid', { position: { x: -2.75, y: 0, z: -0.1 } })

  assert.deepEqual(patched.actor.keyframes.find((frame) => frame.id === 'actor-1-mid')?.position, { x: -2.75, y: 0, z: 0.1 })
})

test('leaving a seated pose moves the actor in front of the sofa', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const sitting = patchActorKeyframe(state, 'actor-1-mid', { actionClipId: 'sit-down', position: { x: -2.75, y: 0, z: 0.1 } })
  const standing = patchActorKeyframe(sitting, 'actor-1-mid', { actionClipId: 'idle' })

  assert.deepEqual(standing.actor.keyframes.find((frame) => frame.id === 'actor-1-mid')?.position, { x: -2.75, y: 0, z: 0.9 })
})

test('patchCameraKeyframe preserves id and clones only the edited camera point and track', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const patched = patchCameraKeyframe(state, 'camera-0', { timeSec: -4, focalLengthMm: 50 })

  assert.equal(patched.camera.keyframes[0]?.id, 'camera-0')
  assert.equal(patched.camera.keyframes[0]?.timeSec, 0)
  assert.equal(patched.camera.keyframes[0]?.focalLengthMm, 50)
  assert.equal(patched.actor, state.actor)
  assert.notEqual(patched.camera, state.camera)
  assert.notEqual(patched.camera.keyframes[0], state.camera.keyframes[0])
})

test('patching actor and camera times re-sorts only the edited track', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const actorPatched = patchActorKeyframe(state, 'actor-0', { timeSec: 9 })
  const cameraPatched = patchCameraKeyframe(state, 'camera-0', { timeSec: 9 })

  assert.deepEqual(actorPatched.actor.keyframes.map((frame) => frame.id), ['actor-1-mid', 'actor-0', 'actor-1-end'])
  assert.deepEqual(cameraPatched.camera.keyframes.map((frame) => frame.id), ['camera-1-mid', 'camera-0', 'camera-1-end'])
  assert.equal(actorPatched.camera, state.camera)
  assert.equal(cameraPatched.actor, state.actor)
})

test('insertActorKeyframe samples actor values, clamps time, and sorts', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const inserted = insertActorKeyframe(state, 'actor-new', 3)

  assert.deepEqual(inserted.actor.keyframes.map((frame) => frame.timeSec), [0, 3, 6, 12])
  assert.ok(isActorPositionClear(inserted.actor.keyframes[1]!.position))
  assert.equal(inserted.actor.keyframes[1]?.id, 'actor-new')
  assert.equal(inserted.actor.keyframes[1]?.headingDeg, 58)
  assert.equal(inserted.camera, state.camera)
  assert.throws(() => insertActorKeyframe(state, 'actor-0', 40), /duplicate keyframe id/i)
  assert.equal(insertActorKeyframe(state, 'actor-late', 40).actor.keyframes.at(-1)?.timeSec, 12)
})

test('insertCameraKeyframe samples camera values rather than actor values', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const inserted = insertCameraKeyframe(state, 'camera-new', 3)

  assert.equal(inserted.camera.keyframes[1]?.timeSec, 3)
  assert.equal(inserted.camera.keyframes[1]?.id, 'camera-new')
  assert.equal(inserted.camera.keyframes[1]?.position.x, 3.2)
  assert.equal(inserted.camera.keyframes[1]?.target.x, -1)
  assert.equal(inserted.actor, state.actor)
  assert.throws(() => insertCameraKeyframe(state, 'camera-0', 3), /duplicate keyframe id/i)
})

test('suggests a free point time in the closest timeline gap when playhead is on an existing point', () => {
  const frames = [{ timeSec: 0 }, { timeSec: 6 }, { timeSec: 12 }]

  assert.equal(suggestKeyframeTime(frames, 12, 4), 4)
  assert.equal(suggestKeyframeTime(frames, 12, 6), 3)
  assert.equal(suggestKeyframeTime(frames, 12, 0), 3)
})

test('removeActorKeyframe removes the named point but keeps one point minimum', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const removed = removeActorKeyframe(state, 'actor-0')

  assert.deepEqual(removed.actor.keyframes.map((frame) => frame.id), ['actor-1-mid', 'actor-1-end'])
  assert.equal(removed.camera, state.camera)
  assert.throws(() => removeActorKeyframe({ ...state, actor: { ...state.actor, keyframes: [state.actor.keyframes[0]!] } }, 'actor-0'), /at least one/i)
})

test('removeCameraKeyframe removes the named point but keeps one point minimum', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const removed = removeCameraKeyframe(state, 'camera-0')

  assert.deepEqual(removed.camera.keyframes.map((frame) => frame.id), ['camera-1-mid', 'camera-1-end'])
  assert.equal(removed.actor, state.actor)
  assert.throws(() => removeCameraKeyframe({ ...state, camera: { ...state.camera, keyframes: [state.camera.keyframes[0]!] } }, 'camera-0'), /at least one/i)
})

test('patch and remove reject tracks that already contain duplicate ids', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const duplicateActor = {
    ...state,
    actor: { ...state.actor, keyframes: [state.actor.keyframes[0]!, { ...state.actor.keyframes[1]!, id: 'actor-0' }, state.actor.keyframes[2]!] },
  }
  const duplicateCamera = {
    ...state,
    camera: { ...state.camera, keyframes: [state.camera.keyframes[0]!, { ...state.camera.keyframes[1]!, id: 'camera-0' }, state.camera.keyframes[2]!] },
  }

  assert.throws(() => patchActorKeyframe(duplicateActor, 'actor-0', { headingDeg: 45 }), /duplicate keyframe id/i)
  assert.throws(() => removeActorKeyframe(duplicateActor, 'actor-0'), /duplicate keyframe id/i)
  assert.throws(() => patchCameraKeyframe(duplicateCamera, 'camera-0', { focalLengthMm: 50 }), /duplicate keyframe id/i)
  assert.throws(() => removeCameraKeyframe(duplicateCamera, 'camera-0'), /duplicate keyframe id/i)
})

test('automatic action can be restored from a seat without retaining the seat anchor', () => {
  const state = createDefaultSpatialPrevis('project')
  const seated = patchActorKeyframe(state, 'actor-1-mid', { actionClipId: 'sit-down' })
  const auto = patchActorKeyframe(seated, 'actor-1-mid', { actionClipId: null })
  assert.equal(auto.actor.keyframes[1]!.actionClipId, null)
  assert.equal(auto.actor.keyframes[1]!.position.z, 0.9)
})

test('floor support and camera optics stay valid for manual inspector changes', () => {
  const state = createDefaultSpatialPrevis('project')
  const moved = patchActorKeyframe(state, 'actor-0', { position: { x: 0, y: -2, z: 1 } })
  assert.equal(moved.actor.keyframes[0]!.position.y, 0)
  const seated = patchActorKeyframe(state, 'actor-0', { actionClipId: 'sit-down', position: { x: -2.75, y: 2, z: 0.1 } })
  assert.equal(seated.actor.keyframes[0]!.position.y, 0)
  const camera = patchCameraKeyframe(state, 'camera-0', { position: { x: 0, y: -1, z: 3 }, focalLengthMm: 0 })
  assert.ok(camera.camera.keyframes[0]!.position.y > 0)
  assert.equal(camera.camera.keyframes[0]!.focalLengthMm, 18)
})

test('B can share point IDs with A, add, retime, drag and remove without touching A or camera', () => {
  const base = createDefaultSpatialPrevis('duet')
  const state = { ...base, partner: { ...structuredClone(base.actor), id: 'second' } }
  const added = insertActorKeyframe(state, 'new', 3, 'partner')
  assert.equal(added.actor, state.actor)
  assert.equal(added.partner?.keyframes.length, 4)
  const moved = moveActorKeyframeOnFloor(added, 'actor-1-mid', 0, 1.25, 'partner')
  const edited = patchActorKeyframe(moved, 'actor-1-mid', { timeSec: 7, actionClipId: 'kneel' }, 'partner')
  const result = removeActorKeyframe(edited, 'new', 'partner')
  assert.equal(result.camera, state.camera)
  assert.equal(result.actor, state.actor)
  assert.equal(result.partner?.keyframes.length, 3)
  assert.equal(result.partner?.keyframes[1]?.timeSec, 7)
  assert.equal(result.partner?.keyframes[1]?.position.z, 1.25)
  assert.equal(result.partner?.keyframes[1]?.actionClipId, 'kneel')
  assert.equal(patchActorKeyframe(result, 'actor-1-mid', { headingDeg: 39 }).partner, result.partner)
  assert.throws(() => removeActorKeyframe(base, 'actor-0', 'partner'))
})
