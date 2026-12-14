/**
 * Branded HTML layout for transactional messages. Table-based and inline
 * styled so it renders in every common client, responsive through a single
 * max-width, and self-contained: no images, no web fonts, no tracking, no
 * external resource of any kind. Colours are the frontend design tokens
 * (`frontend/src/styles/index.css`). Every interpolated value is escaped.
 */

export const EMAIL_COLORS = {
  navy900: '#0b1f3a',
  brand200: '#b3d1ff',
  brand600: '#1769e0',
  brand700: '#1258bd',
  ink: '#172033',
  muted: '#5e6b7d',
  line: '#dce3ec',
  canvas: '#f4f7fb',
  surface: '#ffffff',
} as const

export const EMAIL_TAGLINE = 'Learn. Connect. Grow.'

const FONT = "-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;'
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      case '"':
        return '&quot;'
      default:
        return '&#39;'
    }
  })
}

export interface EmailHtmlContent {
  /** Document title; also the heading. */
  readonly title: string
  /** Paragraphs before the button, in order. */
  readonly intro: readonly string[]
  readonly action: { readonly label: string; readonly link: string }
  /** Sentence about the link's lifetime and single use. */
  readonly expiry: string
  /** Sentence for a recipient who did not ask for the message. */
  readonly notice: string
}

export function renderEmailHtml(content: EmailHtmlContent): string {
  const c = EMAIL_COLORS
  const title = escapeHtml(content.title)
  const link = escapeHtml(content.action.link)
  const paragraph = (text: string) =>
    `<p style="margin:0 0 16px 0;font-size:16px;line-height:24px;color:${c.ink};">${escapeHtml(text)}</p>`
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta http-equiv="X-UA-Compatible" content="IE=edge">',
    `<title>${title}</title>`,
    '<style>',
    `body{margin:0;padding:0;background:${c.canvas};}`,
    'table{border-collapse:collapse;}',
    '@media only screen and (max-width:620px){.wrap{width:100% !important;}.pad{padding-left:20px !important;padding-right:20px !important;}}',
    '</style>',
    '</head>',
    `<body style="margin:0;padding:0;background:${c.canvas};font-family:${FONT};">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${c.canvas};">`,
    '<tr><td align="center" style="padding:32px 16px;">',
    `<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background:${c.surface};border:1px solid ${c.line};border-radius:12px;overflow:hidden;">`,
    `<tr><td class="pad" style="background:${c.navy900};padding:28px 40px;">`,
    `<div style="font-size:22px;line-height:28px;font-weight:700;letter-spacing:0.2px;color:${c.surface};">Upliftra Network</div>`,
    `<div style="margin-top:6px;font-size:13px;line-height:18px;letter-spacing:0.6px;text-transform:uppercase;color:${c.brand200};">${escapeHtml(EMAIL_TAGLINE)}</div>`,
    '</td></tr>',
    '<tr><td class="pad" style="padding:36px 40px 8px 40px;">',
    `<h1 style="margin:0 0 20px 0;font-size:24px;line-height:32px;font-weight:700;color:${c.navy900};">${title}</h1>`,
    ...content.intro.map(paragraph),
    '</td></tr>',
    '<tr><td class="pad" align="left" style="padding:8px 40px 28px 40px;">',
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0">',
    `<tr><td align="center" style="background:${c.brand600};border-radius:10px;">`,
    `<a href="${link}" style="display:inline-block;padding:14px 28px;font-size:16px;line-height:20px;font-weight:600;color:${c.surface};text-decoration:none;border-radius:10px;">${escapeHtml(content.action.label)}</a>`,
    '</td></tr>',
    '</table>',
    '</td></tr>',
    '<tr><td class="pad" style="padding:0 40px 8px 40px;">',
    `<p style="margin:0 0 16px 0;font-size:14px;line-height:22px;color:${c.muted};">${escapeHtml(content.expiry)}</p>`,
    `<p style="margin:0 0 8px 0;font-size:14px;line-height:22px;color:${c.muted};">If the button does not open, use this link:</p>`,
    `<p style="margin:0 0 24px 0;font-size:13px;line-height:20px;word-break:break-all;"><a href="${link}" style="color:${c.brand700};text-decoration:underline;">${link}</a></p>`,
    '</td></tr>',
    `<tr><td class="pad" style="padding:20px 40px 32px 40px;border-top:1px solid ${c.line};">`,
    `<p style="margin:0 0 8px 0;font-size:13px;line-height:20px;color:${c.muted};">${escapeHtml(content.notice)}</p>`,
    `<p style="margin:0;font-size:13px;line-height:20px;color:${c.muted};">Upliftra Network never asks for your password by e-mail. This link works only on this site and only once.</p>`,
    '</td></tr>',
    '</table>',
    `<p style="margin:16px 0 0 0;font-size:12px;line-height:18px;color:${c.muted};">Upliftra Network &middot; ${escapeHtml(EMAIL_TAGLINE)}</p>`,
    '</td></tr>',
    '</table>',
    '</body>',
    '</html>',
  ].join('\n')
}
