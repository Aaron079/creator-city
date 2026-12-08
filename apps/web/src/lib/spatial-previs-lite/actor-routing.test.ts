import assert from 'node:assert/strict'
import test from 'node:test'
import { buildActorRoute, sampleActorRoute } from './actor-routing'
import { isActorPositionClear } from './room-layout'
import { createDefaultSpatialPrevis } from './state'

test('custom actor routes go around furniture and stay clear for the full shot', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const frames = [
    { ...state.actor.keyframes[0]!, timeSec: 0, position: { x: -1, y: 0, z: 1 } },
    { ...state.actor.keyframes[2]!, timeSec: 12, position: { x: 3.6, y: 0, z: -1.2 } },
  ]
  const route = buildActorRoute(frames)

  assert.ok(route.segments[0]!.points.length > 2)
  for (let timeSec = 0; timeSec <= 12; timeSec += 0.1) {
    const position = sampleActorRoute(route, timeSec)
    assert.ok(isActorPositionClear(position), `actor route clips furniture at ${timeSec.toFixed(1)}s`)
  }
})

test('clear actor routes keep their direct path and reach each point on time', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const route = buildActorRoute(state.actor.keyframes)

  assert.deepEqual(route.segments[0]?.points.length, 2)
  assert.deepEqual(sampleActorRoute(route, 6), state.actor.keyframes[1]?.position)
})
