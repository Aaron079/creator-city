import { NextRequest } from 'next/server'
import type { Prisma } from '@prisma/client'
import { getCurrentUser } from '@/lib/auth/current-user'
import { db } from '@/lib/db'
import { getProjectAccess } from '@/lib/projects/ensure-active-project'
import { jsonError, jsonOk, safeErrorMessage } from '@/lib/api/json-response'

export const dynamic = 'force-dynamic'

type RouteContext = { params: { projectId: string; assetId: string } }
const STATUSES = new Set(['unknown', 'declared', 'restricted', 'expired'])

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await getCurrentUser()
    if (!user) return jsonError('UNAUTHORIZED', '请先登录。', 401)
    const access = await getProjectAccess(user.id, params.projectId)
    if (!access.canWrite) return jsonError('FORBIDDEN', '无权修改该项目。', 403)

    let body: Record<string, unknown>
    try { body = await request.json() as Record<string, unknown> } catch {
      return jsonError('VALIDATION_FAILED', '无效的 JSON 请求。', 400)
    }
    const allowed = new Set(['status', 'scope', 'territory', 'expiresAt', 'proofUrl', 'verification'])
    if (!body || Object.keys(body).some((key) => !allowed.has(key)) || body.verification !== 'user-declared') {
      return jsonError('VALIDATION_FAILED', '权利记录格式无效；验证状态只能是 user-declared。', 400)
    }
    if (!STATUSES.has(String(body.status)) || typeof body.scope !== 'string' || body.scope.length > 1000 ||
      typeof body.territory !== 'string' || body.territory.length > 500 || typeof body.proofUrl !== 'string' || body.proofUrl.length > 2000 ||
      (body.expiresAt !== null && typeof body.expiresAt !== 'string') ||
      (typeof body.expiresAt === 'string' && (!Number.isFinite(Date.parse(body.expiresAt)) || body.expiresAt.length > 40))) {
      return jsonError('VALIDATION_FAILED', '权利记录字段不完整或格式无效。', 400)
    }
    if (body.proofUrl) {
      try {
        if (!['http:', 'https:'].includes(new URL(body.proofUrl).protocol)) throw new Error('invalid protocol')
      } catch {
        return jsonError('VALIDATION_FAILED', '授权凭证必须使用 HTTP 或 HTTPS 链接。', 400)
      }
    }

    const asset = await db.asset.findFirst({
      where: { id: params.assetId, projectId: params.projectId },
      select: { id: true, metadataJson: true },
    })
    if (!asset) return jsonError('ASSET_NOT_FOUND', '项目素材不存在。', 404)
    const existing = asset.metadataJson && typeof asset.metadataJson === 'object' && !Array.isArray(asset.metadataJson)
      ? asset.metadataJson as Record<string, unknown>
      : {}
    const updated = await db.asset.update({
      where: { id: asset.id },
      data: {
        metadataJson: {
          ...existing,
          rightsRecord: {
            status: body.status,
            scope: body.scope.trim(),
            territory: body.territory.trim(),
            expiresAt: body.expiresAt,
            proofUrl: body.proofUrl.trim(),
            verification: 'user-declared',
            updatedAt: new Date().toISOString(),
            updatedBy: user.id,
          },
        } as Prisma.InputJsonValue,
      },
      select: { id: true, metadataJson: true },
    })
    return jsonOk({ asset: updated })
  } catch (error) {
    console.error('[asset-rights] failed to update', { projectId: params.projectId, assetId: params.assetId, error })
    return jsonError('ASSET_RIGHTS_UPDATE_FAILED', safeErrorMessage(error, '保存权利记录失败。'), 500)
  }
}
