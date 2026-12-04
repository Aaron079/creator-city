import Link from 'next/link'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { Nav } from '@/components/layout/Nav'
import { ShowcaseArtwork } from '@/components/showcase/ShowcaseArtwork'
import { SHOWCASE_WORKS } from '@/lib/showcase/works'

export default function ShowcasePage() {
  return (
    <main className="min-h-screen bg-[var(--cc-paper)] text-[var(--cc-ink)]">
      <Nav />
      <section className="mx-auto max-w-[1480px] px-6 pb-20 pt-28 sm:px-10 lg:pt-36">
        <div className="flex flex-wrap items-end justify-between gap-6 border-b border-[var(--cc-line)] pb-8 sm:pb-10">
          <div>
            <p className="mb-4 text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--cc-blue)]">Creator City · 案例档案</p>
            <h1 className="max-w-3xl text-[clamp(38px,6vw,72px)] font-medium leading-[1.02] tracking-[-0.06em]">从创意，到可以交付。</h1>
            <p className="mt-5 max-w-2xl text-[14px] leading-7 text-[var(--cc-muted)] sm:text-[16px]">看看企划、镜头、审片和交接如何连成一个完整制作过程。</p>
          </div>
          <Link href="/create" className="inline-flex min-h-11 items-center gap-2 rounded-md bg-[var(--cc-blue)] px-5 text-[13px] font-semibold text-white transition-colors hover:bg-[#1e49bc] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cc-blue)]">
            开始一个项目 <ArrowDownRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mb-6 mt-8 flex items-center justify-between gap-4">
          <p className="text-[12px] font-medium text-[var(--cc-muted)]">精选制作案例 <span className="ml-1 text-[#98a2b3]">/ 06</span></p>
          <span className="rounded-full border border-[var(--cc-line)] bg-white px-3 py-1.5 text-[10px] text-[var(--cc-muted)]">演示资料 · 非真实项目</span>
        </div>

        <div className="grid gap-x-5 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">
          {SHOWCASE_WORKS.map((work, index) => (
            <Link key={work.id} href={`/showcase/${work.id}`} className="group block rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--cc-blue)]">
              <ShowcaseArtwork work={work} className="aspect-[4/3] rounded-xl transition-transform duration-300 ease-out group-hover:-translate-y-1" />
              <div className="mt-4 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--cc-muted)]">CASE 0{index + 1} · {work.subtitle}</p>
                  <h2 className="mt-2 text-[21px] font-semibold tracking-[-0.035em] transition-colors group-hover:text-[var(--cc-blue)]">{work.title}</h2>
                </div>
                <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--cc-line)] text-[var(--cc-muted)] transition-all duration-200 group-hover:border-[var(--cc-blue)] group-hover:bg-[var(--cc-blue)] group-hover:text-white">
                  <ArrowUpRight className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2 line-clamp-2 max-w-xl text-[13px] leading-6 text-[var(--cc-muted)]">{work.summary}</p>
              <div className="mt-4 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-[#77818d]">
                {work.process.slice(0, 3).map((step, stepIndex) => <span key={step}>{step}{stepIndex < 2 ? <span className="ml-3 text-[#c1c7cd]">/</span> : null}</span>)}
              </div>
            </Link>
          ))}
        </div>
      </section>
    </main>
  )
}
