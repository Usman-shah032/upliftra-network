import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Mail } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import logo from '../../assets/upliftra-logo.png'
import Alert from '../../components/feedback/Alert'
import Button from '../../components/ui/Button'
import ButtonLink from '../../components/ui/ButtonLink'
import Input from '../../components/ui/Input'
import RouteLoading from '../../components/feedback/RouteLoading'
import { legalDocumentList, legalPublications } from '../../data/legalDocuments'
import { usePageMeta } from '../../hooks/usePageMeta'
import { authApi, describeAuthError, fieldErrorsFrom, isAbortError, type FieldErrors } from '../../lib/auth'
import { allRolesOpen, offeredRole, parseRegistrationRole, registrationRoleOptions, rememberRegistrationRole } from '../../lib/auth/registrationRole.ts'
import { ACCOUNT_CATEGORIES, type AccountCategory } from '../../lib/auth/types.ts'
import { checkEmail } from '../../lib/auth/validation.ts'
import { registrationAvailability, useLegalRequirements } from '../../lib/legal'

/**
 * Roles the portal cards on the homepage preselect through `?role=`. The
 * choice itself is made on the completion page reached from the e-mailed
 * link, which the backend builds without a role, so the preselection is
 * remembered in this tab's session storage when the link is requested.
 */
type RegistrationRole = AccountCategory

/** Field names this form renders errors for; details on any other field keep the page-level message. */
const SHOWN_FIELDS = ['email'] as const

const linkClass =
  'rounded-sm font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

/** Seconds a person must wait before asking for another link; mirrors the backend's cooldown. */
const RESEND_COOLDOWN_SECONDS = 60

/**
 * The optional ?role= query parameter used by the homepage portal cards.
 * Anything other than a supported role (missing, empty, unknown) falls back
 * to no preselection. This is a UI convenience only; it grants nothing and
 * is never treated as authorization.
 */
const parseRole = parseRegistrationRole

const roleLabels: Record<RegistrationRole, string> = {
  student: 'student',
  professional: 'professional',
  mentor: 'mentor',
  recruiter: 'recruiter or company',
}

function RegisterPage() {
  const [searchParams] = useSearchParams()
  const requestedRole = parseRole(searchParams.get('role'))

  const [email, setEmail] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string>()
  const [submitting, setSubmitting] = useState(false)
  /** The canonical address a link was requested for; switches the page to the "check your email" view. */
  const [sentTo, setSentTo] = useState<string>()
  const [cooldown, setCooldown] = useState(0)
  const [resent, setResent] = useState(false)
  const mounted = useRef(true)
  const controller = useRef<AbortController | null>(null)
  // Registration is offered only when the backend has it open and the legal
  // documents are published here as the versions it records; otherwise the
  // page says so instead of asking for an address the backend would refuse.
  const requirements = useLegalRequirements()
  const availability = requirements.status === 'ready' ? registrationAvailability(requirements.requirements, legalPublications) : null
  // The categories open to registration (the student-first launch lists
  // students only). A homepage preselection of a closed role is dropped
  // here, so the completion page never preselects what it cannot offer.
  const openCategories = requirements.status === 'ready' ? requirements.requirements.registrationCategories : ACCOUNT_CATEGORIES
  const role = offeredRole(requestedRole, openCategories)
  const openRoleNames = registrationRoleOptions(openCategories).map((option) => roleLabels[option.value])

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

  usePageMeta('Create your account', 'Join Upliftra Network. Registration starts with students; other roles follow in later phases.')

  async function send(kind: 'start' | 'resend', address: string) {
    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    setSubmitting(true)
    setFormError(undefined)
    try {
      if (kind === 'start') {
        await authApi.registerStart(address, current.signal)
        rememberRegistrationRole(role)
      } else {
        await authApi.registerResend(address, current.signal)
      }
      if (!mounted.current) return
      setSentTo(address)
      setCooldown(RESEND_COOLDOWN_SECONDS)
      setResent(kind === 'resend')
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
    if (submitting || availability?.open !== true) return
    const emailCheck = checkEmail(email)
    if (!emailCheck.ok) {
      setFieldErrors({ email: emailCheck.message })
      return
    }
    setFieldErrors({})
    void send('start', emailCheck.value)
  }

  const roleIntro = role ? ` as a ${roleLabels[role]}` : ''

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

      {sentTo === undefined && requirements.status === 'loading' && <RouteLoading compact />}

      {sentTo === undefined && requirements.status === 'failed' && (
        <div className="space-y-4">
          <div className="mb-7">
            <p className="text-eyebrow text-brand-600">Join Upliftra</p>
            <h1 className="mt-3 text-title text-navy-900">Create your account</h1>
          </div>
          <Alert variant="danger">We could not check whether registration is open right now. Please try again.</Alert>
          <Button type="button" variant="outline" onClick={() => requirements.reload()}>
            Try again
          </Button>
        </div>
      )}

      {sentTo === undefined && availability !== null && !availability.open && (
        <div role="status">
          <div className="mb-7">
            <p className="text-eyebrow text-brand-600">Join Upliftra</p>
            <h1 className="mt-3 text-title text-navy-900">Registration is not open yet</h1>
            <p className="mt-3 text-body text-muted">
              {availability.reason === 'closed'
                ? 'Upliftra Network is preparing its public beta. Public registration opens once the legal documents have received final approval and are published; nothing is needed from you until then.'
                : 'Public registration opens once the legal documents are published in their final, approved versions. The texts are available to read now.'}
            </p>
          </div>
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-supporting">
            {legalDocumentList.map((document) => (
              <li key={document.id}>
                <Link to={document.path} className={linkClass}>
                  {document.title}
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-8 text-center text-supporting text-muted">
            Already a member?{' '}
            <Link to="/login" className={linkClass}>
              Sign in
            </Link>
          </p>
        </div>
      )}

      {sentTo === undefined && availability?.open === true ? (
        <>
          <div className="mb-7">
            <p className="text-eyebrow text-brand-600">Join Upliftra</p>
            <h1 className="mt-3 text-title text-navy-900">Create your account</h1>
            <p className="mt-3 text-body text-muted">
              Start with your email address{roleIntro}. We will send you a link
              to choose your name, password and how you are joining.
            </p>
          </div>

          {!allRolesOpen(openCategories) && (
            <Alert variant="info" className="mb-5">
              Right now you can join as a {openRoleNames.join(' or ')}. Mentor and recruiter registration follows in a later phase.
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
              hint="The link is valid for a limited time and works only once."
            />

            {formError && <Alert variant="danger">{formError}</Alert>}

            <Button type="submit" size="lg" className="w-full" loading={submitting}>
              {submitting ? 'Sending link…' : 'Continue with email'}
            </Button>
          </form>

          <p className="mt-6 text-caption text-muted">
            Choosing a role here does not grant mentor, recruiter or any other
            privileged access; those are confirmed separately by Upliftra Network.
          </p>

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
        </>
      ) : null}

      {sentTo !== undefined && (
        <div className="text-center" role="status">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-600">
            <Mail className="h-6 w-6" aria-hidden="true" />
          </div>

          <p className="mt-6 text-eyebrow text-brand-600">Check your email</p>
          <h1 className="mt-3 text-title text-navy-900">
            {resent ? 'We sent the link again' : 'Check your inbox'}
          </h1>
          <p className="mx-auto mt-3 max-w-sm text-body text-muted">
            If <span className="font-semibold text-ink">{sentTo}</span> can be
            registered, a message with your link is on its way. Open the link
            on this device to finish creating your account.
          </p>
          <p className="mx-auto mt-3 max-w-sm text-supporting text-muted">
            Nothing arrived? Check your spam folder, make sure the address is
            spelt correctly, or ask for the link again below. If this address
            already has an account, sign in instead.
          </p>

          {formError && (
            <Alert variant="danger" className="mt-6 text-left">
              {formError}
            </Alert>
          )}

          <div className="mt-7">
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="w-full"
              loading={submitting}
              disabled={cooldown > 0}
              onClick={() => void send('resend', sentTo)}
            >
              {cooldown > 0 ? `Send the link again (${cooldown}s)` : 'Send the link again'}
            </Button>
          </div>

          <div className="mt-3">
            <ButtonLink to="/login" variant="ghost" className="w-full">
              Back to sign in
            </ButtonLink>
          </div>

          <Button
            type="button"
            variant="ghost"
            className="mt-3"
            onClick={() => {
              setSentTo(undefined)
              setFormError(undefined)
              setResent(false)
            }}
          >
            Use a different email address
          </Button>
        </div>
      )}
    </div>
  )
}

export default RegisterPage
