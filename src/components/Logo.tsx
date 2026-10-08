export function Logo() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="sticker h-9 w-9 -rotate-6 rounded-[10px] bg-lemon">
        <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
          <path
            d="M3 7.5A1.5 1.5 0 0 1 4.5 6h15A1.5 1.5 0 0 1 21 7.5V10a2 2 0 0 0 0 4v2.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 16.5V14a2 2 0 0 0 0-4z"
            fill="var(--pink)"
            stroke="var(--ink)"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M15 7v10" stroke="var(--ink)" strokeWidth="1.8" strokeDasharray="1.6 1.7" />
        </svg>
      </span>
      <span className="font-display text-[1.375rem] font-extrabold tracking-tight">SeatSync</span>
    </span>
  )
}
