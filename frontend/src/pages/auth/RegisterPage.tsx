import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import logo from '../../assets/upliftra-logo.png'
import InfoNotice from '../../components/feedback/InfoNotice'
import { usePageMeta } from '../../hooks/usePageMeta'

/** Roles the registration form supports. Must match the <select> options. */
const REGISTRATION_ROLES = ['student', 'professional', 'mentor', 'recruiter'] as const
type RegistrationRole = (typeof REGISTRATION_ROLES)[number]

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
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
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

  return (
    <div className="w-full">
      <div className="mb-8 text-center lg:hidden">
        <img
          src={logo}
          alt="Upliftra Network"
          className="mx-auto h-12 w-auto object-contain"
        />
      </div>

      <div className="mb-7">
        <p className="text-sm font-semibold text-[#1769e0]">
          Join Upliftra
        </p>

        <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#172033]">
          Create your account
        </h1>

        <p className="mt-3 text-sm leading-6 text-[#5e6b7d]">
          Build your profile, discover opportunities, connect with people,
          and grow your career.
        </p>
      </div>

      <InfoNotice title="Registration is under development." className="mb-6">
        Accounts are not available yet. This form is a preview and does not
        submit, store or send anything you type.
      </InfoNotice>

      <form className="space-y-5" onSubmit={handleSubmit}>
        <div>
          <label
            htmlFor="fullName"
            className="mb-2 block text-sm font-semibold text-[#172033]"
          >
            Full name
          </label>

          <input
            id="fullName"
            name="fullName"
            type="text"
            autoComplete="name"
            placeholder="Enter your full name"
            className="h-12 w-full rounded-xl border border-[#dce3ec] bg-white px-4 text-sm text-[#172033] shadow-sm transition placeholder:text-[#8b96a7] focus:border-[#1769e0] focus:ring-4 focus:ring-[#1769e0]/10"
          />
        </div>

        <div>
          <label
            htmlFor="email"
            className="mb-2 block text-sm font-semibold text-[#172033]"
          >
            Email address
          </label>

          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            className="h-12 w-full rounded-xl border border-[#dce3ec] bg-white px-4 text-sm text-[#172033] shadow-sm transition placeholder:text-[#8b96a7] focus:border-[#1769e0] focus:ring-4 focus:ring-[#1769e0]/10"
          />
        </div>

        <div>
          <label
            htmlFor="role"
            className="mb-2 block text-sm font-semibold text-[#172033]"
          >
            I am joining as
          </label>

          <select
            id="role"
            name="role"
            value={role}
            onChange={(event) => setRole(parseRole(event.target.value))}
            className="h-12 w-full rounded-xl border border-[#dce3ec] bg-white px-4 text-sm text-[#172033] shadow-sm transition focus:border-[#1769e0] focus:ring-4 focus:ring-[#1769e0]/10"
          >
            <option value="" disabled>
              Select your role
            </option>
            <option value="student">Student</option>
            <option value="professional">Professional</option>
            <option value="mentor">Mentor</option>
            <option value="recruiter">Recruiter / Company</option>
          </select>

          {requestedRole && role === requestedRole && (
            <p className="mt-2 text-xs leading-5 text-subtle">
              Role preselected from the portal you chose. You can change it.
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="password"
            className="mb-2 block text-sm font-semibold text-[#172033]"
          >
            Password
          </label>

          <div className="relative">
            <input
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Create a strong password"
              className="h-12 w-full rounded-xl border border-[#dce3ec] bg-white px-4 pr-20 text-sm text-[#172033] shadow-sm transition placeholder:text-[#8b96a7] focus:border-[#1769e0] focus:ring-4 focus:ring-[#1769e0]/10"
            />

            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-xs font-semibold text-[#5e6b7d] transition hover:bg-[#f4f7fb] hover:text-[#1769e0]"
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="confirmPassword"
            className="mb-2 block text-sm font-semibold text-[#172033]"
          >
            Confirm password
          </label>

          <div className="relative">
            <input
              id="confirmPassword"
              name="confirmPassword"
              type={showConfirmPassword ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Re-enter your password"
              className="h-12 w-full rounded-xl border border-[#dce3ec] bg-white px-4 pr-20 text-sm text-[#172033] shadow-sm transition placeholder:text-[#8b96a7] focus:border-[#1769e0] focus:ring-4 focus:ring-[#1769e0]/10"
            />

            <button
              type="button"
              onClick={() =>
                setShowConfirmPassword((value) => !value)
              }
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-xs font-semibold text-[#5e6b7d] transition hover:bg-[#f4f7fb] hover:text-[#1769e0]"
            >
              {showConfirmPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 rounded border-[#c8d2df] text-[#1769e0] focus:ring-[#1769e0]/20"
          />

          <span className="text-sm leading-5 text-[#5e6b7d]">
            I have read the draft{' '}
            <Link
              to="/terms"
              className="font-semibold text-[#1769e0] hover:text-[#0b1f3a]"
            >
              Terms and Conditions
            </Link>{' '}
            and draft{' '}
            <Link
              to="/privacy"
              className="font-semibold text-[#1769e0] hover:text-[#0b1f3a]"
            >
              Privacy Policy
            </Link>
            . Both are under review and will apply once approved and accounts
            launch.
          </span>
        </label>

        <button
          type="submit"
          className="h-12 w-full rounded-xl bg-[#1769e0] px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#0b1f3a] focus:outline-none focus:ring-4 focus:ring-[#1769e0]/20"
        >
          Create account
        </button>

        {attempted && (
          <p
            role="status"
            className="rounded-xl border border-[#dce3ec] bg-[#f4f7fb] px-4 py-3 text-sm leading-6 text-[#5e6b7d]"
          >
            Nothing was submitted. Registration will open once authentication
            launches.
          </p>
        )}
      </form>

      <div className="my-7 flex items-center gap-4">
        <div className="h-px flex-1 bg-[#dce3ec]" />
        <span className="text-xs font-medium uppercase tracking-wide text-[#8b96a7]">
          or continue with
        </span>
        <div className="h-px flex-1 bg-[#dce3ec]" />
      </div>

      <button
        type="button"
        disabled
        aria-describedby="google-signup-note"
        className="flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-[#dce3ec] bg-white px-5 text-sm font-semibold text-[#172033] shadow-sm opacity-60"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#f4f7fb] text-xs font-bold text-[#1769e0]">
          G
        </span>
        Continue with Google
      </button>
      <p id="google-signup-note" className="mt-2 text-center text-xs text-[#8b96a7]">
        Google sign-up is not available yet.
      </p>

      <p className="mt-8 text-center text-sm text-[#5e6b7d]">
        Already have an account?{' '}
        <Link
          to="/login"
          className="font-semibold text-[#1769e0] transition hover:text-[#0b1f3a]"
        >
          Sign in
        </Link>
      </p>
    </div>
  )
}

export default RegisterPage