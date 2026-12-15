import { useId, useState, type FormEvent } from 'react'

import Alert from '../feedback/Alert'
import Button from '../ui/Button'
import FormField from '../ui/FormField'
import FormSection from '../ui/FormSection'
import Input from '../ui/Input'
import Textarea from '../ui/Textarea'
import { useAuth } from '../../lib/auth'
import { CATEGORY_LABELS } from '../../lib/profile/display.ts'
import { checkHeadForm, headFormDirty, headFormFrom, headPatchFrom, type FormErrors, type HeadFormValues } from '../../lib/profile/forms.ts'
import { useProfile } from '../../lib/profile'
import { PROFILE_TEXT_LIMITS, type ProfileHead } from '../../lib/profile/types.ts'
import { useReportUnsavedChanges } from './unsavedChanges.ts'
import { useSaveAction } from './useSaveAction.ts'

const SHOWN_FIELDS = ['displayName', 'headline', 'about', 'location'] as const

type PersonalInfoFormProps = {
  head: ProfileHead
}

/**
 * Display name, headline, about and location. The e-mail address and the
 * registration category are shown read-only: neither is editable through
 * the profile API, and the form never sends them. A saved display name is
 * published to the authentication state so the navigation follows at once.
 */
function PersonalInfoForm({ head }: PersonalInfoFormProps) {
  const { account, updateAccount } = useAuth()
  const { updateHead } = useProfile()
  const ids = useId()
  const [values, setValues] = useState<HeadFormValues>(() => headFormFrom(head))
  const [clientErrors, setClientErrors] = useState<FormErrors>({})
  const [saved, setSaved] = useState(false)
  const { saving, error, serverErrors, run, clear } = useSaveAction(SHOWN_FIELDS)

  const dirty = headFormDirty(head, values)
  useReportUnsavedChanges('personal', dirty)

  const errors: FormErrors = { ...clientErrors, ...serverErrors }

  function update<K extends keyof HeadFormValues>(key: K, value: HeadFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }))
    setSaved(false)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const check = checkHeadForm(values)
    if (!check.ok) {
      setClientErrors(check.errors)
      return
    }
    setClientErrors({})
    const patch = headPatchFrom(head, check.value)
    if (patch === null) {
      // Nothing differs once normalised; the backend would answer 400 for an empty change.
      setValues(headFormFrom(head))
      setSaved(true)
      return
    }
    const outcome = await run(() => updateHead(patch))
    if (!outcome.ok) return
    setValues(headFormFrom(outcome.value.profile))
    if (patch.displayName !== undefined) updateAccount({ displayName: outcome.value.profile.displayName })
    setSaved(true)
  }

  function handleReset() {
    setValues(headFormFrom(head))
    setClientErrors({})
    clear()
    setSaved(false)
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-6">
      <FormSection title="Personal information" description="How you appear on Upliftra Network. Only you can see your profile for now.">
        <Input
          id={`${ids}-displayName`}
          name="displayName"
          label="Display name"
          autoComplete="name"
          required
          maxLength={PROFILE_TEXT_LIMITS.displayName}
          value={values.displayName}
          onChange={(event) => update('displayName', event.target.value)}
          error={errors['displayName']}
          hint="Shown in the navigation and on your profile."
          disabled={saving}
        />

        <Input
          id={`${ids}-headline`}
          name="headline"
          label="Headline"
          placeholder="For example: Final-year computer science student"
          maxLength={PROFILE_TEXT_LIMITS.headline}
          value={values.headline}
          onChange={(event) => update('headline', event.target.value)}
          error={errors['headline']}
          hint={`Optional, up to ${PROFILE_TEXT_LIMITS.headline} characters. Leave empty to clear.`}
          disabled={saving}
        />

        <Textarea
          id={`${ids}-about`}
          name="about"
          label="About you"
          placeholder="Your background, interests and what you are looking for."
          maxLength={PROFILE_TEXT_LIMITS.about}
          value={values.about}
          onChange={(event) => update('about', event.target.value)}
          error={errors['about']}
          hint={`Optional, up to ${PROFILE_TEXT_LIMITS.about} characters. Line breaks are kept.`}
          disabled={saving}
        />

        <Input
          id={`${ids}-location`}
          name="location"
          label="Location"
          autoComplete="address-level2"
          placeholder="City, country"
          maxLength={PROFILE_TEXT_LIMITS.location}
          value={values.location}
          onChange={(event) => update('location', event.target.value)}
          error={errors['location']}
          hint="Optional. Leave empty to clear."
          disabled={saving}
        />

        <FormField label="Email address" htmlFor={`${ids}-email`} hint="Your sign-in address cannot be changed here.">
          <Input id={`${ids}-email`} name="email" type="email" value={account?.email ?? ''} readOnly disabled />
        </FormField>

        <FormField label="Joined as" htmlFor={`${ids}-category`} hint="The role chosen at registration. It records your intent and confers no access.">
          <Input id={`${ids}-category`} name="category" value={account ? CATEGORY_LABELS[account.category] : ''} readOnly disabled />
        </FormField>

        {error && <Alert variant="danger">{error}</Alert>}
        {saved && !dirty && !error && <Alert variant="success">Your personal information has been saved.</Alert>}

        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={saving} disabled={!dirty && !saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </Button>
          <Button type="button" variant="outline" onClick={handleReset} disabled={!dirty || saving}>
            Discard changes
          </Button>
        </div>
      </FormSection>
    </form>
  )
}

export default PersonalInfoForm
