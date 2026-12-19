// What a follow-up email looks like. Pure: no network, no Deno, so Jest can render one and a
// Playwright script can photograph one without an app or a mail server anywhere near it.
//
// This is MUCH simpler than the recap email on purpose. A recap is Gyan's own writing about a
// note and has a shape Gyan decides. A follow-up is the PERSON'S OWN EMAIL -- they read it, they
// edited it, and they pressed Send -- so Gyan's job is to carry their words without reshaping
// them, and to add nothing but the one footer that says why it arrived.

import { escapeHtml } from '../_shared/html.ts';

export const TRANSLATED_LABEL = 'Translated by AI';
export const TRANSLATED_NOTE = 'Names, numbers and times are unchanged.';

/** The languages written from right to left. Only the words turn around, not the page. */
export const RTL_LANGUAGES = ['ar', 'ur'];

export function baseCode(code: string | null | undefined): string {
  return (code ?? 'en').toLowerCase().split('-')[0];
}

const C = {
  page: '#0B1220',
  panel: '#0F172A',
  border: 'rgba(255,255,255,0.14)',
  heading: '#FFFFFF',
  text: '#E2E8F0',
  quiet: '#94A3B8',
  link: '#99CBFF',
};

const BODY_FONT = "'IBM Plex Sans','Helvetica Neue',Helvetica,Arial,sans-serif";

export type Sender = { name: string; email: string };

export type RenderOptions = {
  subject: string;
  body: string;
  /** Who it is from, in words, for the footer. Never an address the app chose. */
  fromName: string;
  /** The note this came out of, so the footer can link to it. */
  noteUrl: string;
  language: string;
  /** True when the words being sent are a translation rather than what was written. */
  translated: boolean;
  languageName: string;
};

export type RenderedEmail = { subject: string; html: string; text: string };

/**
 * One paragraph per blank line, one <br> per single line break -- which is how somebody who
 * typed an email in a box expects it to arrive. Every character is escaped first: the body is
 * words a person typed, and __tests__/no-html-rendering-test.ts exists because this is exactly
 * the kind of place HTML gets in.
 */
function bodyHtml(body: string, dir: string): string {
  return body
    .split(/\n{2,}/)
    .map((para) => para.trim())
    .filter((para) => para !== '')
    .map(
      (para) =>
        `<p dir="${dir}" style="margin:0 0 16px 0;font-family:${BODY_FONT};font-size:16px;line-height:1.6;color:${C.text};">` +
        escapeHtml(para).replace(/\n/g, '<br>') +
        `</p>`,
    )
    .join('');
}

export function renderFollowUp(o: RenderOptions): RenderedEmail {
  const dir = RTL_LANGUAGES.includes(baseCode(o.language)) ? 'rtl' : 'ltr';

  // The subject is flattened, not escaped: it goes in a header, where a newline would end the
  // header and start another one. The mailer flattens it again; both, on purpose.
  const subject = o.subject.replace(/[\r\n]+/g, ' ').trim().slice(0, 200) || 'Follow-up';

  const translatedBar = o.translated
    ? `<tr><td style="padding-bottom:20px;">` +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.panel};border:1px solid ${C.border};border-radius:8px;">` +
      `<tr><td style="padding:12px 16px;">` +
      `<div style="font-family:${BODY_FONT};font-size:14px;line-height:1.5;color:${C.text};font-weight:600;">${escapeHtml(TRANSLATED_LABEL)}</div>` +
      `<div style="font-family:${BODY_FONT};font-size:14px;line-height:1.5;color:${C.quiet};">${escapeHtml(`${o.languageName}. ${TRANSLATED_NOTE}`)}</div>` +
      `</td></tr></table></td></tr>`
    : '';

  const html =
    `<!doctype html><html><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${escapeHtml(subject)}</title></head>` +
    `<body style="margin:0;padding:0;background:${C.page};">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page};">` +
    `<tr><td align="center" style="padding:32px 16px;">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">` +
    translatedBar +
    `<tr><td>${bodyHtml(o.body, dir)}</td></tr>` +
    // THE FOOTER IS THE ONLY THING GYAN ADDS. It says who sent it and where it came from, so
    // nobody has to guess why an email from gyan@gyantechai.com is in their inbox.
    `<tr><td style="padding-top:24px;border-top:1px solid ${C.border};">` +
    `<div style="font-family:${BODY_FONT};font-size:13px;line-height:1.6;color:${C.quiet};">` +
    escapeHtml(`${o.fromName} sent this from their meeting notes in gyan.`) +
    ` <a href="${escapeHtml(o.noteUrl)}" style="color:${C.link};">Open the note</a>` +
    `</div></td></tr>` +
    `</table></td></tr></table></body></html>`;

  const text =
    (o.translated ? `${TRANSLATED_LABEL}. ${o.languageName}. ${TRANSLATED_NOTE}\n\n` : '') +
    `${o.body.trim()}\n\n` +
    `--\n${o.fromName} sent this from their meeting notes in gyan.\n${o.noteUrl}\n`;

  return { subject, html, text };
}

/** Turns an SMTP problem into a plain sentence. The same mapping the recap email uses. */
export function messageForSendError(problem: string): string {
  const text = problem.toLowerCase();
  if (text.includes('550') || text.includes('551') || text.includes('553')) {
    return 'That address was refused by the mail server.';
  }
  if (text.includes('552') || text.includes('554')) return 'The mail server refused the message.';
  if (text.includes('421') || text.includes('450') || text.includes('451')) {
    return 'The mail server was busy. Please try again in a minute.';
  }
  return 'Gyan could not send that email just now.';
}
