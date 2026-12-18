import LegalDocumentPage from '../../components/legal/LegalDocumentPage'
import { privacySections } from '../../data/privacy'

/** The privacy document; its publication state comes from the registry, its text from the generated data file. */
function PrivacyPage() {
  return <LegalDocumentPage id="privacy" sections={privacySections} />
}

export default PrivacyPage
