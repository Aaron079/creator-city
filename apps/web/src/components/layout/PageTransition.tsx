'use client'

import { usePathname } from 'next/navigation'

const FULL_SCREEN_PATHS = ['/create']

interface Props {
  children: React.ReactNode
}

export function PageTransition({ children }: Props) {
  const pathname = usePathname()
  const isFullScreen = FULL_SCREEN_PATHS.some((p) => pathname.startsWith(p))

  return (
    <div className="relative" style={{ isolation: 'isolate' }}>
      <div key={pathname} style={isFullScreen ? { height: '100vh' } : undefined}>
        {children}
      </div>
    </div>
  )
}
