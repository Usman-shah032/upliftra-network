import { useId, useState, type FormEvent } from 'react'
import { Briefcase, Plus } from 'lucide-react'

import Alert from '../feedback/Alert'
import EmptyState from '../feedback/EmptyState'
import Badge from '../ui/Badge'
import Button from '../ui/Button'
import Checkbox from '../ui/Checkbox'
import ConfirmDialog from '../ui/ConfirmDialog'
import FormSection from '../ui/FormSection'
import Input from '../ui/Input'
import Textarea from '../ui/Textarea'
import { formatExperiencePeriod } from '../../lib/profile/display.ts'
import { describeProfileError } from '../../lib/profile/errors.ts'
import {
  checkExperienceForm,
  emptyExperienceForm,
  experienceFormFrom,
  experiencePatchFrom,
  type ExperienceFormValues,
  type FormErrors,
} from '../../lib/profile/forms.ts'
import { useProfile } from '../../lib/profile'
import { PROFILE_RECORD_LIMITS, PROFILE_TEXT_LIMITS, type ExperienceRecord } from '../../lib/profile/types.ts'
import { todayUtc } from '../../lib/profile/validation.ts'
import { MonthField, YearField } from './DateFields'
import RecordCard from './RecordCard'
import { useReportUnsavedChanges } from './unsavedChanges.ts'
import { useSaveAction } from './useSaveAction.ts'

const SHOWN_FIELDS = ['organization', 'title', 'location', 'startYear', 'startMonth', 'endYear', 'endMonth', 'isCurrent', 'description'] as const

type Mode = { kind: 'closed' } | { kind: 'add' } | { kind: 'edit'; id: string }

type ExperienceSectionProps = {
  records: readonly ExperienceRecord[]
}

function ExperienceSection({ records }: ExperienceSectionProps) {
  const { removeExperience } = useProfile()
  const [mode, setMode] = useState<Mode>({ kind: 'closed' })
  const [pendingDelete, setPendingDelete] = useState<ExperienceRecord | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [sectionError, setSectionError] = useState<string>()

  const limit = PROFILE_RECORD_LIMITS.experience
  const atLimit = records.length >= limit
  const formOpen = mode.kind !== 'closed'

  async function confirmDelete() {
    if (pendingDelete === null || deleting) return
    setDeleting(true)
    setSectionError(undefined)
    try {
      await removeExperience(pendingDelete.id)
    } catch (failure) {
      setSectionError(describeProfileError(failure))
    } finally {
      setDeleting(false)
      setPendingDelete(null)
    }
  }

  return (
    <FormSection title="Professional experience" description={`Jobs, internships, volunteering and projects. Up to ${limit} records.`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-supporting text-muted">
          {records.length} of {limit} records
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => setMode({ kind: 'add' })} disabled={formOpen || atLimit}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add experience
        </Button>
      </div>
      {atLimit && !formOpen && <Alert variant="info">You have reached the maximum of {limit} experience records. Remove one to add another.</Alert>}
      {sectionError && <Alert variant="danger">{sectionError}</Alert>}

      {mode.kind === 'add' && <ExperienceForm onCancel={() => setMode({ kind: 'closed' })} onSaved={() => setMode({ kind: 'closed' })} />}

      {records.length === 0 && mode.kind !== 'add' && (
        <EmptyState
          icon={<Briefcase className="h-6 w-6" aria-hidden="true" />}
          title="No experience added yet"
          description="Add roles you hold or have held, including internships and volunteering. One record completes this section."
          action={
            <Button type="button" onClick={() => setMode({ kind: 'add' })}>
              Add your first experience record
            </Button>
          }
        />
      )}

      {records.length > 0 && (
        <ul className="space-y-3" aria-label="Experience records">
          {records.map((record) =>
            mode.kind === 'edit' && mode.id === record.id ? (
              <li key={record.id}>
                <ExperienceForm record={record} onCancel={() => setMode({ kind: 'closed' })} onSaved={() => setMode({ kind: 'closed' })} />
              </li>
            ) : (
              <RecordCard
                key={record.id}
                title={record.title}
                subtitle={record.location ? `${record.organization} · ${record.location}` : record.organization}
                meta={formatExperiencePeriod(record)}
                badge={record.isCurrent ? <Badge variant="primary">Current</Badge> : undefined}
                description={record.description}
                onEdit={() => setMode({ kind: 'edit', id: record.id })}
                onDelete={() => setPendingDelete(record)}
                disabled={formOpen || deleting}
                editLabel={`Edit ${record.title} at ${record.organization}`}
                deleteLabel={`Delete ${record.title} at ${record.organization}`}
              />
            ),
          )}
        </ul>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this experience record?"
        description={pendingDelete ? `${pendingDelete.title} at ${pendingDelete.organization} will be removed from your profile. This cannot be undone.` : undefined}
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

type ExperienceFormProps = {
  record?: ExperienceRecord
  onCancel: () => void
  onSaved: () => void
}

function ExperienceForm({ record, onCancel, onSaved }: ExperienceFormProps) {
  const { addExperience, updateExperience } = useProfile()
  const ids = useId()
  const initial = record ? experienceFormFrom(record) : emptyExperienceForm()
  const [values, setValues] = useState<ExperienceFormValues>(initial)
  const [clientErrors, setClientErrors] = useState<FormErrors>({})
  const { saving, error, serverErrors, run } = useSaveAction(SHOWN_FIELDS)

  const dirty = JSON.stringify(values) !== JSON.stringify(initial)
  useReportUnsavedChanges(record ? `experience-${record.id}` : 'experience-new', dirty)
  const errors: FormErrors = { ...clientErrors, ...serverErrors }

  function update<K extends keyof ExperienceFormValues>(key: K, value: ExperienceFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const check = checkExperienceForm(values, todayUtc())
    if (!check.ok) {
      setClientErrors(check.errors)
      return
    }
    setClientErrors({})
    if (record) {
      const patch = experiencePatchFrom(record, check.value)
      if (patch === null) {
        onSaved()
        return
      }
      const outcome = await run(() => updateExperience(record.id, patch))
      if (outcome.ok) onSaved()
      return
    }
    const outcome = await run(() => addExperience(check.value))
    if (outcome.ok) onSaved()
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5 rounded-card border border-brand-200 bg-brand-50/40 p-5" aria-label={record ? 'Edit experience' : 'Add experience'}>
      <h3 className="text-subheading text-ink">{record ? 'Edit experience' : 'Add experience'}</h3>
      <div className="grid gap-5 sm:grid-cols-2">
        <Input
          id={`${ids}-title`}
          name="title"
          label="Title"
          placeholder="For example: Software engineering intern"
          required
          maxLength={PROFILE_TEXT_LIMITS.name}
          value={values.title}
          onChange={(event) => update('title', event.target.value)}
          error={errors['title']}
          disabled={saving}
        />
        <Input
          id={`${ids}-organization`}
          name="organization"
          label="Organisation"
          autoComplete="organization"
          required
          maxLength={PROFILE_TEXT_LIMITS.name}
          value={values.organization}
          onChange={(event) => update('organization', event.target.value)}
          error={errors['organization']}
          disabled={saving}
        />
      </div>
      <Input
        id={`${ids}-location`}
        name="location"
        label="Location"
        placeholder="City, country or Remote"
        maxLength={PROFILE_TEXT_LIMITS.location}
        value={values.location}
        onChange={(event) => update('location', event.target.value)}
        error={errors['location']}
        hint="Optional."
        disabled={saving}
      />
      <fieldset className="grid gap-5 sm:grid-cols-2">
        <legend className="mb-3 text-label text-ink">Start</legend>
        <MonthField
          id={`${ids}-startMonth`}
          name="startMonth"
          label="Start month"
          required
          value={values.startMonth}
          onChange={(value) => update('startMonth', value)}
          error={errors['startMonth']}
          disabled={saving}
        />
        <YearField
          id={`${ids}-startYear`}
          name="startYear"
          label="Start year"
          required
          value={values.startYear}
          onChange={(value) => update('startYear', value)}
          error={errors['startYear']}
          disabled={saving}
        />
      </fieldset>
      <Checkbox
        id={`${ids}-isCurrent`}
        name="isCurrent"
        label="I currently work here"
        checked={values.isCurrent}
        onChange={(event) => {
          update('isCurrent', event.target.checked)
          if (event.target.checked) {
            update('endYear', '')
            update('endMonth', '')
          }
        }}
        error={errors['isCurrent']}
        disabled={saving}
      />
      <fieldset className="grid gap-5 sm:grid-cols-2">
        <legend className="mb-3 text-label text-ink">End</legend>
        <MonthField
          id={`${ids}-endMonth`}
          name="endMonth"
          label="End month"
          value={values.endMonth}
          onChange={(value) => update('endMonth', value)}
          error={errors['endMonth']}
          disabled={saving || values.isCurrent}
        />
        <YearField
          id={`${ids}-endYear`}
          name="endYear"
          label="End year"
          value={values.endYear}
          onChange={(value) => update('endYear', value)}
          error={errors['endYear']}
          hint={values.isCurrent ? 'Not needed while current.' : 'Give the end month and year together, or leave both empty.'}
          disabled={saving || values.isCurrent}
        />
      </fieldset>
      <Textarea
        id={`${ids}-description`}
        name="description"
        label="Description"
        maxLength={PROFILE_TEXT_LIMITS.experienceDescription}
        value={values.description}
        onChange={(event) => update('description', event.target.value)}
        error={errors['description']}
        hint={`Optional, up to ${PROFILE_TEXT_LIMITS.experienceDescription} characters.`}
        disabled={saving}
      />
      {error && <Alert variant="danger">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={saving}>
          {saving ? 'Saving…' : record ? 'Save changes' : 'Add experience'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

export default ExperienceSection
