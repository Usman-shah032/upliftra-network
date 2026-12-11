import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, Mail } from 'lucide-react'
import { Link } from 'react-router-dom'
import logo from '../../assets/upliftra-logo.png'
import Alert from '../../components/feedback/Alert'
import Button from '../../components/ui/Button'
import ButtonLink from '../../components/ui/ButtonLink'
import Input from '../../components/ui/Input'
import { usePageMeta } from '../../hooks/usePageMeta'
import { authApi, describeAuthError, fieldErrorsFrom, isAbortError, type FieldErrors } from '../../lib/auth'
import { checkEmail } from '../../lib/auth/validation.ts'

/** Field names this form renders errors for; details on any other field keep the page-level message. */
const SHOWN_FIELDS = ['email'] as const

const linkClass =
  'rounded-sm font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

/** Seconds before another request is offered; mirrors the backend's cooldown. */
const RESEND_COOLDOWN_SECONDS = 60

function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string>()
  const [submitting, setSubmitting] = useState(false)
  const [sentTo, setSentTo] = useState<string>()
  const [cooldown, setCooldown] = useState(0)
  const mounted = useRef(true)
  const controller = useRef<AbortController | null>(null)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      controller.current?.abort()
    }
  }, [])

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setTimeout(() => setCooldown((value) => value - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [cooldown])

  usePageMeta('Forgot password', 'Request password reset instructions for your Upliftra Network account.')

  async function send(address: string) {
    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    setSubmitting(true)
    setFormError(undefined)
    try {
      await authApi.forgotPassword(address, current.signal)
      if (!mounted.current) return
      setSentTo(address)
      setCooldown(RESEND_COOLDOWN_SECONDS)
    } catch (error) {
      if (isAbortError(error) || !mounted.current) return
      setFieldErrors(fieldErrorsFrom(error))
      setFormError(describeAuthError(error, SHOWN_FIELDS))
    } finally {
      if (mounted.current) setSubmitting(false)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    const emailCheck = checkEmail(email)
    if (!emailCheck.ok) {
      setFieldErrors({ email: emailCheck.message })
      return
    }
    setFieldErrors({})
    void send(emailCheck.value)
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

      {sentTo === undefined ? (
        <>
          <div className="mb-8">
            <Link
              to="/login"
              className="mb-6 inline-flex min-h-11 items-center gap-1.5 rounded-control text-label text-muted transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to sign in
            </Link>

            <p className="text-eyebrow text-brand-600">Account recovery</p>
            <h1 className="mt-3 text-title text-navy-900">Forgot your password?</h1>
            <p className="mt-3 text-body text-muted">
              Enter the email address associated with your Upliftra account
              and we will send you a link to choose a new password.
            </p>
          </div>

          <form className="space-y-5" onSubmit={handleSubmit} noValidate>
            <Input
              id="email"
              name="email"
              type="email"
              label="Email address"
              autoComplete="email"
              required
              placeholder="you@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              error={fieldErrors['email']}
              disabled={submitting}
            />

            {formError && <Alert variant="danger">{formError}</Alert>}

            <Button type="submit" size="lg" className="w-full" loading={submitting}>
              {submitting ? 'Sending…' : 'Send reset instructions'}
            </Button>
          </form>

          <p className="mt-8 text-center text-supporting text-muted">
            Remember your password?{' '}
            <Link to="/login" className={linkClass}>
              Sign in
            </Link>
          </p>
        </>
      ) : (
        <div className="text-center" role="status">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-600">
            <Mail className="h-6 w-6" aria-hidden="true" />
          </div>

          <p className="mt-6 text-eyebrow text-brand-600">Check your email</p>
          <h1 className="mt-3 text-title text-navy-900">Reset instructions are on their way</h1>
          <p className="mx-auto mt-3 max-w-sm text-body text-muted">
            If an account exists for{' '}
            <span className="font-semibold text-ink">{sentTo}</span>, a message
            with a reset link is on its way. The link is valid for a limited
            time and works only once.
          </p>
          <p className="mx-auto mt-3 max-w-sm text-supporting text-muted">
            Nothing arrived? Check your spam folder, make sure the address is
            spelt correctly, or ask for the link again below.
          </p>

          {formError && (
            <Alert variant="danger" className="mt-6 text-left">
              {formError}
            </Alert>
          )}

          <div className="mt-7">
            <ButtonLink to="/login" size="lg" className="w-full">
              Back to sign in
            </ButtonLink>
          </div>

          <Button
            type="button"
            variant="outline"
            className="mt-3 w-full"
            loading={submitting}
            disabled={cooldown > 0}
            onClick={() => void send(sentTo)}
          >
            {cooldown > 0 ? `Send the link again (${cooldown}s)` : 'Send the link again'}
          </Button>

          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setSentTo(undefined)
              setFormError(undefined)
            }}
            className="mt-3"
          >
            Use a different email address
          </Button>
        </div>
      )}
    </div>
  )
}

export default ForgotPasswordPage
