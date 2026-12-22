/**
 * Data Rights and Account Deletion Policy, version 1.0 (revised draft of 22 December 2026).
 *
 * GENERATED from .tooling/beta-launch/legal-texts/data-rights.md by the review
 * script; edit the markdown and regenerate rather than editing this file.
 * Whether this text is in effect is decided by `data/legalDocuments.ts`
 * (publication status, version and effective date), never by the text.
 */

import type { LegalSection } from '../types/content'

export const dataRightsSections: LegalSection[] = [
  {
    id: 'purpose',
    title: 'Purpose',
    paragraphs: [
      'This policy explains how you can exercise your rights over the personal information Upliftra Network holds about you, and exactly what happens when your account is deleted. It applies alongside the Privacy Policy. Requests are handled personally by the operator, Anus Khalil, independent founder and individual operator of Upliftra Network, Pakistan, at upliftranetwork@gmail.com.',
    ],
  },
  {
    id: 'what-you-can-do-yourself',
    title: 'What you can do yourself',
    paragraphs: [
      'Signed in to your portal you can, at any time: change your display name; add, edit and remove your headline, about text, location, education, experience, skills and achievements; set your profile visibility preference; upload, replace and remove your profile picture; and sign out of the current session or of every session of your account (\'sign out everywhere\'). Changes take effect immediately and are saved only when the server confirms them.',
      'There is no self-service account deletion, data export or e-mail change today. Those are handled by request, as described below, and we say so rather than describing a button that does not exist.',
    ],
  },
  {
    id: 'your-rights',
    title: 'Your rights',
    paragraphs: [
      'You can ask us to do any of the following. Where the law of your country gives you further rights, including the right to complain to a supervisory authority, those rights are unaffected.',
    ],
    items: [
      'tell you whether we hold information about you and what it is (access);',
      'correct information that is inaccurate or incomplete (correction);',
      'give you a copy of the information connected with your account in a commonly used, machine-readable form (export or portability);',
      'delete your account and the information connected with it (deletion);',
      'stop or limit a particular use of your information, where the law that applies to you gives you that right (objection or restriction).',
    ],
  },
  {
    id: 'how-to-make-a-request',
    title: 'How to make a request',
    paragraphs: [
      'Write to upliftranetwork@gmail.com from the e-mail address registered on your account and say which right you are exercising. If you must write from another address, say so; we will then send a one-time confirmation to your registered address and act only once it is confirmed from there.',
      'We acknowledge requests promptly and complete them within 30 days of the day we receive the request, or within any shorter period the law that applies to you sets. If we need to confirm that the request comes from you, we ask at once; the time keeps running from the day of receipt. If a request is unusually complex, and the law that applies to you allows an extension, we will tell you within the first 30 days how much longer we need and why. Requests are free. We may decline a request, in whole or in part, where it is manifestly unfounded or excessive, or where keeping the information is required by law; if so, we will tell you the reason.',
    ],
  },
  {
    id: 'how-we-verify-who-you-are',
    title: 'How we verify who you are',
    paragraphs: [
      'We never act on a request, and never send personal information, without confirming that it comes from the person who controls the registered e-mail address. The confirmation is a reply from that address to a message we send to it; we do not verify by phone, chat or through third parties, and we do not ask for identity documents. We do not confirm to anyone else whether an account exists for an address. Requests made on your behalf by someone else are acted on only once you confirm them from your registered address.',
    ],
  },
  {
    id: 'what-an-export-contains',
    title: 'What an export contains',
    paragraphs: [
      'An export is a JSON file containing: your account details (e-mail address, display name, role, status, the dates your account was created and your e-mail verified, and the versions and dates of the legal documents you accepted); your profile with all its records; a description of your profile picture and the picture file itself if you have one; your role requests and their status; your sessions (creation, last use, expiry and revocation times, the \'remember me\' flag and the browser identification string); and your security-event records (event type, time and, where still held, the IP address). Your password is never included, because we hold only a hash of it. The export is sent to your registered e-mail address only, as a reply in the verified request thread after the identity verification described above, inside an archive protected by a password that we send to the same address in a separate message, because e-mail itself is not encrypted end to end.',
    ],
  },
  {
    id: 'what-deletion-removes',
    title: 'What deletion removes',
    paragraphs: [
      'When your deletion request has been verified, the operator deletes your account in a single database transaction. Deletion is permanent and cannot be undone; registering again afterwards with the same e-mail address creates a new, unrelated account with no history. We confirm the deletion to your registered address only after both the database transaction and the removal of your picture files from storage have been completed and checked. The transaction removes:',
    ],
    items: [
      'your account record: e-mail address, display name, role, status, timestamps and legal acceptance details;',
      'your password hash;',
      'your role requests;',
      'every session of your account, which also signs you out everywhere: a browser still holding a session cookie can no longer use it;',
      'any password reset tokens;',
      'your profile and all its records (headline, about, location, visibility, education, experience, skills, achievements);',
      'your profile picture record and, immediately afterwards, every picture file stored under your account, including any earlier version that an upload or removal left behind;',
      'your legal acceptance history;',
      'the security-event records of your account.',
    ],
  },
  {
    id: 'what-remains-after-deletion',
    title: 'What remains after deletion',
    paragraphs: [
    ],
    items: [
      'A single record that an account was deleted on a given date, holding no identifier, no e-mail address and no IP address. It is a count, not a trace of you.',
      'E-mails you exchanged with upliftranetwork@gmail.com about your request, kept as the record that the request was made and fulfilled.',
      'Messages already delivered to you through our e-mail provider, which are in your mailbox and in the provider\'s delivery records for the limited period the provider keeps them under its own terms.',
      'Copies in the database backups the operator takes, kept under the operator\'s backup policy (the last four weekly backups and, for ninety days, a backup taken before each database change, stored encrypted) and then deleted, and entries in our hosting providers\' infrastructure logs until those expire under the providers\' schedules. We do not restore deleted accounts from backups: if a backup is ever restored, every deletion completed after it was taken is applied again before the service resumes. [Owner: publish only after the first verified backup and the isolated restore rehearsal have been completed.]',
    ],
  },
  {
    id: 'suspended-or-closed-accounts',
    title: 'Suspended or closed accounts',
    paragraphs: [
      'If we suspend or close your account under the Terms of Service, your information is kept while the matter is open and for as long as needed to deal with it, and then deleted on the same basis as a deletion request. You can ask for deletion at any time; we may keep the minimum needed to prevent an account that was closed for serious misconduct from being re-created, if the law allows it, and will tell you if we do.',
    ],
  },
  {
    id: 'changes',
    title: 'Changes',
    paragraphs: [
      'Each version of this policy carries a version identifier and an effective date, shown on this page. Material changes will be announced on the website.',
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
