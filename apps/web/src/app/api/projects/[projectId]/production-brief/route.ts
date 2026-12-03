import { NextRequest } from 'next/server'
import { getCurrentUser } from '@/lib/auth/current-user'
import { db } from '@/lib/db'
import { jsonError, jsonOk, safeErrorMessage } from '@/lib/api/json-response'
import { requireProjectWriteAccess } from '@/lib/delivery/service'

export const dynamic = 'force-dynamic'

type RouteContext = { params: { projectId: string } }

const FIELDS = ['targetAudience', 'deliverables', 'references', 'styleNotes', 'rightsNotes'] as const
type Brief = Record<(typeof FIELDS)[number], string>

function parseBrief(input: unknown): Brief | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const value = input as Record<string, unknown>
  if (Object.keys(value).some((key) => !(FIELDS as readonly string[]).includes(key))) return null
  const brief = {} as Brief
  for (const key of FIELDS) {
    const field = value[key]
    if (typeof field !== 'string' || field.length > 4000) return null
    brief[key] = field.trim()
  }
  return brief
}

export async function GET(_request: NextRequest, { params }: RouteContext) {
  try {
    const user = await getCurrentUser()
    if (!user) return jsonError('UNAUTHORIZED', '请先登录。', 401)
    const project = await requireProjectWriteAccess(params.projectId, user.id)
    if (!project) return jsonError('PROJECT_NOT_FOUND', '项目不存在。', 404)
    if (project === 'FORBIDDEN') return jsonError('FORBIDDEN', '无权访问该项目。', 403)
    const row = await db.project.findUnique({ where: { id: params.projectId }, select: { productionBrief: true } })
    return jsonOk({ productionBrief: row?.productionBrief ?? null })
  } catch (error) {
    console.error('[production-brief] failed to load', { projectId: params.projectId, error })
    return jsonError('PRODUCTION_BRIEF_LOAD_FAILED', safeErrorMessage(error, '读取制作简报失败。'), 500)
  }
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await getCurrentUser()
    if (!user) return jsonError('UNAUTHORIZED', '请先登录。', 401)
    const project = await requireProjectWriteAccess(params.projectId, user.id)
    if (!project) return jsonError('PROJECT_NOT_FOUND', '项目不存在。', 404)
    if (project === 'FORBIDDEN') return jsonError('FORBIDDEN', '无权访问该项目。', 403)

    let body: { productionBrief?: unknown }
    try { body = await request.json() as typeof body } catch {
      return jsonError('VALIDATION_FAILED', '无效的 JSON 请求。', 400)
    }
    const brief = parseBrief(body.productionBrief)
    if (!brief) return jsonError('VALIDATION_FAILED', '制作简报字段不完整或格式无效。', 400)
    const updated = await db.project.update({
      where: { id: params.projectId },
      data: { productionBrief: brief },
      select: { productionBrief: true },
    })
    return jsonOk({ productionBrief: updated.productionBrief })
  } catch (error) {
    console.error('[production-brief] failed to save', { projectId: params.projectId, error })
    return jsonError('PRODUCTION_BRIEF_SAVE_FAILED', safeErrorMessage(error, '保存制作简报失败。'), 500)
  }
}
