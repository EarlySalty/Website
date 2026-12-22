import { type ReactNode, useEffect, useRef, useState } from 'react'

export function ScrollBox({ hint, label, className, children }: { hint: string; label: string; className: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [overflowing, setOverflowing] = useState(false)

  useEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(() => setOverflowing(element.scrollWidth - element.clientWidth > 1))
    observer.observe(element)
    Array.from(element.children).forEach((child) => observer.observe(child))
    return () => observer.disconnect()
  }, [])

  return (
    <>
      {overflowing && <p className="mb-2 text-right text-xs font-semibold text-sky-300">{hint} →</p>}
      <div ref={box} className={`overflow-x-auto ${className}`} {...(overflowing ? { role: 'region', 'aria-label': label, tabIndex: 0 } : {})}>
        {children}
      </div>
    </>
  )
}
