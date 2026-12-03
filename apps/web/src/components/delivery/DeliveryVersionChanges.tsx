'use client'

import type { DeliveryVersionComparison } from '@/lib/delivery/version-diff'

const FIELD_LABELS: Record<string, string> = {
  title: '标题',
  type: '素材类型',
  url: '媒体地址',
  contentText: '文本内容',
  source: '来源',
  provider: '提供方',
  sourceAssetIds: '来源素材',
  rights: '授权记录',
}

export function DeliveryVersionChanges({
  beforeLabel,
  afterLabel,
  comparison,
}: {
  beforeLabel: string
  afterLabel: string
  comparison: DeliveryVersionComparison | null
}) {
  if (!comparison) {
    return <div className="rounded-2xl border border-white/[0.08] bg-[#111821]/80 p-5 text-sm text-white/48">{beforeLabel === '暂无上一版' ? '这是第一个正式版次，暂无更早版本可比较。' : '没有可验证的版本快照可供比较。'}</div>
  }

  const totalChanges = comparison.added.length + comparison.removed.length + comparison.replaced.length + comparison.changed.length
  return (
    <section className="rounded-2xl border border-white/[0.08] bg-[#111821]/80 p-4 sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/34">Change notes</p>
          <h3 className="mt-1 text-base font-semibold tracking-[-0.02em] text-white/90">版本变化</h3>
        </div>
        <p className="text-xs text-white/42">{beforeLabel} <span className="px-1 text-white/25">→</span> {afterLabel}</p>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric label="新增" value={comparison.added.length} tone="cyan" />
        <Metric label="移除" value={comparison.removed.length} tone="rose" />
        <Metric label="替换" value={comparison.replaced.length} tone="amber" />
        <Metric label="字段变化" value={comparison.changed.length} tone="neutral" />
      </div>

      {totalChanges === 0 ? <p className="mt-4 rounded-xl border border-white/[0.06] bg-black/15 px-3 py-3 text-xs text-white/46">未发现可验证的素材或来源授权差异。</p> : null}

      {comparison.added.length || comparison.removed.length || comparison.replaced.length || comparison.changed.length ? (
        <div className="mt-4 space-y-2">
          {comparison.added.map((item) => <ChangeRow key={`add-${item.deliveryItemId}`} label="新增" title={item.title || '未命名素材'} detail={typeLabel(item.type)} tone="cyan" />)}
          {comparison.removed.map((item) => <ChangeRow key={`remove-${item.deliveryItemId}`} label="移除" title={item.title || '未命名素材'} detail={typeLabel(item.type)} tone="rose" />)}
          {comparison.replaced.map(({ before, after }) => <ChangeRow key={`replace-${after.deliveryItemId}`} label="替换" title={after.title || before.title || '未命名素材'} detail={`${beforeLabel} → ${afterLabel}`} tone="amber" />)}
          {comparison.changed.map(({ after, fields }) => (
            <div key={`change-${after.deliveryItemId}`} className="rounded-xl border border-white/[0.06] bg-white/[0.018] px-3 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-white/78">{after.title || '未命名素材'}</p>
                <span className="text-[10px] text-white/35">{fields.length} 项变化</span>
              </div>
              <div className="mt-2 space-y-1.5">
                {fields.map((field) => (
                  <div key={field.field} className="grid gap-1 text-[11px] sm:grid-cols-[78px_1fr] sm:gap-3">
                    <span className="text-white/38">{FIELD_LABELS[field.field] ?? field.field}</span>
                    <span className="break-words text-white/58">{formatFieldValue(field.field, field.before)} <span className="px-1 text-white/25">→</span> <span className="text-white/78">{formatFieldValue(field.field, field.after)}</span></span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <div className="mt-4 border-t border-white/[0.06] pt-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-medium text-white/66">审片批注</p>
          <p className="text-[10px] text-white/34">按版次分别统计，不推断跨版次关联</p>
        </div>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <CommentSummary label={beforeLabel} summary={comparison.comments.before} />
          <CommentSummary label={afterLabel} summary={comparison.comments.after} />
        </div>
      </div>
    </section>
  )
}

function Metric({ label, value, tone }: { label: string; value: number; tone: 'cyan' | 'rose' | 'amber' | 'neutral' }) {
  const color = tone === 'cyan' ? 'text-cyan-100' : tone === 'rose' ? 'text-rose-200' : tone === 'amber' ? 'text-amber-100' : 'text-white/82'
  return <div className="rounded-xl border border-white/[0.055] bg-black/15 px-3 py-2.5"><p className="text-[10px] text-white/38">{label}</p><p className={`mt-1 text-lg font-semibold tracking-[-0.04em] ${color}`}>{value}</p></div>
}

function ChangeRow({ label, title, detail, tone }: { label: string; title: string; detail: string; tone: 'cyan' | 'rose' | 'amber' }) {
  const badge = tone === 'cyan' ? 'border-cyan-200/15 bg-cyan-200/[0.07] text-cyan-100/85' : tone === 'rose' ? 'border-rose-200/15 bg-rose-200/[0.07] text-rose-100/85' : 'border-amber-200/15 bg-amber-200/[0.07] text-amber-100/85'
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.018] px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-2.5"><span className={`shrink-0 rounded-lg border px-2 py-1 text-[10px] font-medium ${badge}`}>{label}</span><span className="truncate text-xs text-white/76">{title}</span></div>
      <span className="text-[10px] text-white/38">{detail}</span>
    </div>
  )
}

function CommentSummary({ label, summary }: { label: string; summary: DeliveryVersionComparison['comments']['after'] }) {
  const statuses = Object.entries(summary.byStatus).map(([status, count]) => `${statusLabel(status)} ${count}`)
  return <div className="rounded-xl border border-white/[0.055] bg-black/15 px-3 py-2.5"><p className="text-[10px] text-white/40">{label} · {summary.count} 条</p><p className="mt-1 text-[11px] text-white/65">{statuses.length ? statuses.join(' · ') : '暂无批注'}</p></div>
}

function formatFieldValue(field: string, value: unknown) {
  if (value === null || value === undefined || value === '') return '未记录'
  if (field === 'url') return '媒体地址已更新'
  if (field === 'sourceAssetIds' && Array.isArray(value)) return value.length ? `${value.length} 项上游素材` : '无上游素材'
  if (field === 'contentText' && typeof value === 'string') return value.length > 72 ? `${value.slice(0, 72)}…` : value
  if (field === 'rights' && typeof value === 'object' && !Array.isArray(value)) {
    const rights = value as Record<string, unknown>
    return [
      `授权：${rightsStatusLabel(rights.status)}`,
      rights.scope ? `用途：${rights.scope}` : null,
      rights.territory ? `地区：${rights.territory}` : null,
      `凭证：${rights.proofUrl ? '已记录' : '未记录'}`,
    ].filter(Boolean).join(' · ')
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

function typeLabel(type: string) {
  if (type === 'image') return '图片'
  if (type === 'video') return '视频'
  if (type === 'audio') return '音频'
  if (type === 'text') return '文本'
  return '文件'
}

function statusLabel(status: string) {
  if (status === 'approved') return '已通过'
  if (status === 'change_requested') return '要求修改'
  return status === 'comment' ? '评论' : status
}

function rightsStatusLabel(status: unknown) {
  if (status === 'declared') return '已声明'
  if (status === 'restricted') return '受限'
  if (status === 'expired') return '已过期'
  return typeof status === 'string' && status ? status : '未记录'
}
