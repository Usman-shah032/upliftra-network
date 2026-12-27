import { useState, type FormEvent } from 'react'

import Alert from '../feedback/Alert'
import InfoNotice from '../feedback/InfoNotice'
import Button from '../ui/Button'
import FormSection from '../ui/FormSection'
import RadioGroup from '../ui/RadioGroup'
import { isProfileVisibility } from '../../lib/profile/forms.ts'
import { useProfile } from '../../lib/profile'
import type { ProfileHead, ProfileVisibility } from '../../lib/profile/types.ts'
import { useReportUnsavedChanges } from './unsavedChanges.ts'
import { useSaveAction } from './useSaveAction.ts'

const SHOWN_FIELDS = ['visibility'] as const

type PrivacyFormProps = {
  head: ProfileHead
}

/**
 * The stored visibility preference. `private` is the default; `members`
 * can be saved today, but no discovery or cross-account view exists yet,
 * so the page says so plainly instead of implying a published profile.
 */
function PrivacyForm({ head }: PrivacyFormProps) {
  const { updateHead } = useProfile()
  const [visibility, setVisibility] = useState<ProfileVisibility>(head.visibility)
  const [saved, setSaved] = useState(false)
  const { saving, error, serverErrors, run } = useSaveAction(SHOWN_FIELDS)

  const dirty = visibility !== head.visibility
  useReportUnsavedChanges('privacy', dirty)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || !dirty) return
    const outcome = await run(() => updateHead({ visibility }))
    if (!outcome.ok) return
    setVisibility(outcome.value.profile.visibility)
    setSaved(true)
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-6">
      <FormSection title="Privacy and visibility" description="Who may see your profile.">
        <RadioGroup
          name="visibility"
          label="Profile visibility"
          value={visibility}
          onChange={(value) => {
            if (isProfileVisibility(value)) {
              setVisibility(value)
              setSaved(false)
            }
          }}
          options={[
            { value: 'private', label: 'Private', description: 'Only you can see your profile. This is the default.' },
            {
              value: 'members',
              label: 'Members',
              description:
                'Signed-in Upliftra members can open your profile. If your mentor access is approved, you are also listed in the mentor directory.',
            },
          ]}
          error={serverErrors['visibility']}
        />

        <InfoNotice title="What members can see">
          With Members, signed-in members see your display name, picture, headline, about text, location, education, experience,
          skills and achievements, and your approved roles. Visitors and search engines never see profiles, and your e-mail
          address is never shown. Changing back to Private takes effect immediately.
        </InfoNotice>

        {error && <Alert variant="danger">{error}</Alert>}
        {saved && !dirty && !error && <Alert variant="success">Your visibility preference has been saved.</Alert>}

        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={saving} disabled={!dirty && !saving}>
            {saving ? 'Saving…' : 'Save preference'}
          </Button>
        </div>
      </FormSection>
    </form>
  )
}

export default PrivacyForm
