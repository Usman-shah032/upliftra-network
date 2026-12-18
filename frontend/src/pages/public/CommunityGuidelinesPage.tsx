import LegalDocumentPage from '../../components/legal/LegalDocumentPage'
import { communityGuidelinesSections } from '../../data/communityGuidelines'

/** The community guidelines document; its publication state comes from the registry, its text from the generated data file. */
function CommunityGuidelinesPage() {
  return <LegalDocumentPage id="community-guidelines" sections={communityGuidelinesSections} />
}

export default CommunityGuidelinesPage
