import { useEffect, useState, type InputHTMLAttributes } from 'react'
import { Search, X } from 'lucide-react'

import { fieldClasses } from './fieldStyles'

type SearchInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> & {
  value?: string
  onChange?: (value: string) => void
  onSearch?: (value: string) => void
  debounceMs?: number
  className?: string
}

function SearchInput({
  value = '',
  onChange,
  onSearch,
  debounceMs = 300,
  placeholder = 'Search...',
  className = '',
  ...props
}: SearchInputProps) {
  const [query, setQuery] = useState(value)
  const [syncedValue, setSyncedValue] = useState(value)

  // Keep the internal query in sync when the parent changes `value`.
  // Done during render (React-recommended pattern) instead of in an effect.
  if (value !== syncedValue) {
    setSyncedValue(value)
    setQuery(value)
  }

  useEffect(() => {
    if (!onSearch) return

    const timer = window.setTimeout(() => {
      onSearch(query.trim())
    }, debounceMs)

    return () => {
      window.clearTimeout(timer)
    }
  }, [query, debounceMs, onSearch])

  const handleChange = (nextValue: string) => {
    setQuery(nextValue)
    onChange?.(nextValue)
  }

  const handleClear = () => {
    handleChange('')
  }

  return (
    <div className="relative w-full">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 text-subtle"
      >
        <Search className="h-[18px] w-[18px]" />
      </span>

      <input
        {...props}
        type="search"
        value={query}
        placeholder={placeholder}
        onChange={(event) => handleChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            onSearch?.(query.trim())
          }

          props.onKeyDown?.(event)
        }}
        className={[fieldClasses, 'border-control-border pl-11 pr-12', className]
          .filter(Boolean)
          .join(' ')}
      />

      {query && (
        <button
          type="button"
          onClick={handleClear}
          aria-label="Clear search"
          className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-subtle transition-colors duration-150 hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30"
        >
          <X className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

export default SearchInput
