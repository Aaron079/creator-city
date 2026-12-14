import assert from 'node:assert/strict'
import test from 'node:test'
import { buildActorRoute, firstOverlap } from './actor-routing'
import { buildSpatialVideoDraft } from './director-instructions'
import { directorContext } from './director-plan'
import { inspectBlocking } from './director-review'
import { createDefaultSpatialPrevis, normalizeSpatialPrevis, resizeSpatialPrevisDuration } from './state'
import { interactionIssue, interactionRehearsal, sampleEnsemble } from './interaction'

test('relationship rehearsals are isolated, use two separate adult tracks and preserve contact timing on reload', () => {
  const state = createDefaultSpatialPrevis('p')
  const original = structuredClone(state)
  for (const kind of ['shake', 'carry', 'embrace'] as const) {
    const take = interactionRehearsal(state, kind)
    assert.equal(firstOverlap(take), undefined)
    assert.equal(interactionIssue(take), undefined)
    assert.deepEqual(inspectBlocking(take, 24), [])
    const saved = normalizeSpatialPrevis(JSON.parse(JSON.stringify(take)), 'p')
    assert.deepEqual(saved.interaction, { kind, startSec: 3, endSec: 7 })
    assert.equal(saved.actor.keyframes[1]!.lookAtPartner, true)
    assert.deepEqual(resizeSpatialPrevisDuration(saved, 30).interaction, { kind, startSec: 7.5, endSec: 17.5 })
    assert.equal(JSON.parse(directorContext(saved)).interaction.kind, kind)
    const brief = interactionRehearsal({ ...state, durationSec: 5 }, kind)
    assert.ok(brief.camera.keyframes.every(k => k.timeSec <= 5))
    assert.equal(interactionIssue(brief), undefined)
  }
  assert.deepEqual(state, original)
})

test('malformed and orphaned pairs cannot activate a cue or add one on an old project', () => {
  const initial = createDefaultSpatialPrevis('p')
  const take = interactionRehearsal(initial, 'shake')
  for (const interaction of [null, 0, {kind:'bogus',startSec:1,endSec:3}, {kind:'carry',startSec:5,endSec:2}, {kind:'shake',startSec:1,endSec:13}]) {
    assert.equal(normalizeSpatialPrevis({ ...take, interaction }, 'p').interaction, undefined)
  }
  assert.equal(normalizeSpatialPrevis({ ...initial, interaction: take.interaction }, 'p').interaction, undefined)
})

test('a displaced participant pauses the interaction and review identifies why without forcing either body', () => {
  const take = interactionRehearsal(createDefaultSpatialPrevis('p'), 'carry')
  take.partner!.keyframes[1]!.position.x += 1
  const before = structuredClone(take)
  assert.ok(interactionIssue(take))
  assert.ok(inspectBlocking(take).some(i => i.label.includes('递盒')))
  assert.doesNotMatch(buildSpatialVideoDraft(take,2.5), /递盒|接过盒子/)
  assert.deepEqual(take, before)
})

test('one prop follows the giver and receiver, including seek, without teleporting at transfer', () => {
  const take = interactionRehearsal(createDefaultSpatialPrevis('p'), 'carry')
  const a = buildActorRoute(take.actor.keyframes), b = buildActorRoute(take.partner!.keyframes)
  const sample = (time: number) => sampleEnsemble(a, b, time, take.interaction)
  const start = sample(0), middle = sample(5), end = sample(12)
  assert.ok(start.prop!.position.x < -1 && end.prop!.position.x > 0.5)
  assert.ok(Math.abs(middle.prop!.position.x) < 0.001)
  let previous = start.prop!.position
  for (let f = 0; f <= 288; f++) {
    const pos = sample(f/24).prop!.position
    assert.ok(Math.hypot(pos.x - previous.x,pos.y - previous.y,pos.z - previous.z) < .065)
    previous = pos
  }
  assert.deepEqual(sample(5),middle)
})

test('five-second prompts follow the actual ownership beat and suppress conflicting idle instructions', () => {
  const take = interactionRehearsal(createDefaultSpatialPrevis('p'), 'carry')
  const prompt = buildSpatialVideoDraft(take,2.5)
  assert.match(prompt,/0.5–4.5 秒.*递盒/)
  assert.match(prompt,/2.5 秒.*接过/)
  assert.doesNotMatch(prompt,/手臂放松下垂/)
  assert.match(buildSpatialVideoDraft(take,8),/演员 B.*持盒/)
  assert.doesNotMatch(buildSpatialVideoDraft(take,8), /递盒|接过/)
  for(const [kind,label] of [['shake','握手'],['embrace','拥抱']] as const) {
    const s = interactionRehearsal(take,kind)
    assert.ok(buildSpatialVideoDraft(s,2.5).includes(label))
    assert.ok(!buildSpatialVideoDraft(s,8).includes(label))
  }
})

test('a split cut does not repeat the approach or release before the contact beat', () => {
  for (const kind of ['shake','embrace'] as const) {
    const take = interactionRehearsal(createDefaultSpatialPrevis('p'),kind)
    assert.doesNotMatch(buildSpatialVideoDraft(take,0),/松开|松手|分开/)
    assert.doesNotMatch(buildSpatialVideoDraft(take,5),/靠近|相向站定|伸出/)
    assert.match(buildSpatialVideoDraft(take,5),/松开|松手|分开/)
  }
})

test('the embrace keeps moving through the hold and the two actors respond at different times', () => {
  const take = interactionRehearsal(createDefaultSpatialPrevis('p'), 'embrace')
  const a = buildActorRoute(take.actor.keyframes), b = buildActorRoute(take.partner!.keyframes)
  const sample = (time: number) => sampleEnsemble(a,b,time,take.interaction)
  const mid = sample(5)
  assert.notDeepEqual(mid.actor.pose.joints.head, mid.partner!.pose.joints.head)
  for (const f of [108,114,120,126,132]) {
    assert.notDeepEqual(sample(f/24).actor.pose.joints.head, sample((f+1)/24).actor.pose.joints.head)
  }
})
