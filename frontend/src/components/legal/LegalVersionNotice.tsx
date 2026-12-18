import Alert from '../feedback/Alert'
import { useLegalRequirements, type LegalDocumentKey, type LegalPublication } from '../../lib/legal'

type LegalVersionNoticeProps = {
  document: Extract<LegalDocumentKey, 'terms' | 'privacy'>
  /** The publication state of the text on this page, from the registry. */
  publication: LegalPublication
}

/**
 * Consistency between the text on this page and what the backend records:
 * the version identifier members accept is read from
 * `GET /api/v1/legal/requirements`, never stated by the page itself. When
 * it is the version published here, the page says so; when it differs, or
 * the page still shows a draft, the page says that registration and
 * re-acceptance are unavailable until they match. Nothing is shown while
 * the answer is pending or when it failed: a version is a fact, not a guess.
 */
function LegalVersionNotice({ document, publication }: LegalVersionNoticeProps) {
  const requirements = useLegalRequirements()
  if (requirements.status !== 'ready') return null
  const recorded = requirements.requirements.documents[document].version
  const action = document === 'terms' ? 'accept' : 'acknowledge'
  if (publication.status === 'published' && publication.version === recorded) {
    return (
      <p className="mb-6 text-supporting text-muted">
        Version <span className="font-semibold text-ink">{recorded}</span> is the version members {action} when they
        register and whenever a new version is published.
      </p>
    )
  }
  return (
    <Alert variant="warning" className="mb-6">
      Members are asked to {action} version <span className="font-semibold">{recorded}</span> of this document, which is
      not yet published on this page{publication.version !== recorded ? ` (the text here is version ${publication.version})` : ''}.
      Registration and re-acceptance stay unavailable until the published version and the recorded version are the same.
    </Alert>
  )
}

export default LegalVersionNotice
