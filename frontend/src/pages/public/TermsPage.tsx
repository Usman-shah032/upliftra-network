import LegalDocumentPage from '../../components/legal/LegalDocumentPage'
import { termsSections } from '../../data/terms'

/** The terms document; its publication state comes from the registry, its text from the generated data file. */
function TermsPage() {
  return <LegalDocumentPage id="terms" sections={termsSections} />
}

export default TermsPage
