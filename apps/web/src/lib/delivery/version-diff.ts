export type DeliveryRightsSnapshot = {
  status: string | null
  scope: string | null
  territory: string | null
  expiresAt: string | null
  proofUrl: string | null
}

export type DeliveryVersionItemSnapshot = {
  deliveryItemId: string
  assetId: string | null
  canvasNodeId: string | null
  type: string
  title: string | null
  url: string | null
  contentText: string | null
  sortOrder: number
  source: string | null
  provider: string | null
  sourceAssetIds: string[]
  rights: DeliveryRightsSnapshot | null
}

export type DeliveryVersionSnapshot = {
  schemaVersion: 1
  items: DeliveryVersionItemSnapshot[]
}

export type DeliveryVersionCommentSummary = {
  count: number
  byStatus: Record<string, number>
}

export type DeliveryVersionComparison = {
  added: DeliveryVersionItemSnapshot[]
  removed: DeliveryVersionItemSnapshot[]
  replaced: Array<{ before: DeliveryVersionItemSnapshot; after: DeliveryVersionItemSnapshot }>
  changed: Array<{
    before: DeliveryVersionItemSnapshot
    after: DeliveryVersionItemSnapshot
    fields: Array<{ field: string; before: unknown; after: unknown }>
  }>
  comments: {
    before: DeliveryVersionCommentSummary
    after: DeliveryVersionCommentSummary
  }
}

function stringOrNull(value: unknown) {
  return typeof value === 'string' ? value : null
}

function safeHttpUrl(value: unknown) {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

function normalizeRights(value: unknown): DeliveryRightsSnapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const rights = value as Record<string, unknown>
  return {
    status: stringOrNull(rights.status),
    scope: stringOrNull(rights.scope),
    territory: stringOrNull(rights.territory),
    expiresAt: stringOrNull(rights.expiresAt),
    proofUrl: safeHttpUrl(rights.proofUrl),
  }
}

function normalizeItem(value: unknown): DeliveryVersionItemSnapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const item = value as Record<string, unknown>
  if (typeof item.deliveryItemId !== 'string' || typeof item.type !== 'string') return null
  return {
    deliveryItemId: item.deliveryItemId,
    assetId: stringOrNull(item.assetId),
    canvasNodeId: stringOrNull(item.canvasNodeId),
    type: item.type,
    title: stringOrNull(item.title),
    url: stringOrNull(item.url),
    contentText: stringOrNull(item.contentText),
    sortOrder: typeof item.sortOrder === 'number' && Number.isFinite(item.sortOrder) ? item.sortOrder : 0,
    source: stringOrNull(item.source),
    provider: stringOrNull(item.provider),
    sourceAssetIds: Array.isArray(item.sourceAssetIds)
      ? item.sourceAssetIds.filter((id): id is string => typeof id === 'string')
      : [],
    rights: normalizeRights(item.rights),
  }
}

export function normalizeDeliveryVersionSnapshot(value: unknown): DeliveryVersionSnapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const snapshot = value as Record<string, unknown>
  if (snapshot.schemaVersion !== 1 || !Array.isArray(snapshot.items)) return null
  const items = snapshot.items.map(normalizeItem)
  if (items.some((item) => item === null)) return null
  return { schemaVersion: 1, items: items as DeliveryVersionItemSnapshot[] }
}

export function summarizeDeliveryComments(comments: Array<{ status: string }>): DeliveryVersionCommentSummary {
  const byStatus: Record<string, number> = {}
  for (const comment of comments) byStatus[comment.status] = (byStatus[comment.status] ?? 0) + 1
  return { count: comments.length, byStatus }
}

function compareItemFields(before: DeliveryVersionItemSnapshot, after: DeliveryVersionItemSnapshot) {
  const fields: DeliveryVersionComparison['changed'][number]['fields'] = []
  for (const field of ['title', 'type', 'url', 'contentText', 'source', 'provider', 'sourceAssetIds', 'rights'] as const) {
    const beforeValue = before[field]
    const afterValue = after[field]
    if (JSON.stringify(beforeValue) !== JSON.stringify(afterValue)) {
      fields.push({ field, before: beforeValue, after: afterValue })
    }
  }
  return fields
}

export function compareDeliveryVersions(
  before: DeliveryVersionSnapshot,
  after: DeliveryVersionSnapshot,
  beforeComments: DeliveryVersionCommentSummary,
  afterComments: DeliveryVersionCommentSummary,
): DeliveryVersionComparison {
  const unmatchedBefore = new Set(before.items)
  const unmatchedAfter = new Set(after.items)
  const replaced: DeliveryVersionComparison['replaced'] = []
  const changed: DeliveryVersionComparison['changed'] = []

  for (const oldItem of before.items) {
    if (!oldItem.assetId) continue
    const newItem = after.items.find((item) => unmatchedAfter.has(item) && item.assetId === oldItem.assetId)
    if (!newItem) continue
    unmatchedBefore.delete(oldItem)
    unmatchedAfter.delete(newItem)
    const fields = compareItemFields(oldItem, newItem)
    if (fields.length) changed.push({ before: oldItem, after: newItem, fields })
  }

  for (const oldItem of [...unmatchedBefore]) {
    if (!oldItem.canvasNodeId) continue
    const newItem = after.items.find((item) => unmatchedAfter.has(item) && item.canvasNodeId === oldItem.canvasNodeId)
    if (!newItem) continue
    unmatchedBefore.delete(oldItem)
    unmatchedAfter.delete(newItem)
    if (oldItem.url !== newItem.url) {
      replaced.push({ before: oldItem, after: newItem })
    } else {
      const fields = compareItemFields(oldItem, newItem)
      if (fields.length) changed.push({ before: oldItem, after: newItem, fields })
    }
  }

  return {
    added: [...unmatchedAfter].sort((a, b) => a.sortOrder - b.sortOrder),
    removed: [...unmatchedBefore].sort((a, b) => a.sortOrder - b.sortOrder),
    replaced,
    changed,
    comments: { before: beforeComments, after: afterComments },
  }
}
