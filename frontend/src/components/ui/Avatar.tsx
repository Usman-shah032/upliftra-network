import { useEffect, useState, type ImgHTMLAttributes } from 'react'

type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl'

type AvatarProps = Omit<ImgHTMLAttributes<HTMLImageElement>, 'alt'> & {
  src?: string
  alt?: string
  name?: string
  size?: AvatarSize
  online?: boolean
}

const sizeClasses: Record<AvatarSize, string> = {
  xs: 'h-7 w-7 text-[10px]',
  sm: 'h-9 w-9 text-xs',
  md: 'h-11 w-11 text-sm',
  lg: 'h-14 w-14 text-base',
  xl: 'h-20 w-20 text-xl',
}

function getInitials(name?: string) {
  if (!name?.trim()) return '?'

  const parts = name.trim().split(/\s+/)

  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase()
  }

  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

/** Attempts per address: the first load and one retry after `RETRY_DELAY_MS`; then the initials stay until the address changes. */
const MAX_ATTEMPTS = 2
const RETRY_DELAY_MS = 15_000

/**
 * A person's picture, or their initials without one. An image that fails
 * to load (the stored picture is gone, the session ended, the storage is
 * unavailable) falls back to the initials and is retried once after a
 * short delay; a second failure keeps the initials for that address, so
 * there is never a retry loop and a failed element fires no further
 * error events. The count is kept per address: a newer picture at another
 * address is always tried afresh, and an old failure can never hide it.
 */
function Avatar({
  src,
  alt,
  name,
  size = 'md',
  online = false,
  className = '',
  onError,
  ...props
}: AvatarProps) {
  const initials = getInitials(name)
  const [failure, setFailure] = useState<{ src: string; attempts: number; retrying: boolean }>()
  const failed = failure !== undefined && failure.src === src ? failure : undefined
  const showImage = src !== undefined && src !== '' && (failed === undefined || failed.retrying)
  const retryPending = failed !== undefined && !failed.retrying && failed.attempts < MAX_ATTEMPTS

  useEffect(() => {
    if (!retryPending) return undefined
    const timer = window.setTimeout(() => setFailure((previous) => (previous === undefined ? previous : { ...previous, retrying: true })), RETRY_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [retryPending])

  return (
    <span
      className={[
        'relative inline-flex shrink-0 items-center justify-center',
        'overflow-visible rounded-full',
        sizeClasses[size],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {showImage ? (
        <img
          {...props}
          src={src}
          alt={alt ?? name ?? 'User avatar'}
          decoding="async"
          referrerPolicy="same-origin"
          onError={(event) => {
            setFailure((previous) => ({ src, attempts: (previous?.src === src ? previous.attempts : 0) + 1, retrying: false }))
            onError?.(event)
          }}
          className="h-full w-full rounded-full border border-line bg-surface object-cover"
        />
      ) : (
        <span
          aria-label={alt ?? name ?? 'User avatar'}
          className="flex h-full w-full items-center justify-center rounded-full bg-navy-900 font-semibold text-white"
        >
          {initials}
        </span>
      )}

      {online && (
        <span
          aria-label="Online"
          className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-success-600"
        />
      )}
    </span>
  )
}

export default Avatar
