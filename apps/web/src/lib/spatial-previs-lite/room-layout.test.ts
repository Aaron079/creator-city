import assert from 'node:assert/strict'
import test from 'node:test'
import { createDefaultSpatialPrevis, sampleTrack } from './state'
import { isActorPositionClear, resolveActorPosition } from './room-layout'

test('default actor blocking stays clear of the room furniture', () => {
  const state = createDefaultSpatialPrevis('project-1')
  assert.ok(state.actor.keyframes.every((frame) => isActorPositionClear(frame.position)))
  for (let timeSec = 0; timeSec <= state.durationSec; timeSec += 0.1) {
    assert.ok(isActorPositionClear(sampleTrack(state.actor.keyframes, timeSec).position), `actor route clips furniture at ${timeSec.toFixed(1)}s`)
  }
})

test('invalid actor points resolve to the nearest clear point without changing height', () => {
  const position = resolveActorPosition({ x: 2.25, y: 0.2, z: -1.35 })
  assert.ok(isActorPositionClear(position))
  assert.equal(position.y, 0.2)
  assert.ok(Math.hypot(position.x - 2.25, position.z + 1.35) < 1.8)
})

test('room bounds keep actor keyframes on the walkable floor', () => {
  const position = resolveActorPosition({ x: 20, y: 0, z: -20 })
  assert.ok(isActorPositionClear(position))
  assert.ok(position.x <= 4.5 && position.z >= -3.1)
})
