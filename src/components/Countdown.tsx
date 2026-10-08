/** MM:SS on split-flap tiles; a tile flips only when its digit changes (keyed by value). */
export function Countdown({ ms, className = '' }: { ms: number; className?: string }) {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const mm = String(Math.floor(total / 60)).padStart(2, '0')
  const ss = String(total % 60).padStart(2, '0')
  const urgent = total <= 60
  return (
    <span
      className={`inline-flex items-center font-mono ${urgent ? 'text-danger' : ''} ${className}`}
      role="timer"
      aria-label={`${Number(mm)} minutes ${Number(ss)} seconds left`}
    >
      {[...mm].map((d, i) => (
        <span key={`m${i}-${d}`} className={`flap flip-in ${urgent ? 'bg-danger' : ''}`} aria-hidden="true">
          {d}
        </span>
      ))}
      <span className="mx-0.5 font-extrabold" aria-hidden="true">
        :
      </span>
      {[...ss].map((d, i) => (
        <span key={`s${i}-${d}`} className={`flap flip-in ${urgent ? 'bg-danger' : ''}`} aria-hidden="true">
          {d}
        </span>
      ))}
    </span>
  )
}
