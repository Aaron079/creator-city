import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { buildActorRoute, sampleActorRoute } from './actor-routing'
import { cameraVerticalFovDegrees } from './camera-framing'
import { sampleFollowCameraFrame } from './camera-moves'
import { isActorPositionClear } from './room-layout'
import { readShot } from './shot-handoff'
import { createDefaultSpatialPrevis, resizeSpatialPrevisDuration } from './state'
import { withPartner } from './supporting-actor'

test('the default viewfinder includes the partner head and feet throughout the scene', () => {
  const state = withPartner(createDefaultSpatialPrevis('two'))
  const { x, z } = state.partner!.keyframes[0]!.position
  const route = buildActorRoute(state.actor.keyframes)
  for (let frame = 0; frame <= 24 * state.durationSec; frame++) {
    const time = frame / 24
    const { position, target, focalLengthMm } = sampleFollowCameraFrame(state, time, sampleActorRoute(route, time), route)
    const camera = new PerspectiveCamera(cameraVerticalFovDegrees(focalLengthMm, 16 / 9), 16 / 9, 0.01, 100)
    camera.position.copy(position)
    camera.lookAt(target.x, target.y, target.z)
    camera.updateMatrixWorld()
    for (const y of [0, 1.8]) {
      const point = new Vector3(x, y, z).project(camera)
      assert.ok(Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && Math.abs(point.z) < 1, `frame ${frame}`)
    }
  }
})

test('the second actor has separate facing marks, survives a saved take and never changes the lead or lens', () => {
  const source = resizeSpatialPrevisDuration(createDefaultSpatialPrevis('two'), 5)
  const original = structuredClone(source)
  const pair = withPartner(source)
  assert.deepEqual(source, original)
  assert.equal(pair.camera, source.camera)
  assert.equal(pair.actor, source.actor)
  assert.equal(withPartner(pair), pair)
  const marks = pair.partner!.keyframes
  assert.deepEqual(marks.map(mark => mark.timeSec), [0, 2.5, 5])
  assert.equal(new Set(marks.map(mark => mark.id)).size, 3)
  assert.notEqual(marks[0]!.position, marks[1]!.position)
  for (const mark of marks) {
    assert.deepEqual(mark.position, marks[0]!.position)
    assert.equal(mark.actionClipId, 'idle')
    assert.ok(!mark.manualHeading)
    const lead = sampleActorRoute(buildActorRoute(source.actor.keyframes), mark.timeSec)
    assert.equal(mark.headingDeg, Math.atan2(lead.x - mark.position.x, lead.z - mark.position.z) * 180 / Math.PI)
  }
  const shot = readShot({
    version: 1, projectId: 'two', workflowId: 'flow', startSec: 0, snapshot: pair,
    referenceVideoAssetId: '994246ed-83be-49f0-8b2c-36051c849a44',
  }, 'two', 'flow')
  assert.deepEqual(shot?.snapshot, pair)
})

test('a stationary partner avoids furniture, the whole walk and a camera crossing its first choice', () => {
  const state = createDefaultSpatialPrevis('two')
  const first = withPartner(state).partner!.keyframes[0]!.position
  state.camera.keyframes = state.camera.keyframes.slice(0, 2).map((frame, i) => ({
    ...frame, position: { x: first.x + (i ? 2 : -2), y: 1.3, z: first.z },
  }))
  const next = withPartner(state).partner!.keyframes[0]!.position
  assert.notDeepEqual(next, first)
  assert.ok(isActorPositionClear(next))
  const route = buildActorRoute(state.actor.keyframes)
  for (let frame = 0; frame <= 24 * state.durationSec; frame++) {
    const time = frame / 24
    const lead = sampleActorRoute(route, time)
    const camera = sampleFollowCameraFrame(state, time, lead, route)
    assert.ok(Math.hypot(next.x - lead.x, next.z - lead.z) >= 1.2)
    assert.ok(Math.hypot(next.x - camera.position.x, next.z - camera.position.z) >= 1)
  }
})

test('a fully occupied floor does not receive a colliding fallback actor', () => {
  const state = createDefaultSpatialPrevis('crowded')
  state.camera.keyframes = [-2, 0, 2].flatMap((z, i) => [-4, 4].map((x, j) => ({
    ...state.camera.keyframes[0]!, id: `camera-${i}-${j}`, timeSec: i * 4 + j * 2, position: { x, y: 1, z },
  })))
  assert.equal(withPartner(state), state)
})

test('moving a newly placed B uses the travel direction until the director specifies a manual heading', async () => {
  const { moveActorKeyframeOnFloor } = await import('./editing')
  const { sampleActorPerformance } = await import('./actor-performance')
  const state = withPartner(createDefaultSpatialPrevis('dual'))
  const middle = state.partner!.keyframes[1]!
  const moved = moveActorKeyframeOnFloor(state, middle.id, middle.position.x + 0.5, middle.position.z, 'partner')
  const route = buildActorRoute(moved.partner!.keyframes)
  assert.ok(Math.abs(sampleActorPerformance(route, 3).frame.headingDeg - 90) < 1)
})
