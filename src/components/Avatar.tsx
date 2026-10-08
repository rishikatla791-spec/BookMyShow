type Props = { url: string | null | undefined; name?: string | null; size?: number; className?: string }

/** A profile photo in a thick outline, or a silhouette sticker until one is added. */
export function Avatar({ url, name, size = 36, className = '' }: Props) {
  const style = { width: size, height: size, borderWidth: size >= 64 ? 3 : 2 }
  if (url) {
    return (
      <img
        src={url}
        alt={name ? `${name}'s photo` : 'Profile photo'}
        style={style}
        referrerPolicy="no-referrer"
        className={`shrink-0 rounded-full border-ink bg-lilac object-cover ${className}`}
      />
    )
  }
  return (
    <span
      role="img"
      aria-label="No profile photo"
      style={style}
      className={`grid shrink-0 place-items-end overflow-hidden rounded-full border-ink bg-lilac ${className}`}
    >
      <svg viewBox="0 0 40 40" className="h-[86%] w-[86%]" aria-hidden="true">
        <circle cx="20" cy="15" r="7.5" fill="var(--paper)" stroke="var(--ink)" strokeWidth="2.2" />
        <path d="M5 41c1.5-9 7.5-14 15-14s13.5 5 15 14" fill="var(--paper)" stroke="var(--ink)" strokeWidth="2.2" />
      </svg>
    </span>
  )
}
