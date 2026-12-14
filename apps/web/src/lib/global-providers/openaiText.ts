/**
 * OpenAI Text Agent — Global Provider
 *
 * Server-side only. Uses Chat Completions API (POST /v1/chat/completions).
 * Source: OpenAI OpenAPI spec v2.3.0 — https://github.com/openai/openai-openapi
 *
 * Endpoint:  https://api.openai.com/v1/chat/completions
 * Default model: gpt-4.1-mini (confirmed in OpenAI OpenAPI spec, enum list)
 * Response:  response.choices[0].message.content
 *
 * Auth: OPENAI_API_KEY (server-side env only, never exposed to client)
 */

import { ACTOR_ACTIONS } from '../spatial-previs-lite/actor-motion'
import { CAMERA_MOVE_OPTIONS } from '../spatial-previs-lite/camera-moves'
import type { GlobalTextAgentInput, GlobalTextAgentMode, GlobalTextAgentOutput } from './types'

const OPENAI_CHAT_ENDPOINT = 'https://api.openai.com/v1/chat/completions'
const DEFAULT_MODEL = 'gpt-4.1-mini'
const TIMEOUT_MS = 45_000
const MAX_TOKENS = 2048

function buildSystemPrompt(mode?: GlobalTextAgentMode, role?: GlobalTextAgentInput['spatialRole']): string {
  switch (mode) {
    case 'prompt_optimize':
      return '你是专业影视 Prompt 优化 Agent。保留用户原意，不添加受版权保护的 IP，不夸大，不改变主体身份。输出可直接用于图像/视频生成的 Prompt，语言简洁、画面感强。'
    case 'storyboard':
      return '你是专业分镜 Agent。把用户创意拆成镜头序列，每个镜头包含：景别、运动方式、画面描述、建议时长（秒）、声音建议。输出结构化的分镜列表，每个镜头编号。'
    case 'asset_analysis':
      return '你是素材分析 Agent。根据用户描述的素材或上下文，分析其用途、潜在风险、可接续生成方向。输出条目化分析，聚焦创作可行性。'
    case 'spatial_director': {
      const context = '输入轨道为采样点。actor 每行依次为秒、位置 XYZ、朝向角、动作。partner 是演员 B 的只读轨迹，格式同 actor，安排 A 和镜头时注意 B 的位置与视线。camera 每行依次为秒、位置 XYZ、目标 XYZ、焦距、运镜。cut 表示定机至下一点再切镜，对应输出 cutToNext 为 true 且省略 moveId。'
      if (role === '审片') return `你是独立的预演审片员。${context}
按时间检查走位速度、镜头距离、转向和构图连续性。仅根据点位给出可能的问题与修改建议，标注秒数，不声称看过视频。禁止返回轨迹。只返回纯 JSON {"version":1,"explanation":"审片结论","warnings":["时间与建议"]}。`
      const brief = role === '动作指导'
        ? '你是动作指导。只返回人物轨迹 actor。摄影机只作参考，依动作时长、落脚范围和家具位置安排走位及停顿。'
        : role === '摄影指导'
          ? '你是摄影指导。只返回摄影机轨迹 camera。按现有人物走位设计机位、目标、焦距和镜头衔接，保持人物在画。'
          : '你是 Creator City 的空间预演导演 Agent。提炼节奏，统筹动作指导的走位与摄影指导的构图，协调人物与摄影机。'
      const actor = { keyframes: [{ id: 'a', timeSec: 0, position: { x: 0, y: 0, z: 0 }, headingDeg: 0, actionClipId: null }] }
      const camera = { keyframes: [{ id: 'c', timeSec: 0, position: { x: 0, y: 2, z: 4 }, target: { x: 0, y: 1, z: 0 }, focalLengthMm: 35, moveId: 'pan' }] }
      const tracks = role === '动作指导' ? { actor } : role === '摄影指导' ? { camera } : { actor, camera }
      return `${brief} 在 explanation 中简述建议，问题放到 warnings，不要声称已应用方案。
${context}
必须只返回纯 JSON，不得使用 Markdown。结构为 ${JSON.stringify({ version: 1, explanation: '...', warnings: [], ...tracks })}。
仅输出用户要求改变的轨道。各轨道独立，2 到 8 个点，ID 唯一，从 0 到 durationSec，时间严格递增。动作和运镜作用于当前点到下一点的区间。actionClipId 只能为 null 或 ${ACTOR_ACTIONS.map((a) => a.id + '=' + a.label).join('、')}。moveId 可省略或选用 ${CAMERA_MOVE_OPTIONS.map((m) => m.id + '=' + m.label).join('、')}，必须用实际坐标、目标和焦距变化体现运镜。
演员 X 范围 -3.85 到 3.85，Y 为 0，Z 范围 -2.35 到 2.35，面向正 Z 为 0 度，正 X 为 90 度。沙发座位为 [-2.75,0,0.1]，餐桌位于 [2.25,0,-1.35]。机位 XZ 在 ±10 内，Y 在 0 到 10 内，目标 XZ 分别在 ±5 和 ±3.5 内，目标 Y 在 0 到 3.6 内，焦距 18 到 100 毫米。`
    }
    default:
      return '你是 Creator City 的创作助手，回答要结构化、简洁、可执行。'
  }
}

type OpenAIChatResponse = {
  id?: string
  model?: string
  choices?: Array<{
    message?: { content?: string | null }
    finish_reason?: string
  }>
  usage?: { prompt_tokens?: number; completion_tokens?: number }
}

export async function generateOpenAITextAgent(
  input: GlobalTextAgentInput,
): Promise<GlobalTextAgentOutput> {
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) {
    return {
      text: '',
      model: '',
      providerId: 'openai-text',
      providerRaw: { errorCode: 'OPENAI_API_KEY_MISSING', message: 'OPENAI_API_KEY is not configured.' },
    }
  }

  const model = process.env.OPENAI_TEXT_MODEL?.trim() || DEFAULT_MODEL

  const systemContent = input.mode === 'spatial_director'
    ? buildSystemPrompt(input.mode, input.spatialRole)
    : input.systemPrompt ?? buildSystemPrompt(input.mode)

  const userParts: string[] = [input.prompt]
  if (input.projectContext) userParts.push(`\n[项目背景]\n${input.projectContext}`)
  if (input.nodeContext) userParts.push(`\n[节点上下文]\n${input.nodeContext}`)
  const userContent = userParts.join('')

  const body = {
    model,
    messages: [
      { role: 'system', content: systemContent },
      { role: 'user', content: userContent },
    ],
    max_tokens: MAX_TOKENS,
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)

  let response: Response
  try {
    response = await fetch(OPENAI_CHAT_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
  } catch (err) {
    clearTimeout(timer)
    const isTimeout = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')
    return {
      text: '',
      model,
      providerId: 'openai-text',
      providerRaw: {
        errorCode: isTimeout ? 'OPENAI_REQUEST_TIMEOUT' : 'OPENAI_FETCH_FAILED',
        message: err instanceof Error ? err.message : String(err),
      },
    }
  }
  clearTimeout(timer)

  let raw: OpenAIChatResponse
  try {
    raw = await response.json() as OpenAIChatResponse
  } catch {
    return {
      text: '',
      model,
      providerId: 'openai-text',
      providerRaw: {
        errorCode: 'OPENAI_INVALID_RESPONSE',
        message: `OpenAI returned HTTP ${response.status} with non-JSON body`,
        upstreamStatus: response.status,
      },
    }
  }

  if (!response.ok) {
    const errBody = raw as Record<string, unknown>
    const errMsg = typeof (errBody as { error?: { message?: string } }).error?.message === 'string'
      ? (errBody as { error: { message: string } }).error.message
      : `OpenAI HTTP ${response.status}`
    const code =
      response.status === 401 || response.status === 403 ? 'OPENAI_AUTH_FAILED'
      : response.status === 429 ? 'OPENAI_RATE_LIMITED'
      : response.status === 404 ? 'OPENAI_MODEL_NOT_FOUND'
      : 'OPENAI_REQUEST_FAILED'
    return {
      text: '',
      model,
      providerId: 'openai-text',
      providerRaw: { errorCode: code, message: errMsg, upstreamStatus: response.status, raw: errBody },
    }
  }

  const text = raw.choices?.[0]?.message?.content ?? ''
  const resolvedModel = raw.model ?? model

  return {
    text,
    model: resolvedModel,
    providerId: 'openai-text',
    providerRaw: { id: raw.id, usage: raw.usage },
  }
}

export { buildSystemPrompt }
