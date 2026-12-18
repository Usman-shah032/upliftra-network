import LegalDocumentPage from '../../components/legal/LegalDocumentPage'
import { dataRightsSections } from '../../data/dataRights'

/** The data rights document; its publication state comes from the registry, its text from the generated data file. */
function DataRightsPage() {
  return <LegalDocumentPage id="data-rights" sections={dataRightsSections} />
}

export default DataRightsPage
