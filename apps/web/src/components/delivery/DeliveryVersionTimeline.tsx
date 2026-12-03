'use client'

type DeliveryVersionTimelineItem = {
  id: string
  revisionNo: number | null
  title: string
  createdAt?: string
}

export function DeliveryVersionTimeline({
  revisions,
  beforeId,
  afterId,
  onBeforeChange,
  onAfterChange,
}: {
  revisions: DeliveryVersionTimelineItem[]
  beforeId: string | null
  afterId: string | null
  onBeforeChange: (id: string) => void
  onAfterChange: (id: string) => void
}) {
  const current = revisions.find((revision) => revision.id === afterId)
  const beforeOptions = current
    ? revisions.filter((revision) => (revision.revisionNo ?? 0) < (current.revisionNo ?? 0))
    : []
  if (revisions.length === 0) {
    return (
      <div className="rounded-2xl border border-white/[0.08] bg-[#111821]/80 px-5 py-7 text-center">
        <p className="text-sm font-medium text-white/75">还没有正式交付版次</p>
        <p className="mt-2 text-xs leading-5 text-white/45">提交给客户后，版本时间线和对比摘要会显示在这里。</p>
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#111821]/80 p-4 sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-white/35">Delivery history</p>
          <h3 className="mt-1 text-base font-semibold tracking-[-0.02em] text-white/90">交付版次</h3>
        </div>
        {beforeOptions.length > 0 ? (
          <label className="flex items-center gap-2 text-xs text-white/50">
            <span>对比</span>
            <select
              value={beforeId ?? ''}
              onChange={(event) => onBeforeChange(event.target.value)}
              aria-label="选择用于对比的旧版"
              className="min-h-10 cursor-pointer rounded-xl border border-white/10 bg-[#0b1119] px-3 text-xs text-white/80 outline-none transition-colors duration-150 hover:border-white/20 focus-visible:border-cyan-200/60 focus-visible:ring-2 focus-visible:ring-cyan-200/20 motion-reduce:transition-none"
            >
              {beforeOptions.map((revision) => (
                <option key={revision.id} value={revision.id}>V{revision.revisionNo} · {revision.title}</option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <div className="mt-5 overflow-x-auto pb-2">
        <div className="flex min-w-max items-stretch gap-2">
          {revisions.map((revision, index) => {
            const selected = revision.id === afterId
            const comparisonBase = revision.id === beforeId
            const cardState = selected
              ? 'border-cyan-200/45 bg-cyan-100/[0.09] shadow-[inset_0_0_0_1px_rgba(165,243,252,0.06)]'
              : comparisonBase
                ? 'border-white/20 bg-white/[0.045]'
                : 'border-white/[0.08] bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.05]'
            return (
              <div key={revision.id} className="flex items-center gap-2">
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onAfterChange(revision.id)}
                  className={`group min-h-[76px] min-w-[148px] cursor-pointer rounded-xl border px-3.5 py-3 text-left outline-none transition-[transform,background-color,border-color,box-shadow] duration-150 ease-out hover:-translate-y-px focus-visible:ring-2 focus-visible:ring-cyan-200/45 motion-reduce:transition-none ${cardState}`}
                >
                  <span className={`block text-[10px] font-semibold uppercase tracking-[0.16em] ${selected ? 'text-cyan-100' : 'text-white/42 group-hover:text-white/70'}`}>
                    {selected ? '当前对比版' : comparisonBase ? '对比基准' : '交付版次'}
                  </span>
                  <span className="mt-1 block text-sm font-semibold text-white/90">V{revision.revisionNo}</span>
                  <span className="mt-1 block max-w-[150px] truncate text-[11px] text-white/45">{revision.title}</span>
                  {revision.createdAt ? <span className="mt-1 block text-[10px] tabular-nums text-white/30">{formatDate(revision.createdAt)}</span> : null}
                </button>
                {index < revisions.length - 1 ? <span aria-hidden="true" className="h-px w-5 bg-gradient-to-r from-white/10 to-white/[0.04]" /> : null}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '提交时间未记录' : date.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
