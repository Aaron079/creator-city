import assert from 'node:assert/strict'
import test from 'node:test'
import { buildSpatialDirectorPrompt, buildSpatialVideoDraft } from './director-instructions'
import { createDefaultSpatialPrevis } from './state'

test('adds timed actor actions and camera language after the original creator prompt', () => {
  const state = createDefaultSpatialPrevis('project-1')
  state.actor.keyframes[0]!.actionClipId = 'walk-cycle'
  state.actor.keyframes[1]!.actionClipId = 'sit-down'
  state.camera.keyframes[0]!.moveId = 'push-in'

  const prompt = buildSpatialDirectorPrompt('A quiet conversation in a living room.', state)

  assert.ok(prompt.startsWith('A quiet conversation in a living room.'))
  assert.match(prompt, /0\.0–6\.0 秒：人物沿地面路径自然行走/)
  assert.match(prompt, /从当前点沿地面向右、向后到下一点/)
  assert.match(prompt, /6\.0–12\.0 秒：人物减速靠近座位/)
  assert.match(prompt, /摄影机缓慢推近/)
  assert.match(prompt, /具体执行取决于视频模型/)
})

test('does not append spatial context for an empty creator prompt and empty action track', () => {
  const state = createDefaultSpatialPrevis('project-1')
  state.actor.keyframes.forEach((frame) => { frame.actionClipId = null })
  state.camera.keyframes.forEach((frame) => { delete frame.moveId })

  assert.equal(buildSpatialDirectorPrompt('Creator prompt', state), 'Creator prompt')
})

test('two performers have independent cut timing, one lens track and no instructions outside the cut', () => {
  const state = createDefaultSpatialPrevis('project')
  state.camera.keyframes[0]!.moveId = 'push-in'
  const mark = state.actor.keyframes[1]!
  const paired = { ...state, partner: { id: 'b', name: '乙', keyframes: [
    { ...mark, id: 'b0', timeSec: 0, actionClipId: 'idle' },
    { ...mark, id: 'b1', timeSec: 8, actionClipId: 'dance' },
    { ...mark, id: 'b2', timeSec: 12, actionClipId: 'combat' },
  ] } }
  const before = JSON.stringify(paired)
  const prompt = buildSpatialVideoDraft(paired, 5)
  assert.match(prompt, /演员 A[^\n]*自然行走/)
  assert.match(prompt, /演员 B · 0\.0–3\.0 秒.*自然站姿/)
  assert.match(prompt, /演员 B · 3\.0–5\.0 秒.*舞蹈/)
  assert.doesNotMatch(prompt, /护身架势|8\.0–|12\.0/)
  assert.equal(prompt.match(/摄影机缓慢推近/g)?.length, 1)
  assert.match(prompt, /水平距演员 A/)
  assert.equal(JSON.stringify(paired), before)
})

test('a stationary second performer with no manual action is still included in ordinary prompts', () => {
  const state = createDefaultSpatialPrevis('project')
  const paired = { ...state, partner: { id: 'b', name: '乙', keyframes: [{ ...state.actor.keyframes[1]!, timeSec: 0 }] } }
  const prompt = buildSpatialDirectorPrompt('双人戏', paired)
  assert.match(prompt, /演员 A[^\n]*自然行走/)
  assert.match(prompt, /演员 B[^\n]*自然站姿/)
})

test('cut holds the outgoing camera until the next mark, overriding a stale dolly move', () => {
  const state = createDefaultSpatialPrevis('project')
  const first = state.camera.keyframes[0]!
  first.cutToNext = true
  first.moveId = 'push-in'
  const prompt = buildSpatialVideoDraft(state, 5)
  assert.match(prompt, /0\.0–1\.0 秒.*保持机位.*1\.0 秒.*切换/)
  assert.doesNotMatch(prompt, /单镜头拍摄|摄影机缓慢推近/)
  const full = buildSpatialDirectorPrompt('调度', state)
  assert.match(full, /0\.0–6\.0 秒.*保持机位.*6\.0 秒.*切换/)
  assert.doesNotMatch(full, /摄影机缓慢推近/)
})

test('cuts on clip boundaries do not add another shot to a five-second draft', () => {
  const state = createDefaultSpatialPrevis('project')
  state.camera.keyframes[0]!.cutToNext = true
  state.camera.keyframes[1]!.focalLengthMm = 70
  for (const start of [0, 1]) {
    const before = buildSpatialVideoDraft(state, start)
    assert.match(before, /单镜头拍摄/)
    assert.match(before, /0\.0–5\.0 秒.*保持机位/)
    assert.doesNotMatch(before, /切换|70mm/)
  }
  const after = buildSpatialVideoDraft(state, 6)
  assert.match(after, /单镜头拍摄/)
  assert.doesNotMatch(after, /切换|保持机位/)
})
