import { Link } from 'react-router-dom'

import Checkbox from '../ui/Checkbox'
import { LEGAL_DOCUMENT_KEYS, LEGAL_DOCUMENT_LABELS, LEGAL_DOCUMENT_PATHS, type LegalDocumentKey, type LegalRequirements } from '../../lib/legal'

const linkClass =
  'rounded-sm font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

export type LegalConfirmations = Readonly<Partial<Record<LegalDocumentKey, boolean>>>

type LegalDeclarationFieldsProps = {
  /** The versions the controls declare; shown beside each document so the person sees exactly what they accept. */
  requirements: LegalRequirements
  confirmed: LegalConfirmations
  onChange: (document: LegalDocumentKey, confirmed: boolean) => void
  /** Messages keyed by document, from the form's own check or the backend's field rules. */
  errors?: Readonly<Partial<Record<LegalDocumentKey, string>>>
  disabled?: boolean
  /** Field-name prefix for the controls' ids and names (`legal` on the registration form). */
  idPrefix?: string
}

/**
 * The three separate, unchecked-by-default confirmations the backend
 * requires: terms, privacy policy and the adult eligibility declaration.
 * Each names the version it declares; the links open the documents in a
 * new tab so the form keeps its state. Nothing is pre-ticked and no single
 * control covers more than one document.
 */
function LegalDeclarationFields({ requirements, confirmed, onChange, errors = {}, disabled = false, idPrefix = 'legal' }: LegalDeclarationFieldsProps) {
  const minimumAge = requirements.minimumAge

  function labelFor(document: LegalDocumentKey) {
    const version = requirements.documents[document].version
    const path = LEGAL_DOCUMENT_PATHS[document]
    const title = LEGAL_DOCUMENT_LABELS[document]
    if (document === 'adult_eligibility') {
      return (
        <>
          I declare that I am at least {minimumAge} years old.{' '}
          <span className="font-normal text-muted">(Declaration version {version})</span>
        </>
      )
    }
    return (
      <>
        I have read and {document === 'privacy' ? 'acknowledge' : 'accept'} the{' '}
        {path ? (
          <Link to={path} target="_blank" rel="noopener" className={linkClass}>
            {title}
          </Link>
        ) : (
          title
        )}
        . <span className="font-normal text-muted">(Version {version})</span>
      </>
    )
  }

  return (
    <fieldset className="space-y-4" disabled={disabled}>
      <legend className="text-label text-ink">Legal confirmations</legend>
      <p className="text-supporting text-muted">
        Each confirmation is required and recorded separately with the version shown. Nothing is ticked for you.
      </p>
      {LEGAL_DOCUMENT_KEYS.map((document) => (
        <Checkbox
          key={document}
          id={`${idPrefix}-${document}`}
          name={`${idPrefix}.${document}`}
          checked={confirmed[document] === true}
          onChange={(event) => onChange(document, event.target.checked)}
          error={errors[document]}
          disabled={disabled}
          label={labelFor(document)}
        />
      ))}
    </fieldset>
  )
}

export default LegalDeclarationFields
