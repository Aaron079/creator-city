/**
 * Unit tests for global-providers/openaiText.ts
 * Run: cd apps/web && node_modules/.bin/tsx --test src/lib/global-providers/openaiText.test.ts
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { buildSystemPrompt, generateOpenAITextAgent } from './openaiText'

describe('buildSystemPrompt', () => {
  test('generic mode returns generic prompt', () => {
    const prompt = buildSystemPrompt('generic')
    assert.ok(prompt.includes('Creator City'), 'should mention Creator City')
    assert.ok(prompt.length > 10, 'should be non-trivial')
  })

  test('prompt_optimize mode returns prompt optimization instruction', () => {
    const prompt = buildSystemPrompt('prompt_optimize')
    assert.ok(prompt.includes('Prompt'), 'should mention Prompt')
    assert.ok(prompt.includes('版权') || prompt.includes('IP'), 'should mention IP/copyright restriction')
  })

  test('storyboard mode returns storyboard instruction', () => {
    const prompt = buildSystemPrompt('storyboard')
    assert.ok(prompt.includes('镜头') || prompt.includes('分镜'), 'should mention storyboard/shots')
  })

  test('asset_analysis mode returns analysis instruction', () => {
    const prompt = buildSystemPrompt('asset_analysis')
    assert.ok(prompt.includes('素材') || prompt.includes('分析'), 'should mention analysis')
  })

  test('spatial_director mode returns fixed structured planning rules', () => {
    const prompt = buildSystemPrompt('spatial_director')
    assert.ok(prompt.includes('纯 JSON'))
    assert.ok(prompt.includes('摄影机'))
    assert.ok(prompt.includes('actionClipId'))
    assert.ok(prompt.includes('walk-cycle'))
    assert.ok(prompt.includes('moveId'))
    assert.ok(prompt.includes('摄影指导'))
  })

  test('spatial roles receive distinct fixed briefs with independent track or notes contracts', () => {
    const actor = buildSystemPrompt('spatial_director', '动作指导')
    const camera = buildSystemPrompt('spatial_director', '摄影指导')
    const review = buildSystemPrompt('spatial_director', '审片')
    assert.match(actor, /只返回人物轨迹/)
    assert.match(camera, /只返回摄影机轨迹/)
    assert.match(review, /禁止返回轨迹/)
    assert.doesNotMatch(review, /keyframes/)
    assert.equal(buildSystemPrompt('generic', '审片'), buildSystemPrompt('generic'))
  })

  test('spatial_director ignores a client supplied system prompt', async () => {
    const originalKey = process.env.OPENAI_API_KEY
    const originalFetch = globalThis.fetch
    process.env.OPENAI_API_KEY = 'test-key'
    globalThis.fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: string }> }
      assert.notEqual(body.messages[0]?.content, 'client override')
      assert.ok(body.messages[0]?.content.includes('空间预演导演 Agent'))
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }), { status: 200 })
    }
    try {
      await generateOpenAITextAgent({ prompt: 'plan', mode: 'spatial_director', systemPrompt: 'client override' })
    } finally {
      globalThis.fetch = originalFetch
      if (originalKey === undefined) delete process.env.OPENAI_API_KEY
      else process.env.OPENAI_API_KEY = originalKey
    }
  })

  test('undefined mode returns generic prompt', () => {
    const prompt = buildSystemPrompt(undefined)
    assert.ok(prompt.includes('Creator City'), 'should fall through to generic')
  })
})
