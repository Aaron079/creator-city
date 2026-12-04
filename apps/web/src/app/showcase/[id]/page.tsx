import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Nav } from '@/components/layout/Nav'
import { SHOWCASE_WORKS } from '@/lib/showcase/works'

export function generateStaticParams() {
  return SHOWCASE_WORKS.map(({ id }) => ({ id }))
}

export default function ShowcaseDetailPage({ params }: { params: { id: string } }) {
  const work = SHOWCASE_WORKS.find((item) => item.id === params.id)

  if (!work) notFound()

  return (
    <main className="min-h-screen bg-[var(--cc-paper)] text-[var(--cc-ink)]">
      <Nav />
      <section className="relative isolate overflow-hidden border-b border-white/[0.06] px-6 pb-16 pt-32 md:pb-24">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-48 left-1/2 -z-10 h-[34rem] w-[34rem] -translate-x-1/2 rounded-full opacity-20 blur-3xl"
          style={{ background: work.accent }}
        />
        <div className="mx-auto max-w-5xl">
          <Link href="/showcase" className="text-sm text-white/55 transition hover:text-white">← 返回作品展示</Link>
          <div className="mt-10 grid items-end gap-10 md:grid-cols-[1fr_auto]">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs" style={{ borderColor: `${work.accent}55`, color: work.accent, background: `${work.accent}12` }}>
                <span>{work.icon}</span>
                <span>{work.subtitle}</span>
              </span>
              <h1 className="mt-6 text-4xl font-bold tracking-tight md:text-6xl">{work.title}</h1>
              <p className="mt-4 text-sm text-white/45">示例作品 · 公开展示资料</p>
            </div>
            {'score' in work && (
              <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] px-6 py-4">
                <p className="text-xs text-white/45">作品评分</p>
                <p className="mt-1 text-3xl font-semibold" style={{ color: work.accent }}>{work.score}</p>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-5xl gap-10 px-6 py-12 md:grid-cols-[1.3fr_0.7fr] md:py-16">
        <div className="flex min-h-64 items-center justify-center rounded-3xl border border-white/[0.08] bg-white/[0.025] text-7xl" style={{ boxShadow: `inset 0 0 100px ${work.accent}12` }}>
          {work.icon}
        </div>
        <aside className="flex flex-col justify-center">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/35">作品信息</p>
          <dl className="mt-5 divide-y divide-white/[0.07] border-y border-white/[0.07]">
            <div className="flex justify-between gap-4 py-3 text-sm">
              <dt className="text-white/45">类型</dt><dd className="text-right text-white/80">{work.subtitle}</dd>
            </div>
            {'creator' in work && (
              <div className="flex justify-between gap-4 py-3 text-sm">
                <dt className="text-white/45">创作者</dt><dd className="text-right text-white/80">{work.creator}</dd>
              </div>
            )}
            {'date' in work && (
              <div className="flex justify-between gap-4 py-3 text-sm">
                <dt className="text-white/45">更新</dt><dd className="text-right text-white/80">{work.date}</dd>
              </div>
            )}
            {'views' in work && 'likes' in work && (
              <div className="flex justify-between gap-4 py-3 text-sm">
                <dt className="text-white/45">浏览 / 喜欢</dt><dd className="text-right text-white/80">{work.views} / {work.likes}</dd>
              </div>
            )}
          </dl>
          {'tags' in work && (
            <div className="mt-4 flex flex-wrap gap-2">
              {work.tags.map((tag) => <span key={tag} className="rounded-full border border-white/10 px-2.5 py-1 text-xs text-white/55">{tag}</span>)}
            </div>
          )}
          <p className="mt-6 text-xs leading-5 text-white/35">
            此页展示作品公开信息。示例资料不代表真实项目或交易承诺。
          </p>
          <Link href="/create" className="mt-6 inline-flex w-fit items-center rounded-xl px-5 py-3 text-sm font-semibold text-white transition hover:brightness-110" style={{ background: work.accent }}>
            开始一个项目
          </Link>
        </aside>
      </section>
    </main>
  )
}
