import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import logo from '../../assets/upliftra-logo.png'
import Alert from '../../components/feedback/Alert'
import InfoNotice from '../../components/feedback/InfoNotice'
import Button from '../../components/ui/Button'
import Checkbox from '../../components/ui/Checkbox'
import Input from '../../components/ui/Input'
import PasswordField from '../../components/ui/PasswordField'
import Select from '../../components/ui/Select'
import { usePageMeta } from '../../hooks/usePageMeta'

/** Roles the registration form supports. Must match the <select> options. */
const REGISTRATION_ROLES = ['student', 'professional', 'mentor', 'recruiter'] as const
type RegistrationRole = (typeof REGISTRATION_ROLES)[number]

const roleOptions: { value: RegistrationRole; label: string }[] = [
  { value: 'student', label: 'Student' },
  { value: 'professional', label: 'Professional' },
  { value: 'mentor', label: 'Mentor' },
  { value: 'recruiter', label: 'Recruiter / Company' },
]

const linkClass =
  'rounded-sm font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

/**
 * Reads the optional ?role= query parameter used by the homepage portal
 * cards. Anything other than a supported role (missing, empty, unknown)
 * falls back to no preselection. This is a UI convenience only; it grants
 * nothing and is never treated as authorization.
 */
function parseRole(value: string | null): RegistrationRole | '' {
  return REGISTRATION_ROLES.includes(value as RegistrationRole)
    ? (value as RegistrationRole)
    : ''
}

function RegisterPage() {
  const [attempted, setAttempted] = useState(false)

  const [searchParams] = useSearchParams()
  const requestedRole = parseRole(searchParams.get('role'))
  const [role, setRole] = useState<RegistrationRole | ''>(requestedRole)

  // Follow the query parameter when the URL changes (a different portal
  // link, or browser back/forward) without touching a choice the visitor
  // made manually for the current URL. Tracked during render, as in Navbar.
  const [lastRequestedRole, setLastRequestedRole] = useState(requestedRole)
  if (requestedRole !== lastRequestedRole) {
    setLastRequestedRole(requestedRole)
    setRole(requestedRole)
  }

  usePageMeta('Create your account', 'Join Upliftra Network as a student, professional, mentor or recruiter.')

  // Registration is not implemented. Stop the browser's native submission,
  // which would otherwise reload the page with every field (including the
  // password) in the URL query string. Nothing is read, stored or sent.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAttempted(true)
  }

  const showRoleHint = requestedRole !== '' && role === requestedRole

  return (
    <div className="w-full">
      <div className="mb-8 text-center lg:hidden">
        <img
          src={logo}
          alt="Upliftra Network"
          width={263}
          height={144}
          className="mx-auto h-12 w-auto object-contain"
        />
      </div>

      <div className="mb-7">
        <p className="text-eyebrow text-brand-600">Join Upliftra</p>
        <h1 className="mt-3 text-title text-navy-900">Create your account</h1>
        <p className="mt-3 text-body text-muted">
          Build your profile, discover opportunities, connect with people,
          and grow your career.
        </p>
      </div>

      <InfoNotice title="Registration is under development." className="mb-6">
        Accounts are not available yet. This form is a preview: use placeholder
        details only, because nothing you type is submitted, stored or sent.
      </InfoNotice>

      <form className="space-y-5" onSubmit={handleSubmit}>
        <Input
          id="fullName"
          name="fullName"
          type="text"
          label="Full name"
          autoComplete="name"
          placeholder="Enter your full name"
        />

        <Input
          id="email"
          name="email"
          type="email"
          label="Email address"
          autoComplete="email"
          placeholder="you@example.com"
        />

        <Select
          id="role"
          name="role"
          label="I am joining as"
          placeholder="Select your role"
          options={roleOptions}
          value={role}
          onChange={(event) => setRole(parseRole(event.target.value))}
          hint={showRoleHint ? 'Role preselected from the portal you chose. You can change it.' : undefined}
        />

        <PasswordField
          id="password"
          name="password"
          label="Password"
          autoComplete="new-password"
          placeholder="Create a strong password"
        />

        <PasswordField
          id="confirmPassword"
          name="confirmPassword"
          label="Confirm password"
          autoComplete="new-password"
          placeholder="Re-enter your password"
        />

        <Checkbox
          id="consent"
          name="consent"
          label={
            <>
              I have read the draft{' '}
              <Link to="/terms" className={linkClass}>
                Terms and Conditions
              </Link>{' '}
              and draft{' '}
              <Link to="/privacy" className={linkClass}>
                Privacy Policy
              </Link>
              . Both are under review and will apply once approved and accounts
              launch.
            </>
          }
        />

        <Button type="submit" size="lg" className="w-full">
          Create account
        </Button>

        {attempted && (
          <Alert variant="info">
            Nothing was submitted. Registration will open once authentication
            launches.
          </Alert>
        )}
      </form>

      <div className="my-7 flex items-center gap-4" aria-hidden="true">
        <div className="h-px flex-1 bg-line" />
        <span className="text-eyebrow text-subtle">or continue with</span>
        <div className="h-px flex-1 bg-line" />
      </div>

      <Button
        type="button"
        variant="outline"
        size="lg"
        disabled
        aria-describedby="google-signup-note"
        className="w-full"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-canvas text-xs font-bold text-brand-700">
          G
        </span>
        Continue with Google
      </Button>
      <p id="google-signup-note" className="mt-2 text-center text-caption text-muted">
        Google sign-up is not available yet.
      </p>

      <p className="mt-8 text-center text-supporting text-muted">
        Already have an account?{' '}
        <Link to="/login" className={linkClass}>
          Sign in
        </Link>
      </p>
    </div>
  )
}

export default RegisterPage
