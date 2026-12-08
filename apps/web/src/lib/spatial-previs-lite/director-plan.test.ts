import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyDirectorPlan, parseDirectorPlan } from './director-plan'
import { createDefaultSpatialPrevis } from './state'
import { isActorPositionClear } from './room-layout'

const validPlan = JSON.stringify({
  version: 1,
  explanation: '人物由入口走到桌边，摄影机保持独立路径。',
  warnings: [],
  actor: {
    keyframes: [
      { id: 'agent-actor-0', timeSec: 0, position: { x: -3, y: 0, z: 2 }, headingDeg: 0, actionClipId: null },
      { id: 'agent-actor-1', timeSec: 8, position: { x: 1, y: 0, z: -1 }, headingDeg: 90, actionClipId: null },
    ],
  },
})

test('parses a valid actor-only director proposal', () => {
  const plan = parseDirectorPlan(validPlan, 12)
  assert.equal(plan.actor?.keyframes.length, 2)
  assert.equal(plan.camera, undefined)
})

test('rejects malformed, out-of-duration, and unverified action plans', () => {
  assert.throws(() => parseDirectorPlan('not json', 12))
  assert.throws(() => parseDirectorPlan(validPlan.replace('"timeSec":8', '"timeSec":31'), 12))
  assert.throws(() => parseDirectorPlan(validPlan.replace('"actionClipId":null', '"actionClipId":"kung-fu"'), 12))
  assert.throws(() => parseDirectorPlan(validPlan.replace('"x":-3', '"x":-9'), 12))
})

test('applying an actor-only proposal preserves the camera track exactly', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const plan = parseDirectorPlan(validPlan, state.durationSec)
  const next = applyDirectorPlan(state, plan)
  assert.deepEqual(next.camera, state.camera)
  assert.ok(next.actor.keyframes.every((frame) => isActorPositionClear(frame.position)))
  assert.deepEqual(next.actor.keyframes.map(({ id, timeSec, headingDeg }) => ({ id, timeSec, headingDeg })), plan.actor?.keyframes.map(({ id, timeSec, headingDeg }) => ({ id, timeSec, headingDeg })))
})

test('applying a camera-only proposal preserves the actor track exactly', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const cameraOnly = JSON.stringify({
    version: 1,
    explanation: '摄影机独立推进后停在中景。',
    warnings: [],
    camera: { keyframes: [
      { id: 'agent-camera-0', timeSec: 0, position: { x: 3, y: 2, z: 5 }, target: { x: 0, y: 1, z: 0 }, focalLengthMm: 35 },
      { id: 'agent-camera-1', timeSec: 10, position: { x: 1, y: 2, z: 2 }, target: { x: 1, y: 1, z: -1 }, focalLengthMm: 50 },
    ] },
  })
  const plan = parseDirectorPlan(cameraOnly, state.durationSec)
  const next = applyDirectorPlan(state, plan)
  assert.deepEqual(next.actor, state.actor)
  assert.deepEqual(next.camera.keyframes, plan.camera?.keyframes)
})
