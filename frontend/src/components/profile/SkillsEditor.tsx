import { useId, useState, type FormEvent } from 'react'
import { Plus, X } from 'lucide-react'

import Alert from '../feedback/Alert'
import EmptyState from '../feedback/EmptyState'
import Button from '../ui/Button'
import ConfirmDialog from '../ui/ConfirmDialog'
import FormSection from '../ui/FormSection'
import Input from '../ui/Input'
import Select from '../ui/Select'
import { SKILL_LEVEL_LABELS } from '../../lib/profile/display.ts'
import { checkSkillDraft, isSkillLevel, skillDraftFrom, skillsDirty, type SkillDraft } from '../../lib/profile/forms.ts'
import { useProfile } from '../../lib/profile'
import { COMPLETION_SKILLS_THRESHOLD, PROFILE_RECORD_LIMITS, PROFILE_TEXT_LIMITS, SKILL_LEVELS, type SkillRecord } from '../../lib/profile/types.ts'
import { checkNewSkill } from '../../lib/profile/validation.ts'
import { useReportUnsavedChanges } from './unsavedChanges.ts'
import { useSaveAction } from './useSaveAction.ts'

const LEVEL_OPTIONS = [{ value: '', label: 'No level' }, ...SKILL_LEVELS.map((level) => ({ value: level, label: SKILL_LEVEL_LABELS[level] }))]

type SkillsEditorProps = {
  skills: readonly SkillRecord[]
}

/**
 * The skill list is edited locally and saved explicitly as one atomic
 * replacement (`PUT /me/skills`): labels and optional levels only, in
 * the order shown. Duplicates are caught with the backend's own key
 * folding before anything is sent; the backend's answer replaces the
 * list on success.
 */
function SkillsEditor({ skills }: SkillsEditorProps) {
  const { replaceSkills } = useProfile()
  const ids = useId()
  const [base, setBase] = useState(skills)
  const [draft, setDraft] = useState<SkillDraft[]>(() => skillDraftFrom(skills))
  const [newSkill, setNewSkill] = useState('')
  const [newLevel, setNewLevel] = useState('')
  const [addError, setAddError] = useState<string>()
  const [saved, setSaved] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const { saving, error, serverErrors, run, clear } = useSaveAction([])

  // A refreshed list from the backend replaces an unchanged draft; a draft
  // with unsaved changes is kept and the person decides.
  if (base !== skills) {
    setBase(skills)
    if (!skillsDirty(base, draft)) setDraft(skillDraftFrom(skills))
  }

  const dirty = skillsDirty(skills, draft)
  useReportUnsavedChanges('skills', dirty)
  const limit = PROFILE_RECORD_LIMITS.skills
  const atLimit = draft.length >= limit
  const shownErrors = Object.keys(serverErrors).filter((path) => path.startsWith('skills.'))
  const listError = serverErrors['skills']

  function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    if (atLimit) {
      setAddError(`You can list at most ${limit} skills.`)
      return
    }
    const check = checkNewSkill(newSkill, draft.map((entry) => entry.skill))
    if (!check.ok) {
      setAddError(check.message)
      return
    }
    setDraft((current) => [...current, { skill: check.value, level: isSkillLevel(newLevel) ? newLevel : null }])
    setNewSkill('')
    setNewLevel('')
    setAddError(undefined)
    setSaved(false)
    clear()
  }

  function removeAt(index: number) {
    setDraft((current) => current.filter((_, position) => position !== index))
    setSaved(false)
    clear()
  }

  function setLevelAt(index: number, value: string) {
    setDraft((current) => current.map((entry, position) => (position === index ? { ...entry, level: isSkillLevel(value) ? value : null } : entry)))
    setSaved(false)
  }

  async function handleSave() {
    if (saving || !dirty) return
    const check = checkSkillDraft(draft)
    if (!check.ok) {
      setAddError(Object.values(check.errors)[0])
      return
    }
    const outcome = await run(() => replaceSkills(check.value))
    if (!outcome.ok) return
    setDraft(skillDraftFrom(outcome.value))
    setSaved(true)
  }

  function discard() {
    setDraft(skillDraftFrom(skills))
    setAddError(undefined)
    clear()
    setSaved(false)
    setConfirmDiscard(false)
  }

  return (
    <FormSection
      title="Skills"
      description={`Tools, methods and strengths, with an optional level. Up to ${limit} skills; at least ${COMPLETION_SKILLS_THRESHOLD} complete this section. Changes are saved together when you press Save.`}
    >
      <form onSubmit={handleAdd} noValidate className="grid gap-4 sm:grid-cols-[1fr_auto_auto] sm:items-end" aria-label="Add a skill">
        <Input
          id={`${ids}-skill`}
          name="skill"
          label="Skill"
          placeholder="For example: Data analysis"
          maxLength={PROFILE_TEXT_LIMITS.skill}
          value={newSkill}
          onChange={(event) => {
            setNewSkill(event.target.value)
            setAddError(undefined)
          }}
          error={addError}
          disabled={saving}
        />
        <Select
          id={`${ids}-level`}
          name="level"
          label="Level"
          options={LEVEL_OPTIONS}
          value={newLevel}
          onChange={(event) => setNewLevel(event.target.value)}
          disabled={saving}
          className="sm:w-44"
        />
        <Button type="submit" variant="outline" disabled={saving || atLimit} className={addError ? 'sm:mb-8' : ''}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add to list
        </Button>
      </form>

      <p className="text-supporting text-muted">
        {draft.length} of {limit} skills{dirty ? ' · unsaved changes' : ''}
      </p>
      {listError && <Alert variant="danger">{listError}</Alert>}

      {draft.length === 0 ? (
        <EmptyState
          title="No skills listed yet"
          description={`Add the skills you want to be known for. Listing ${COMPLETION_SKILLS_THRESHOLD} or more completes this section.`}
        />
      ) : (
        <ul className="space-y-2" aria-label="Your skills">
          {draft.map((entry, index) => {
            const path = `skills.${index}.skill`
            const entryError = serverErrors[path]
            return (
              <li key={`${index}-${entry.skill}`} className="rounded-card border border-line bg-surface p-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="min-w-0 flex-1 text-supporting font-semibold text-ink">{entry.skill}</span>
                  <label className="sr-only" htmlFor={`${ids}-level-${index}`}>
                    Level for {entry.skill}
                  </label>
                  <select
                    id={`${ids}-level-${index}`}
                    value={entry.level ?? ''}
                    onChange={(event) => setLevelAt(index, event.target.value)}
                    disabled={saving}
                    className="h-10 rounded-control border border-control-border bg-surface px-3 text-sm text-ink focus:border-brand-600 focus:outline-none focus:ring-4 focus:ring-focus/20 disabled:cursor-not-allowed disabled:bg-canvas disabled:text-muted"
                  >
                    {LEVEL_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => removeAt(index)}
                    disabled={saving}
                    aria-label={`Remove ${entry.skill}`}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-control text-muted transition-colors duration-150 hover:bg-danger-50 hover:text-danger-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30 disabled:cursor-not-allowed disabled:text-subtle"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                {entryError && (
                  <p className="mt-2 text-supporting text-danger-700" role="alert">
                    {entryError}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {error && <Alert variant="danger">{error}</Alert>}
      {shownErrors.length > 0 && !error && <Alert variant="danger">Some skills were not accepted. Check the marked entries and save again.</Alert>}
      {saved && !dirty && !error && <Alert variant="success">Your skills have been saved.</Alert>}

      <div className="flex flex-wrap gap-3">
        <Button type="button" onClick={() => void handleSave()} loading={saving} disabled={!dirty && !saving}>
          {saving ? 'Saving…' : 'Save skills'}
        </Button>
        <Button type="button" variant="outline" onClick={() => setConfirmDiscard(true)} disabled={!dirty || saving}>
          Discard changes
        </Button>
      </div>

      <ConfirmDialog
        open={confirmDiscard}
        title="Discard unsaved skill changes?"
        description="Your skill list will go back to what is saved on your profile."
        confirmLabel="Discard"
        variant="danger"
        onConfirm={discard}
        onCancel={() => setConfirmDiscard(false)}
      />
    </FormSection>
  )
}

export default SkillsEditor
