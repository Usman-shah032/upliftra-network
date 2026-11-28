/**
 * One button language for <Button> and <ButtonLink>: same variants, sizes,
 * focus ring and transitions, so a link that looks like a button and a real
 * button are indistinguishable.
 */

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'inverse'
export type ButtonSize = 'sm' | 'md' | 'lg'

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-brand-600 text-white shadow-sm hover:bg-brand-700 active:bg-brand-700 active:shadow-none focus-visible:ring-focus/30',
  secondary:
    'bg-navy-900 text-white hover:bg-navy-800 active:bg-navy-800 focus-visible:ring-navy-900/30',
  outline:
    'border border-line bg-surface text-ink hover:border-brand-600 hover:text-brand-600 active:bg-brand-50 focus-visible:ring-focus/30',
  ghost:
    'bg-transparent text-ink hover:bg-canvas hover:text-brand-600 active:bg-brand-50 focus-visible:ring-focus/30',
  inverse:
    'bg-white text-navy-900 hover:bg-brand-50 active:bg-brand-100 focus-visible:ring-white/40',
}

/* Heights are touch targets: 40px for compact controls, 44px default, 48px hero. */
const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-10 px-4 text-sm',
  md: 'h-11 px-5 text-sm',
  lg: 'h-12 px-6 text-sm sm:text-base',
}

export const buttonBaseClasses = [
  'inline-flex items-center justify-center gap-2 rounded-control font-semibold',
  'transition-[background-color,border-color,color,box-shadow] duration-150',
  'focus-visible:outline-none focus-visible:ring-4',
].join(' ')

/* Readable disabled state: 5.04:1 text on the muted surface, no hover change. */
export const buttonDisabledClasses =
  'disabled:cursor-not-allowed disabled:border-line disabled:bg-canvas disabled:text-muted disabled:shadow-none'

export function buttonClassName(
  variant: ButtonVariant,
  size: ButtonSize,
  ...extra: Array<string | false | undefined>
): string {
  return [buttonBaseClasses, variantClasses[variant], sizeClasses[size], ...extra]
    .filter(Boolean)
    .join(' ')
}
