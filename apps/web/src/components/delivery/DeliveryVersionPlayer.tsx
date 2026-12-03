'use client'

import Image from 'next/image'
import { useEffect, useState } from 'react'
import { normalizeDeliveryVersionSnapshot } from '@/lib/delivery/version-diff'

type PlayerVersion = {
  id: string
  revisionNo: number | null
  title: string
  snapshotJson?: unknown
}

export function DeliveryVersionPlayer({
  before,
  after,
}: {
  before: PlayerVersion | null
  after: PlayerVersion
}) {
  const [activeVersionId, setActiveVersionId] = useState(after.id)
  const [activeItemId, setActiveItemId] = useState<string | null>(null)
  const activeVersion = activeVersionId === before?.id ? before : after
  const snapshot = normalizeDeliveryVersionSnapshot(activeVersion.snapshotJson)
  const items = snapshot?.items ?? []
  const activeItem = items.find((item) => item.deliveryItemId === activeItemId) ?? items[0] ?? null

  useEffect(() => {
    setActiveVersionId(after.id)
    setActiveItemId(null)
  }, [after.id, before?.id])

  const url = activeItem?.url
  return (
    <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0c121a] shadow-[0_24px_60px_rgba(0,0,0,0.24)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3.5 sm:px-5">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/34">Review player</p>
          <p className="mt-1 text-sm font-medium text-white/82">{activeItem?.title || activeVersion.title}</p>
        </div>
        {before ? (
          <div className="inline-flex rounded-xl border border-white/[0.08] bg-black/20 p-1" aria-label="切换播放器版本">
            {[before, after].map((version) => {
              const selected = version.id === activeVersion.id
              return (
                <button
                  key={version.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setActiveVersionId(version.id)
                    setActiveItemId(null)
                  }}
                  className={`min-h-9 cursor-pointer rounded-lg px-3 text-xs font-semibold outline-none transition-[background-color,color,box-shadow] duration-150 ease-out focus-visible:ring-2 focus-visible:ring-cyan-200/45 motion-reduce:transition-none ${selected ? 'bg-white/[0.09] text-white shadow-sm' : 'text-white/45 hover:bg-white/[0.045] hover:text-white/75'}`}
                >
                  V{version.revisionNo}
                </button>
              )
            })}
          </div>
        ) : null}
      </div>

      <div className="grid gap-0 lg:grid-cols-[minmax(0,1fr)_220px]">
        <div className="flex min-h-[280px] items-center justify-center bg-[radial-gradient(ellipse_at_center,rgba(38,56,70,0.25),transparent_72%)] p-3 sm:min-h-[380px] sm:p-5">
          {!snapshot ? (
            <div className="max-w-sm text-center">
              <p className="text-sm font-medium text-white/68">此版次没有可读取的历史快照</p>
              <p className="mt-2 text-xs leading-5 text-white/40">历史交付仍保留原链接；它不会被当作已验证的版本记录。</p>
            </div>
          ) : !activeItem ? (
            <p className="text-sm text-white/40">此版次没有交付素材。</p>
          ) : !url ? (
            <div className="rounded-2xl border border-white/[0.08] bg-black/20 px-5 py-6 text-center">
              <p className="text-sm font-medium text-white/70">当前素材没有可播放地址</p>
              <p className="mt-2 text-xs text-white/38">历史摘要仍可查看。</p>
            </div>
          ) : activeItem.type === 'video' ? (
            <video key={`${activeVersion.id}:${activeItem.deliveryItemId}`} src={url} controls preload="metadata" className="max-h-[520px] w-full rounded-xl bg-black shadow-lg" />
          ) : activeItem.type === 'audio' ? (
            <audio key={`${activeVersion.id}:${activeItem.deliveryItemId}`} src={url} controls preload="metadata" className="w-full max-w-xl" />
          ) : activeItem.type === 'image' ? (
            <Image key={`${activeVersion.id}:${activeItem.deliveryItemId}`} src={url} alt={activeItem.title ?? '交付图片'} width={1280} height={720} unoptimized className="max-h-[520px] w-auto max-w-full rounded-xl object-contain shadow-lg" />
          ) : activeItem.type === 'text' ? (
            <div className="max-h-[520px] w-full max-w-3xl overflow-auto rounded-xl border border-white/[0.07] bg-black/20 p-5 text-sm leading-7 text-white/74 whitespace-pre-wrap">{activeItem.contentText || '暂无文本内容。'}</div>
          ) : (
            <a href={url} target="_blank" rel="noreferrer" className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm font-semibold text-cyan-100 transition-colors duration-150 hover:border-cyan-100/30 hover:bg-cyan-100/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200/45 motion-reduce:transition-none">打开交付文件</a>
          )}
        </div>

        {items.length > 1 ? (
          <nav aria-label="版本内交付素材" className="border-t border-white/[0.07] p-3 lg:border-l lg:border-t-0">
            <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35">本版素材</p>
            <div className="mt-1 flex gap-2 overflow-x-auto lg:flex-col lg:overflow-visible">
              {items.map((item) => {
                const selected = item.deliveryItemId === activeItem?.deliveryItemId
                return (
                  <button
                    key={item.deliveryItemId}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setActiveItemId(item.deliveryItemId)}
                    className={`min-h-11 min-w-[145px] cursor-pointer rounded-xl border px-3 py-2 text-left text-xs outline-none transition-[transform,background-color,border-color] duration-150 ease-out hover:-translate-y-px focus-visible:ring-2 focus-visible:ring-cyan-200/45 motion-reduce:transition-none lg:min-w-0 ${selected ? 'border-cyan-100/35 bg-cyan-100/[0.07] text-white/88' : 'border-white/[0.07] bg-white/[0.02] text-white/58 hover:border-white/20 hover:bg-white/[0.045]'}`}
                  >
                    <span className="block truncate font-medium">{item.title || '未命名素材'}</span>
                    <span className="mt-1 block text-[10px] text-white/35">{typeLabel(item.type)}</span>
                  </button>
                )
              })}
            </div>
          </nav>
        ) : null}
      </div>
    </section>
  )
}

function typeLabel(type: string) {
  if (type === 'image') return '图片'
  if (type === 'video') return '视频'
  if (type === 'audio') return '音频'
  if (type === 'text') return '文本'
  return '文件'
}
