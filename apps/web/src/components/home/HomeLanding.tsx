'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { useCurrentUser } from '@/lib/auth/use-current-user'
import { useAuthStore } from '@/store/auth.store'

const NAV_GROUPS = [
  { label: '项目', items: [{ label: '项目中心', href: '/projects' }, { label: '工作台', href: '/dashboard' }, { label: '资产中心', href: '/assets' }] },
  { label: '工作室', items: [{ label: '创作画布', href: '/create' }, { label: '生成任务', href: '/tasks' }, { label: 'API 中心', href: '/providers' }] },
  { label: '审片', items: [{ label: '选择项目进入审片', href: '/projects' }, { label: '客户交付', href: '/projects' }] },
  { label: '市场', items: [{ label: '创作者市场', href: '/marketplace' }, { label: '创作者主页', href: '/creator-profile-preview' }, { label: '需求广场', href: '/demand-board-preview' }, { label: '报价方案', href: '/proposal-flow-preview' }] },
] as const

const CAPABILITIES = [
  { index: '01', title: '企划', detail: '把故事想法整理成可执行的制作方案。' },
  { index: '02', title: '制作', detail: '让镜头、素材与团队协作保持在同一项目中。' },
  { index: '03', title: '交付', detail: '审片、批注、来源与授权随作品一起沉淀。' },
]

function getUserName(displayName?: string | null, email?: string | null) {
  if (displayName?.trim()) return displayName.trim()
  if (email?.trim()) return email.split('@')[0]
  return '用户'
}

export function HomeLanding() {
  const router = useRouter()
  const [openMenu, setOpenMenu] = useState<string | null>(null)
  const navRef = useRef<HTMLElement>(null)
  const menuCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const { user, isAuthenticated } = useAuthStore()
  const { status, user: sessionUser } = useCurrentUser()
  const effectiveUser = sessionUser ?? ((status === 'loading' || status === 'unknown') ? user : null)
  const authenticated = status === 'authenticated' || ((status === 'loading' || status === 'unknown') && isAuthenticated)

  const enterStudio = useCallback((event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()
    // /api/projects/ensure chooses the current user's project when the canvas boots.
    router.push('/create')
  }, [router])

  const openNavMenu = (key: string) => {
    if (menuCloseTimer.current) clearTimeout(menuCloseTimer.current)
    menuCloseTimer.current = null
    setOpenMenu(key)
  }

  const scheduleNavMenuClose = () => {
    menuCloseTimer.current = setTimeout(() => setOpenMenu(null), 150)
  }

  useEffect(() => {
    if (!openMenu) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenu(null)
    }
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !navRef.current?.contains(event.target)) {
        setOpenMenu(null)
      }
    }
    document.addEventListener('keydown', closeOnEscape)
    document.addEventListener('pointerdown', closeOnOutsideClick)
    return () => {
      document.removeEventListener('keydown', closeOnEscape)
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      if (menuCloseTimer.current) clearTimeout(menuCloseTimer.current)
    }
  }, [openMenu])

  return (
    <main className="min-h-screen overflow-hidden bg-[var(--cc-paper)] text-[var(--cc-ink)]">
      <header className="relative z-20 border-b border-[var(--cc-line)] bg-[var(--cc-paper)]">
        <div className="mx-auto flex h-[72px] max-w-[1480px] items-center justify-between gap-6 px-6 sm:px-10">
          <Link href="/" className="text-[20px] font-semibold tracking-[-0.045em] text-[var(--cc-ink)]">Creator City</Link>
          <nav ref={navRef} aria-label="主导航" className="hidden items-center gap-1 md:flex">
            {NAV_GROUPS.map((group) => (
              <details
                key={group.label}
                open={openMenu === group.label}
                className="group relative"
                onMouseEnter={() => openNavMenu(group.label)}
                onMouseLeave={scheduleNavMenuClose}
              >
                <summary
                  onClick={(event) => {
                    event.preventDefault()
                    setOpenMenu((current) => {
                      if (current !== group.label) return group.label
                      return window.matchMedia('(hover: none)').matches ? null : current
                    })
                  }}
                  className="flex h-10 cursor-pointer list-none items-center gap-2 rounded-lg px-3 text-[13px] text-[var(--cc-muted)] transition-colors duration-150 hover:bg-black/[0.035] hover:text-[var(--cc-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cc-blue)]"
                >
                  {group.label}<span aria-hidden="true" className="text-[10px]">⌄</span>
                </summary>
                <div
                  onMouseEnter={() => openNavMenu(group.label)}
                  onMouseLeave={scheduleNavMenuClose}
                  className="absolute left-0 top-full mt-2 min-w-[190px] rounded-xl border border-[var(--cc-line)] bg-white p-1.5 shadow-[0_14px_34px_rgba(20,30,45,0.10)]"
                >
                  {group.items.map((item) => <Link key={`${group.label}-${item.label}`} href={item.href} onClick={(event) => { setOpenMenu(null); if (item.href === '/create') enterStudio(event) }} className="flex min-h-10 items-center rounded-lg px-3 text-[13px] text-[var(--cc-muted)] transition-colors duration-150 hover:bg-blue-50 hover:text-[var(--cc-blue)] focus-visible:outline-2 focus-visible:outline-[var(--cc-blue)]">{item.label}</Link>)}
                </div>
              </details>
            ))}
          </nav>
          <div className="flex shrink-0 items-center gap-2">
            {authenticated && effectiveUser ? (
              <Link href="/account" className="rounded-lg border border-[var(--cc-line)] px-3.5 py-2 text-[13px] font-medium text-[var(--cc-ink)] transition-colors duration-150 hover:border-[var(--cc-blue)] hover:text-[var(--cc-blue)]">{getUserName(effectiveUser.displayName, effectiveUser.email)}</Link>
            ) : (
              <><Link href="/auth/login" className="rounded-lg px-3.5 py-2 text-[13px] font-medium text-[var(--cc-muted)] transition-colors duration-150 hover:text-[var(--cc-ink)]">登录</Link><Link href="/auth/register" className="rounded-lg bg-[var(--cc-blue)] px-4 py-2.5 text-[13px] font-semibold text-white transition-colors duration-150 hover:bg-[#1e49bc]">注册</Link></>
            )}
          </div>
        </div>
      </header>

      <section className="mx-auto mt-5 max-w-[1480px] overflow-hidden rounded-[28px] border border-[var(--cc-line)] bg-white px-6 pb-8 pt-10 sm:px-10 sm:pt-12 lg:mt-7 lg:min-h-[calc(100vh-104px)] lg:px-14 lg:pt-14">
        <div className="relative z-10 max-w-[760px]">
          <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.17em] text-[var(--cc-blue)]">专业创意制作系统</p>
          <h1 className="max-w-[760px] text-[clamp(34px,4.1vw,60px)] font-medium leading-[1.12] tracking-[-0.055em] text-[var(--cc-ink)]">从一个创意，走到完整成片。</h1>
          <p className="mt-4 max-w-[640px] text-[15px] leading-7 text-[var(--cc-muted)] sm:text-[17px]">让企划、镜头、素材、审片与交付，沿着同一条创作脉络向前。</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/create" onClick={enterStudio} className="inline-flex min-h-12 items-center gap-2 rounded-md bg-[var(--cc-blue)] px-6 text-[14px] font-semibold text-white transition-colors duration-150 hover:bg-[#1e49bc] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cc-blue)]">开始一个项目 <ArrowRight className="h-4 w-4" /></Link>
            <Link href="/projects" className="inline-flex min-h-12 items-center gap-2 rounded-md border border-[var(--cc-ink)] bg-white px-6 text-[14px] font-semibold text-[var(--cc-ink)] transition-colors duration-150 hover:border-[var(--cc-blue)] hover:text-[var(--cc-blue)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cc-blue)]">探索工作室</Link>
          </div>
        </div>
        <div className="relative -mx-10 mt-4 h-[300px] overflow-hidden before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:z-10 before:w-[12%] before:backdrop-blur-md before:[mask-image:linear-gradient(to_right,black,transparent)] before:content-[''] after:pointer-events-none after:absolute after:inset-y-0 after:right-0 after:z-10 after:w-[12%] after:backdrop-blur-md after:[mask-image:linear-gradient(to_left,black,transparent)] after:content-[''] sm:-mx-12 sm:h-[390px] lg:-mx-16 lg:mt-1 lg:h-[min(56vh,520px)]">
          <Image src="/brand/glass-light-ribbon.png" alt="层叠透亮、两端渐隐的玻璃光流" fill priority sizes="100vw" className="object-contain object-center [mask-image:linear-gradient(to_right,transparent_0%,black_9%,black_91%,transparent_100%)]" />
        </div>
        <div className="mx-auto mt-1 h-px w-full bg-gradient-to-r from-transparent via-[#9299a1] to-transparent" />
      </section>

      <section className="border-y border-[var(--cc-line)] bg-white">
        <div className="mx-auto grid max-w-[1480px] gap-0 px-6 sm:px-10 md:grid-cols-3">
          {CAPABILITIES.map((item, index) => <article key={item.index} className={`py-8 md:py-10 ${index > 0 ? 'border-t border-[var(--cc-line)] md:border-l md:border-t-0 md:pl-8' : ''} ${index < CAPABILITIES.length - 1 ? 'md:pr-8' : ''}`}>
            <div className="flex items-center justify-between text-[11px] font-semibold tracking-[0.1em] text-[var(--cc-blue)]"><span>{item.index}</span><ArrowUpRight className="h-4 w-4" /></div>
            <h2 className="mt-7 text-[24px] font-semibold tracking-[-0.04em]">{item.title}</h2>
            <p className="mt-2 max-w-[360px] text-[14px] leading-7 text-[var(--cc-muted)]">{item.detail}</p>
          </article>)}
        </div>
      </section>

      <section className="mx-auto grid max-w-[1480px] gap-8 px-6 py-16 sm:px-10 sm:py-24 md:grid-cols-[0.7fr_1.3fr]">
        <div><p className="text-[11px] font-semibold uppercase tracking-[0.17em] text-[var(--cc-blue)]">作品的完整脉络</p><h2 className="mt-4 max-w-[440px] text-[36px] font-semibold leading-tight tracking-[-0.055em] sm:text-[48px]">让创作过程，也成为作品的一部分。</h2></div>
        <div className="grid gap-5 border-t border-[var(--cc-line)] pt-6 sm:grid-cols-3 md:pt-8">
          <div><p className="text-[13px] font-semibold">来源可追踪</p><p className="mt-2 text-[13px] leading-6 text-[var(--cc-muted)]">素材来源与生成过程留在项目里。</p></div>
          <div><p className="text-[13px] font-semibold">授权可协作</p><p className="mt-2 text-[13px] leading-6 text-[var(--cc-muted)]">把权利范围和合作意向清楚交接。</p></div>
          <div><p className="text-[13px] font-semibold">交付可审阅</p><p className="mt-2 text-[13px] leading-6 text-[var(--cc-muted)]">按版本观看、批注和确认作品。</p></div>
        </div>
      </section>

      <footer className="border-t border-[var(--cc-line)] bg-white">
        <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-4 px-6 py-6 text-[12px] text-[var(--cc-muted)] sm:px-10">
          <span>Creator City · 创意制作与交付工作台</span>
          <div className="flex flex-wrap gap-x-5 gap-y-2"><Link href="/help" className="hover:text-[var(--cc-ink)]">帮助</Link><Link href="/pricing" className="hover:text-[var(--cc-ink)]">会员服务</Link><Link href="/terms-preview" className="hover:text-[var(--cc-ink)]">协议版权</Link></div>
        </div>
      </footer>
    </main>
  )
}
