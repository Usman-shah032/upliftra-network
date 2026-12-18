/**
 * Site-wide configuration: brand copy, navigation and external links.
 * Keep public URLs here so pages never hard-code them.
 */

import { legalDocumentList } from '../data/legalDocuments'

export const site = {
  name: 'Upliftra Network',
  tagline: 'Connecting talent, knowledge and opportunities.',
  description:
    'Upliftra Network is a career development platform for students, graduates, professionals, mentors, companies and universities in Pakistan: career pathways, course outlines, sessions and member profiles today, with mentorship and more planned.',
  region: 'Pakistan',
  links: {
    whatsappCommunity: 'https://chat.whatsapp.com/K69DQi8cnpb1XZIGyAyNHT',
  },
} as const

export type NavItem = {
  label: string
  path: string
}

export const primaryNav: NavItem[] = [
  { label: 'Home', path: '/' },
  { label: 'Opportunities', path: '/opportunities' },
  { label: 'Mentors', path: '/mentors' },
  { label: 'Learning', path: '/learning' },
  { label: 'Events', path: '/events' },
  { label: 'About', path: '/about' },
]

export const footerNav = {
  platform: [
    { label: 'Opportunities', path: '/opportunities' },
    { label: 'Mentors', path: '/mentors' },
    { label: 'Learning Hub', path: '/learning' },
    { label: 'Events & Workshops', path: '/events' },
  ],
  company: [
    { label: 'About Upliftra', path: '/about' },
    { label: 'FAQs', path: '/faq' },
    { label: 'Contact', path: '/contact' },
  ],
  account: [
    { label: 'Join Upliftra', path: '/register' },
    { label: 'Sign in', path: '/login' },
  ],
  /** The five legal documents, from the registry, so the footer never names one that has no page. */
  legal: legalDocumentList.map((document) => ({ label: document.shortTitle, path: document.path })),
} satisfies Record<string, NavItem[]>
