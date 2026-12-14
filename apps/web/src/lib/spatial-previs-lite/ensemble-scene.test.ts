import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { sampleActorPerformance } from './actor-performance'
import { buildActorRoute, firstOverlap } from './actor-routing'
import { cameraVerticalFovDegrees } from './camera-framing'
import { prepareCast, sampleCast } from './cast-performance'
import { dialogueRehearsal } from './dialogue'
import { inspectBlocking } from './director-review'
import { insertCameraKeyframe } from './editing'
import { DEFAULT_ROOM } from './room-layout'
import { dialogueCoverage, ensembleRehearsal, suggestDialoguePush } from './ensemble-scene'
import { addPerformer } from './supporting-actor'
import { castTracks, createDefaultSpatialPrevis, normalizeSpatialPrevis, sampleTrack, type SpatialPrevisState } from './state'

function checkFraming(take: SpatialPrevisState) {
  const cast = prepareCast(take)
  const lens = new PerspectiveCamera(50, 16 / 9, 0.01, 100)
  for (let frame = 0; frame <= take.durationSec * 24; frame++) {
    const time = frame / 24
    const shot = sampleTrack(take.camera.keyframes, time)
    lens.fov = cameraVerticalFovDegrees(shot.focalLengthMm, lens.aspect)
    lens.position.copy(shot.position)
    const room = take.room ?? DEFAULT_ROOM
    assert.ok(lens.position.x >= -room.width / 2 + 0.56 && lens.position.z >= -room.depth / 2 + 0.56)
    lens.lookAt(shot.target.x, shot.target.y, shot.target.z)
    lens.updateProjectionMatrix()
    lens.updateMatrixWorld()
    const { players } = sampleCast(cast, time, take.interaction, take.lines)
    const points = players.map(({ track, performance: { frame, pose } }) => {
      const centre = new Vector3(...pose.rootOffset).applyAxisAngle(new Vector3(0, 1, 0), frame.headingDeg * Math.PI / 180)
        .add(frame.position).add(new Vector3(0, 1 + pose.rootLift, 0))
      return { track, centre }
    })
    for (const { track, centre } of points) {
      assert.ok(Math.hypot(lens.position.x - centre.x, lens.position.z - centre.z) > 0.55, 'camera intersects ' + track)
      if (shot.focus !== 'all' && shot.focus !== track) continue
      for (const dy of [0, 0.8]) {
        const p = centre.clone().add(new Vector3(0, dy, 0)).project(lens)
        assert.ok(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) < 1,
          `${track} outside shot at ${time}s: ${p.toArray()}`)
      }
      if (shot.focus === 'all') {
        const foot = centre.clone().setY(0).add(new Vector3(0, 0, 0.21)).project(lens)
        assert.ok(Math.abs(foot.y) < 0.98, 'wide shot clips feet at ' + time)
      }
      const ray = centre.clone().add(new Vector3(0, 0.61, 0)).sub(lens.position)
      for (const other of points) {
        if (other.track === track) continue
        const along = other.centre.clone().sub(lens.position).dot(ray) / ray.lengthSq()
        if (along < 0 || along > 1) continue
        const gap = ray.clone().multiplyScalar(along).add(lens.position).sub(other.centre)
        assert.ok(gap.y > 0.82 || Math.hypot(gap.x, gap.z) > 0.23, `${other.track} blocks ${track} at ${time}s`)
      }
    }
  }
}

test('three actors can enter, sit, converse and leave without colliding or losing the speaker', () => {
  const state = createDefaultSpatialPrevis('scene')
  state.actor.name = '阿青'
  const original = structuredClone(state)
  const take = ensembleRehearsal(state)
  assert.deepEqual(state, original)
  assert.equal(take.actor.name, '阿青')
  assert.equal(take.durationSec, 18)
  assert.equal(firstOverlap(take), undefined)
  assert.deepEqual(inspectBlocking(take, 24), [])
  assert.deepEqual(take.camera.keyframes.map(k => k.focus), ['all', 'partner', 'actor', 'third', 'actor', 'all'])
  assert.deepEqual(take.camera.keyframes.slice(1, -1).map(k => k.timeSec), take.lines?.map(line => line.timeSec))
  const route = buildActorRoute(take.actor.keyframes)
  const at = (time: number) => sampleActorPerformance(route, time)
  assert.equal(at(1).action, 'walk-cycle')
  assert.ok(at(8).pose.rootOffset[1] < -0.39)
  assert.ok(at(14.6).pose.rootOffset[1] > -0.35)
  assert.equal(at(17).action, 'walk-cycle')
  assert.ok(at(18).frame.position.z > 2)
  checkFraming(take)
  const saved = normalizeSpatialPrevis(JSON.parse(JSON.stringify(take)), 'scene')
  assert.deepEqual(saved.lines, take.lines)
  assert.deepEqual(saved.camera.keyframes.map(k => k.focus), take.camera.keyframes.map(k => k.focus))
})

test('dialogue proposals preserve individual blocking, collapse adjacent turns and support a fourth speaker', () => {
  const take = ensembleRehearsal(createDefaultSpatialPrevis('scene'))
  take.fourth = { id: 'guest', name: '访客', keyframes: [{
    id: 'c', timeSec: 0, position: { x: 1.3, y: 0, z: 1.3 }, headingDeg: -90, actionClipId: 'idle',
  }] }
  const original = structuredClone(take)
  assert.deepEqual(ensembleRehearsal(take).fourth, original.fourth)
  const plan = dialogueCoverage(take, [
    { speaker: 'partner', timeSec: 8, text: '等一下。' },
    { speaker: 'fourth', timeSec: 0.3, text: '好。' },
    { speaker: 'fourth', timeSec: 2, text: '我们出发。' },
  ])
  assert.deepEqual(plan.camera.keyframes.map(k => [k.timeSec, k.focus]), [[0, 'fourth'], [8, 'partner'], [11, 'all']])
  assert.deepEqual(plan.lines?.map(k => k.timeSec), [0.3, 2, 8])
  for (const track of castTracks(take)) assert.deepEqual(plan[track], take[track])
  assert.deepEqual(take, original)
  checkFraming(plan)
})

test('a single camera key remains editable for a solo take, or simultaneous lines on a two-person set', () => {
  const solo = createDefaultSpatialPrevis('scene')
  solo.room = { width: 9, depth: 6, height: 2.7 }
  const one = dialogueCoverage(solo, [{ timeSec: 0, speaker: 'actor', text: '欢迎。' }, { timeSec: 11, speaker: 'actor', text: '请坐。' }])
  assert.equal(one.camera.keyframes.length, 1)
  assert.equal(one.camera.keyframes[0]?.focus, 'actor')
  checkFraming(one)
  const pair = dialogueRehearsal(solo)
  const both = dialogueCoverage(pair, [
    { timeSec: 5, speaker: 'actor', text: '好。' },
    { timeSec: 5, speaker: 'partner', text: '好。' },
  ])
  assert.equal(both.lines?.length, 2)
  assert.deepEqual(both.camera.keyframes.map(k => k.focus), ['all'])
  assert.equal(insertCameraKeyframe(both, 'new', 4).camera.keyframes.length, 2)
  checkFraming(both)
})

test('smallest set clears both walls, camera equipment and all cast in the three-person scene', () => {
  const state = createDefaultSpatialPrevis('scene')
  state.room = { width: 9, depth: 6, height: 2.7 }
  state.actor.id = 'scene-third'
  const take = ensembleRehearsal(state)
  assert.equal(castTracks(normalizeSpatialPrevis(take, 'scene')).length, 3)
  checkFraming(take)
})

test('retakes cover the moving default cast as performers are added', () => {
  let state = createDefaultSpatialPrevis('scene')
  for (const role of ['partner', 'third', 'fourth'] as const) {
    state = addPerformer(state, role)
    const script = castTracks(state).map((speaker, i) => ({ speaker, timeSec: 1 + i * 2.3, text: '收到。' }))
    const take = dialogueCoverage(state, script)
    assert.deepEqual(inspectBlocking(take, 24), [])
    checkFraming(take)
  }
})

test('a sustained speech can be slowly pushed in without moving the following cut or changing the draft', () => {
  const original = ensembleRehearsal(createDefaultSpatialPrevis('scene'))
  const snapshot = structuredClone(original)
  const suggestion = suggestDialoguePush(original)!
  assert.equal(suggestion.timeSec, 10.8)
  assert.deepEqual(original, snapshot)
  const take = suggestion.scene
  assert.equal(firstOverlap(take), undefined)
  assert.deepEqual(inspectBlocking(take, 24), [])
  checkFraming(take)
  const at = (time: number) => sampleTrack(take.camera.keyframes, time)
  const distance = (time: number) => new Vector3().copy(at(time).position).distanceTo(at(time).target)
  assert.ok(distance(10.8) > distance(12) && distance(12) > distance(13.7))
  assert.equal(at(11).moveId, 'push-in')
  assert.equal(at(13.7).focus, 'actor')
  assert.deepEqual(at(13.8), original.camera.keyframes.at(-1))
  assert.deepEqual(take.actor, original.actor)
  assert.equal(suggestDialoguePush({ ...original, lines: [] }), undefined)
})
