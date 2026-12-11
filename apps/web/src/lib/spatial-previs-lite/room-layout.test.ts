import assert from 'node:assert/strict'
import test from 'node:test'
import { buildActorRoute, sampleActorRoute } from './actor-routing'
import { createDefaultSpatialPrevis } from './state'
import { isActorPositionClear, resolveActorPosition } from './room-layout'

test('default actor blocking stays clear of the room furniture', () => {
  const state = createDefaultSpatialPrevis('project-1')
  assert.ok(state.actor.keyframes.every((frame) => isActorPositionClear(frame.position)))
  const route = buildActorRoute(state.actor.keyframes)
  for (let timeSec = 0; timeSec <= state.durationSec; timeSec += 0.1) {
    assert.ok(isActorPositionClear(sampleActorRoute(route, timeSec)), `actor route clips furniture at ${timeSec.toFixed(1)}s`)
  }
})

test('invalid actor points resolve to the nearest clear point without changing height', () => {
  const position = resolveActorPosition({ x: 2.25, y: 0.2, z: -1.35 })
  assert.ok(isActorPositionClear(position))
  assert.equal(position.y, 0.2)
  assert.ok(Math.hypot(position.x - 2.25, position.z + 1.35) < 1.8)
})

test('actor clearance includes shoulder width when passing furniture', () => {
  assert.equal(isActorPositionClear({ x: -1.2, z: 0.6 }), false)
  assert.equal(isActorPositionClear({ x: -1.2, z: 0.75 }), false)
  assert.equal(isActorPositionClear({ x: -1.2, z: 0.9 }), true)
})

test('room bounds keep actor keyframes on the walkable floor', () => {
  const position = resolveActorPosition({ x: 20, y: 0, z: -20 })
  assert.ok(isActorPositionClear(position))
  assert.ok(position.x <= 4.5 && position.z >= -3.1)
})
