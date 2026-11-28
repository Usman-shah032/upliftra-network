/**
 * Shared classes for text-like controls (Input, Select, SearchInput) so every
 * field has the same 44px height, border, focus ring and disabled look.
 */
export const fieldClasses = [
  'h-11 w-full rounded-control border bg-surface text-sm text-ink',
  'placeholder:text-subtle',
  'transition-[border-color,box-shadow] duration-150',
  'focus:outline-none focus:border-brand-600 focus:ring-4 focus:ring-focus/20',
  'disabled:cursor-not-allowed disabled:border-line disabled:bg-canvas disabled:text-muted',
].join(' ')

/** Border and focus colours for a field in an error state. */
export const fieldErrorClasses =
  'border-danger-600 focus:border-danger-600 focus:ring-danger-600/15'
