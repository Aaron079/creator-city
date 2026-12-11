import assert from 'node:assert/strict'
import test from 'node:test'
import { buildSpatialDirectorPrompt } from './director-instructions'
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
