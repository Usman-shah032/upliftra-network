import Input from '../ui/Input'
import Select from '../ui/Select'
import { MONTH_OPTIONS } from '../../lib/profile/display.ts'
import { PROFILE_YEAR_RANGE } from '../../lib/profile/types.ts'

type YearFieldProps = {
  id: string
  name: string
  label: string
  value: string
  onChange: (value: string) => void
  error?: string
  hint?: string
  required?: boolean
  disabled?: boolean
}

/** A four-digit year typed as text, so a partial or wrong value is kept and explained rather than coerced. */
export function YearField({ id, name, label, value, onChange, error, hint, required = false, disabled = false }: YearFieldProps) {
  return (
    <Input
      id={id}
      name={name}
      label={label}
      inputMode="numeric"
      pattern="[0-9]*"
      autoComplete="off"
      placeholder="YYYY"
      maxLength={4}
      min={PROFILE_YEAR_RANGE.min}
      max={PROFILE_YEAR_RANGE.max}
      required={required}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      error={error}
      hint={hint}
      disabled={disabled}
    />
  )
}

type MonthFieldProps = {
  id: string
  name: string
  label: string
  value: string
  onChange: (value: string) => void
  error?: string
  required?: boolean
  disabled?: boolean
}

export function MonthField({ id, name, label, value, onChange, error, required = false, disabled = false }: MonthFieldProps) {
  return (
    <Select
      id={id}
      name={name}
      label={label}
      options={required ? MONTH_OPTIONS : [{ value: '', label: 'Not given' }, ...MONTH_OPTIONS]}
      placeholder={required ? 'Choose a month' : undefined}
      required={required}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      error={error}
      disabled={disabled}
    />
  )
}
