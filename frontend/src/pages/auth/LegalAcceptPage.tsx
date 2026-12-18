import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ScrollText } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import logo from '../../assets/upliftra-logo.png'
import Alert from '../../components/feedback/Alert'
import RouteLoading from '../../components/feedback/RouteLoading'
import LegalDeclarationFields, { type LegalConfirmations } from '../../components/legal/LegalDeclarationFields'
import Button from '../../components/ui/Button'
import { legalPublications } from '../../data/legalDocuments'
import { usePageMeta } from '../../hooks/usePageMeta'
import { describeAuthError, isAbortError, useAuth } from '../../lib/auth'
import { NEXT_PARAMETER, safeRedirectPath } from '../../lib/auth/redirect.ts'
import {
  LEGAL_DOCUMENT_LABELS,
  LEGAL_REQUIREMENTS_UNAVAILABLE_MESSAGE,
  acceptanceAvailable,
  allConfirmed,
  buildDeclarations,
  describeLegalError,
  isLegalVersionMismatch,
  outstandingDocuments,
  useLegalRequirements,
  type LegalDocumentKey,
} from '../../lib/legal'

const linkClass =
  'rounded-sm font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

/**
 * Mandatory re-acceptance for a signed-in member whose explicit acceptance
 * of the current legal documents is missing or outdated. The legal guard
 * sends people here with a safe return path; the backend answers 403 on
 * every member route until the acceptance is recorded, so this page is the
 * only way on, and signing out is the only other way out. The versions
 * come from the backend when the page opens; a 409 means they changed
 * meanwhile, so they are loaded again and confirmed again.
 */
function LegalAcceptPage() {
  const { status, account, legal, acceptLegal, logout } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const requirements = useLegalRequirements()

  const [confirmed, setConfirmed] = useState<LegalConfirmations>({})
  const [errors, setErrors] = useState<Partial<Record<LegalDocumentKey, string>>>({})
  const [formError, setFormError] = useState<string>()
  const [versionsChanged, setVersionsChanged] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  usePageMeta('Accept the legal documents', 'Confirm the current Upliftra Network legal documents to continue.')

  const next = safeRedirectPath(searchParams.get(NEXT_PARAMETER))

  // Already compliant (accepted in another tab, or sent here by a stale
  // link): nothing to confirm, carry on to where the person was going.
  useEffect(() => {
    if (status === 'authenticated' && legal !== null && legal.compliant && !submitting) navigate(next, { replace: true })
  }, [status, legal, submitting, navigate, next])

  function setConfirmation(document: LegalDocumentKey, value: boolean) {
    setConfirmed((current) => ({ ...current, [document]: value }))
    setErrors((current) => ({ ...current, [document]: undefined }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting || requirements.status !== 'ready' || !acceptanceAvailable(requirements.requirements, legalPublications)) return
    const missing: Partial<Record<LegalDocumentKey, string>> = {}
    for (const document of ['terms', 'privacy', 'adult_eligibility'] as const) {
      if (confirmed[document] !== true) missing[document] = `Please confirm the ${LEGAL_DOCUMENT_LABELS[document].toLowerCase()} to continue.`
    }
    setErrors(missing)
    setFormError(undefined)
    if (!allConfirmed(confirmed)) return

    setSubmitting(true)
    try {
      await acceptLegal(buildDeclarations(requirements.requirements))
      if (!mounted.current) return
      navigate(next, { replace: true })
    } catch (error) {
      if (isAbortError(error) || !mounted.current) return
      if (isLegalVersionMismatch(error)) {
        // The documents changed under the form: show the current versions
        // again and ask for every confirmation anew.
        setConfirmed({})
        setVersionsChanged(true)
        requirements.reload()
      }
      setFormError(describeLegalError(error))
    } finally {
      if (mounted.current) setSubmitting(false)
    }
  }

  async function handleSignOut() {
    if (signingOut) return
    setSigningOut(true)
    try {
      await logout()
      navigate('/login', { replace: true, state: { notice: 'signed-out' } })
    } catch (error) {
      if (!mounted.current) return
      setFormError(describeAuthError(error))
      setSigningOut(false)
    }
  }

  const outstanding = legal === null ? null : outstandingDocuments(legal)
  const outdated = outstanding !== null && outstanding.length > 0 && outstanding.length < 3

  return (
    <div className="w-full">
      <div className="mb-8 text-center lg:hidden">
        <img src={logo} alt="Upliftra Network" width={263} height={144} className="mx-auto h-12 w-auto object-contain" />
      </div>

      <div className="mb-7">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-600">
          <ScrollText className="h-5 w-5" aria-hidden="true" />
        </div>
        <p className="mt-5 text-eyebrow text-brand-600">Before you continue</p>
        <h1 className="mt-3 text-title text-navy-900">{outdated ? 'The legal documents have been updated' : 'Please confirm the legal documents'}</h1>
        <p className="mt-3 text-body text-muted">
          {account ? (
            <>
              Signed in as <span className="font-semibold text-ink">{account.email}</span>.{' '}
            </>
          ) : null}
          Upliftra Network records an explicit acceptance of the current version of each legal document for every member.
          {outdated
            ? ' A newer version applies since you last confirmed, so your confirmation is needed again before you continue.'
            : ' Your account does not yet hold one, so your confirmation is needed before you continue.'}
        </p>
      </div>

      {versionsChanged && (
        <Alert variant="warning" className="mb-6">
          The documents were updated while this page was open. The current versions are shown below; please confirm each
          of them again.
        </Alert>
      )}

      {requirements.status === 'loading' && <RouteLoading compact />}

      {requirements.status === 'failed' && (
        <div className="space-y-4">
          <Alert variant="danger">{LEGAL_REQUIREMENTS_UNAVAILABLE_MESSAGE}</Alert>
          <Button type="button" variant="outline" onClick={() => requirements.reload()}>
            Try again
          </Button>
        </div>
      )}

      {requirements.status === 'ready' && !acceptanceAvailable(requirements.requirements, legalPublications) && (
        <Alert variant="warning">
          The current legal documents cannot be confirmed right now: the versions on record for members are not the
          versions published on this site. Please try again later, or sign out.
        </Alert>
      )}

      {requirements.status === 'ready' && acceptanceAvailable(requirements.requirements, legalPublications) && (
        <form className="space-y-6" onSubmit={handleSubmit} noValidate>
          <LegalDeclarationFields
            requirements={requirements.requirements}
            confirmed={confirmed}
            onChange={setConfirmation}
            errors={errors}
            disabled={submitting}
          />

          {formError && <Alert variant="danger">{formError}</Alert>}

          <Button type="submit" size="lg" className="w-full" loading={submitting} disabled={!allConfirmed(confirmed) || submitting}>
            {submitting ? 'Recording your confirmation…' : 'Confirm and continue'}
          </Button>
        </form>
      )}

      <div className="mt-8 flex flex-col items-center gap-3 text-center text-supporting text-muted">
        <p>
          Read the{' '}
          <Link to="/terms" target="_blank" rel="noopener" className={linkClass}>
            Terms of Service
          </Link>{' '}
          and the{' '}
          <Link to="/privacy" target="_blank" rel="noopener" className={linkClass}>
            Privacy Policy
          </Link>{' '}
          in full before confirming.
        </p>
        <p>
          Do not want to continue?{' '}
          <button type="button" onClick={() => void handleSignOut()} disabled={signingOut} className={`${linkClass} disabled:opacity-60`}>
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </p>
      </div>
    </div>
  )
}

export default LegalAcceptPage
