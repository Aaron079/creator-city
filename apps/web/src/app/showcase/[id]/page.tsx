import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Nav } from '@/components/layout/Nav'
import { ShowcaseArtwork } from '@/components/showcase/ShowcaseArtwork'
import { SHOWCASE_WORKS } from '@/lib/showcase/works'

export function generateStaticParams() {
  return SHOWCASE_WORKS.map(({ id }) => ({ id }))
}

export default function ShowcaseDetailPage({ params }: { params: { id: string } }) {
  const workIndex = SHOWCASE_WORKS.findIndex((item) => item.id === params.id)
  const work = SHOWCASE_WORKS[workIndex]

  if (!work) notFound()

  return (
    <main className="min-h-screen bg-[var(--cc-paper)] text-[var(--cc-ink)]">
      <Nav />
      <section className="mx-auto max-w-[1480px] px-6 pb-10 pt-28 sm:px-10 lg:pt-36">
        <Link href="/showcase" className="inline-flex items-center gap-2 text-[12px] text-[var(--cc-muted)] transition-colors hover:text-[var(--cc-blue)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--cc-blue)]">
          <ArrowLeft className="h-3.5 w-3.5" /> 全部案例
        </Link>
        <div className="mt-8 flex flex-wrap items-end justify-between gap-8 border-b border-[var(--cc-line)] pb-8 sm:pb-10">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--cc-blue)]">Case 0{workIndex + 1} · {work.subtitle}</p>
            <h1 className="mt-4 text-[clamp(38px,6vw,72px)] font-medium leading-none tracking-[-0.06em]">{work.title}</h1>
            <p className="mt-4 max-w-2xl text-[14px] leading-7 text-[var(--cc-muted)]">{work.summary}</p>
          </div>
          <span className="mb-1 rounded-full border border-[var(--cc-line)] bg-white px-3 py-1.5 text-[10px] text-[var(--cc-muted)]">演示案例 · 非真实项目</span>
        </div>
      </section>

      <section className="mx-auto grid max-w-[1480px] gap-5 px-6 sm:px-10 lg:grid-cols-[1.55fr_0.75fr]">
        <ShowcaseArtwork work={work} className="aspect-[16/9] rounded-2xl sm:rounded-3xl" />
        <aside className="flex flex-col justify-between rounded-2xl border border-[var(--cc-line)] bg-white p-6 sm:p-8">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--cc-blue)]">审片批注样例 · {work.review.timecode}</p>
            <blockquote className="mt-6 text-[22px] font-medium leading-[1.45] tracking-[-0.035em]">“{work.review.note}”</blockquote>
          </div>
          <div className="mt-8 border-t border-[var(--cc-line)] pt-4">
            <p className="text-[10px] text-[var(--cc-muted)]">制作阶段</p>
            <p className="mt-2 text-[13px] font-semibold">{work.delivery}</p>
          </div>
        </aside>
      </section>

      <section className="mx-auto grid max-w-[1480px] gap-12 px-6 py-16 sm:px-10 sm:py-20 lg:grid-cols-[0.8fr_1.2fr]">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--cc-blue)]">制作脉络</p>
          <h2 className="mt-4 max-w-md text-[30px] font-semibold leading-tight tracking-[-0.05em] sm:text-[38px]">让每一步都能接得上下一步。</h2>
          <p className="mt-4 max-w-md text-[13px] leading-7 text-[var(--cc-muted)]">从创意整理到版本交付，项目资料与审片意见留在同一条制作脉络中。</p>
        </div>
        <div className="grid gap-0 border-t border-[var(--cc-line)] sm:grid-cols-2">
          {work.process.map((step, index) => (
            <div key={step} className={`border-b border-[var(--cc-line)] py-5 ${index % 2 === 1 ? 'sm:pl-7' : 'sm:pr-7'}`}>
              <p className="text-[10px] font-semibold tracking-[0.14em] text-[var(--cc-blue)]">0{index + 1}</p>
              <p className="mt-3 text-[15px] font-semibold">{step}</p>
              <p className="mt-1.5 text-[11px] leading-5 text-[var(--cc-muted)]">项目内容、反馈与版本记录在此阶段持续沉淀。</p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-y border-[var(--cc-line)] bg-white">
        <div className="mx-auto grid max-w-[1480px] gap-8 px-6 py-10 sm:px-10 md:grid-cols-[0.65fr_1.35fr] md:py-12">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--cc-blue)]">来源与授权</p>
            <h2 className="mt-3 text-[22px] font-semibold tracking-[-0.04em]">交接时，信息也一起到位。</h2>
          </div>
          <div>
            <p className="text-[13px] leading-6 text-[var(--cc-ink)]">{work.sourceExample}</p>
            <p className="mt-3 text-[11px] leading-5 text-[var(--cc-muted)]">此处为字段展示样例。具体来源与授权范围应由项目参与者逐项补充、确认。</p>
            <p className="mt-4 inline-flex rounded-full bg-[#f2f4f6] px-3 py-1.5 text-[10px] text-[var(--cc-muted)]">示例记录 · 待项目方核验</p>
          </div>
        </div>
      </section>

      <section className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-6 px-6 py-12 sm:px-10 sm:py-16">
        <div><p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--cc-blue)]">你的下一个项目</p><p className="mt-2 text-[22px] font-semibold tracking-[-0.04em]">从一份清楚的项目包开始。</p></div>
        <Link href="/create" className="inline-flex min-h-11 items-center gap-2 rounded-md bg-[var(--cc-blue)] px-5 text-[13px] font-semibold text-white transition-colors hover:bg-[#1e49bc] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cc-blue)]">
          开始一个项目 <ArrowRight className="h-4 w-4" />
        </Link>
      </section>
    </main>
  )
}
