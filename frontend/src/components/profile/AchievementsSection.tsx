import { useId, useState, type FormEvent } from 'react'
import { Award, Plus } from 'lucide-react'

import Alert from '../feedback/Alert'
import EmptyState from '../feedback/EmptyState'
import Badge from '../ui/Badge'
import Button from '../ui/Button'
import ConfirmDialog from '../ui/ConfirmDialog'
import FormSection from '../ui/FormSection'
import Input from '../ui/Input'
import Select from '../ui/Select'
import Textarea from '../ui/Textarea'
import { ACHIEVEMENT_KIND_LABELS, formatAchievementDate } from '../../lib/profile/display.ts'
import { describeProfileError } from '../../lib/profile/errors.ts'
import {
  achievementFormFrom,
  achievementPatchFrom,
  checkAchievementForm,
  emptyAchievementForm,
  type AchievementFormValues,
  type FormErrors,
} from '../../lib/profile/forms.ts'
import { useProfile } from '../../lib/profile'
import { ACHIEVEMENT_KINDS, PROFILE_RECORD_LIMITS, PROFILE_TEXT_LIMITS, type AchievementRecord } from '../../lib/profile/types.ts'
import { todayUtc } from '../../lib/profile/validation.ts'
import { MonthField, YearField } from './DateFields'
import RecordCard from './RecordCard'
import { useReportUnsavedChanges } from './unsavedChanges.ts'
import { useSaveAction } from './useSaveAction.ts'

const SHOWN_FIELDS = ['kind', 'title', 'issuer', 'issuedYear', 'issuedMonth', 'description'] as const

const KIND_OPTIONS = ACHIEVEMENT_KINDS.map((kind) => ({ value: kind, label: ACHIEVEMENT_KIND_LABELS[kind] }))

type Mode = { kind: 'closed' } | { kind: 'add' } | { kind: 'edit'; id: string }

type AchievementsSectionProps = {
  records: readonly AchievementRecord[]
}

function AchievementsSection({ records }: AchievementsSectionProps) {
  const { removeAchievement } = useProfile()
  const [mode, setMode] = useState<Mode>({ kind: 'closed' })
  const [pendingDelete, setPendingDelete] = useState<AchievementRecord | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [sectionError, setSectionError] = useState<string>()

  const limit = PROFILE_RECORD_LIMITS.achievements
  const atLimit = records.length >= limit
  const formOpen = mode.kind !== 'closed'

  async function confirmDelete() {
    if (pendingDelete === null || deleting) return
    setDeleting(true)
    setSectionError(undefined)
    try {
      await removeAchievement(pendingDelete.id)
    } catch (failure) {
      setSectionError(describeProfileError(failure))
    } finally {
      setDeleting(false)
      setPendingDelete(null)
    }
  }

  return (
    <FormSection title="Achievements" description={`Qualifications, certifications, awards, publications and other recognition. Up to ${limit} records.`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-supporting text-muted">
          {records.length} of {limit} records
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => setMode({ kind: 'add' })} disabled={formOpen || atLimit}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add achievement
        </Button>
      </div>
      {atLimit && !formOpen && <Alert variant="info">You have reached the maximum of {limit} achievements. Remove one to add another.</Alert>}
      {sectionError && <Alert variant="danger">{sectionError}</Alert>}

      {mode.kind === 'add' && <AchievementForm onCancel={() => setMode({ kind: 'closed' })} onSaved={() => setMode({ kind: 'closed' })} />}

      {records.length === 0 && mode.kind !== 'add' && (
        <EmptyState
          icon={<Award className="h-6 w-6" aria-hidden="true" />}
          title="No achievements added yet"
          description="Add certifications, awards, publications or other qualifications. One record completes this section."
          action={
            <Button type="button" onClick={() => setMode({ kind: 'add' })}>
              Add your first achievement
            </Button>
          }
        />
      )}

      {records.length > 0 && (
        <ul className="space-y-3" aria-label="Achievements">
          {records.map((record) =>
            mode.kind === 'edit' && mode.id === record.id ? (
              <li key={record.id}>
                <AchievementForm record={record} onCancel={() => setMode({ kind: 'closed' })} onSaved={() => setMode({ kind: 'closed' })} />
              </li>
            ) : (
              <RecordCard
                key={record.id}
                title={record.title}
                subtitle={record.issuer ?? undefined}
                meta={formatAchievementDate(record) || undefined}
                badge={<Badge>{ACHIEVEMENT_KIND_LABELS[record.kind]}</Badge>}
                description={record.description}
                onEdit={() => setMode({ kind: 'edit', id: record.id })}
                onDelete={() => setPendingDelete(record)}
                disabled={formOpen || deleting}
                editLabel={`Edit ${record.title}`}
                deleteLabel={`Delete ${record.title}`}
              />
            ),
          )}
        </ul>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this achievement?"
        description={pendingDelete ? `${pendingDelete.title} will be removed from your profile. This cannot be undone.` : undefined}
        confirmLabel="Delete"
        variant="danger"
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => {
          if (!deleting) setPendingDelete(null)
        }}
      />
    </FormSection>
  )
}

type AchievementFormProps = {
  record?: AchievementRecord
  onCancel: () => void
  onSaved: () => void
}

function AchievementForm({ record, onCancel, onSaved }: AchievementFormProps) {
  const { addAchievement, updateAchievement } = useProfile()
  const ids = useId()
  const initial = record ? achievementFormFrom(record) : emptyAchievementForm()
  const [values, setValues] = useState<AchievementFormValues>(initial)
  const [clientErrors, setClientErrors] = useState<FormErrors>({})
  const { saving, error, serverErrors, run } = useSaveAction(SHOWN_FIELDS)

  const dirty = JSON.stringify(values) !== JSON.stringify(initial)
  useReportUnsavedChanges(record ? `achievement-${record.id}` : 'achievement-new', dirty)
  const errors: FormErrors = { ...clientErrors, ...serverErrors }

  function update<K extends keyof AchievementFormValues>(key: K, value: AchievementFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const check = checkAchievementForm(values, todayUtc())
    if (!check.ok) {
      setClientErrors(check.errors)
      return
    }
    setClientErrors({})
    if (record) {
      const patch = achievementPatchFrom(record, check.value)
      if (patch === null) {
        onSaved()
        return
      }
      const outcome = await run(() => updateAchievement(record.id, patch))
      if (outcome.ok) onSaved()
      return
    }
    const outcome = await run(() => addAchievement(check.value))
    if (outcome.ok) onSaved()
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5 rounded-card border border-brand-200 bg-brand-50/40 p-5" aria-label={record ? 'Edit achievement' : 'Add achievement'}>
      <h3 className="text-subheading text-ink">{record ? 'Edit achievement' : 'Add achievement'}</h3>
      <div className="grid gap-5 sm:grid-cols-2">
        <Select
          id={`${ids}-kind`}
          name="kind"
          label="Kind"
          options={KIND_OPTIONS}
          required
          value={values.kind}
          onChange={(event) => update('kind', event.target.value)}
          error={errors['kind']}
          disabled={saving}
        />
        <Input
          id={`${ids}-title`}
          name="title"
          label="Title"
          required
          maxLength={PROFILE_TEXT_LIMITS.name}
          value={values.title}
          onChange={(event) => update('title', event.target.value)}
          error={errors['title']}
          disabled={saving}
        />
      </div>
      <Input
        id={`${ids}-issuer`}
        name="issuer"
        label="Issued by"
        placeholder="Organisation, institution or publisher"
        maxLength={PROFILE_TEXT_LIMITS.name}
        value={values.issuer}
        onChange={(event) => update('issuer', event.target.value)}
        error={errors['issuer']}
        hint="Optional."
        disabled={saving}
      />
      <fieldset className="grid gap-5 sm:grid-cols-2">
        <legend className="mb-3 text-label text-ink">Issued</legend>
        <MonthField
          id={`${ids}-issuedMonth`}
          name="issuedMonth"
          label="Month"
          value={values.issuedMonth}
          onChange={(value) => update('issuedMonth', value)}
          error={errors['issuedMonth']}
          disabled={saving}
        />
        <YearField
          id={`${ids}-issuedYear`}
          name="issuedYear"
          label="Year"
          value={values.issuedYear}
          onChange={(value) => update('issuedYear', value)}
          error={errors['issuedYear']}
          hint="Optional. A month needs a year."
          disabled={saving}
        />
      </fieldset>
      <Textarea
        id={`${ids}-description`}
        name="description"
        label="Description"
        maxLength={PROFILE_TEXT_LIMITS.achievementDescription}
        value={values.description}
        onChange={(event) => update('description', event.target.value)}
        error={errors['description']}
        hint={`Optional, up to ${PROFILE_TEXT_LIMITS.achievementDescription} characters.`}
        disabled={saving}
      />
      {error && <Alert variant="danger">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={saving}>
          {saving ? 'Saving…' : record ? 'Save changes' : 'Add achievement'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

export default AchievementsSection
