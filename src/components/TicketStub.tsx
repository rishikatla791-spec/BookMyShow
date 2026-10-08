import { useEffect, useRef } from 'react'
import { prefersReducedMotion, replayClass } from '../lib/motion'
import { SplitFlap } from './SplitFlap'

const OUTLINE =
  'M14 4h292a10 10 0 0 1 10 10v44a16 16 0 0 0 0 32v44a10 10 0 0 1-10 10H14A10 10 0 0 1 4 134V90a16 16 0 0 0 0-32V14A10 10 0 0 1 14 4z'

type Props = {
  className?: string
  fill?: string
  row?: string
  seat?: string
  /** Swap the barcode for a face whose eyes follow the pointer; poke it to make it blink. */
  face?: boolean
}

/** A ticket stub drawn in code: notched sides, perforation, split-flap seat. Decoration, not a real ticket. */
export function TicketStub({ className = '', fill = 'var(--lemon)', row = 'C', seat = '12', face = false }: Props) {
  const root = useRef<HTMLDivElement>(null)

  function poke() {
    replayClass(root.current, 'poke')
    root.current?.querySelectorAll('[data-eye]').forEach((eye) => replayClass(eye, 'blink'))
  }

  return (
    <div
      ref={root}
      className={`@container relative aspect-[330/158] select-none ${face ? 'cursor-pointer' : ''} ${className}`}
      onClick={face ? poke : undefined}
    >
      <svg viewBox="0 0 330 158" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
        <path d={OUTLINE} transform="translate(7 7)" fill="var(--ink)" />
        <path d={OUTLINE} fill={fill} stroke="var(--ink)" strokeWidth="3" strokeLinejoin="round" />
        <path d="M228 10v138" stroke="var(--ink)" strokeWidth="3" strokeDasharray="5 6" strokeLinecap="round" />
      </svg>
      <div className="absolute inset-y-[3%] right-[3%] left-0 grid grid-cols-[70%_30%]">
        <div className="flex flex-col justify-center gap-[2.4cqw] pl-[7.5cqw]">
          <span className="font-mono text-[4.1cqw] leading-none font-bold tracking-[0.12em]">ADMIT ONE</span>
          <SplitFlap text={`ROW ${row}`} className="text-[10.5cqw]" delay={250} />
          <SplitFlap text={`SEAT ${seat}`} className="text-[5.2cqw]" delay={650} />
        </div>
        <div className="grid place-items-center">{face ? <Face /> : <Barcode />}</div>
      </div>
    </div>
  )
}

function Barcode() {
  return (
    <svg viewBox="0 0 70 92" className="h-[62%]" aria-hidden="true">
      {[0, 5, 8, 14, 17, 21, 27, 30, 36, 40, 43, 49, 52, 58, 62].map((x, i) => (
        <rect key={x} x={x} y="0" width={i % 3 === 0 ? 3.5 : 2} height="92" fill="var(--ink)" />
      ))}
    </svg>
  )
}

/** Eyes track the pointer through one rAF-throttled listener (off for reduced motion). */
function Face() {
  const ref = useRef<SVGSVGElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el || prefersReducedMotion()) return
    let raf = 0
    let px = 0
    let py = 0
    const onMove = (e: PointerEvent) => {
      px = e.clientX
      py = e.clientY
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        const r = el.getBoundingClientRect()
        const dx = px - (r.left + r.width / 2)
        const dy = py - (r.top + r.height / 2)
        const d = Math.hypot(dx, dy) || 1
        const reach = Math.min(1, d / 220) * 5.5
        el.style.setProperty('--px', ((dx / d) * reach).toFixed(2))
        el.style.setProperty('--py', ((dy / d) * reach).toFixed(2))
      })
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => {
      window.removeEventListener('pointermove', onMove)
      cancelAnimationFrame(raf)
    }
  }, [])

  const pupil = { transform: 'translate(calc(var(--px, 0) * 1px), calc(var(--py, 0) * 1px))', transition: 'transform 90ms linear' }

  return (
    <svg ref={ref} viewBox="0 0 80 96" className="h-[66%] overflow-visible" aria-hidden="true">
      {[22, 58].map((cx) => (
        <g key={cx} data-eye="">
          <circle cx={cx} cy="38" r="15" fill="#fff" stroke="var(--ink)" strokeWidth="3.5" />
          <circle cx={cx} cy="38" r="6.5" fill="var(--ink)" style={pupil} />
        </g>
      ))}
      <ellipse cx="11" cy="60" rx="6" ry="3.5" fill="var(--pink)" opacity="0.9" />
      <ellipse cx="69" cy="60" rx="6" ry="3.5" fill="var(--pink)" opacity="0.9" />
      <path d="M28 66q12 12 24 0" fill="none" stroke="var(--ink)" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  )
}

/** Four-point sparkle, the festival-poster star. */
export function Sparkle({ className = '', fill = 'var(--ink)' }: { className?: string; fill?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M12 0c.9 6.6 4.5 10.6 12 12-7.5 1.4-11.1 5.4-12 12-.9-6.6-4.5-10.6-12-12C7.5 10.6 11.1 6.6 12 0z" fill={fill} />
    </svg>
  )
}
