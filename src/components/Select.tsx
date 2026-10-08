import type { SelectHTMLAttributes } from 'react'

/** Native select in the sticker style (native keeps phones' wheel pickers and accessibility). */
export function Select({ className = '', children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={`relative inline-flex ${className}`}>
      <select
        {...props}
        className="input min-h-11 w-full cursor-pointer appearance-none rounded-full pr-10 pl-4 text-[0.9375rem] font-extrabold shadow-hard-sm"
      >
        {children}
      </select>
      <svg viewBox="0 0 24 24" className="pointer-events-none absolute top-1/2 right-4 h-4 w-4 -translate-y-1/2" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
        <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  )
}
