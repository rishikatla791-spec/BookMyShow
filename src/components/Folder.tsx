import type { ReactNode } from 'react'
import { Link } from 'react-router'

export type FolderTab = { label: string; to: string; active?: boolean; tint?: string }

/** A sheet with folder tabs on top: the active tab is part of the sheet, the others sit behind it. */
export function Folder({ tabs, children, className = '' }: { tabs: FolderTab[]; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <nav className="relative z-10 flex items-end gap-1.5 pl-4" aria-label="Sections">
        {tabs.map((t) =>
          t.active ? (
            <span
              key={t.to}
              aria-current="page"
              className="relative -mb-[2px] rounded-t-[0.9rem] border-2 border-b-0 border-ink bg-paper px-5 pt-2.5 pb-3 text-[0.9375rem] font-extrabold"
            >
              {t.label}
            </span>
          ) : (
            <Link
              key={t.to}
              to={t.to}
              replace
              className={`mb-0 rounded-t-[0.9rem] border-2 border-b-0 border-ink px-5 pt-1.5 pb-2 text-[0.9375rem] font-bold transition-transform duration-150 hover:-translate-y-1 ${t.tint ?? 'bg-lilac'}`}
            >
              {t.label}
            </Link>
          ),
        )}
      </nav>
      <div className="slab relative rounded-tl-none">{children}</div>
    </div>
  )
}
