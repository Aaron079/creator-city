import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyDirectorPlan, directorContext, parseDirectorPlan, reviewDirectorPlan, scopeDirectorPlan } from './director-plan'
import { createDefaultSpatialPrevis } from './state'
import { ACTOR_SOFA_SEAT_POSITION, isActorPositionClear } from './room-layout'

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

test('only verified actions and moves survive, and sitting resolves to the seat in preview and apply', () => {
  const state = createDefaultSpatialPrevis('local')
  const raw = JSON.parse(validPlan)
  raw.actor.keyframes[1].actionClipId = 'sit-down'
  raw.camera = { keyframes: state.camera.keyframes.map((key) => ({ ...key, moveId: 'follow' })) }
  const plan = parseDirectorPlan(JSON.stringify(raw), state.durationSec)
  const next = applyDirectorPlan(state, plan)
  assert.equal(next.actor.keyframes[1]?.actionClipId, 'sit-down')
  assert.deepEqual(next.actor.keyframes[1]?.position, ACTOR_SOFA_SEAT_POSITION)
  assert.equal(next.camera.keyframes[0]?.moveId, 'follow')
  assert.equal(next.camera.followActor, true)
  assert.equal(state.camera.followActor, false)
  assert.ok(reviewDirectorPlan(plan, next).some((text) => text.includes('座位')))
  raw.camera.keyframes[0].moveId = 'invented'
  assert.throws(() => parseDirectorPlan(JSON.stringify(raw), 12), /运镜/)
})

test('rejects coincident times and degenerate camera directions', () => {
  assert.throws(() => parseDirectorPlan(validPlan.replace('"timeSec":8', '"timeSec":0'), 12), /时间/)
  const state = createDefaultSpatialPrevis('local')
  const first = state.camera.keyframes[0]!
  first.position = first.target
  assert.throws(() => parseDirectorPlan(JSON.stringify({ ...JSON.parse(validPlan), camera: state.camera }), 12), /目标/)
})

test('keeps compact context parseable with both endpoints and no project or actor names', () => {
  const state = createDefaultSpatialPrevis('private-project')
  state.actor.keyframes = Array.from({ length: 32 }, (_, i) => ({ ...state.actor.keyframes[0]!, timeSec: i * 12 / 31 }))
  state.camera.keyframes = Array.from({ length: 32 }, (_, i) => ({ ...state.camera.keyframes[0]!, timeSec: i * 12 / 31 }))
  const context = directorContext(state)
  assert.ok(context.length <= 2000)
  assert.equal(context.includes(state.projectId), false)
  assert.equal(context.includes(state.actor.name), false)
  assert.equal(JSON.parse(context).actor[0][0], 0)
  assert.equal(JSON.parse(context).camera.at(-1)[0], 12)
})

test('an actor-only or camera-only revision can never auto-select the previous other track', () => {
  const state = createDefaultSpatialPrevis('local')
  const previous = { ...parseDirectorPlan(validPlan, 12), camera: { keyframes: state.camera.keyframes } }
  const actorOnly = scopeDirectorPlan(previous, '仅改人物')
  const cameraOnly = scopeDirectorPlan(previous, '仅改机位')
  assert.equal(actorOnly.camera, undefined)
  assert.equal(cameraOnly.actor, undefined)
  assert.throws(() => scopeDirectorPlan(actorOnly, '仅改机位'), /未返回/)
  assert.equal(applyDirectorPlan(state, actorOnly).camera, state.camera)
  assert.equal(applyDirectorPlan(state, cameraOnly).actor, state.actor)
})

test('director context includes the second track and requested cuts without exposing either name', () => {
  const s = createDefaultSpatialPrevis('never-send-this')
  s.camera.keyframes[0]!.cutToNext = true
  const pair = { ...s, partner: { ...s.actor, id: 'second', name: 'private-name' } }
  const packed = directorContext(pair)
  assert.ok(!packed.includes('private-name') && !packed.includes(s.projectId) && packed.length < 2000)
  const context = JSON.parse(packed)
  assert.equal(context.partner.length, 3)
  assert.equal(context.camera[0].at(-1), 'cut')
  const proposal = parseDirectorPlan(JSON.stringify({ version: 1, warnings: [], explanation: '保持机位', camera: s.camera }), 12)
  const edited = applyDirectorPlan(pair, proposal)
  assert.equal(edited.partner, pair.partner)
  assert.equal(edited.camera.keyframes[0]?.cutToNext, true)
})
