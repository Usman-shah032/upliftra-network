/**
 * Privacy Policy, version 1.0 (final text of 28 December 2026).
 *
 * GENERATED from .tooling/beta-launch/legal-texts/privacy.md by the review
 * script; edit the markdown and regenerate rather than editing this file.
 * Whether this text is in effect is decided by `data/legalDocuments.ts`
 * (publication status, version and effective date), never by the text.
 */

import type { LegalSection } from '../types/content'

export const privacySections: LegalSection[] = [
  {
    id: 'who-is-responsible-and-how-to-reach-us',
    title: 'Who is responsible and how to reach us',
    paragraphs: [
      'This Privacy Policy explains what personal information Upliftra Network collects, why, how it is kept and what you can do about it. The person responsible for your personal information (the \'controller\', where that term applies) is Anus Khalil, independent founder and individual operator of Upliftra Network, based in Pakistan. Privacy questions and requests go to upliftranetwork@gmail.com.',
      'The policy covers the website at upliftranetwork.com and the member account service. It is written for a global audience in plain English. Where the law of your country gives you additional rights, those rights apply as described in \'Your rights\'.',
    ],
  },
  {
    id: 'acknowledgment-is-not-consent',
    title: 'Acknowledgment is not consent',
    paragraphs: [
      'When you register you are asked to acknowledge that you have read this Privacy Policy. That acknowledgment is a confirmation, not consent. We do not rely on consent for the processing described below except where this policy says so expressly, and we do not currently ask for any such consent. Each kind of processing rests on the legal basis stated with it. Where a separate consent is introduced in future (for example for optional analytics), it will be asked for separately, will not be pre-ticked, and can be withdrawn at any time.',
    ],
  },
  {
    id: 'information-we-collect-and-why',
    title: 'Information we collect and why',
    paragraphs: [
      'Visiting the public website. The website serves static pages and does not create a profile of visitors. Two kinds of logs exist. Our own application writes one log line per request to the API with the request\'s method, the matched route template, the status code, the response time and a random request identifier; it does not log page addresses, query strings, headers, bodies or your IP address. Separately, the providers that host the website and the API server keep their own infrastructure logs of connections to their servers, which can include your IP address, the address requested and the time, under those providers\' own terms and retention; we do not add to those logs and we use them only to investigate abuse or faults. Requests from your browser to our API travel through the website host\'s network to the API server. Requests to the API are rate-limited for up to fifteen minutes, in the server\'s memory, by the visitor address the server sees for the request; the addresses are not written to the database or to our logs for this purpose. Legal basis: our legitimate interest in running and protecting the service.',
      'Creating an account. Registration asks for your e-mail address, your display name, a password, the role you are joining as, from the roles open to registration at the time (at launch, student; professional, mentor and recruiter / company follow in later phases), your acceptance of the Terms of Service, your acknowledgment of this policy and your declaration that you are at least 18. We record the version of each document you accepted and when. Your password is stored only as a salted scrypt hash; we cannot read it. During registration your e-mail address and a hashed one-time token are held in a registration record that the platform deletes when registration completes, and that becomes eligible for removal 24 hours after it expires if you do not complete it, and is removed in the next daily maintenance run (see \'How long we keep information\'). Legal basis: performing the agreement with you (providing the account); the adult declaration records that you meet the eligibility condition of the Terms of Service, which rests on our legitimate interest in offering the service to adults only.',
      'Your profile. You may add a headline, an \'about\' text, a location, a visibility preference, education, experience, skills, achievements and a profile picture. Pictures are converted to a 256 by 256 pixel JPEG and stored in a private storage bucket; the original upload is discarded. Profiles are private by default: only you can see yours. If you set the visibility preference to \'Members\', signed-in members of Upliftra Network can open your profile and see your display name, picture, headline, \'about\' text, location, education, experience, skills, achievements and any member role we have approved for you (mentor or recruiter / company). If your mentor access has been approved, you are then also listed in the mentor directory, which shows your display name, picture, headline, location and your first skills. Your e-mail address, the role you registered with, pending role requests and your account status are never shown to other members. Visitors who are not signed in and search engines cannot see any profile. You can switch back to \'Private\' at any time in the profile editor; the change applies immediately. Legal basis: performing the agreement with you; showing your profile to other members happens only on your choice, and the content is yours to add or remove.',
      'Signing in and sessions. When you sign in we set one session cookie (see the Cookie Policy) and store a session record with the time it was created, last used and expires, whether you chose \'remember me\', and the browser identification string (\'user agent\') your browser sent, trimmed to 200 characters, so that you can recognise sessions when \'sign out everywhere\' is used. Legal basis: performing the agreement with you and protecting your account.',
      'Security events. We keep a record of security-relevant events on your account: registration, sign-in failures, sign-outs, password reset requests and completions, role requests and decisions, and account status changes. For failed sign-in attempts and password reset requests the record includes the IP address the request came from. IP addresses become eligible for clearing 90 days after the event and are cleared in the next monthly maintenance run; the records themselves become eligible for deletion 12 months after the event and are deleted in the next monthly run (see \'How long we keep information\'). Legal basis: our legitimate interest in detecting and preventing abuse and in keeping your account secure.',
      'Role requests. If you register as a mentor or recruiter / company we store that request and, once a decision is made, its status and date. Legal basis: performing the agreement with you.',
      'Correspondence. If you write to upliftranetwork@gmail.com we keep the correspondence for as long as it is needed to deal with your request and to keep a record of it. The mailbox is a consumer Gmail account: Google is not a processor contracted by us, and the messages are stored and transmitted by Google under Google\'s own terms and privacy policy. Legal basis: our legitimate interest in handling requests and, for data-rights requests, complying with the law.',
      'We do not ask for payment details (there are no paid services), precise location, contacts, government identifiers, or information about your health, religion, politics, ethnicity, sexuality or similar sensitive matters, and we do not use analytics, advertising or tracking technologies. Your profile\'s free-text fields are yours to write; if you choose to include sensitive information about yourself there, we hold it as part of your profile under the same rules, and you can edit or remove it at any time. Please do not include sensitive information about other people.',
    ],
  },
  {
    id: 'who-processes-your-information-for-us',
    title: 'Who processes your information for us',
    paragraphs: [
      'We do not sell personal information and we do not share it with advertisers. Other members see your profile only if you set its visibility to \'Members\', as described above, and never your e-mail address. We disclose information only to the providers listed below as needed to operate the service, where the law requires it, or to protect the rights, safety or property of members, the operator or the public.',
      'We use a small number of service providers that process information on our behalf, under their own standard terms and data processing terms. The service runs on the providers below. Our contact mailbox, upliftranetwork@gmail.com, is not among them: it is a consumer Gmail account, Google does not process information on our behalf under a contract with us, and correspondence sent to that address is handled by Google under Google\'s own terms and privacy policy (see \'Correspondence\' above and \'Where information is stored and international transfers\').',
    ],
    items: [
      'Vercel hosts the website (the pages and scripts your browser loads) and relays your browser\'s requests to our API server. It keeps infrastructure logs of requests to the website, including relayed API requests, under its own terms.',
      'Render hosts the API server (our application) in its Singapore region. It keeps infrastructure logs of connections to the server under its own terms; our application\'s own logs, described above, are written there too.',
      'Supabase hosts our PostgreSQL database (all account, profile, session, security-event and legal-acceptance records) and the private object storage that holds profile pictures, in the region selected for our project (see \'Where information is stored and international transfers\'). Our application reaches the database with a least-privilege role and the storage bucket with a server-side key; pictures are never served from a public storage address.',
      'Resend sends our transactional e-mail: registration links and password reset links. To deliver a message Resend receives your e-mail address and the message content, and it keeps its delivery records, including the message content, for 30 days under its own terms.',
    ],
  },
  {
    id: 'where-information-is-stored-and-international-transfers',
    title: 'Where information is stored and international transfers',
    paragraphs: [
      'Upliftra Network is operated from Pakistan and serves a global audience, so information is accessed from Pakistan wherever you are. The API server runs in Render\'s Singapore region. The database and the picture storage are hosted by Supabase in Supabase\'s Tokyo, Japan region (ap-northeast-1). The website is delivered through Vercel\'s global network, whose primary processing facilities are in the United States; e-mail is sent through Resend, which states that it stores its data in the United States; and correspondence is held in a Google mailbox, which Google may process on servers anywhere in the world. If you live in a country whose law restricts international transfers of personal information, your information is transferred outside that country when you use the service.',
      'Where that law requires a specific safeguard for such transfers, the position for each provider, taken from the provider\'s own published terms as read by the operator on 19 December 2026, is as follows. Render, Supabase and Resend each make a data processing addendum part of the terms under which we use them; each addendum incorporates the European Commission\'s standard contractual clauses together with the United Kingdom addendum. Render and Resend also state that they are certified under the EU-U.S. Data Privacy Framework; we have not independently verified those certifications and do not treat a certification by itself as making a transfer lawful. The website is served under Vercel\'s Hobby plan, which Vercel\'s terms limit to personal or non-commercial use; Upliftra Network is a free, non-commercial beta operated by an individual, and we keep its use of the plan under review against those terms. We do not rely on Vercel\'s data processing addendum, which Vercel states applies to its Pro and Enterprise plans, and we have not confirmed any contractual transfer safeguard with Vercel. For correspondence through the Gmail mailbox we have no data processing agreement with Google and we claim no transfer safeguard; Google\'s own privacy policy describes how Google transfers information, and your decision to write to us is not treated as making that transfer lawful. We do not claim a safeguard that has not been confirmed, and we do not claim that the service is certified under, or compliant with, any particular data protection regime; where the law that applies to you gives you rights, we honour them as described in \'Your rights\'.',
    ],
  },
  {
    id: 'how-long-we-keep-information',
    title: 'How long we keep information',
    paragraphs: [
      'Data is removed in maintenance runs carried out by the operator by hand, not automatically. Each kind of record becomes eligible for removal after the period below and is removed in the next run: abandoned registration records are reviewed daily, everything else monthly. A record can therefore remain for the period stated plus the time until the next run.',
    ],
    items: [
      'Account, profile and legal-acceptance records: for as long as your account exists. They are deleted when your account is deleted (see the Data Rights and Account Deletion Policy).',
      'Registration records for registrations that were never completed: eligible for removal 24 hours after they expire (they expire about one hour after the link is sent); reviewed daily.',
      'Sessions and password reset tokens: eligible for removal 30 days after they expire, are revoked or are used; monthly run.',
      'IP addresses in security-event records: eligible to be cleared 90 days after the event; monthly run.',
      'Security-event records: eligible for removal 12 months after the event; monthly run.',
      'Infrastructure logs kept by our hosting providers, and delivery records kept by our e-mail provider: under those providers\' own retention schedules.',
      'Backups of the database taken by the operator: kept under the operator\'s backup policy, which provides for the last four weekly backups and, for ninety days, a backup taken before each database change, stored encrypted, and then deleted. Deleted accounts are not restored from backups: if a backup is ever restored, every deletion completed after it was taken is applied again before the service resumes.',
      'Correspondence with you: kept as long as needed for the request and a record of it.',
    ],
  },
  {
    id: 'security',
    title: 'Security',
    paragraphs: [
      'We protect information with: encrypted connections (HTTPS) to the website and the API; passwords stored only as salted scrypt hashes; session cookies that are HttpOnly, SameSite and, in production, Secure; sessions that expire after a bounded time and can be ended from the portal; rate limits on sign-in, registration, password reset and other requests; a database role for the application that can only perform the operations it needs; a private, server-only storage bucket for pictures; and response headers that stop browsers from running or embedding the API\'s answers as content. In addition, the API\'s application routes accept requests only when they arrive through the website\'s hosting network (the server\'s public health and readiness checks remain reachable directly and answer no personal information), the website sends a Content Security Policy that allows scripts and styles from our own site only, and the number of e-mails the service can send per hour and per day is capped to limit abuse. No method of storage or transmission is completely secure, and we cannot guarantee absolute security. If we become aware of a breach affecting your information we will tell you without undue delay by e-mail to your registered address and, where the law requires it, notify the relevant authority.',
    ],
  },
  {
    id: 'your-rights',
    title: 'Your rights',
    paragraphs: [
      'Wherever you live, you can ask us to tell you what information we hold about you, to correct it, to give you a copy of it, and to delete your account and the information connected with it. Depending on your country\'s law you may also have the right to object to or restrict certain processing, to data portability, and to complain to a supervisory authority; where a right exists under the law that applies to you, we will honour it.',
      'You can correct your display name and everything on your profile yourself in the portal, and remove your profile picture there. Your e-mail address cannot be changed; if you need a different address, ask us to delete the account and register again. For every other request, and for deletion, write to upliftranetwork@gmail.com from the e-mail address registered on your account. We verify every request with that address before acting and we never send personal information to any other address. We answer within 30 days of receiving your request, or within any shorter period the law that applies to you sets. The Data Rights and Account Deletion Policy describes the process and what deletion covers.',
    ],
  },
  {
    id: 'children',
    title: 'Children',
    paragraphs: [
      'Upliftra Network is for adults. We do not knowingly collect information from anyone under 18. If you believe a member is under 18, tell us at upliftranetwork@gmail.com and we will investigate and delete the account where appropriate.',
    ],
  },
  {
    id: 'changes-to-this-policy',
    title: 'Changes to this policy',
    paragraphs: [
      'Each version of this policy carries a version identifier and an effective date, shown on this page. When a new version is published, every member is asked to read and acknowledge it before continuing to use the member functionality, and the platform records which version you acknowledged and when. Material changes will also be announced on the website.',
    ],
  },
  {
    id: 'contact',
    title: 'Contact',
    paragraphs: [
      'Privacy questions, requests and complaints: upliftranetwork@gmail.com. Operator: Anus Khalil, independent founder and individual operator, Pakistan.',
    ],
  },
]
