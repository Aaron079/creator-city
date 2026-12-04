import Link from 'next/link'
import { Nav } from '@/components/layout/Nav'
import { SHOWCASE_WORKS } from '@/lib/showcase/works'

export default function ShowcasePage() {
  return (
    <main className="min-h-screen bg-[var(--cc-paper)] text-[var(--cc-ink)]">
      <Nav />
      <section className="mx-auto max-w-6xl px-6 pb-20 pt-28">
        <p className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-city-accent-glow">Creator City · Showcase</p>
        <h1 className="text-3xl font-bold tracking-tight md:text-5xl">作品展示</h1>
        <p className="mt-4 max-w-2xl text-sm leading-6 text-white/55 md:text-base">
          浏览创作案例与工作室作品。当前展示内容为示例资料。
        </p>

        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {SHOWCASE_WORKS.map((work) => (
            <Link
              key={work.id}
              href={`/showcase/${work.id}`}
              className="group rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5 transition hover:border-white/20 hover:bg-white/[0.06]"
              style={{ background: `linear-gradient(145deg, ${work.from}90, rgba(255,255,255,0.025) 65%)` }}
            >
              <div className="flex h-36 items-center justify-center rounded-xl border border-white/[0.06] bg-black/15 text-5xl">
                {work.icon}
              </div>
              <div className="mt-5 flex items-start justify-between gap-4">
                <div>
                  <h2 className="font-semibold text-white transition group-hover:text-city-accent-glow">{work.title}</h2>
                  <p className="mt-1 text-sm" style={{ color: work.accent }}>{work.subtitle}</p>
                </div>
                {'score' in work && (
                  <span className="text-sm font-semibold" style={{ color: work.accent }}>{work.score}</span>
                )}
              </div>
            </Link>
          ))}
        </div>
      </section>
    </main>
  )
}
