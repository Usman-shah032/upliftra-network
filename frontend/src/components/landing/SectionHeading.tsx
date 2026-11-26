type SectionHeadingProps = {
  eyebrow: string
  title: string
  description?: string
  align?: 'left' | 'center'
  tone?: 'light' | 'dark'
}

function SectionHeading({
  eyebrow,
  title,
  description,
  align = 'left',
  tone = 'light',
}: SectionHeadingProps) {
  const dark = tone === 'dark'

  return (
    <div
      className={[
        'max-w-2xl',
        align === 'center' ? 'mx-auto text-center' : '',
      ].join(' ')}
    >
      <p
        className={[
          'text-xs font-bold uppercase tracking-[0.18em]',
          dark ? 'text-brand-200' : 'text-brand-600',
        ].join(' ')}
      >
        {eyebrow}
      </p>
      <h2
        className={[
          'mt-3 text-3xl font-bold leading-tight tracking-tight sm:text-4xl',
          dark ? 'text-white' : 'text-navy-900',
        ].join(' ')}
      >
        {title}
      </h2>
      {description && (
        <p
          className={[
            'mt-4 text-base leading-7',
            dark ? 'text-white/75' : 'text-muted',
          ].join(' ')}
        >
          {description}
        </p>
      )}
    </div>
  )
}

export default SectionHeading
