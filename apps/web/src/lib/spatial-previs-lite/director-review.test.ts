import assert from 'node:assert/strict'
import test from 'node:test'
import { buildSpatialVideoDraft } from './director-instructions'
import { inspectBlocking, inspectFrame, projectVideoChoices, reviewLinks } from './director-review'
import { createDefaultSpatialPrevis } from './state'

test('five-second drafts clip and rebase keyframes without editing the project', () => {
  const state = createDefaultSpatialPrevis('project')
  state.actor.keyframes[1]!.actionClipId = 'dance'
  state.camera.keyframes[1]!.moveId = 'pull-out'
  const before = JSON.stringify(state)
  const prompt = buildSpatialVideoDraft(state, 5)
  assert.match(prompt, /0\.0–1\.0 秒：人物沿地面路径自然行走/)
  assert.match(prompt, /1\.0–2\.4 秒：人物以身体重心/)
  assert.match(prompt, /2\.4–5\.0 秒：人物沿地面路径自然行走/)
  assert.match(prompt, /1\.0–5\.0 秒：摄影机平稳拉远/)
  assert.doesNotMatch(prompt, /12\.0/)
  assert.match(buildSpatialVideoDraft(state, 10), /2\.0–5\.0 秒：保持/)
  assert.equal(JSON.stringify(state), before)
})

test('blocking review finds the start of an out-of-frame interval in real camera space', () => {
  const state = createDefaultSpatialPrevis('project')
  assert.deepEqual(inspectBlocking(state), [])
  state.camera.keyframes.forEach(frame => { frame.target = { ...frame.position, z: frame.position.z + 1 } })
  const issues = inspectBlocking(state)
  assert.equal(issues.length, 1)
  assert.equal(issues[0]?.time, 0)
  assert.match(issues[0]!.label, /出画/)
})

test('sampled frames flag near-black or static material but ignore alpha and changed frames', () => {
  const black = new Uint8ClampedArray([0, 1, 0, 255])
  const bright = new Uint8ClampedArray([130, 120, 160, 255])
  assert.match(inspectFrame(black)!, /黑/)
  assert.equal(inspectFrame(bright, black), undefined)
  assert.match(inspectFrame(bright, bright)!, /静止/)
})

test('only video assets in the active project can become review or licensing links', () => {
  const asset = { id: 'a&b', projectId: 'p 1', type: 'VIDEO', name: 'A' }
  const videos = projectVideoChoices([asset, { ...asset, type: 'IMAGE' }, { ...asset, projectId: 'other' }, { ...asset, projectId: null }], 'p 1')
  assert.deepEqual(videos, [asset])
  assert.deepEqual(reviewLinks(asset), { delivery: '/projects/p%201/delivery?assetId=a%26b', licensing: '/assets/a%26b' })
})

function twoActors(x: number, z = 0) {
  const state = createDefaultSpatialPrevis('project')
  const mark = { ...state.actor.keyframes[1]!, timeSec: 0, actionClipId: 'idle' }
  state.actor.keyframes = [mark]
  state.camera.keyframes = [{
    ...state.camera.keyframes[0]!, position: { x: 0, y: 1, z: 2 }, target: { x: 0, y: 1, z: 0 },
  }]
  return { ...state, partner: { id: 'b', name: '乙', keyframes: [{ ...mark, position: { x, y: 0, z } }] } }
}

test('both actors use the same camera and only the affected actor gets the framing warning', () => {
  assert.deepEqual(inspectBlocking(twoActors(0.8)), [])
  const out = inspectBlocking(twoActors(3))
  assert.equal(out.length, 1)
  assert.match(out[0]!.label, /演员 B.*出画/)
  assert.doesNotMatch(out[0]!.label, /演员 A/)
  const near = inspectBlocking(twoActors(0, 1.8))
  assert.equal(near.length, 1)
  assert.match(near[0]!.label, /演员 B.*机位过近/)
})

test('a crossing warns once per approach without moving either track', () => {
  const state = twoActors(-1)
  const first = state.partner.keyframes[0]!
  state.partner.keyframes.push(
    { ...first, id: 'b1', timeSec: 6, position: { ...first.position, x: 1 } },
    { ...first, id: 'b2', timeSec: 12 },
  )
  const before = JSON.stringify(state)
  for (const fps of [4, 24] as const) {
    const issues = inspectBlocking(state, fps)
    assert.equal(issues.length, 2)
    assert.ok(issues.every(issue => issue.label.includes('间距过近')))
    assert.ok(issues[0]!.time > 1 && issues[0]!.time < 3)
    assert.ok(issues[1]!.time > 7 && issues[1]!.time < 9)
  }
  assert.equal(JSON.stringify(state), before)
})

test('simultaneous warnings share one time marker and sustained ones do not repeat', () => {
  const state = twoActors(0)
  state.camera.keyframes[0]!.target.z = 4
  const issues = inspectBlocking(state, 24)
  assert.equal(issues.length, 1)
  assert.equal(issues[0]!.time, 0)
  assert.match(issues[0]!.label, /演员 A.*出画.*演员 B.*出画.*间距过近/)
})

test('warns about a hidden performer without confusing occlusion with physical contact', () => {
  const hidden = inspectBlocking(twoActors(0, -1.5), 24)
  assert.deepEqual(hidden.map(i => i.time), [0])
  assert.match(hidden[0]!.label, /演员 A.*遮挡.*演员 B/)
  assert.doesNotMatch(hidden[0]!.label, /间距过近/)
  assert.match(inspectBlocking(twoActors(0, .8))[0]!.label, /演员 B.*遮挡.*演员 A/)
  assert.deepEqual(inspectBlocking(twoActors(.9, -1.5)), [])
})

test('review flags a rushed turn on the affected track and leaves a paced turn alone', () => {
  const state = twoActors(0.8)
  const start = { ...state.partner.keyframes[0]!, manualHeading: true, headingDeg: 0 }
  const turn = (timeSec: number) => {
    state.partner.keyframes = [start, { ...start, timeSec, headingDeg: 180, id: 'turn' }]
    return inspectBlocking(state).filter(issue => issue.label.includes('转身'))
  }
  assert.match(turn(0.5)[0]!.label, /演员 B.*1.5/)
  assert.deepEqual(turn(1.5), [])
})

test('automatic turns with a short stop are also flagged at the stop, not the following step', () => {
  const state = createDefaultSpatialPrevis('pivot')
  const [a, b, c] = state.actor.keyframes
  const stop = { ...b!, position: { x: 0, y: 0, z: 1 }, timeSec: 4, actionClipId: 'idle' }
  state.actor.keyframes = [a!, stop, { ...stop, id: 'return', timeSec: 4.5 }, { ...c!, position: a!.position }]
  const warnings = inspectBlocking(state, 24).filter(i => i.label.includes('转身'))
  assert.deepEqual(warnings.map(i => i.time), [4])
  assert.match(warnings[0]!.label, /1.5/)
})
