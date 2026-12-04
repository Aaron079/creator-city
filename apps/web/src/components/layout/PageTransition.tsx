'use client'

import { usePathname } from 'next/navigation'

const FULL_SCREEN_PATHS = ['/create']
const DARK_WORKSPACE_PATHS = ['/create', '/chat/', '/review/', '/delivery/', '/share/', '/guest/review/']

interface Props {
  children: React.ReactNode
}

export function PageTransition({ children }: Props) {
  const pathname = usePathname()
  const isFullScreen = FULL_SCREEN_PATHS.some((p) => pathname.startsWith(p))
  const isDarkWorkspace = DARK_WORKSPACE_PATHS.some((p) => pathname.startsWith(p))

  return (
    <div className={`relative${isDarkWorkspace ? '' : ' cc-light-page'}`} style={{ isolation: 'isolate' }}>
      <div key={pathname} style={isFullScreen ? { height: '100vh' } : undefined}>
        {children}
      </div>
    </div>
  )
}
