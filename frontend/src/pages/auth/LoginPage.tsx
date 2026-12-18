import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import logo from '../../assets/upliftra-logo.png'
import Alert from '../../components/feedback/Alert'
import Button from '../../components/ui/Button'
import Checkbox from '../../components/ui/Checkbox'
import Input from '../../components/ui/Input'
import PasswordField from '../../components/ui/PasswordField'
import { usePageMeta } from '../../hooks/usePageMeta'
import { describeAuthError, fieldErrorsFrom, isAbortError, useAuth, type FieldErrors } from '../../lib/auth'
import { NEXT_PARAMETER, safeRedirectPath } from '../../lib/auth/redirect.ts'
import { checkEmail, checkLoginPassword } from '../../lib/auth/validation.ts'

/** Field names this form renders errors for; details on any other field keep the page-level message. */
const SHOWN_FIELDS = ['email', 'password'] as const

const linkClass =
  'rounded-sm font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

/** One-off notices other pages leave in `location.state` when they send someone here. */
type LoginNotice = { notice?: 'registered' | 'password-reset' | 'signed-out' | 'signed-out-all' }

const notices: Record<NonNullable<LoginNotice['notice']>, { variant: 'success' | 'info'; text: string }> = {
  registered: { variant: 'success', text: 'Your account is ready. Sign in with your email address and the password you just chose.' },
  'password-reset': {
    variant: 'success',
    text: 'Your password has been updated and every other session was signed out. Sign in with the new password.',
  },
  'signed-out': { variant: 'info', text: 'You have been signed out.' },
  'signed-out-all': { variant: 'info', text: 'You have been signed out everywhere.' },
}

function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const notice = (location.state as LoginNotice | null)?.notice

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [rememberMe, setRememberMe] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string>()
  const [submitting, setSubmitting] = useState(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  usePageMeta('Sign in', 'Sign in to your Upliftra Network account.')

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return

    const emailCheck = checkEmail(email)
    const passwordCheck = checkLoginPassword(password)
    const errors: Record<string, string> = {}
    if (!emailCheck.ok) errors['email'] = emailCheck.message
    if (!passwordCheck.ok) errors['password'] = passwordCheck.message
    setFieldErrors(errors)
    setFormError(undefined)
    if (!emailCheck.ok || !passwordCheck.ok) return

    setSubmitting(true)
    try {
      await login({ email: emailCheck.value, password: passwordCheck.value, rememberMe })
      // The guard around this route redirects as soon as the session is
      // published; navigating here as well keeps `?next=` honoured even when
      // the guard's render is a tick behind.
      navigate(safeRedirectPath(searchParams.get(NEXT_PARAMETER)), { replace: true })
    } catch (error) {
      if (isAbortError(error) || !mounted.current) return
      setFieldErrors(fieldErrorsFrom(error))
      setFormError(describeAuthError(error, SHOWN_FIELDS))
      setPassword('')
    } finally {
      if (mounted.current) setSubmitting(false)
    }
  }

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

      <div className="mb-8">
        <p className="text-eyebrow text-brand-600">Welcome back</p>
        <h1 className="mt-3 text-title text-navy-900">Sign in to Upliftra</h1>
        <p className="mt-3 text-body text-muted">
          Access your account, your profile and your portal.
        </p>
      </div>

      {notice && notices[notice] && (
        <Alert variant={notices[notice].variant} className="mb-6">
          {notices[notice].text}
        </Alert>
      )}

      <form className="space-y-5" onSubmit={handleSubmit} noValidate>
        <Input
          id="email"
          name="email"
          type="email"
          label="Email address"
          autoComplete="email"
          placeholder="you@example.com"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={fieldErrors['email']}
          disabled={submitting}
        />

        <div>
          <div className="mb-2 flex items-center justify-between gap-4">
            <label htmlFor="password" className="block text-label text-ink">
              Password
            </label>
            <Link
              to="/forgot-password"
              className={`${linkClass} -my-2 inline-flex min-h-11 items-center text-sm`}
            >
              Forgot password?
            </Link>
          </div>
          <PasswordField
            id="password"
            name="password"
            autoComplete="current-password"
            placeholder="Enter your password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            error={fieldErrors['password']}
            disabled={submitting}
          />
        </div>

        <Checkbox
          id="remember-me"
          name="rememberMe"
          label="Remember me"
          description="Stay signed in on this device for up to 30 days."
          checked={rememberMe}
          onChange={(event) => setRememberMe(event.target.checked)}
          disabled={submitting}
        />

        {formError && <Alert variant="danger">{formError}</Alert>}

        <Button type="submit" size="lg" className="w-full" loading={submitting}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </Button>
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
        aria-describedby="google-signin-note"
        className="w-full"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-canvas text-xs font-bold text-brand-700">
          G
        </span>
        Continue with Google
      </Button>
      <p id="google-signin-note" className="mt-2 text-center text-caption text-muted">
        Google sign-in is not available yet.
      </p>

      <p className="mt-8 text-center text-supporting text-muted">
        Don't have an account?{' '}
        <Link to="/register" className={linkClass}>
          Create an account
        </Link>
      </p>

      <p className="mt-6 text-center text-caption text-muted">
        Members accept Upliftra Network's{' '}
        <Link to="/terms" className={linkClass}>
          Terms of Service
        </Link>{' '}
        and acknowledge the{' '}
        <Link to="/privacy" className={linkClass}>
          Privacy Policy
        </Link>{' '}
        when they register, and again whenever a new version is published.
      </p>
    </div>
  )
}

export default LoginPage
