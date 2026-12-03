'use client'

import { useState } from 'react'

type RightsRecord = {
  status: 'unknown' | 'declared' | 'restricted' | 'expired'
  scope: string
  territory: string
  expiresAt: string | null
  proofUrl: string
  verification: string
}

function getRights(metadataJson: unknown): RightsRecord {
  const metadata = metadataJson && typeof metadataJson === 'object' ? metadataJson as Record<string, unknown> : {}
  const value = metadata.rightsRecord && typeof metadata.rightsRecord === 'object' ? metadata.rightsRecord as Record<string, unknown> : {}
  const status = ['unknown', 'declared', 'restricted', 'expired'].includes(String(value.status)) ? value.status as RightsRecord['status'] : 'unknown'
  return {
    status,
    scope: typeof value.scope === 'string' ? value.scope : '',
    territory: typeof value.territory === 'string' ? value.territory : '',
    expiresAt: typeof value.expiresAt === 'string' ? value.expiresAt.slice(0, 10) : null,
    proofUrl: typeof value.proofUrl === 'string' ? value.proofUrl : '',
    verification: 'user-declared',
  }
}

export function AssetRightsEditor({ projectId, assetId, metadataJson }: { projectId: string; assetId: string; metadataJson: unknown }) {
  const [rights, setRights] = useState<RightsRecord>(() => getRights(metadataJson))
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  async function save() {
    setSaving(true)
    setMessage('')
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}/rights`, {
        method: 'PATCH',
        credentials: 'include',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ ...rights, expiresAt: rights.expiresAt || null, verification: 'user-declared' }),
      })
      const data = await response.json() as { success?: boolean; message?: string }
      if (!response.ok || !data.success) throw new Error(data.message ?? '保存失败。')
      setMessage('已保存为用户声明（未独立核验）。')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '保存失败。')
    } finally {
      setSaving(false)
    }
  }

  return (
    <details className="mt-2 rounded-md border border-white/8 bg-white/[0.02] p-3">
      <summary className="cursor-pointer text-xs font-medium text-white/55">来源与授权记录 · 用户声明，未独立核验</summary>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <select value={rights.status} onChange={(event) => setRights((current) => ({ ...current, status: event.target.value as RightsRecord['status'] }))} className="rounded-md border border-white/10 bg-slate-950 px-2 py-2 text-xs text-white">
          <option value="unknown">尚未确认</option><option value="declared">已声明授权</option><option value="restricted">受限</option><option value="expired">已过期</option>
        </select>
        <input value={rights.territory} onChange={(event) => setRights((current) => ({ ...current, territory: event.target.value }))} maxLength={500} placeholder="使用地区" className="rounded-md border border-white/10 bg-white/5 px-2 py-2 text-xs text-white placeholder-white/30" />
        <input value={rights.scope} onChange={(event) => setRights((current) => ({ ...current, scope: event.target.value }))} maxLength={1000} placeholder="用途 / 权利范围" className="rounded-md border border-white/10 bg-white/5 px-2 py-2 text-xs text-white placeholder-white/30" />
        <input type="date" value={rights.expiresAt ?? ''} onChange={(event) => setRights((current) => ({ ...current, expiresAt: event.target.value || null }))} className="rounded-md border border-white/10 bg-white/5 px-2 py-2 text-xs text-white" />
        <input value={rights.proofUrl} onChange={(event) => setRights((current) => ({ ...current, proofUrl: event.target.value }))} maxLength={2000} placeholder="凭证链接（可选）" className="rounded-md border border-white/10 bg-white/5 px-2 py-2 text-xs text-white placeholder-white/30 sm:col-span-2" />
      </div>
      <div className="mt-2 flex items-center gap-3">
        <button type="button" onClick={() => void save()} disabled={saving} className="rounded border border-white/10 px-2.5 py-1.5 text-xs text-white/75 disabled:opacity-40">{saving ? '保存中...' : '保存记录'}</button>
        {message ? <span className="text-xs text-white/50">{message}</span> : null}
      </div>
    </details>
  )
}
