import { useEffect, useState } from 'react'
import { prefersReducedMotion } from '../lib/motion'

const GLYPHS = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789'

/**
 * Departures-board text: each character flips through random glyphs, then settles,
 * left to right. Reduced motion shows the final text straight away.
 */
export function SplitFlap({ text, delay = 0, className = '' }: { text: string; delay?: number; className?: string }) {
  const reduced = prefersReducedMotion()
  const [flipping, setShown] = useState(() => text.replace(/\S/g, ' '))
  const shown = reduced ? text : flipping

  useEffect(() => {
    if (reduced) return
    const start = performance.now() + delay
    let raf = 0
    let last = 0
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      if (now - last < 55) return // ~18 flips a second reads as mechanical, not a blur
      last = now
      const t = now - start
      let settled = true
      const next = [...text]
        .map((ch, i) => {
          if (ch === ' ' || t >= 260 + i * 85) return ch
          settled = false
          return t < 0 ? ' ' : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]
        })
        .join('')
      setShown(next)
      if (settled) cancelAnimationFrame(raf)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [text, delay, reduced])

  return (
    <span className={`inline-flex items-center ${className}`} aria-label={text} role="text">
      {[...shown].map((ch, i) =>
        text[i] === ' ' ? (
          <span key={i} className="inline-block w-[0.4em]" aria-hidden="true" />
        ) : (
          <span key={i} className="flap" aria-hidden="true">
            {ch === ' ' ? ' ' : ch}
          </span>
        ),
      )}
    </span>
  )
}
