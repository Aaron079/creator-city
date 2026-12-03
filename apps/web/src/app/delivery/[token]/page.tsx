import { DeliveryFeedbackForm, type DeliveryCommentForDisplay } from './DeliveryFeedbackForm'
import { DeliveryItemImage } from './DeliveryItemImage'
import { getPublicDelivery } from '@/lib/delivery/service'
import { isPlaceholderDeliveryToken } from '@/lib/routing/placeholders'

export const dynamic = 'force-dynamic'

type Props = {
  params: { token: string }
}

function typeLabel(type: string) {
  if (type === 'image') return '图片'
  if (type === 'video') return '视频'
  if (type === 'audio') return '音频'
  if (type === 'file') return '文件'
  return '文本'
}

function rightsStatusLabel(status: string) {
  if (status === 'declared') return '已声明授权'
  if (status === 'restricted') return '受限'
  if (status === 'expired') return '已过期'
  return '尚未确认'
}

function getItemUrl(item: {
  url: string | null
  asset?: { url: string | null; dataUrl: string | null } | null
}) {
  return item.url || item.asset?.url || item.asset?.dataUrl || ''
}

export default async function PublicDeliveryPage({ params }: Props) {
  if (isPlaceholderDeliveryToken(params.token)) {
    return (
      <main className="min-h-screen bg-slate-950 px-4 py-16 text-white">
        <div className="mx-auto max-w-2xl rounded-lg border border-white/10 bg-white/[0.03] p-8 text-center">
          <h1 className="text-xl font-semibold">这是示例地址，不是真实交付链接。</h1>
          <p className="mt-3 text-sm text-white/55">请打开项目交付页，创建交付链接后使用真实 token。</p>
          <a href="/projects" className="mt-6 inline-flex rounded-md bg-white px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-100">
            返回项目列表
          </a>
        </div>
      </main>
    )
  }

  let share: Awaited<ReturnType<typeof getPublicDelivery>>
  try {
    share = await getPublicDelivery(params.token)
  } catch (error) {
    console.error('[delivery-page] failed to load public delivery', { token: params.token, error })
    share = null
  }
  if (!share || share === 'DISABLED' || share === 'EXPIRED') {
    return (
      <main className="min-h-screen bg-slate-950 px-4 py-16 text-white">
        <div className="mx-auto max-w-2xl rounded-lg border border-white/10 bg-white/[0.03] p-8 text-center">
          <h1 className="text-xl font-semibold">无法查看交付</h1>
          <p className="mt-3 text-sm text-white/55">交付链接不存在或已失效。</p>
        </div>
      </main>
    )
  }

  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <section className="border-b border-white/10 bg-white/[0.03]">
        <div className="mx-auto max-w-5xl px-4 py-10">
          <p className="flex flex-wrap items-center gap-2 text-sm text-cyan-100/80">
            <span>Creator City Delivery</span>
            {share.revisionNo ? <span className="rounded-full border border-cyan-100/15 bg-cyan-100/[0.06] px-2 py-0.5 text-[11px] text-cyan-50/75">V{share.revisionNo} · 已提交版次</span> : null}
          </p>
          <h1 className="mt-2 text-3xl font-semibold">{share.title}</h1>
          {share.recipientName ? (
            <p className="mt-2 text-sm text-white/60">收件客户：{share.recipientName}</p>
          ) : null}
          <p className="mt-3 max-w-3xl whitespace-pre-wrap text-sm leading-6 text-white/55">
            {share.message || share.project.description || share.project.title}
          </p>
        </div>
      </section>

      <div className="mx-auto grid max-w-5xl gap-8 px-4 py-8 lg:grid-cols-[1fr_360px]">
        <section className="space-y-4">
          {share.items.length === 0 ? (
            <div className="rounded-lg border border-white/10 bg-white/[0.03] p-8 text-center text-sm text-white/45">
              当前交付还没有添加内容。
            </div>
          ) : (
            share.items.map((item) => {
              const itemUrl = getItemUrl(item)
              return (
                <article key={item.id} className="overflow-hidden rounded-lg border border-white/10 bg-white/[0.03]">
                  <div className="border-b border-white/10 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 className="text-base font-semibold">{item.title || '未命名交付项'}</h2>
                      <span className="rounded-full bg-sky-400/15 px-2.5 py-1 text-xs text-sky-200">{typeLabel(item.type)}</span>
                    </div>
                  </div>
                  {item.type === 'image' ? (
                    itemUrl ? <DeliveryItemImage src={itemUrl} alt={item.title ?? 'Delivery image'} /> : (
                      <div className="flex min-h-56 items-center justify-center bg-black/40 p-6 text-sm text-white/45">图片无法加载</div>
                    )
                  ) : item.type === 'text' ? (
                    <div className="p-5">
                      <p className="whitespace-pre-wrap text-sm leading-7 text-white/75">{item.contentText || '暂无文本内容。'}</p>
                    </div>
                  ) : item.type === 'video' ? (
                    <div className="p-5">
                      <div className="rounded-md border border-white/10 bg-black/30 p-4 text-sm text-white/60">请在右侧选择此视频，使用审片播放器添加时间码批注。</div>
                      {itemUrl ? <a href={itemUrl} className="mt-3 inline-flex text-sm font-semibold text-cyan-200 underline" target="_blank" rel="noreferrer">单独打开视频</a> : null}
                    </div>
                  ) : item.type === 'audio' ? (
                    <div className="p-5">
                      <div className="rounded-md border border-white/10 bg-black/30 p-4 text-sm text-white/60">音频交付占位</div>
                      {itemUrl ? <a href={itemUrl} className="mt-3 inline-flex text-sm font-semibold text-cyan-200 underline" target="_blank" rel="noreferrer">打开音频链接</a> : null}
                    </div>
                  ) : itemUrl ? (
                    <a href={itemUrl} className="block p-5 text-sm font-semibold text-cyan-200 underline" target="_blank" rel="noreferrer">打开交付文件</a>
                  ) : (
                    <div className="p-5 text-sm text-white/45">暂无可预览内容。</div>
                  )}
                  {item.asset?.provenanceSummary ? (
                    <div className="border-t border-white/10 px-4 py-3 text-xs text-white/55">
                      {item.asset.rightsSummary ? (
                        <>
                          <span>授权状态：{rightsStatusLabel(item.asset.rightsSummary.status)}</span>
                          <span className="ml-2">用户声明，未独立核验</span>
                          {item.asset.rightsSummary.scope ? <span className="ml-2">用途：{item.asset.rightsSummary.scope}</span> : null}
                          {item.asset.rightsSummary.territory ? <span className="ml-2">地区：{item.asset.rightsSummary.territory}</span> : null}
                          {item.asset.rightsSummary.expiresAt ? <span className="ml-2">到期：{item.asset.rightsSummary.expiresAt}</span> : null}
                          {item.asset.rightsSummary.proofUrl ? <a className="ml-2 text-cyan-200 underline" href={item.asset.rightsSummary.proofUrl} target="_blank" rel="noreferrer">授权凭证</a> : null}
                        </>
                      ) : <span>授权状态：尚未记录</span>}
                      <div className="mt-1">来源：{item.asset.provenanceSummary?.source || '未记录'}{item.asset.provenanceSummary?.provider ? ` · ${item.asset.provenanceSummary.provider}` : ''} · 上游素材 {item.asset.provenanceSummary?.parentAssetCount ?? 0} 项</div>
                    </div>
                  ) : null}
                </article>
              )
            })
          )}
        </section>

        <aside className="h-fit rounded-lg border border-white/10 bg-white/[0.03] p-5">
          <h2 className="text-base font-semibold">提交反馈</h2>
          <p className="mt-1 text-sm text-white/45">可以评论、标记通过或要求修改。</p>
          <div className="mt-4">
            <DeliveryFeedbackForm
            token={params.token}
            items={share.items.map((item) => ({ id: item.id, title: item.title, type: item.type, url: getItemUrl(item) || null }))}
            initialComments={share.comments.map((c): DeliveryCommentForDisplay => ({
              id: c.id,
              itemId: c.itemId ?? null,
              authorName: c.authorName ?? null,
              authorEmail: c.authorEmail ?? null,
              body: c.body,
              timecodeMs: c.timecodeMs,
              status: c.status,
              createdAt: c.createdAt.toISOString(),
              item: c.item ?? null,
            }))}
          />
          </div>
        </aside>
      </div>
    </main>
  )
}
