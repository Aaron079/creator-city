import assert from 'node:assert/strict'
import test from 'node:test'
import { buildActorRoute, sampleActorRoute, sampleActorRouteDistance } from './actor-routing'
import { isActorPositionClear } from './room-layout'
import { createDefaultSpatialPrevis, normalizeSpatialPrevis } from './state'

test('custom actor routes go around furniture and stay clear for the full shot', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const frames = [
    { ...state.actor.keyframes[0]!, timeSec: 0, position: { x: -1, y: 0, z: 1 } },
    { ...state.actor.keyframes[2]!, timeSec: 12, position: { x: 3.6, y: 0, z: -1.2 } },
  ]
  const route = buildActorRoute(frames)

  for (let timeSec = 0; timeSec <= 12; timeSec += 0.1) {
    const position = sampleActorRoute(route, timeSec)
    assert.ok(isActorPositionClear(position), `actor route clips furniture at ${timeSec.toFixed(1)}s`)
  }
})

test('clear actor routes keep their direct path and reach each point on time', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const frames = [
    { ...state.actor.keyframes[0]!, position: { x: 0, y: 0, z: 1 } },
    { ...state.actor.keyframes[2]!, position: { x: 2, y: 0, z: 1 } },
  ]
  const route = buildActorRoute(frames)

  assert.deepEqual(route.segments[0]?.points.length, 2)
  assert.deepEqual(sampleActorRoute(route, 12), frames[1]?.position)
})

test('route distance follows eased travel and reports cumulative path distance', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const frames = [
    { ...state.actor.keyframes[0]!, timeSec: 0, position: { x: 0, y: 0, z: 1 } },
    { ...state.actor.keyframes[1]!, timeSec: 6, position: { x: 2, y: 0, z: 1 } },
    { ...state.actor.keyframes[2]!, timeSec: 12, position: { x: 2, y: 0, z: 2 } },
  ]
  const route = buildActorRoute(frames)

  assert.equal(sampleActorRouteDistance(route, 0), 0)
  assert.equal(sampleActorRouteDistance(route, 3), 1)
  assert.equal(sampleActorRouteDistance(route, 9), 2.5)
  assert.equal(sampleActorRouteDistance(route, 12), 3)
})

test('sitting actor keyframes snap to the actual sofa cushion instead of its front edge', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const seat = { id: 'seat', timeSec: 12, position: { x: -2.75, y: 0, z: 0.1 }, headingDeg: 0, actionClipId: 'sit-down' }
  const normalized = normalizeSpatialPrevis({ ...state, actor: { ...state.actor, keyframes: [seat] } }, 'project-1')
  const frame = normalized.actor.keyframes[0]!
  const route = buildActorRoute([state.actor.keyframes[0]!, frame])

  assert.deepEqual(frame.position, seat.position)
  assert.deepEqual(sampleActorRoute(route, 12), seat.position)
})

test('a short exit keeps the seated hold, then reserves time to stand before moving', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const seat = { id: 'seat', timeSec: 6, position: { x: -2.75, y: 0, z: 0.1 }, headingDeg: 0, actionClipId: 'sit-down' }
  const exit = { ...state.actor.keyframes[2]!, timeSec: 12, position: { x: -2.75, y: 0, z: 1 }, actionClipId: 'idle' }
  const route = buildActorRoute([seat, exit])

  assert.deepEqual(sampleActorRoute(route, 9.8), seat.position)
  assert.equal(sampleActorRouteDistance(route, 9.8), 0)
  assert.ok(sampleActorRouteDistance(route, 11.3) > 0)
})

test('invalid sitting points outside the sofa cushion are corrected before playback', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const seat = { ...state.actor.keyframes[0]!, position: { x: -2.75, y: 0, z: -0.1 }, actionClipId: 'sit-down' }
  const normalized = normalizeSpatialPrevis({ ...state, actor: { ...state.actor, keyframes: [seat] } }, 'project-1')

  assert.deepEqual(normalized.actor.keyframes[0]?.position, { x: -2.75, y: 0, z: 0.1 })
})
