// Shared community section header — no 'use client', works in server and client pages.
// Renders a breadcrumb row: ← 社群 / [district name + desc] / [district pills]

import Link from 'next/link'

const DISTRICTS = [
  { en: 'Plaza', href: '/explore' },
  { en: 'Gallery', href: '/assets' },
  { en: 'Studio', href: '/studio' },
  { en: 'Market', href: '/marketplace' },
  { en: 'Passport', href: '/me' },
] as const

interface CommunitySectionHeaderProps {
  districtZh: string
  desc: string
  activeHref: string
}

export function CommunitySectionHeader({ districtZh, desc, activeHref }: CommunitySectionHeaderProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-[var(--cc-line)] pb-4">
      <Link href="/community" className="shrink-0 text-[12px] font-medium text-[var(--cc-muted)] no-underline hover:text-[var(--cc-ink)]">
        ← 社群
      </Link>
      <div className="flex min-w-0 items-baseline gap-2 overflow-hidden">
        <span className="shrink-0 text-[12px] font-semibold text-[var(--cc-ink)]">
          {districtZh}
        </span>
        <span className="overflow-hidden text-ellipsis whitespace-nowrap text-[11px] text-[var(--cc-muted)]">
          {desc}
        </span>
      </div>
      <nav aria-label="City districts" className="ml-auto flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1">
        {DISTRICTS.map((d) => {
          const active = activeHref === d.href
          return (
            <Link
              key={d.href}
              href={d.href}
              aria-current={active ? 'page' : undefined}
              className={`border-b-2 py-2 text-[11px] font-medium no-underline transition-colors ${active ? 'border-[var(--cc-blue)] text-[var(--cc-blue)]' : 'border-transparent text-[var(--cc-muted)] hover:text-[var(--cc-ink)]'}`}
            >
              {d.en}
            </Link>
          )
        })}
      </nav>
    </div>
  )
}
