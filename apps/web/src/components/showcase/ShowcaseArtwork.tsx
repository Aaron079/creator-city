import type { CSSProperties } from 'react'
import type { SHOWCASE_WORKS } from '@/lib/showcase/works'

type ShowcaseWork = typeof SHOWCASE_WORKS[number]

export function ShowcaseArtwork({ work, className = '' }: { work: ShowcaseWork; className?: string }) {
  const backgroundImage = work.visual === 'paper'
    ? `radial-gradient(ellipse at 70% 20%, #fff9 0%, transparent 32%), linear-gradient(145deg, #e5dfd4, #b8b2a8 58%, #8b8881)`
    : work.visual === 'interface'
      ? `radial-gradient(ellipse at 80% 20%, ${work.accent}66 0%, transparent 35%), linear-gradient(145deg, #dce5ed, #9cabb8 60%, #667786)`
      : `radial-gradient(ellipse at 72% 28%, ${work.accent}aa 0%, transparent 26%), linear-gradient(145deg, ${work.from}, #101923 72%, #273545)`

  return (
    <div
      aria-hidden="true"
      className={`relative isolate overflow-hidden ${className}`}
      style={{ backgroundImage } as CSSProperties}
    >
      {work.visual === 'noir' && (
        <div className="absolute inset-x-0 bottom-0 flex h-[62%] items-end justify-center gap-[2%] opacity-80">
          {[31, 48, 38, 72, 54, 84, 49, 66, 36, 57, 43].map((height, index) => (
            <span
              key={index}
              className="block w-[7%] border-t border-white/15 bg-gradient-to-b from-[#405366] to-[#111a25]"
              style={{ height: `${height}%` }}
            />
          ))}
        </div>
      )}
      {work.visual === 'horizon' && (
        <>
          <div className="absolute left-[58%] top-[20%] h-[27%] aspect-square rounded-full bg-[#e8c590] shadow-[0_0_70px_24px_rgba(232,197,144,0.28)]" />
          <div className="absolute inset-x-0 bottom-0 h-[44%] bg-[#273443] [clip-path:polygon(0_76%,18%_22%,37%_67%,61%_10%,82%_62%,100%_18%,100%_100%,0_100%)]" />
          <div className="absolute inset-x-0 bottom-0 h-[28%] bg-[#182330] [clip-path:polygon(0_45%,23%_0,46%_55%,70%_8%,100%_60%,100%_100%,0_100%)]" />
        </>
      )}
      {work.visual === 'paper' && (
        <>
          <div className="absolute left-[18%] top-[14%] h-[76%] w-[62%] rotate-[-7deg] rounded-sm border border-white/70 bg-[#f4f0e8]/75 shadow-[0_24px_50px_rgba(34,38,42,0.18)]" />
          <div className="absolute left-[25%] top-[28%] h-px w-[42%] rotate-[-7deg] bg-[#88857d]/60" />
          <div className="absolute left-[28%] top-[37%] h-px w-[34%] rotate-[-7deg] bg-[#88857d]/40" />
          <div className="absolute left-[30%] top-[46%] h-px w-[38%] rotate-[-7deg] bg-[#88857d]/35" />
        </>
      )}
      {work.visual === 'interface' && (
        <div className="absolute left-[19%] top-[20%] w-[63%] rotate-[-4deg] rounded-xl border border-white/70 bg-white/80 p-3 shadow-[0_28px_60px_rgba(26,43,59,0.2)] sm:p-4">
          <div className="flex gap-1.5"><i className="h-1.5 w-1.5 rounded-full bg-[#c3ccd4]"/><i className="h-1.5 w-1.5 rounded-full bg-[#c3ccd4]"/><i className="h-1.5 w-1.5 rounded-full bg-[#c3ccd4]"/></div>
          <div className="mt-3 grid grid-cols-[0.7fr_1.3fr] gap-2">
            <div className="space-y-1.5"><i className="block h-2 rounded bg-[#d6dfe6]"/><i className="block h-2 w-4/5 rounded bg-[#e1e7eb]"/><i className="block h-2 w-3/5 rounded bg-[#e1e7eb]"/></div>
            <div className="h-12 rounded-md bg-gradient-to-br from-[#a8bdce] to-[#e3c5a7] sm:h-16" />
          </div>
        </div>
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-white/10" />
      <div className="absolute left-5 top-5 flex items-center gap-2 text-[9px] font-semibold uppercase tracking-[0.18em] text-white/80">
        <span className="h-px w-5 bg-current" /> Creator City · Case
      </div>
    </div>
  )
}
