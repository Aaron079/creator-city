'use client'

import { useState } from 'react'

export type ProductionBrief = {
  targetAudience: string
  deliverables: string
  references: string
  styleNotes: string
  rightsNotes: string
}

const fields: Array<{ key: keyof ProductionBrief; label: string; placeholder: string }> = [
  { key: 'targetAudience', label: '目标受众', placeholder: '作品面向谁？' },
  { key: 'deliverables', label: '交付规格', placeholder: '版本、比例、时长、格式' },
  { key: 'references', label: '参考素材与风格', placeholder: '链接、片名或视觉参考' },
  { key: 'styleNotes', label: '制作风格', placeholder: '节奏、影调、叙事方向' },
  { key: 'rightsNotes', label: '权利备注', placeholder: '素材、音乐、肖像等需要确认的事项' },
]

export function ProductionBriefEditor({ projectId, initialBrief }: { projectId: string; initialBrief: unknown }) {
  const initial = initialBrief && typeof initialBrief === 'object' ? initialBrief as Partial<ProductionBrief> : {}
  const [brief, setBrief] = useState<ProductionBrief>({
    targetAudience: initial.targetAudience ?? '',
    deliverables: initial.deliverables ?? '',
    references: initial.references ?? '',
    styleNotes: initial.styleNotes ?? '',
    rightsNotes: initial.rightsNotes ?? '',
  })
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  async function save() {
    setSaving(true)
    setMessage('')
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/production-brief`, {
        method: 'PATCH',
        credentials: 'include',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ productionBrief: brief }),
      })
      const data = await response.json() as { success?: boolean; message?: string }
      if (!response.ok || !data.success) throw new Error(data.message ?? '保存失败。')
      setMessage('已保存到项目。')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '保存失败。')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="rounded-lg border border-white/10 bg-white/[0.03] p-5">
      <div className="mb-4">
        <h2 className="text-base font-semibold text-white">项目制作包</h2>
        <p className="mt-1 text-sm text-white/45">把受众、交付要求、参考风格和权利事项保存在项目中。</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {fields.map((field) => (
          <label key={field.key} className="text-sm text-white/70">
            {field.label}
            <textarea
              value={brief[field.key]}
              maxLength={4000}
              rows={2}
              onChange={(event) => setBrief((current) => ({ ...current, [field.key]: event.target.value }))}
              placeholder={field.placeholder}
              className="mt-1 w-full rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder-white/30 outline-none focus:ring-1 focus:ring-white/30"
            />
          </label>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button type="button" onClick={() => void save()} disabled={saving} className="rounded-md bg-white px-3 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50">
          {saving ? '保存中...' : '保存制作简报'}
        </button>
        {message ? <span className="text-sm text-white/55">{message}</span> : null}
      </div>
    </section>
  )
}
