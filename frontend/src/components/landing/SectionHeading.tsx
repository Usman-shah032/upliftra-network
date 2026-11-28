type SectionHeadingProps = {
  /** Id for the heading element, for a section's aria-labelledby. */
  id?: string
  eyebrow: string
  title: string
  description?: string
  align?: 'left' | 'center'
  tone?: 'light' | 'dark'
}

function SectionHeading({
  id,
  eyebrow,
  title,
  description,
  align = 'left',
  tone = 'light',
}: SectionHeadingProps) {
  const dark = tone === 'dark'

  return (
    <div className={['max-w-2xl', align === 'center' ? 'mx-auto text-center' : ''].join(' ')}>
      <p className={['text-eyebrow', dark ? 'text-brand-200' : 'text-brand-600'].join(' ')}>
        {eyebrow}
      </p>
      <h2
        id={id}
        className={['mt-3 text-heading', dark ? 'text-white' : 'text-navy-900'].join(' ')}
      >
        {title}
      </h2>
      {description && (
        <p className={['mt-4 text-body', dark ? 'text-white/75' : 'text-muted'].join(' ')}>
          {description}
        </p>
      )}
    </div>
  )
}

export default SectionHeading
