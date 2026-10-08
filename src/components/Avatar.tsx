type Props = { url: string | null | undefined; name?: string | null; size?: number; className?: string }

/** A profile photo, or a neutral silhouette until one is added. */
export function Avatar({ url, name, size = 36, className = '' }: Props) {
  const style = { width: size, height: size }
  if (url) {
    return (
      <img
        src={url}
        alt={name ? `${name}'s photo` : 'Profile photo'}
        style={style}
        referrerPolicy="no-referrer"
        className={`shrink-0 rounded-full object-cover ring-1 ring-line ${className}`}
      />
    )
  }
  return (
    <span
      role="img"
      aria-label="No profile photo"
      style={style}
      className={`grid shrink-0 place-items-end overflow-hidden rounded-full bg-action-soft ring-1 ring-line ${className}`}
    >
      <svg viewBox="0 0 40 40" className="h-[88%] w-[88%] text-action" aria-hidden="true">
        <circle cx="20" cy="15" r="7.5" fill="currentColor" opacity="0.55" />
        <path d="M5 40c1.5-9 7.5-14 15-14s13.5 5 15 14z" fill="currentColor" opacity="0.55" />
      </svg>
    </span>
  )
}
