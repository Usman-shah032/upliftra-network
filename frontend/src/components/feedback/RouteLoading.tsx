/**
 * Loading feedback for lazily loaded route modules.
 *
 * - RouteLoading fills the page area while a route module is being fetched
 *   on a direct visit (the layout's hydrate fallback). It keeps the page
 *   shell, uses the ordinary page spacing so the footer does not jump, and
 *   announces itself once through a single polite live region.
 * - RoutePending is the thin bar shown at the top of the viewport while a
 *   client-side navigation is still loading the next route module. It is
 *   fixed, so it never shifts the layout, and it carries the same text for
 *   assistive technology.
 */

const ringClass =
  'h-5 w-5 animate-spin rounded-full border-2 border-line border-t-brand-600 motion-reduce:animate-none'

type RouteLoadingProps = {
  /** Plain row without page container and minimum height (auth column). */
  compact?: boolean
}

function RouteLoading({ compact = false }: RouteLoadingProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={
        compact
          ? 'flex items-center justify-center py-10'
          : 'container-page flex min-h-[60vh] items-center justify-center section-y'
      }
    >
      <div className="flex items-center gap-3 text-supporting text-muted">
        <span aria-hidden="true" className={ringClass} />
        <span>Loading page…</span>
      </div>
    </div>
  )
}

type RoutePendingProps = {
  active: boolean
  /** Sit just below the sticky site header (public and portal layouts). */
  belowHeader?: boolean
}

export function RoutePending({ active, belowHeader = true }: RoutePendingProps) {
  if (!active) {
    return null
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={[
        'pointer-events-none fixed inset-x-0 z-40',
        belowHeader ? 'top-16 lg:top-[72px]' : 'top-0',
      ].join(' ')}
    >
      <div
        aria-hidden="true"
        className="h-0.5 w-full bg-brand-600 animate-pulse motion-reduce:animate-none"
      />
      <span className="sr-only">Loading page…</span>
    </div>
  )
}

export default RouteLoading
