import { useEffect, useRef, useState, type FormEvent } from 'react'
import { KeyRound } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import logo from '../../assets/upliftra-logo.png'
import Alert from '../../components/feedback/Alert'
import Button from '../../components/ui/Button'
import ButtonLink from '../../components/ui/ButtonLink'
import PasswordField from '../../components/ui/PasswordField'
import { usePageMeta } from '../../hooks/usePageMeta'
import { ApiError, authApi, describeAuthError, fieldErrorsFrom, isAbortError, useAuth, type FieldErrors } from '../../lib/auth'
import { AUTH_ERROR_CODES } from '../../lib/auth/types.ts'
import { useFragmentToken } from '../../lib/auth/useFragmentToken.ts'
import { PASSWORD_HINT, checkNewPassword, checkPasswordConfirmation } from '../../lib/auth/validation.ts'

const linkClass =
  'rounded-sm font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

/** Field names this form renders errors for; details on any other field keep the page-level message. */
const SHOWN_FIELDS = ['password'] as const

/**
 * The reset link from the e-mail lands here. Opening the page does not
 * consume the token; only submitting a new password does. A successful
 * reset ends every session of the account, including the one on this
 * device, so the person is sent to sign in afterwards.
 */
function ResetPasswordPage() {
  const fragment = useFragmentToken()
  const { markSignedOut } = useAuth()
  const navigate = useNavigate()

  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string>()
  const [submitting, setSubmitting] = useState(false)
  const [linkFailed, setLinkFailed] = useState(false)
  const mounted = useRef(true)
  const controller = useRef<AbortController | null>(null)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      controller.current?.abort()
    }
  }, [])

  usePageMeta('Reset password', 'Set a new password for your Upliftra Network account.')

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting || fragment.kind !== 'ok') return

    const passwordCheck = checkNewPassword(password)
    const confirmCheck = checkPasswordConfirmation(password, confirmPassword)
    const errors: Record<string, string> = {}
    if (!passwordCheck.ok) errors['password'] = passwordCheck.message
    else if (!confirmCheck.ok) errors['confirmPassword'] = confirmCheck.message
    setFieldErrors(errors)
    setFormError(undefined)
    if (!passwordCheck.ok || !confirmCheck.ok) return

    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    setSubmitting(true)
    try {
      await authApi.resetPassword({ token: fragment.token, password: passwordCheck.value }, current.signal)
      if (!mounted.current) return
      // The backend revoked every session and cleared the cookie.
      markSignedOut()
      navigate('/login', { replace: true, state: { notice: 'password-reset' } })
    } catch (error) {
      if (isAbortError(error) || !mounted.current) return
      const errors = fieldErrorsFrom(error)
      setFieldErrors(errors)
      setFormError(describeAuthError(error, SHOWN_FIELDS))
      if (
        error instanceof ApiError &&
        (error.code === AUTH_ERROR_CODES.resetTokenInvalid || error.code === AUTH_ERROR_CODES.accountInactive)
      ) {
        setLinkFailed(true)
      }
      setPassword('')
      setConfirmPassword('')
    } finally {
      if (mounted.current) setSubmitting(false)
    }
  }

  const header = (
    <div className="mb-8 text-center lg:hidden">
      <img
        src={logo}
        alt="Upliftra Network"
        width={263}
        height={144}
        className="mx-auto h-12 w-auto object-contain"
      />
    </div>
  )

  if (fragment.kind !== 'ok' || linkFailed) {
    const malformed = fragment.kind === 'malformed'
    return (
      <div className="w-full">
        {header}
        <div className="text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-600">
            <KeyRound className="h-6 w-6" aria-hidden="true" />
          </div>

          <p className="mt-6 text-eyebrow text-brand-600">Account security</p>
          <h1 className="mt-3 text-title text-navy-900">
            {linkFailed ? 'This link cannot be used' : malformed ? 'This link is not complete' : 'Set a new password'}
          </h1>
          <p className="mx-auto mt-3 max-w-sm text-body text-muted">
            {linkFailed
              ? (formError ?? 'This reset link is no longer valid.')
              : malformed
                ? 'The link looks damaged, which can happen when an email client wraps it. Copy the whole link from the message and paste it into the address bar, or request a new one.'
                : 'This page sets a new password from the link in your password reset email. Open that link, or request a new one below.'}
          </p>
        </div>

        <div className="mt-8 flex flex-col items-center gap-3">
          <ButtonLink to="/forgot-password" size="lg" className="w-full">
            Request a new link
          </ButtonLink>
          <ButtonLink to="/login" variant="ghost" className="w-full">
            Back to sign in
          </ButtonLink>
        </div>
      </div>
    )
  }

  return (
    <div className="w-full">
      {header}

      <div className="mb-8">
        <p className="text-eyebrow text-brand-600">Account security</p>
        <h1 className="mt-3 text-title text-navy-900">Set a new password</h1>
        <p className="mt-3 text-body text-muted">
          Create a strong new password for your Upliftra Network account. Once
          it is saved, every device will be signed out and you can sign in with it.
        </p>
      </div>

      <form className="space-y-5" onSubmit={handleSubmit} noValidate>
        <PasswordField
          id="password"
          name="password"
          label="New password"
          autoComplete="new-password"
          required
          placeholder="Enter your new password"
          hint={PASSWORD_HINT}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={fieldErrors['password']}
          disabled={submitting}
        />

        <PasswordField
          id="confirmPassword"
          name="confirmPassword"
          label="Confirm new password"
          autoComplete="new-password"
          required
          placeholder="Re-enter your new password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          error={fieldErrors['confirmPassword']}
          disabled={submitting}
        />

        {formError && <Alert variant="danger">{formError}</Alert>}

        <Button type="submit" size="lg" className="w-full" loading={submitting}>
          {submitting ? 'Updating password…' : 'Update password'}
        </Button>
      </form>

      <p className="mt-8 text-center text-supporting text-muted">
        Remember your password?{' '}
        <Link to="/login" className={linkClass}>
          Sign in
        </Link>
      </p>
    </div>
  )
}

export default ResetPasswordPage
