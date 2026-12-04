'use client'

import { useRef, type PointerEvent, type ReactNode } from 'react'
import styles from './CursorReactiveMark.module.css'

export function CursorReactiveMark({ children }: { children: ReactNode }) {
  const markRef = useRef<HTMLSpanElement>(null)

  const handlePointerMove = (event: PointerEvent<HTMLSpanElement>) => {
    if (event.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const mark = markRef.current
    const control = mark?.closest('a, button') ?? mark?.parentElement
    if (!mark || !control) return

    const rect = control.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width - 0.5
    const y = (event.clientY - rect.top) / rect.height - 0.5
    mark.style.setProperty('--cursor-mark-x', `${x * 5}px`)
    mark.style.setProperty('--cursor-mark-y', `${y * 5}px`)
    mark.dataset.active = 'true'
  }

  const reset = () => {
    const mark = markRef.current
    if (!mark) return
    mark.style.setProperty('--cursor-mark-x', '0px')
    mark.style.setProperty('--cursor-mark-y', '0px')
    delete mark.dataset.active
  }

  return (
    <span
      ref={markRef}
      className={styles.mark}
      aria-hidden="true"
      onPointerMove={handlePointerMove}
      onPointerLeave={reset}
      onPointerCancel={reset}
    >
      {children}
    </span>
  )
}
