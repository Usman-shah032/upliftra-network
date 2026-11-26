import { usePageMeta } from '../../hooks/usePageMeta'
import { site } from '../../config/site'

import HeroSection from '../../components/landing/HeroSection'
import IntroSection from '../../components/landing/IntroSection'
import ModulesSection from '../../components/landing/ModulesSection'
import HowItWorksSection from '../../components/landing/HowItWorksSection'
import AudienceSection from '../../components/landing/AudienceSection'
import SessionsSection from '../../components/landing/SessionsSection'
import PartnersSection from '../../components/landing/PartnersSection'
import CommunitySection from '../../components/landing/CommunitySection'
import FaqSection from '../../components/landing/FaqSection'
import FinalCtaSection from '../../components/landing/FinalCtaSection'

/**
 * Landing page. Section order follows the visitor's questions:
 * what is this → what can I do here → how does it work → is it for me →
 * what is happening now → how do organizations join → community → FAQs → CTA.
 */
function HomePage() {
  usePageMeta(undefined, site.description)

  return (
    <>
      <HeroSection />
      <IntroSection />
      <ModulesSection />
      <HowItWorksSection />
      <AudienceSection />
      <SessionsSection />
      <PartnersSection />
      <CommunitySection />
      <FaqSection />
      <FinalCtaSection />
    </>
  )
}

export default HomePage
