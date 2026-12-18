import LegalDocumentPage from '../../components/legal/LegalDocumentPage'
import { cookiesSections } from '../../data/cookies'

/** The cookies document; its publication state comes from the registry, its text from the generated data file. */
function CookiesPage() {
  return <LegalDocumentPage id="cookies" sections={cookiesSections} />
}

export default CookiesPage
