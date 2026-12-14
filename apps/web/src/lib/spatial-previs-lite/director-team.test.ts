import assert from 'node:assert/strict'
import test from 'node:test'
import { applyDirectorPlan, parseDirectorPlan, parseReviewNotes } from './director-plan'
import { inspectBlocking } from './director-review'
import { localRehearsal, mergeRolePlan, reviewRehearsal } from './director-team'
import { createDefaultSpatialPrevis, resizeSpatialPrevisDuration } from './state'
import { isActorSeatPosition } from './room-layout'

test('free rehearsal stages the seat, budgets the hold, frames the actual actor and leaves the project intact', () => {
  for (const duration of [5, 12, 30]) {
    const state = resizeSpatialPrevisDuration(createDefaultSpatialPrevis('p'), duration)
    const snapshot = JSON.stringify(state)
    const plan = parseDirectorPlan(JSON.stringify(localRehearsal(state, '沙发落座', '联合编排')), duration)
    const draft = applyDirectorPlan(state, plan)
    const seated = draft.actor.keyframes.findIndex(frame => frame.actionClipId === 'sit-down')
    assert.ok(seated > 0)
    const frame = draft.actor.keyframes[seated]!
    assert.ok(isActorSeatPosition(frame.position))
    assert.ok(frame.timeSec <= duration - 1)
    assert.ok(frame.timeSec <= 4, "a long shot must not stretch a short approach into slow motion")
    assert.equal(draft.actor.keyframes.at(-1)!.actionClipId, 'sit-down')
    assert.equal(draft.camera.followActor, true)
    assert.equal(draft.camera.keyframes[seated]!.target.x, frame.position.x)
    assert.ok(draft.camera.keyframes[seated]!.target.y < 1)
    assert.deepEqual(inspectBlocking(draft), [])
    assert.equal(JSON.stringify(state), snapshot)
  }
})

test('motion budget uses routed distances, retains manual heading and leaves an untouched track unselected', () => {
  const state = createDefaultSpatialPrevis('p')
  const middle = state.actor.keyframes[1]!
  middle.manualHeading = true
  middle.position = { x: -1.8, y: 0, z: 1 }
  const plan = localRehearsal(state, '走位跟拍', '仅改人物')
  assert.equal(plan.camera, undefined)
  assert.ok(plan.actor!.keyframes[1]!.timeSec < 6)
  assert.equal(plan.actor!.keyframes[1]!.manualHeading, true)
  assert.equal(applyDirectorPlan(state, plan).camera, state.camera)
  const camera = localRehearsal(state, '沙发落座', '仅改机位')
  assert.equal(camera.actor, undefined)
  assert.equal(camera.camera!.keyframes[1]!.target.x, middle.position.x)
  assert.equal(applyDirectorPlan(state, camera).actor, state.actor)
})

test('role retry respects the edited other track and refuses unexpected role payloads', () => {
  const state = createDefaultSpatialPrevis('p')
  const original = localRehearsal(state, '沙发落座', '联合编排')
  original.camera!.keyframes[1]!.focalLengthMm = 48
  const incoming = localRehearsal(state, '走位跟拍', '联合编排')
  const updated = mergeRolePlan(original, incoming, '动作指导')
  assert.equal(updated.camera, original.camera)
  assert.equal(updated.actor, incoming.actor)
  assert.equal(mergeRolePlan(original, incoming, '摄影指导').actor, original.actor)
  assert.throws(() => mergeRolePlan(original, { ...incoming, actor: undefined }, '动作指导'), /未返回/)
})

test('independent review reports changed framing and never accepts a track as commentary', () => {
  const state = createDefaultSpatialPrevis('p')
  const plan = localRehearsal(state, '走位跟拍', '联合编排')
  const draft = applyDirectorPlan(state, plan)
  assert.deepEqual(reviewRehearsal(plan, draft, 4).blocking, [])
  draft.camera.keyframes[0]!.target.z = draft.camera.keyframes[0]!.position.z + 1
  draft.camera.keyframes[0]!.target.x = draft.camera.keyframes[0]!.position.x
  const report = reviewRehearsal(plan, draft, 24)
  assert.equal(report.blocking[0]?.time, 0)
  assert.match(report.blocking[0]!.label, /出画/)
  const notes = { version: 1, explanation: '请检查开场的构图。', warnings: ['0 秒主体出画'] }
  assert.deepEqual(parseReviewNotes(JSON.stringify(notes)), notes)
  assert.throws(() => parseReviewNotes(JSON.stringify(plan)), /轨迹/)
  assert.throws(() => parseReviewNotes(JSON.stringify({ ...notes, warnings: [1] })))
  assert.throws(() => parseReviewNotes('invalid'))
})

test('a lone mark can still be framed without requiring a second manual point', () => {
  const state = createDefaultSpatialPrevis('p')
  state.actor.keyframes = [state.actor.keyframes[1]!]
  const plan = parseDirectorPlan(JSON.stringify(localRehearsal(state, '走位跟拍', '联合编排')), 12)
  assert.deepEqual(plan.actor!.keyframes.map(frame => frame.timeSec), [0, 12])
  assert.ok(plan.actor!.keyframes.every(frame => frame.actionClipId !== 'walk-cycle'))
  assert.deepEqual(inspectBlocking(applyDirectorPlan(state, plan)), [])
})

test('frame-rate inspection catches a brief framing loss between quarter-second samples', () => {
  const state = createDefaultSpatialPrevis('p')
  const first = state.camera.keyframes[0]!
  const wrong = { ...first, id: 'lost', timeSec: 0.125, target: { ...first.position, z: first.position.z + 1 } }
  state.camera.keyframes.splice(1, 0, wrong, { ...first, id: 'resume', timeSec: 0.25 })
  assert.deepEqual(inspectBlocking(state, 4), [])
  const issues = inspectBlocking(state, 24)
  assert.ok(issues.some(issue => issue.time > 0 && issue.time <= 0.125 && issue.label.includes('出画')))
})
