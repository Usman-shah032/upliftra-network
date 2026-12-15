import { useId, useState, type FormEvent } from 'react'
import { GraduationCap, Plus } from 'lucide-react'

import Alert from '../feedback/Alert'
import EmptyState from '../feedback/EmptyState'
import Badge from '../ui/Badge'
import Button from '../ui/Button'
import Checkbox from '../ui/Checkbox'
import ConfirmDialog from '../ui/ConfirmDialog'
import FormSection from '../ui/FormSection'
import Input from '../ui/Input'
import Textarea from '../ui/Textarea'
import { formatEducationPeriod } from '../../lib/profile/display.ts'
import { describeProfileError } from '../../lib/profile/errors.ts'
import {
  checkEducationForm,
  educationFormFrom,
  educationPatchFrom,
  emptyEducationForm,
  type EducationFormValues,
  type FormErrors,
} from '../../lib/profile/forms.ts'
import { useProfile } from '../../lib/profile'
import { PROFILE_RECORD_LIMITS, PROFILE_TEXT_LIMITS, type EducationRecord } from '../../lib/profile/types.ts'
import { todayUtc } from '../../lib/profile/validation.ts'
import { YearField } from './DateFields'
import RecordCard from './RecordCard'
import { useReportUnsavedChanges } from './unsavedChanges.ts'
import { useSaveAction } from './useSaveAction.ts'

const SHOWN_FIELDS = ['institution', 'qualification', 'fieldOfStudy', 'startYear', 'endYear', 'isCurrent', 'description'] as const

type Mode = { kind: 'closed' } | { kind: 'add' } | { kind: 'edit'; id: string }

type EducationSectionProps = {
  records: readonly EducationRecord[]
}

function EducationSection({ records }: EducationSectionProps) {
  const { removeEducation } = useProfile()
  const [mode, setMode] = useState<Mode>({ kind: 'closed' })
  const [pendingDelete, setPendingDelete] = useState<EducationRecord | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [sectionError, setSectionError] = useState<string>()

  const limit = PROFILE_RECORD_LIMITS.education
  const atLimit = records.length >= limit
  const formOpen = mode.kind !== 'closed'

  async function confirmDelete() {
    if (pendingDelete === null || deleting) return
    setDeleting(true)
    setSectionError(undefined)
    try {
      await removeEducation(pendingDelete.id)
    } catch (failure) {
      setSectionError(describeProfileError(failure))
    } finally {
      setDeleting(false)
      setPendingDelete(null)
    }
  }

  return (
    <FormSection title="Education" description={`Degrees, diplomas and programmes, current or completed. Up to ${limit} records.`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-supporting text-muted">
          {records.length} of {limit} records
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => setMode({ kind: 'add' })} disabled={formOpen || atLimit}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add education
        </Button>
      </div>
      {atLimit && !formOpen && <Alert variant="info">You have reached the maximum of {limit} education records. Remove one to add another.</Alert>}
      {sectionError && <Alert variant="danger">{sectionError}</Alert>}

      {mode.kind === 'add' && <EducationForm onCancel={() => setMode({ kind: 'closed' })} onSaved={() => setMode({ kind: 'closed' })} />}

      {records.length === 0 && mode.kind !== 'add' && (
        <EmptyState
          icon={<GraduationCap className="h-6 w-6" aria-hidden="true" />}
          title="No education added yet"
          description="Add the programmes you have completed or are studying now. One record completes this section."
          action={
            <Button type="button" onClick={() => setMode({ kind: 'add' })}>
              Add your first education record
            </Button>
          }
        />
      )}

      {records.length > 0 && (
        <ul className="space-y-3" aria-label="Education records">
          {records.map((record) =>
            mode.kind === 'edit' && mode.id === record.id ? (
              <li key={record.id}>
                <EducationForm record={record} onCancel={() => setMode({ kind: 'closed' })} onSaved={() => setMode({ kind: 'closed' })} />
              </li>
            ) : (
              <RecordCard
                key={record.id}
                title={record.qualification}
                subtitle={record.fieldOfStudy ? `${record.institution} · ${record.fieldOfStudy}` : record.institution}
                meta={formatEducationPeriod(record)}
                badge={record.isCurrent ? <Badge variant="primary">Current</Badge> : undefined}
                description={record.description}
                onEdit={() => setMode({ kind: 'edit', id: record.id })}
                onDelete={() => setPendingDelete(record)}
                disabled={formOpen || deleting}
                editLabel={`Edit ${record.qualification} at ${record.institution}`}
                deleteLabel={`Delete ${record.qualification} at ${record.institution}`}
              />
            ),
          )}
        </ul>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this education record?"
        description={
          pendingDelete ? `${pendingDelete.qualification} at ${pendingDelete.institution} will be removed from your profile. This cannot be undone.` : undefined
        }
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

type EducationFormProps = {
  record?: EducationRecord
  onCancel: () => void
  onSaved: () => void
}

function EducationForm({ record, onCancel, onSaved }: EducationFormProps) {
  const { addEducation, updateEducation } = useProfile()
  const ids = useId()
  const initial = record ? educationFormFrom(record) : emptyEducationForm()
  const [values, setValues] = useState<EducationFormValues>(initial)
  const [clientErrors, setClientErrors] = useState<FormErrors>({})
  const { saving, error, serverErrors, run } = useSaveAction(SHOWN_FIELDS)

  const dirty = JSON.stringify(values) !== JSON.stringify(initial)
  useReportUnsavedChanges(record ? `education-${record.id}` : 'education-new', dirty)
  const errors: FormErrors = { ...clientErrors, ...serverErrors }

  function update<K extends keyof EducationFormValues>(key: K, value: EducationFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const check = checkEducationForm(values, todayUtc())
    if (!check.ok) {
      setClientErrors(check.errors)
      return
    }
    setClientErrors({})
    if (record) {
      const patch = educationPatchFrom(record, check.value)
      if (patch === null) {
        onSaved()
        return
      }
      const outcome = await run(() => updateEducation(record.id, patch))
      if (outcome.ok) onSaved()
      return
    }
    const outcome = await run(() => addEducation(check.value))
    if (outcome.ok) onSaved()
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5 rounded-card border border-brand-200 bg-brand-50/40 p-5" aria-label={record ? 'Edit education' : 'Add education'}>
      <h3 className="text-subheading text-ink">{record ? 'Edit education' : 'Add education'}</h3>
      <div className="grid gap-5 sm:grid-cols-2">
        <Input
          id={`${ids}-institution`}
          name="institution"
          label="Institution"
          required
          maxLength={PROFILE_TEXT_LIMITS.name}
          value={values.institution}
          onChange={(event) => update('institution', event.target.value)}
          error={errors['institution']}
          disabled={saving}
        />
        <Input
          id={`${ids}-qualification`}
          name="qualification"
          label="Qualification"
          placeholder="For example: BSc Computer Science"
          required
          maxLength={PROFILE_TEXT_LIMITS.name}
          value={values.qualification}
          onChange={(event) => update('qualification', event.target.value)}
          error={errors['qualification']}
          disabled={saving}
        />
      </div>
      <Input
        id={`${ids}-fieldOfStudy`}
        name="fieldOfStudy"
        label="Field of study"
        maxLength={PROFILE_TEXT_LIMITS.name}
        value={values.fieldOfStudy}
        onChange={(event) => update('fieldOfStudy', event.target.value)}
        error={errors['fieldOfStudy']}
        hint="Optional."
        disabled={saving}
      />
      <div className="grid gap-5 sm:grid-cols-2">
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
        <YearField
          id={`${ids}-endYear`}
          name="endYear"
          label="End year"
          value={values.endYear}
          onChange={(value) => update('endYear', value)}
          error={errors['endYear']}
          hint={values.isCurrent ? 'Not needed while current.' : 'Optional. Leave empty if not known.'}
          disabled={saving || values.isCurrent}
        />
      </div>
      <Checkbox
        id={`${ids}-isCurrent`}
        name="isCurrent"
        label="I am currently studying here"
        checked={values.isCurrent}
        onChange={(event) => {
          update('isCurrent', event.target.checked)
          if (event.target.checked) update('endYear', '')
        }}
        error={errors['isCurrent']}
        disabled={saving}
      />
      <Textarea
        id={`${ids}-description`}
        name="description"
        label="Description"
        maxLength={PROFILE_TEXT_LIMITS.educationDescription}
        value={values.description}
        onChange={(event) => update('description', event.target.value)}
        error={errors['description']}
        hint={`Optional, up to ${PROFILE_TEXT_LIMITS.educationDescription} characters.`}
        disabled={saving}
      />
      {error && <Alert variant="danger">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={saving}>
          {saving ? 'Saving…' : record ? 'Save changes' : 'Add education'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

export default EducationSection
