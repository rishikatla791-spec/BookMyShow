export function Logo() {
  return (
    <span className="inline-flex items-center gap-2 text-[1.0625rem] font-extrabold tracking-tight">
      <svg viewBox="0 0 32 32" className="h-7 w-7" aria-hidden="true">
        <rect width="32" height="32" rx="8" className="fill-action" />
        <path
          className="fill-action-ink"
          d="M8 10.5A2.5 2.5 0 0 1 10.5 8h11A2.5 2.5 0 0 1 24 10.5V13a3 3 0 0 0 0 6v2.5a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 8 21.5V19a3 3 0 0 0 0-6z"
        />
        <path className="stroke-action" strokeWidth="1.6" strokeDasharray="1.6 1.8" d="M19 9.5v13" />
      </svg>
      SeatSync
    </span>
  )
}
