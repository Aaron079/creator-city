import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { cameraVerticalFovDegrees } from './camera-framing'
import { buildActorRoute } from './actor-routing'
import { applyCameraMove, cameraPathSegments, sampleFollowCameraFrame } from './camera-moves'
import { createDefaultSpatialPrevis, normalizeSpatialPrevis, sampleTrack, type SpatialPrevisState } from './state'
import { facePartner, dialogueAngle, firstOverlap, setCameraCut } from './dialogue'

function duet(): SpatialPrevisState {
  const state = createDefaultSpatialPrevis('rehearsal')
  const marks = (x: number) => state.actor.keyframes.map(k => ({
    ...k, actionClipId: 'idle', position: { x, y: 0, z: 1 },
  }))
  return { ...state, actor: { ...state.actor, keyframes: marks(-1) }, partner: { id: 'b', name: 'B', keyframes: marks(1) } }
}

test('a reached mark can face the other actor at this instant without changing any other marks', () => {
  const s = duet()
  const a = facePartner(s, 'actor', 'actor-1-mid')
  assert.equal(a.actor.keyframes[1]!.headingDeg, 90)
  assert.equal(a.actor.keyframes[1]!.manualHeading, true)
  assert.equal(a.actor.keyframes[0], s.actor.keyframes[0])
  assert.equal(a.partner, s.partner)
  const b = facePartner(a, 'partner', 'actor-1-mid')
  assert.equal(b.partner!.keyframes[1]!.headingDeg, -90)
  assert.equal(b.camera, s.camera)
  assert.equal(b.actor, a.actor)
})

test('marks can be clear but walking through another actor between them is detected', () => {
  const s = duet()
  assert.equal(firstOverlap(s), undefined)
  s.partner!.keyframes[1]!.position.x = -2
  const t = firstOverlap(s)
  assert.ok(t !== undefined && t > 0 && t < 6)
})

test('a fixed shot holds until the exact cut, survives reload and draws no fictional travel line', () => {
  const s = duet()
  const a = normalizeSpatialPrevis(setCameraCut(s, 'camera-0', true), s.projectId)
  const before = sampleTrack(a.camera.keyframes, 6 - 1 / 24)
  assert.deepEqual(before.position, s.camera.keyframes[0]!.position)
  assert.equal(before.timeSec, 6 - 1 / 24)
  assert.deepEqual(sampleTrack(a.camera.keyframes, 6).position, s.camera.keyframes[1]!.position)
  assert.deepEqual(cameraPathSegments(a, buildActorRoute(s.actor.keyframes)).map(path => path.length), [1, 2])
  const moved = applyCameraMove(a, 'camera-0', 'follow')
  assert.equal(moved.camera.keyframes[0]?.cutToNext, undefined)
  const cut = setCameraCut(moved, 'camera-0', true)
  assert.equal(cut.camera.followActor, false)
  assert.equal(cut.camera.keyframes[0]?.moveId, undefined)
  assert.deepEqual(cut.camera.keyframes[1], a.camera.keyframes[1])
  assert.deepEqual(sampleFollowCameraFrame(cut, 4, { x: 5, y: 0, z: 2 }).target, s.camera.keyframes[0]?.target)
  assert.deepEqual(setCameraCut(cut, 'camera-0', false).camera, s.camera)
})

test('two-shot and reverse angles keep both speakers on the same screen sides with a foreground shoulder', () => {
  const s = duet()
  for (const view of ['wide', 'overA', 'overB'] as const) {
    const next = dialogueAngle(s, 'camera-1-mid', view)
    assert.equal(next.actor, s.actor)
    assert.equal(next.partner, s.partner)
    assert.equal(next.camera.keyframes[0], s.camera.keyframes[0])
    assert.equal(next.camera.keyframes[2], s.camera.keyframes[2])
    const f = next.camera.keyframes[1]!
    const lens = new PerspectiveCamera(cameraVerticalFovDegrees(f.focalLengthMm, 16 / 9), 16 / 9, .01, 100)
    lens.position.copy(f.position)
    lens.lookAt(f.target.x, f.target.y, f.target.z)
    lens.updateMatrixWorld()
    const project = (x: number, y: number) => new Vector3(x, y, 1).project(lens)
    const a = project(-1, 1.45), b = project(1, 1.45)
    assert.ok(a.x < 0 && b.x > 0 && a.x > -1 && b.x < 1, JSON.stringify({a,b}))
    if (view === 'wide') {
      assert.ok(Math.abs(project(-1, 0).y) < 1 && Math.abs(project(1, 1.8).y) < 1)
    } else {
      const [near, far] = view === 'overA' ? [a,b] : [b,a]
      assert.ok(Math.abs(near.x) > .5 && Math.abs(far.x) < .5)
      assert.ok(Math.abs(project(view === 'overA' ? 1 : -1, 1.8).y) < 1)
    }
  }
})

test('a two-person rehearsal is staged separately and holds both reaction shots until their cuts', async () => {
  const { dialogueRehearsal } = await import('./dialogue')
  const { sampleActorPerformance } = await import('./actor-performance')
  const original = createDefaultSpatialPrevis('p')
  for (const durationSec of [12, 30]) {
    const source = { ...original, durationSec }
    const before = structuredClone(source)
    const staged = dialogueRehearsal(source)
    assert.deepEqual(source, before)
    assert.equal(firstOverlap(staged), undefined)
    assert.equal(staged.durationSec, durationSec)
    assert.deepEqual(staged.camera.keyframes.map(k => k.timeSec), [0, durationSec / 3, durationSec * 2 / 3])
    const a = buildActorRoute(staged.actor.keyframes)
    const b = buildActorRoute(staged.partner!.keyframes)
    for (const route of [a,b]) {
      assert.equal(sampleActorPerformance(route, 1).action, 'walk-cycle')
      assert.deepEqual(sampleActorPerformance(route, durationSec / 3).frame.position, sampleActorPerformance(route, durationSec).frame.position)
    }
    const speech = sampleActorPerformance(b, durationSec / 3 + .85)
    const reply = sampleActorPerformance(a, durationSec * 2 / 3 + .5)
    assert.equal(speech.action, 'gesture')
    assert.ok(speech.pose.joints['lowerarm01.R']![0] > 0.3)
    assert.equal(reply.action, 'nod')
    assert.ok(reply.pose.joints['head']![0] > .1)
    assert.equal(reply.frame.headingDeg, 90)
    assert.equal(speech.frame.headingDeg, -90)
    const final = sampleTrack(staged.camera.keyframes, durationSec)
    assert.deepEqual(final.position, staged.camera.keyframes[2]!.position)
  }
})

test('intentional shoulder framing passes 24 fps review and a reaction never starts before its cue', async () => {
  const { dialogueRehearsal } = await import('./dialogue')
  const { inspectBlocking } = await import('./director-review')
  const { sampleActorPerformance } = await import('./actor-performance')
  const s = dialogueRehearsal(createDefaultSpatialPrevis('pair'))
  assert.deepEqual(inspectBlocking(s, 24), [])
  const b = buildActorRoute(s.partner!.keyframes)
  assert.equal(sampleActorPerformance(b, 3.9).action, 'idle')
  assert.equal(sampleActorPerformance(b, 6).action, 'idle')
})
