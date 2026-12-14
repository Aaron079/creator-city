import assert from 'node:assert/strict'
import test from 'node:test'
import { actorLabel, actorTracks, castTracks, createDefaultSpatialPrevis, normalizeSpatialPrevis, resizeSpatialPrevisDuration } from './state'
import { firstCastConflict, firstOverlap } from './actor-routing'
import { insertActorKeyframe, patchActorKeyframe, removeActorKeyframe } from './editing'
import { addPerformer, removePerformer } from './supporting-actor'

const group = () => {
  const state = createDefaultSpatialPrevis('cast')
  for (const track of ['partner', 'third', 'fourth'] as const) {
    state[track] = { ...structuredClone(state.actor), id: track, name: '角色 ' + track }
  }
  return state
}

test('sparse cast identity, speaker, gaze and focus survive save and duration changes', () => {
  const state = group()
  delete state.partner
  state.actor.keyframes[0]!.lookAt = 'fourth'
  state.camera.keyframes[1]!.focus = 'third'
  state.camera.keyframes[2]!.focus = 'all'
  state.lines = [{ speaker: 'fourth', text: '我在这里。', timeSec: 6 }]
  const saved = normalizeSpatialPrevis(JSON.parse(JSON.stringify(state)), 'cast')
  assert.deepEqual(saved, state)
  assert.deepEqual(castTracks(saved), ['actor', 'third', 'fourth'])
  assert.deepEqual(actorTracks.map(actorLabel), ['演员 A', '演员 B', '演员 C', '演员 D'])
  const long = resizeSpatialPrevisDuration(saved, 30)
  assert.equal(long.third!.keyframes[1]!.timeSec, 15)
  assert.equal(long.fourth!.keyframes[2]!.timeSec, 30)
  assert.deepEqual(long.lines, [{ ...state.lines[0], timeSec: 15 }])
})

test('invalid cast members and dangling references cannot be restored by adding another actor', () => {
  const raw = group()
  raw.partner!.id = raw.actor.id
  raw.fourth!.keyframes = []
  raw.actor.keyframes[0]!.lookAt = 'partner'
  raw.actor.keyframes[1]!.lookAt = 'actor'
  raw.camera.keyframes[0]!.focus = 'fourth'
  const lines = [
    { speaker: 'third', text: '才刚到。', timeSec: 9 },
    { speaker: 'partner', text: '不属于这里。', timeSec: 2 },
    { speaker: 'constructor', text: '无效', timeSec: 3 },
    { speaker: 'third', text: '  ', timeSec: 4 },
    { speaker: 'third', text: '超时', timeSec: 13 },
    { speaker: 'actor', text: '你来了？', timeSec: 6 },
  ]
  const saved = normalizeSpatialPrevis({ ...raw, lines }, 'cast')
  assert.deepEqual(castTracks(saved), ['actor', 'third'])
  assert.deepEqual(saved.lines, [lines[5], lines[0]])
  assert.ok(saved.actor.keyframes.every(frame => !frame.lookAt))
  assert.equal(saved.camera.keyframes[0]!.focus, undefined)
})

test('removing B clears only B dependencies and keeps C and D independent', () => {
  const state = group()
  state.actor.keyframes[0]!.lookAtPartner = true
  state.actor.keyframes[1]!.lookAt = 'third'
  state.camera.keyframes[0]!.focus = 'partner'
  state.camera.keyframes[1]!.focus = 'fourth'
  state.lines = [
    { speaker: 'partner', text: '是。', timeSec: 2 },
    { speaker: 'third', text: '好。', timeSec: 4 },
  ]
  state.interaction = { kind: 'carry', startSec: 2, endSec: 6 }
  const before = structuredClone(state)
  const next = removePerformer(state, 'partner')
  assert.deepEqual(state, before)
  assert.equal(next.interaction, undefined)
  assert.equal(next.partner, undefined)
  assert.equal(next.third, state.third)
  assert.equal(next.fourth, state.fourth)
  assert.equal(next.actor.keyframes[0]!.lookAtPartner, undefined)
  assert.equal(next.actor.keyframes[1]!.lookAt, 'third')
  assert.equal(next.camera.keyframes[0]!.focus, undefined)
  assert.equal(next.camera.keyframes[1]!.focus, 'fourth')
  assert.deepEqual(next.lines, state.lines.slice(1))
  assert.equal(removePerformer(next, 'partner'), next)
})

test('new actors clear earlier routes and adding, editing or deleting one mark affects only that track', () => {
  let state = createDefaultSpatialPrevis('cast')
  state.actor.id = 'actor-3'
  for (const track of ['partner', 'third', 'fourth'] as const) {
    const next = addPerformer(state, track)
    assert.ok(next[track])
    assert.equal(addPerformer(next, track), next)
    assert.equal(firstOverlap(next), undefined)
    for (const old of castTracks(state)) assert.equal(next[old], state[old])
    state = next
  }
  assert.equal(new Set(castTracks(state).map(track => state[track]!.id)).size, 4)
  const mark = insertActorKeyframe(state, 'custom', 4, 'third')
  const edited = patchActorKeyframe(mark, 'custom', { lookAt: 'fourth', actionClipId: 'gesture' }, 'third')
  assert.equal(edited.third!.keyframes[1]!.lookAt, 'fourth')
  assert.equal(edited.fourth, state.fourth)
  assert.deepEqual(removeActorKeyframe(edited, 'custom', 'third'), state)
})

test('the first conflict can be between two secondary actors between clear marks without B', () => {
  const state = group()
  delete state.partner
  state.actor.keyframes.forEach(k => { k.position = { x: -3, y: 0, z: 2 } })
  state.third!.keyframes.forEach(k => { k.position = { x: 0, y: 0, z: 1 } })
  state.fourth!.keyframes.forEach((k, i) => { k.position = { x: i ? 2 : -2, y: 0, z: 1 } })
  const conflict = firstCastConflict(state)
  assert.deepEqual(conflict?.tracks, ['third', 'fourth'])
  assert.ok(conflict && conflict.time > 0 && conflict.time < 6)
  assert.equal(firstOverlap(state), conflict.time)
})

test('three actors can take independent sofa seats after B is removed', () => {
  let state = group()
  delete state.partner
  for (const [track, x] of [['actor', -2.75], ['third', -3.4], ['fourth', -2.1]] as const) {
    const actor = state[track]!
    actor.keyframes = [{ ...actor.keyframes[0]!, position: { x, y: 0, z: 1 }, actionClipId: 'idle' }]
  }
  for (const track of castTracks(state)) {
    state = patchActorKeyframe(state, state[track]!.keyframes[0]!.id, { actionClipId: 'sit-down' }, track)
  }
  assert.equal(new Set(castTracks(state).map(track => state[track]!.keyframes[0]!.position.x)).size, 3)
  assert.equal(firstCastConflict(state), undefined)
})

test('fast crossing between two adjacent video frames still identifies the pair', () => {
  const state = group()
  delete state.partner
  delete state.fourth
  state.actor.keyframes.forEach(k => { k.position = { x: 0, y: 0, z: 1 } })
  state.third!.keyframes = state.third!.keyframes.slice(0, 2).map((frame, i) => ({
    ...frame, timeSec: i / 24, position: { x: i ? 1 : -1, y: 0, z: 1 },
  }))
  const conflict = firstCastConflict(state)
  assert.deepEqual(conflict?.tracks, ['actor', 'third'])
  assert.ok(conflict && conflict.time > 0 && conflict.time < 1 / 24)
})

test('repeated mark IDs from an imported role do not break subsequent editing', () => {
  const raw = group()
  raw.third!.keyframes[0]!.id = raw.third!.keyframes[1]!.id
  const state = normalizeSpatialPrevis(raw, 'cast')
  assert.equal(state.third!.keyframes.length, 3)
  const edited = patchActorKeyframe(state, state.third!.keyframes[1]!.id, { lookAt: 'partner' }, 'third')
  assert.deepEqual(edited.third!.keyframes.map(k => k.lookAt), [undefined, 'partner', undefined])
})
