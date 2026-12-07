import assert from 'node:assert/strict'
import test from 'node:test'
import { createDefaultSpatialPrevis, normalizeSpatialPrevis, resizeSpatialPrevisDuration, sampleTrack } from './state'

test('default spatial previs has synchronized actor and camera blocking keyframes', () => {
  const state = createDefaultSpatialPrevis('project-1')

  assert.equal(state.version, 1)
  assert.equal(state.projectId, 'project-1')
  assert.equal(state.durationSec, 12)
  assert.deepEqual(state.actor.keyframes.map((frame) => frame.timeSec), [0, 6, 12])
  assert.deepEqual(state.camera.keyframes.map((frame) => frame.timeSec), [0, 6, 12])
})

test('default camera blocking follows the actor in a full-body focal range', () => {
  const state = createDefaultSpatialPrevis('project-1')

  state.camera.keyframes.forEach((cameraFrame, index) => {
    const actorFrame = state.actor.keyframes[index]
    assert.ok(actorFrame)
    assert.equal(cameraFrame.target.x, actorFrame.position.x)
    assert.equal(cameraFrame.target.z, actorFrame.position.z)
    assert.ok(cameraFrame.focalLengthMm <= 40)
  })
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
