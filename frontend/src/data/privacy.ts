/**
 * DRAFT privacy information shown on /privacy.
 *
 * This text has NOT been approved and is not an operative policy. It
 * describes how the website works today and how Upliftra Network intends
 * to handle information once accounts exist. Before publication the
 * following must be confirmed by the team: the legal entity responsible
 * for the data, the official contact channel for privacy requests, the
 * hosting provider's logging, any analytics or cookies that get added,
 * data retention periods, an effective date and the applicable law.
 */

import type { LegalSection } from '../types/content'

export const privacySections: LegalSection[] = [
  {
    id: 'introduction',
    title: 'Introduction',
    paragraphs: [
      'Upliftra Network is a career development and professional networking platform for students, graduates, professionals, mentors, companies, universities and organizations. This page explains how the website handles information today and how we intend to handle it as the platform grows.',
      'This is a draft. It has not been approved and is not yet in effect. It will be reviewed and finalized before accounts, mentorship requests or any other feature that stores personal information is launched.',
    ],
  },
  {
    id: 'information-we-collect',
    title: 'Information we collect',
    paragraphs: [
      'At the moment the public website does not create accounts and does not store anything you type. The sign-in, registration and password pages are previews: their forms are not connected to a server and do not save your details.',
      'When accounts launch, registration is expected to ask for your name, email address, a password and the role you are joining as (for example student, professional, mentor or recruiter). Profiles, mentorship requests and event registrations may ask for further details relevant to those features. The exact fields will be listed here before those features go live.',
    ],
  },
  {
    id: 'how-information-is-used',
    title: 'How information is used',
    paragraphs: [
      'Information collected through the platform is intended to be used only to run the services you ask for: creating and showing your profile, matching you with opportunities, mentors and events, sending service messages, and keeping the platform safe.',
      'We do not sell personal information. Any use for communication beyond service messages, such as newsletters or opportunity alerts, is intended to be optional and based on your choice.',
    ],
  },
  {
    id: 'storage-and-security',
    title: 'Data storage and security',
    paragraphs: [
      'No user data is stored by the platform today because accounts do not exist yet. Where the platform will store data, which provider will host it and how long it will be kept have not been finalized and will be stated here before launch.',
      'Reasonable technical and organizational measures, such as encrypted connections and restricted access, are planned for the services that handle personal information. No system can be guaranteed to be completely secure, and this page will not claim otherwise.',
    ],
  },
  {
    id: 'cookies-and-third-parties',
    title: 'Cookies and third-party services',
    paragraphs: [
      'The website currently sets no cookies of its own and does not use analytics or advertising trackers. Fonts are served from our own site rather than from a third-party service.',
      'Some links take you to third-party services, including the Upliftra Network WhatsApp community and the application pages of organizations that list opportunities or events. Those services have their own privacy practices, which we do not control.',
      'If cookies, analytics or sign-in through a third-party provider are added in future, this section will be updated to describe them before they are enabled.',
    ],
  },
  {
    id: 'your-rights',
    title: 'Your privacy choices',
    paragraphs: [
      'Once accounts exist, we intend to let you view and update the information on your profile, ask for a copy of your data, and ask for your account and its data to be deleted. The process for making those requests, and the applicable legal rights, will be described here when the policy is finalized.',
    ],
  },
  {
    id: 'contact',
    title: 'Contact',
    paragraphs: [
      'Questions about this draft can be raised through the channels listed on the Contact page. A dedicated contact for privacy requests will be published when the policy is approved.',
    ],
  },
  {
    id: 'updates',
    title: 'Updates to this page',
    paragraphs: [
      'This draft will change as the platform develops. The approved version will carry an effective date, and material changes after that will be announced on the website.',
    ],
  },
]
