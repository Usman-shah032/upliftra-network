/**
 * Cookie Policy, version 1.0 (replacement draft of 18 December 2026).
 *
 * GENERATED from .tooling/beta-launch/legal-texts/cookies.md by the review
 * script; edit the markdown and regenerate rather than editing this file.
 * Whether this text is in effect is decided by `data/legalDocuments.ts`
 * (publication status, version and effective date), never by the text.
 */

import type { LegalSection } from '../types/content'

export const cookiesSections: LegalSection[] = [
  {
    id: 'what-this-policy-covers',
    title: 'What this policy covers',
    paragraphs: [
      'This policy explains the cookies and similar technologies that the Upliftra Network website at upliftranetwork.com uses, why, and how you can control them. It is maintained by Anus Khalil, independent founder and individual operator of Upliftra Network, Pakistan, and should be read with the Privacy Policy. Questions: upliftranetwork@gmail.com.',
    ],
  },
  {
    id: 'the-one-cookie-we-set',
    title: 'The one cookie we set',
    paragraphs: [
      'Upliftra Network sets exactly one cookie, and only when you sign in. It is strictly necessary to provide the member service you asked for by signing in. It is not used for analytics, advertising or tracking, and it is not set for visitors who do not sign in.',
    ],
    items: [
      'Name: upliftra_session.',
      'Purpose: keeps you signed in by identifying your session to our server. It contains a random session token and nothing else; it does not contain your e-mail address, name or any profile information, and it cannot be read by scripts on the page.',
      'Lifetime: if you do not tick \'remember me\', the cookie lasts for the browser session and the server-side session ends after two hours without activity or 24 hours in all. If you tick \'remember me\', the cookie and the session last up to 30 days, ending earlier after seven days without activity. Signing out removes the cookie and ends the session; \'sign out everywhere\' ends every session of your account.',
      'Properties: HttpOnly (not readable by page scripts); SameSite=Lax (sent when you arrive at our site by following a link, but not with requests that other websites\' pages send to our server in the background, such as form submissions or scripts, which protects you against cross-site request forgery); and Secure (sent only over HTTPS) on the production site.',
    ],
  },
  {
    id: 'what-we-do-not-use',
    title: 'What we do not use',
    paragraphs: [
      'The website does not use analytics cookies, advertising or tracking cookies, third-party cookies, pixels, fingerprinting or similar technologies. Fonts and scripts are served from our own site, not from third-party content networks. The website does not store anything in your browser\'s local storage or session storage; the one exception is a short-lived note of the role you chose on the registration page, kept only until registration is completed, which contains no personal information.',
      'The providers that host the website and the API server (Vercel and Render) do not set cookies on our pages; their infrastructure logs are described in the Privacy Policy. Links to other services, including the Upliftra WhatsApp community and organisers\' registration forms, take you to websites that set their own cookies under their own policies.',
    ],
  },
  {
    id: 'your-choices',
    title: 'Your choices',
    paragraphs: [
      'Because the only cookie is strictly necessary and set only when you sign in, no cookie consent banner is shown. You can see and delete the cookie in your browser\'s settings at any time; deleting it signs you out. If you block cookies for upliftranetwork.com you can still browse the public website but you will not be able to sign in.',
    ],
  },
  {
    id: 'changes',
    title: 'Changes',
    paragraphs: [
      'If cookies, analytics or similar technologies are ever added, this policy will be updated before they are enabled, the new version will carry a new version identifier and effective date, and any non-essential technology will be switched on only with your separate, explicit consent.',
    ],
  },
  {
    id: 'contact',
    title: 'Contact',
    paragraphs: [
      'upliftranetwork@gmail.com. Operator: Anus Khalil, independent founder and individual operator, Pakistan.',
    ],
  },
]
