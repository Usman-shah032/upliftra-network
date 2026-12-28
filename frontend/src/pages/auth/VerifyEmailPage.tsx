import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CircleCheck, Mail } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import logo from '../../assets/upliftra-logo.png'
import Alert from '../../components/feedback/Alert'
import Button from '../../components/ui/Button'
import ButtonLink from '../../components/ui/ButtonLink'
import RouteLoading from '../../components/feedback/RouteLoading'
import LegalDeclarationFields, { type LegalConfirmations } from '../../components/legal/LegalDeclarationFields'
import Input from '../../components/ui/Input'
import PasswordField from '../../components/ui/PasswordField'
import Select from '../../components/ui/Select'
import { legalPublications } from '../../data/legalDocuments'
import { usePageMeta } from '../../hooks/usePageMeta'
import {
  ApiError,
  authApi,
  describeAuthError,
  fieldErrorsFrom,
  isAbortError,
  useAuth,
  type AuthAccount,
  type FieldErrors,
} from '../../lib/auth'
import { afterRegistration, switchToNewAccount } from '../../lib/auth/registrationCompletion.ts'
import { allRolesOpen, offeredRole, parseRegistrationRole, registrationRoleOptions, takeRegistrationRole } from '../../lib/auth/registrationRole.ts'
import { ACCOUNT_CATEGORIES, AUTH_ERROR_CODES, type AccountCategory } from '../../lib/auth/types.ts'
import { useFragmentToken } from '../../lib/auth/useFragmentToken.ts'
import {
  LEGAL_DOCUMENT_KEYS,
  LEGAL_DOCUMENT_LABELS,
  LEGAL_REQUIREMENTS_UNAVAILABLE_MESSAGE,
  allConfirmed,
  buildDeclarations,
  isLegalVersionMismatch,
  registrationAvailability,
  useLegalRequirements,
  type LegalDocumentKey,
} from '../../lib/legal'
import {
  PASSWORD_HINT,
  checkCategory,
  checkDisplayName,
  checkNewPassword,
  checkPasswordConfirmation,
} from '../../lib/auth/validation.ts'

const linkClass =
  'rounded-sm font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

/**
 * Field names this form renders errors for; details on any other field keep
 * the page-level message. The legal declarations are reported by the backend
 * at `legal.<document>.version` / `.accepted` and shown under the document.
 */
const SHOWN_FIELDS = [
  'displayName',
  'category',
  'password',
  'legal',
  'legal.terms',
  'legal.terms.version',
  'legal.terms.accepted',
  'legal.privacy',
  'legal.privacy.version',
  'legal.privacy.accepted',
  'legal.adult_eligibility',
  'legal.adult_eligibility.version',
  'legal.adult_eligibility.accepted',
] as const

/** The message under a document for a backend detail at `legal.<document>[.field]`, or the form's own check. */
function legalFieldErrors(errors: FieldErrors): Partial<Record<LegalDocumentKey, string>> {
  const result: Partial<Record<LegalDocumentKey, string>> = {}
  for (const document of LEGAL_DOCUMENT_KEYS) {
    const message = errors[`legal.${document}`] ?? errors[`legal.${document}.accepted`] ?? errors[`legal.${document}.version`]
    if (message !== undefined) result[document] = message
  }
  return result
}

/**
 * The registration link from the e-mail lands here. Opening the page does
 * not consume the token: only submitting the completed form does, and the
 * backend rejects it again if it has expired or been used.
 */
function VerifyEmailPage() {
  const fragment = useFragmentToken()
  const { status, logout } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const [displayName, setDisplayName] = useState('')
  // Preselection: an explicit ?role= first, else the role chosen on the
  // homepage cards before the e-mail round trip (same browser tab only).
  const [role, setRole] = useState<AccountCategory | ''>(
    () => parseRegistrationRole(searchParams.get('role')) || takeRegistrationRole(),
  )
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [confirmed, setConfirmed] = useState<LegalConfirmations>({})
  const [versionsChanged, setVersionsChanged] = useState(false)
  const requirements = useLegalRequirements()
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string>()
  const [submitting, setSubmitting] = useState(false)
  /** Set after a rejected token so the form gives way to the explanation. */
  const [linkFailed, setLinkFailed] = useState(false)
  /** The new account, once created while another account was signed in. */
  const [created, setCreated] = useState<AuthAccount | null>(null)
  const [switching, setSwitching] = useState(false)
  const [switchError, setSwitchError] = useState<string>()
  const mounted = useRef(true)
  const controller = useRef<AbortController | null>(null)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      controller.current?.abort()
    }
  }, [])

  usePageMeta('Verify your email', 'Confirm the email address for your Upliftra Network account.')

  function setConfirmation(document: LegalDocumentKey, value: boolean) {
    setConfirmed((current) => ({ ...current, [document]: value }))
    setFieldErrors((current) => {
      const next = { ...current }
      delete next[`legal.${document}`]
      delete next[`legal.${document}.accepted`]
      delete next[`legal.${document}.version`]
      return next
    })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting || fragment.kind !== 'ok' || requirements.status !== 'ready') return
    if (!registrationAvailability(requirements.requirements, legalPublications).open) return

    const nameCheck = checkDisplayName(displayName)
    const roleCheck = checkCategory(offeredRole(role, requirements.requirements.registrationCategories))
    const passwordCheck = checkNewPassword(password)
    const confirmCheck = checkPasswordConfirmation(password, confirmPassword)
    const errors: Record<string, string> = {}
    if (!nameCheck.ok) errors['displayName'] = nameCheck.message
    if (!roleCheck.ok) errors['category'] = roleCheck.message
    if (!passwordCheck.ok) errors['password'] = passwordCheck.message
    else if (!confirmCheck.ok) errors['confirmPassword'] = confirmCheck.message
    for (const document of LEGAL_DOCUMENT_KEYS) {
      if (confirmed[document] !== true) errors[`legal.${document}`] = `Please confirm the ${LEGAL_DOCUMENT_LABELS[document].toLowerCase()} to continue.`
    }
    setFieldErrors(errors)
    setFormError(undefined)
    if (Object.keys(errors).length > 0 || !nameCheck.ok || !roleCheck.ok || !passwordCheck.ok || !allConfirmed(confirmed)) return

    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    setSubmitting(true)
    try {
      const account = await authApi.registerComplete(
        {
          token: fragment.token,
          displayName: nameCheck.value,
          category: roleCheck.value,
          password: passwordCheck.value,
          // Exactly the versions this form showed; the backend answers 409
          // when they are no longer current, handled below.
          legal: buildDeclarations(requirements.requirements),
        },
        current.signal,
      )
      if (!mounted.current) return
      // No session is created by registration: the person signs in next.
      // When another account is signed in on this device, the existing
      // session is kept and the person chooses what to do on the
      // confirmation view below; it is never ended automatically.
      if (afterRegistration(status) === 'sign-in') {
        navigate('/login', { replace: true, state: { notice: 'registered' } })
        return
      }
      setCreated(account)
    } catch (error) {
      if (isAbortError(error) || !mounted.current) return
      const errors = fieldErrorsFrom(error)
      setFieldErrors(errors)
      const message = describeAuthError(error, SHOWN_FIELDS)
      setFormError(message)
      if (isLegalVersionMismatch(error)) {
        // The documents changed while the form was open: show the current
        // versions again and ask for each confirmation anew. The token is
        // not consumed by a refused request, so the form stays usable.
        setConfirmed({})
        setVersionsChanged(true)
        requirements.reload()
      }
      if (
        error instanceof ApiError &&
        (error.code === AUTH_ERROR_CODES.registrationTokenInvalid || error.code === AUTH_ERROR_CODES.accountExists)
      ) {
        setLinkFailed(true)
      }
      if ('password' in errors) {
        setPassword('')
        setConfirmPassword('')
      }
    } finally {
      if (mounted.current) setSubmitting(false)
    }
  }

  async function handleSwitchAccount() {
    if (switching) return
    setSwitching(true)
    setSwitchError(undefined)
    const result = await switchToNewAccount(logout)
    if (!mounted.current) return
    if (result.kind === 'signed-out') {
      navigate('/login', { replace: true, state: { notice: 'registered' } })
      return
    }
    setSwitchError(result.message)
    setSwitching(false)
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

  if (created) {
    // After a failed sign-out the controller has already cleared the local
    // session, so only the sign-in route remains sensible.
    const stillSignedIn = status === 'authenticated'
    return (
      <div className="w-full">
        {header}
        <div className="text-center" role="status">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-success-50 text-success-700">
            <CircleCheck className="h-6 w-6" aria-hidden="true" />
          </div>

          <p className="mt-6 text-eyebrow text-brand-600">Account created</p>
          <h1 className="mt-3 text-title text-navy-900">Your new account is ready</h1>
          <p className="mx-auto mt-3 max-w-sm text-body text-muted">
            The account for <span className="font-semibold text-ink">{created.email}</span> has
            been created. {stillSignedIn
              ? 'You are still signed in to your current account on this device. Keep using it, or sign out to sign in with the new one.'
              : 'Sign in with its email address and the password you just chose.'}
          </p>
        </div>

        {switchError && (
          <Alert variant="danger" className="mt-6">
            {switchError} Your session on this device has been cleared; the server may keep it
            until it expires. You can sign in with the new account now.
          </Alert>
        )}

        <div className="mt-8 flex flex-col items-center gap-3">
          {stillSignedIn ? (
            <>
              <ButtonLink to="/portal" size="lg" className="w-full">
                Continue with current account
              </ButtonLink>
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full"
                loading={switching}
                onClick={() => void handleSwitchAccount()}
              >
                {switching ? 'Signing out…' : 'Sign out and sign in with the new account'}
              </Button>
            </>
          ) : (
            <ButtonLink to="/login" size="lg" className="w-full">
              Continue to sign in
            </ButtonLink>
          )}
        </div>
      </div>
    )
  }

  if (fragment.kind !== 'ok' || linkFailed) {
    const malformed = fragment.kind === 'malformed'
    return (
      <div className="w-full">
        {header}
        <div className="text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-600">
            <Mail className="h-6 w-6" aria-hidden="true" />
          </div>

          <p className="mt-6 text-eyebrow text-brand-600">Email verification</p>
          <h1 className="mt-3 text-title text-navy-900">
            {linkFailed ? 'This link cannot be used' : malformed ? 'This link is not complete' : 'Verify your email'}
          </h1>
          <p className="mx-auto mt-3 max-w-sm text-body text-muted">
            {linkFailed
              ? (formError ?? 'This link is no longer valid.')
              : malformed
                ? 'The link looks damaged, which can happen when an email client wraps it. Copy the whole link from the message and paste it into the address bar, or request a new one.'
                : 'This page finishes creating your account from the link in your registration email. Open that link, or request a new one below.'}
          </p>
        </div>

        <div className="mt-8 flex flex-col items-center gap-3">
          <ButtonLink to="/register" size="lg" className="w-full">
            Request a new link
          </ButtonLink>
          <ButtonLink to="/login" variant="ghost" className="w-full">
            {status === 'authenticated' ? 'Go to your portal' : 'Continue to sign in'}
          </ButtonLink>
          <Link
            to="/"
            className="hidden min-h-11 items-center rounded-control px-2 text-label text-muted transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30 lg:inline-flex"
          >
            Back to home
          </Link>
        </div>
      </div>
    )
  }

  // The backend refuses completion while registration is closed, and a
  // member must never be asked to accept a document that is not published
  // here as the version the backend records: the form gives way to the
  // explanation. The link keeps its own lifetime meanwhile.
  const availability = requirements.status === 'ready' ? registrationAvailability(requirements.requirements, legalPublications) : null
  // Only the categories the backend reports as open are offered (the
  // student-first launch lists students only); a preselection from the
  // homepage that is not offered is dropped rather than submitted.
  const openCategories = requirements.status === 'ready' ? requirements.requirements.registrationCategories : ACCOUNT_CATEGORIES
  const roleOptions = registrationRoleOptions(openCategories)
  const selectedRole = offeredRole(role, openCategories)
  const roleHint = allRolesOpen(openCategories)
    ? 'Mentor and recruiter access is confirmed by Upliftra Network separately; choosing it here only tells us how you want to take part.'
    : 'Only the roles listed are open to registration right now. Mentor and recruiter registration follows in a later phase and is confirmed by Upliftra Network separately.'
  if (availability !== null && !availability.open) {
    return (
      <div className="w-full">
        {header}
        <div className="text-center" role="status">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-600">
            <Mail className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="mt-6 text-eyebrow text-brand-600">Email verification</p>
          <h1 className="mt-3 text-title text-navy-900">Registration is not open yet</h1>
          <p className="mx-auto mt-3 max-w-sm text-body text-muted">
            {availability.reason === 'closed'
              ? 'Your email address is confirmed by this link, but Upliftra Network is not accepting new accounts until the legal documents have received final approval and are published.'
              : 'Your email address is confirmed by this link, but accounts cannot be created until the legal documents are published in their final, approved versions.'}{' '}
            Please come back later; if this link has expired by then, request a new one.
          </p>
        </div>
        <div className="mt-8 flex flex-col items-center gap-3">
          <ButtonLink to="/terms" variant="outline" className="w-full">
            Read the legal documents
          </ButtonLink>
          <ButtonLink to="/login" variant="ghost" className="w-full">
            {status === 'authenticated' ? 'Go to your portal' : 'Continue to sign in'}
          </ButtonLink>
        </div>
      </div>
    )
  }

  return (
    <div className="w-full">
      {header}

      <div className="mb-7">
        <p className="text-eyebrow text-brand-600">Almost there</p>
        <h1 className="mt-3 text-title text-navy-900">Finish creating your account</h1>
        <p className="mt-3 text-body text-muted">
          Your email address is confirmed by this link. Choose how you will
          appear on Upliftra, how you are joining, and a password.
        </p>
      </div>

      {status === 'authenticated' && (
        <Alert variant="info" className="mb-6">
          You are already signed in to another account on this device. Completing
          this form creates a separate account and keeps your current session;
          you then choose whether to stay signed in or switch to the new account.
        </Alert>
      )}

      <form className="space-y-5" onSubmit={handleSubmit} noValidate>
        <Input
          id="displayName"
          name="displayName"
          type="text"
          label="Full name"
          autoComplete="name"
          placeholder="Enter your full name"
          required
          maxLength={120}
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
          error={fieldErrors['displayName']}
          disabled={submitting}
        />

        <Select
          id="category"
          name="category"
          label="I am joining as"
          placeholder="Select your role"
          options={roleOptions}
          required
          value={selectedRole}
          onChange={(event) => setRole(parseRegistrationRole(event.target.value))}
          error={fieldErrors['category']}
          hint={roleHint}
          disabled={submitting}
        />

        <PasswordField
          id="password"
          name="password"
          label="Password"
          autoComplete="new-password"
          placeholder="Create a strong password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={fieldErrors['password']}
          hint={PASSWORD_HINT}
          disabled={submitting}
        />

        <PasswordField
          id="confirmPassword"
          name="confirmPassword"
          label="Confirm password"
          autoComplete="new-password"
          placeholder="Re-enter your password"
          required
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          error={fieldErrors['confirmPassword']}
          disabled={submitting}
        />

        {versionsChanged && (
          <Alert variant="warning">
            The legal documents were updated while this page was open. The current versions are shown below; please
            confirm each of them again.
          </Alert>
        )}

        {requirements.status === 'loading' && <RouteLoading compact />}

        {requirements.status === 'failed' && (
          <div className="space-y-3">
            <Alert variant="danger">{LEGAL_REQUIREMENTS_UNAVAILABLE_MESSAGE}</Alert>
            <Button type="button" variant="outline" onClick={() => requirements.reload()}>
              Load the legal documents again
            </Button>
          </div>
        )}

        {requirements.status === 'ready' && (
          <LegalDeclarationFields
            requirements={requirements.requirements}
            confirmed={confirmed}
            onChange={setConfirmation}
            errors={legalFieldErrors(fieldErrors)}
            disabled={submitting}
          />
        )}

        {formError && <Alert variant="danger">{formError}</Alert>}

        <Button
          type="submit"
          size="lg"
          className="w-full"
          loading={submitting}
          disabled={submitting || requirements.status !== 'ready' || !allConfirmed(confirmed)}
        >
          {submitting ? 'Creating account…' : 'Create account'}
        </Button>
      </form>

      <p className="mt-8 text-center text-supporting text-muted">
        Already have an account?{' '}
        <Link to="/login" className={linkClass}>
          Sign in
        </Link>
      </p>
    </div>
  )
}

export default VerifyEmailPage
