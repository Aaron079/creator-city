import assert from 'node:assert/strict'
import test from 'node:test'
import { buildActorRoute } from './actor-routing'
import { sampleActorPerformance } from './actor-performance'
import { ACTOR_SOFA_SEAT_POSITION } from './room-layout'
import { createDefaultSpatialPrevis, spatialPrevisForProject } from './state'

const frames = createDefaultSpatialPrevis('performance').actor.keyframes

test('an unassigned moving segment walks along its tangent, manual heading overrides it', () => {
  const route = buildActorRoute(frames)
  const a = sampleActorPerformance(route, 8)
  const b = sampleActorPerformance(route, 9)
  assert.equal(a.action, 'walk-cycle')
  assert.notEqual(a.pose.joints['upperleg01.L']![0], b.pose.joints['upperleg01.L']![0])
  const waypoint = route.segments[1]!.points[1]!
  assert.ok(Math.abs(a.frame.headingDeg - Math.atan2(waypoint.x, waypoint.z) * 180 / Math.PI) < 1)
  const manual = buildActorRoute(frames.map(frame => ({ ...frame, manualHeading: true, headingDeg: -40 })))
  assert.equal(sampleActorPerformance(manual, 8).frame.headingDeg, -40)
})

test('a long exit stands up first, then travels on foot and never moves the seated pelvis across the floor', () => {
  const seat = { ...frames[1]!, actionClipId: 'sit-down', position: ACTOR_SOFA_SEAT_POSITION }
  const route = buildActorRoute([frames[0]!, seat, frames[2]!])
  let walking = false
  for (let i = 0; i <= 288; ++i) {
    const { frame, pose, action } = sampleActorPerformance(route, i / 24)
    if (action === 'sit-down' && pose.rootOffset[1] < -0.01) {
      assert.deepEqual(frame.position, seat.position)
      assert.equal(frame.headingDeg, 0)
    }
    if (i > 144 && action === 'walk-cycle') walking = true
  }
  assert.equal(walking, true)
})

test('two holds on the same seat never create an excursion to the front of the sofa', () => {
  const route = buildActorRoute(frames.map(frame => ({ ...frame, actionClipId: 'sit-down', position: ACTOR_SOFA_SEAT_POSITION })))
  for (const t of [0, 3, 6, 9, 12]) {
    const { frame, pose } = sampleActorPerformance(route, t)
    assert.deepEqual(frame.position, ACTOR_SOFA_SEAT_POSITION)
    assert.equal(pose.rootOffset[1], -0.4)
  }
})

test('a jump lands before returning to a walking gait, without gliding to the next marker', () => {
  const route = buildActorRoute([{ ...frames[0]!, actionClipId: 'takeoff' }, frames[1]!])
  assert.equal(sampleActorPerformance(route, 0.8).action, 'takeoff')
  assert.deepEqual(sampleActorPerformance(route, 0.8).frame.position, frames[0]!.position)
  assert.equal(sampleActorPerformance(route, 3).action, 'walk-cycle')
})

test('a stale previs cannot follow the user into a different project', () => {
  const state = createDefaultSpatialPrevis('project-a')
  assert.equal(spatialPrevisForProject(state, 'project-b'), undefined)
  assert.equal(spatialPrevisForProject(state, null), undefined)
  assert.equal(spatialPrevisForProject(state, 'project-a'), state)
})

test('a slow two-metre approach takes several distinct steps before the final mark', () => {
  const route = buildActorRoute([
    { ...frames[0]!, position: { x: -1, y: 0, z: 1 } },
    { ...frames[1]!, position: { x: 1, y: 0, z: 1 } },
  ])
  const swing = Array.from({ length: 145 }, (_, i) => sampleActorPerformance(route, i / 24).pose.joints['upperarm01.L']![0])
  const changes = swing.filter((angle, i) => i > 0 && (angle + 0.07) * (swing[i - 1]! + 0.07) < 0).length
  assert.ok(changes >= 6, changes + ' arm swings in six seconds')
})

test('arrivals from either side keep the same turn direction around the 180 degree seam', () => {
  for (const timeSec of [2.75, 6]) {
    const seat = { ...frames[1]!, timeSec, actionClipId: 'sit-down', position: ACTOR_SOFA_SEAT_POSITION }
    for (const x of [-2, -3.5]) {
      const start = { ...frames[0]!, position: { x, y: 0, z: 1 } }
      const route = buildActorRoute([start, seat])
      let previous = sampleActorPerformance(route, 0).frame.headingDeg
      for (let i = 1; i <= timeSec * 24; ++i) {
        const heading = sampleActorPerformance(route, i / 24).frame.headingDeg
        const delta = Math.abs((heading - previous + 540) % 360 - 180)
        assert.ok(delta <= 12, 'abrupt heading change of ' + delta + ' at ' + i / 24)
        previous = heading
      }
    }
  }
})

test('a long seated stop settles before the actor stands to depart', () => {
  const route = buildActorRoute([frames[0]!, { ...frames[1]!, actionClipId: 'sit-down', position: ACTOR_SOFA_SEAT_POSITION }, frames[2]!])
  assert.deepEqual(sampleActorPerformance(route, 6.5).pose, sampleActorPerformance(route, 6).pose)
})
