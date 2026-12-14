import assert from 'node:assert/strict'
import test from 'node:test'
import { cameraVerticalFovDegrees } from './camera-framing'
import { createDefaultSpatialPrevis, normalizeSpatialPrevis, resizeSpatialPrevisDuration, sampleTrack } from './state'

test('default spatial previs has synchronized actor and camera blocking keyframes', () => {
  const state = createDefaultSpatialPrevis('project-1')

  assert.equal(state.version, 2)
  assert.equal(state.projectId, 'project-1')
  assert.equal(state.durationSec, 12)
  assert.deepEqual(state.actor.keyframes.map((frame) => frame.timeSec), [0, 6, 12])
  assert.deepEqual(state.camera.keyframes.map((frame) => frame.timeSec), [0, 6, 12])
  assert.deepEqual(state.actor.keyframes.map((frame) => frame.headingDeg), [58, 0, 0])
  assert.deepEqual(state.actor.keyframes.map((frame) => frame.actionClipId), ['walk-cycle', null, null])
  assert.equal(state.camera.followActor, false)
})

test('default camera blocking uses explicit aiming and a full-body focal range', () => {
  const state = createDefaultSpatialPrevis('project-1')

  state.camera.keyframes.forEach((cameraFrame) => {
    assert.equal(state.camera.followActor, false)
    assert.ok(cameraFrame.focalLengthMm <= 40)
  })

  const actor = state.actor.keyframes.at(-1)!
  const camera = state.camera.keyframes.at(-1)!
  const actorCenter = { ...actor.position, y: 1.05 }
  const distance = Math.hypot(
    actorCenter.x - camera.position.x,
    actorCenter.y - camera.position.y,
    actorCenter.z - camera.position.z,
  )
  const requiredHalfFov = Math.atan(1.05 / distance) * (180 / Math.PI)

  assert.deepEqual(camera.target, actorCenter)
  assert.ok(cameraVerticalFovDegrees(camera.focalLengthMm, 16 / 9) > requiredHalfFov * 2)
})

test('track sampling interpolates position and camera target at the playhead', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const actor = sampleTrack(state.actor.keyframes, 3)
  const camera = sampleTrack(state.camera.keyframes, 3)

  assert.equal(actor.position.x, -1)
  assert.equal(actor.position.z, 0.5)
  assert.equal(camera.position.x, 3.2)
  assert.equal(camera.target.x, -1)
})

test('changing duration scales actor and camera timing across the selected length', () => {
  const resized = resizeSpatialPrevisDuration(createDefaultSpatialPrevis('project-1'), 30)

  assert.equal(resized.durationSec, 30)
  assert.deepEqual(resized.actor.keyframes.map((frame) => frame.timeSec), [0, 15, 30])
  assert.deepEqual(resized.camera.keyframes.map((frame) => frame.timeSec), [0, 15, 30])
  assert.equal(resized.actor.keyframes[1]?.position.x, 0)
})

test('resizing duration clamps to the 5-second minimum', () => {
  const resized = resizeSpatialPrevisDuration(createDefaultSpatialPrevis('project-1'), 1)

  assert.equal(resized.durationSec, 5)
  assert.deepEqual(resized.actor.keyframes.map((frame) => frame.timeSec), [0, 2.5, 5])
  assert.deepEqual(resized.camera.keyframes.map((frame) => frame.timeSec), [0, 2.5, 5])
})

test('normalization clamps duration and drops malformed or duplicate points', () => {
  const normalized = normalizeSpatialPrevis({
    ...createDefaultSpatialPrevis('project-2'),
    durationSec: 500,
    actor: { keyframes: [
      { id: 'late', timeSec: 90, position: { x: 0, y: 0, z: 0 } },
      { id: 'bad', timeSec: Number.NaN, position: { x: 0, y: 0, z: 0 } },
      { id: 'same-time', timeSec: 90, position: { x: 2, y: 0, z: 0 } },
    ] },
  }, 'project-2')

  assert.equal(normalized.durationSec, 30)
  assert.equal(normalized.actor.keyframes.length, 1)
  assert.equal(normalized.actor.keyframes[0]?.timeSec, 30)
})

test('normalization scales fallback keyframe times to the bounded duration', () => {
  const source = createDefaultSpatialPrevis('project-2')
  const normalized = normalizeSpatialPrevis({
    ...source,
    durationSec: 5,
    actor: { ...source.actor, keyframes: [] },
    camera: { ...source.camera, keyframes: [{ id: 'bad', timeSec: Number.NaN }] },
  }, 'project-2')

  assert.deepEqual(normalized.actor.keyframes.map((frame) => frame.timeSec), [0, 2.5, 5])
  assert.deepEqual(normalized.camera.keyframes.map((frame) => frame.timeSec), [0, 2.5, 5])
  assert.ok(normalized.actor.keyframes.every((frame) => frame.timeSec >= 0 && frame.timeSec <= normalized.durationSec))
  assert.ok(normalized.camera.keyframes.every((frame) => frame.timeSec >= 0 && frame.timeSec <= normalized.durationSec))
})

test('normalization moves legacy sit poses onto the visible sofa seat', () => {
  const source = createDefaultSpatialPrevis('project-2')
  const legacy = {
    ...source,
    actor: {
      ...source.actor,
      keyframes: [{ ...source.actor.keyframes[0]!, position: { x: -2.85, y: 0, z: -1.7 }, actionClipId: 'sit-down' }],
    },
  }

  const normalized = normalizeSpatialPrevis(legacy, 'project-2')

  assert.deepEqual(normalized.actor.keyframes[0]?.position, { x: -2.75, y: 0, z: 0.1 })
})

test('v1 normalization preserves valid camera keyframes and fills v2 actor and camera fields', () => {
  const v1 = {
    version: 1,
    projectId: 'legacy',
    durationSec: 18,
    actor: { id: 'actor', name: 'Lead', keyframes: [
      { id: 'a0', timeSec: 4, position: { x: 1, y: 2, z: 3 } },
    ] },
    camera: { id: 'camera', keyframes: [
      { id: 'c0', timeSec: 9, position: { x: 5, y: 6, z: 7 }, target: { x: 2, y: 3, z: 4 }, focalLengthMm: 48 },
    ] },
  }

  const normalized = normalizeSpatialPrevis(v1, 'project-2')

  assert.equal(normalized.version, 2)
  assert.equal(normalized.projectId, 'project-2')
  assert.deepEqual(normalized.actor.keyframes[0], {
    id: 'a0', timeSec: 4, position: { x: 1, y: 2, z: 3 }, headingDeg: 0, actionClipId: null,
  })
  assert.equal(normalized.camera.followActor, false)
  assert.deepEqual(normalized.camera.keyframes[0], {
    id: 'c0', timeSec: 9, position: { x: 5, y: 6, z: 7 }, target: { x: 2, y: 3, z: 4 }, focalLengthMm: 48,
  })
})

test('v2 normalization preserves actor values and camera follow, target, and timing', () => {
  const v2 = createDefaultSpatialPrevis('project-3')
  v2.actor.keyframes[1]!.headingDeg = 135
  v2.actor.keyframes[1]!.actionClipId = 'walk-cycle'
  v2.camera.followActor = true
  v2.camera.keyframes[1]!.timeSec = 8
  v2.camera.keyframes[1]!.target = { x: 4, y: 5, z: 6 }
  v2.camera.keyframes[1]!.moveId = 'truck'

  const normalized = normalizeSpatialPrevis(v2, 'project-3')

  assert.equal(normalized.actor.keyframes[1]?.headingDeg, 135)
  assert.equal(normalized.actor.keyframes[1]?.actionClipId, 'walk-cycle')
  assert.equal(normalized.camera.followActor, true)
  assert.deepEqual(normalized.camera.keyframes.map((frame) => frame.timeSec), [0, 8, 12])
  assert.deepEqual(normalized.camera.keyframes[1]?.target, { x: 4, y: 5, z: 6 })
  assert.equal(normalized.camera.keyframes[1]?.moveId, 'truck')
})

test('room dimensions survive edits without moving furniture, actor or camera and are bounded', () => {
  const state = createDefaultSpatialPrevis('test')
  const room = { width: 13.5, depth: 8, height: 3.3 }
  const resized = normalizeSpatialPrevis({ ...state, room }, 'test')
  assert.deepEqual(resized, { ...state, room })
  assert.deepEqual(resizeSpatialPrevisDuration(resized, 30).room, room)
  const invalid = normalizeSpatialPrevis({ ...state, room: { width: -2, depth: Infinity, height: 18 } }, 'test')
  assert.deepEqual(invalid.room, { width: 9, depth: 7, height: 5 })
})

test('only a valid independent partner survives normalization and retiming', () => {
  const state = createDefaultSpatialPrevis('two')
  const partner = {
    id: 'actor-2', name: '客人',
    keyframes: state.actor.keyframes.map((point, i) => ({
      ...point, id: `b-${i}`, position: { x: 0, y: 0, z: -1 }, manualHeading: true, actionClipId: 'idle',
    })),
  }
  const normalized = normalizeSpatialPrevis({ ...state, partner }, 'two')
  assert.deepEqual(normalized.partner, partner)
  assert.notEqual(normalized.partner?.keyframes[0]?.position, partner.keyframes[0]!.position)
  const resized = resizeSpatialPrevisDuration(normalized, 30)
  assert.deepEqual(resized.partner?.keyframes.map(point => point.timeSec), [0, 15, 30])
  assert.deepEqual(resizeSpatialPrevisDuration(resized, 12), normalized)
  for (const invalid of [null, {}, state.actor, { ...partner, keyframes: [] }, { ...partner, keyframes: [{ timeSec: 1 }] }]) {
    assert.deepEqual(normalizeSpatialPrevis({ ...state, partner: invalid }, 'two'), state)
  }
})

test('stationary performers turn between manual marks along the short arc', () => {
  const position = { x: 0, y: 0, z: 1.5 }
  const points = [170, -170].map((headingDeg, i) => ({
    id: String(i), timeSec: i * 2, manualHeading: true, headingDeg, actionClipId: 'idle', position,
  }))
  assert.equal(Math.abs(sampleTrack(points, 1).headingDeg), 180)
  points[1]!.position = { ...position, x: 1 }
  assert.equal(Math.abs(sampleTrack(points, 1).headingDeg), 180)
})
