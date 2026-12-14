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
