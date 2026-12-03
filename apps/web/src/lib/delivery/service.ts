import { randomBytes } from 'crypto'
import type { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { normalizeAssetType } from '@/lib/assets/normalize'
import { getProjectAccess } from '@/lib/projects/ensure-active-project'
import { serializeAsset } from '@/lib/projects/canvas-mappers'
import { normalizeDeliveryVersionSnapshot } from '@/lib/delivery/version-diff'

export function createDeliveryToken() {
  return randomBytes(32).toString('base64url')
}

export async function requireProjectWriteAccess(projectId: string, userId: string) {
  const project = await db.project.findUnique({
    where: { id: projectId },
    select: { id: true, ownerId: true, title: true, description: true, thumbnailUrl: true, productionBrief: true },
  })
  if (!project) return null
  const access = await getProjectAccess(userId, projectId)
  if (!access.canWrite) return 'FORBIDDEN' as const
  return project
}

export function assetToDeliveryType(assetType: string) {
  const type = normalizeAssetType(assetType)
  if (type === 'image') return 'image'
  if (type === 'video') return 'video'
  if (type === 'audio') return 'audio'
  if (type === 'file' || type === 'document' || type === 'model_3d' || type === 'preset' || type === 'template') return 'file'
  return 'text'
}

export function getAssetContentText(asset: { metadataJson: Prisma.JsonValue; metadata: Prisma.JsonValue }) {
  const metadata = asset.metadataJson && typeof asset.metadataJson === 'object'
    ? asset.metadataJson as Record<string, unknown>
    : asset.metadata && typeof asset.metadata === 'object'
      ? asset.metadata as Record<string, unknown>
      : {}
  const value = metadata.contentText
  return typeof value === 'string' ? value : null
}

function serializeDeliveryAsset<T extends { createdAt?: Date; updatedAt?: Date; sizeBytes?: bigint | number | null }>(asset: T) {
  return {
    ...serializeAsset(asset),
    createdAt: asset.createdAt?.toISOString(),
    updatedAt: asset.updatedAt?.toISOString(),
  }
}

function serializeDeliveryCanvasNode(node: {
  id: string
  nodeId: string
  kind: string
  title: string | null
  prompt: string | null
  resultText: string | null
  resultImageUrl: string | null
  resultVideoUrl: string | null
  resultAudioUrl: string | null
  resultPreview: string | null
  createdAt: Date
}) {
  return {
    ...node,
    createdAt: node.createdAt.toISOString(),
  }
}

export async function loadProjectDelivery(projectId: string) {
  const workflows = await db.canvasWorkflow.findMany({
    where: { projectId },
    select: { id: true },
    orderBy: { updatedAt: 'desc' },
    take: 8,
  })
  const workflowIds = workflows.map((workflow) => workflow.id)

  const [shares, assets, canvasNodes] = await Promise.all([
    db.deliveryShare.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      include: {
        items: {
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          include: { asset: true },
        },
        comments: {
          orderBy: { createdAt: 'desc' },
          include: { item: { select: { id: true, title: true } } },
        },
      },
    }),
    db.asset.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    }),
    workflowIds.length
      ? db.canvasNode.findMany({
          where: { workflowId: { in: workflowIds } },
          orderBy: [{ createdAt: 'desc' }, { nodeId: 'asc' }],
          select: {
            id: true,
            nodeId: true,
            kind: true,
            title: true,
            prompt: true,
            resultText: true,
            resultImageUrl: true,
            resultVideoUrl: true,
            resultAudioUrl: true,
            resultPreview: true,
            createdAt: true,
          },
          take: 200,
        })
      : Promise.resolve([]),
  ])

  return {
    share: shares.find((share) => share.revisionNo === null) ?? null,
    shares,
    assets: assets.map(serializeDeliveryAsset),
    canvasNodes: canvasNodes.map(serializeDeliveryCanvasNode),
  }
}

export async function getPublicDelivery(token: string) {
  const share = await db.deliveryShare.findUnique({
    where: { token },
    include: {
      project: { select: { id: true, title: true, description: true, thumbnailUrl: true } },
      items: {
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        include: {
          asset: {
            select: {
              id: true,
              name: true,
              title: true,
              type: true,
              url: true,
              dataUrl: true,
              source: true,
              provider: true,
              metadataJson: true,
            },
          },
        },
      },
      comments: {
        orderBy: { createdAt: 'desc' },
        include: { item: { select: { id: true, title: true } } },
      },
    },
  })
  if (!share) return null
  if (share.status !== 'active') return 'DISABLED' as const
  if (share.expiresAt && share.expiresAt < new Date()) return 'EXPIRED' as const
  const snapshot = normalizeDeliveryVersionSnapshot(share.snapshotJson)
  if (snapshot) {
    const items = snapshot.items.map((item) => ({
      id: item.deliveryItemId,
      shareId: share.id,
      assetId: item.assetId,
      canvasNodeId: item.canvasNodeId,
      type: item.type,
      title: item.title,
      url: item.url,
      contentText: item.contentText,
      sortOrder: item.sortOrder,
      createdAt: share.createdAt,
      asset: item.assetId ? {
        id: item.assetId,
        name: item.title ?? '未命名交付项',
        title: item.title,
        type: item.type,
        url: item.url,
        dataUrl: null,
        rightsSummary: item.rights ? {
          status: item.rights.status ?? 'unknown',
          verification: 'user-declared',
          scope: item.rights.scope ?? '',
          territory: item.rights.territory ?? '',
          expiresAt: item.rights.expiresAt,
          proofUrl: item.rights.proofUrl ?? '',
        } : null,
        provenanceSummary: {
          source: item.source,
          provider: item.provider,
          parentAssetCount: item.sourceAssetIds.length,
        },
      } : null,
    }))
    return {
      ...share,
      items,
    }
  }
  if (share.revisionNo !== null) {
    return { ...share, items: share.items.map((item) => ({ ...item, asset: null })) }
  }
  return {
    ...share,
    items: share.items.map((item) => {
      const asset = item.asset
      if (!asset) return { ...item, asset: null }
      const metadata = asset.metadataJson && typeof asset.metadataJson === 'object' && !Array.isArray(asset.metadataJson)
        ? asset.metadataJson as Record<string, unknown>
        : {}
      const rawRights = metadata.rightsRecord && typeof metadata.rightsRecord === 'object' && !Array.isArray(metadata.rightsRecord)
        ? metadata.rightsRecord as Record<string, unknown>
        : null
      const proofUrl = typeof rawRights?.proofUrl === 'string' ? rawRights.proofUrl : ''
      let safeProofUrl = ''
      try {
        if (['http:', 'https:'].includes(new URL(proofUrl).protocol)) safeProofUrl = proofUrl
      } catch { /* invalid legacy proof URLs are omitted */ }
      const sourceAssetIds = Array.isArray(metadata.sourceAssetIds)
        ? metadata.sourceAssetIds.filter((value): value is string => typeof value === 'string')
        : []
      return {
        ...item,
        asset: {
          id: asset.id,
          name: asset.name,
          title: asset.title,
          type: asset.type,
          url: asset.url,
          dataUrl: asset.dataUrl,
          rightsSummary: rawRights ? {
            status: typeof rawRights.status === 'string' ? rawRights.status : 'unknown',
            verification: 'user-declared',
            scope: typeof rawRights.scope === 'string' ? rawRights.scope : '',
            territory: typeof rawRights.territory === 'string' ? rawRights.territory : '',
            expiresAt: typeof rawRights.expiresAt === 'string' ? rawRights.expiresAt : null,
            proofUrl: safeProofUrl,
          } : null,
          provenanceSummary: {
            source: asset.source,
            provider: asset.provider,
            parentAssetCount: sourceAssetIds.length,
          },
        },
      }
    }),
  }
}

export function serializeDeliveryShare<T extends {
  createdAt: Date
  updatedAt: Date
  expiresAt: Date | null
  items?: Array<{ createdAt: Date; asset?: unknown }>
  comments?: Array<{ createdAt: Date }>
}>(share: T) {
  return {
    ...share,
    createdAt: share.createdAt.toISOString(),
    updatedAt: share.updatedAt.toISOString(),
    expiresAt: share.expiresAt?.toISOString() ?? null,
    items: share.items?.map((item) => ({
      ...item,
      createdAt: item.createdAt.toISOString(),
      asset: item.asset ? serializeDeliveryAsset(item.asset as { createdAt?: Date; updatedAt?: Date; sizeBytes?: bigint | number | null }) : item.asset,
    })),
    comments: share.comments?.map((comment) => ({
      ...comment,
      createdAt: comment.createdAt.toISOString(),
    })),
  }
}
