// THE REMINDER EMAIL ITSELF. Pure: no network, no database, no keys, no clock of its own.
//
// It builds the HTML and the plain text TOGETHER, in one pass, which is the same discipline
// `recap/email.ts` keeps and for the same reason: two builders drift, and the plain-text half is
// the one nobody looks at, so it is the one that quietly starts saying something different.
//
// WHAT IT MAY CONTAIN. A reminder lists to-dos, and a to-do is something somebody said in a
// meeting. So it obeys `account_privacy.email_summaries` exactly as a recap does -- with the
// setting on, the email says HOW MANY things are waiting and links to Gyan, and names none of
// them. That is not a flourish: a reminder goes out on a timer, to an inbox, with nobody
// watching, which makes it the easiest place in Gyan to leak a meeting without noticing.
//
// EVERY REMINDER CARRIES A WAY OUT. One link, no login, one click. It is the first thing written
// in this file after the greeting because it is the thing that makes the rest of it acceptable.

import { escapeHtml } from '../_shared/html.ts';

export type ReminderItem = {
  text: string;
  due_date: string | null;
  note_id: string;
  note_title: string | null;
  overdue: boolean;
};

export type ReminderKind = 'due_soon' | 'weekly';

export type RenderOptions = {
  kind: ReminderKind;
  name: string;
  items: ReminderItem[];
  openCount: number;
  overdueCount: number;
  appUrl: string;
  unsubscribeUrl: string;
  /** False when the workspace keeps what was said out of email. */
  mayNameThem: boolean;
  today: string;
};

export type Rendered = { subject: string; html: string; text: string };

const C = {
  page: '#0B1220',
  panel: '#0F172A',
  border: 'rgba(255,255,255,0.14)',
  heading: '#FFFFFF',
  text: '#E2E8F0',
  quiet: '#94A3B8',
  brand: '#0066FF',
  link: '#99CBFF',
  warn: '#C2410C',
};

const HEAD_FONT = "'Schibsted Grotesk','Helvetica Neue',Helvetica,Arial,sans-serif";
const BODY_FONT = "'IBM Plex Sans','Helvetica Neue',Helvetica,Arial,sans-serif";

export const HELD_BACK_LINE =
  'This workspace keeps what was said out of email, so your to-dos are not listed here.';

/** "Fri 2 Jan", or "no date". */
export function dueLabel(item: ReminderItem, today: string): string {
  if (!item.due_date) return 'no date';
  const due = new Date(`${item.due_date}T00:00:00Z`);
  if (Number.isNaN(due.getTime())) return 'no date';
  const now = new Date(`${today}T00:00:00Z`);
  const days = Math.round((due.getTime() - now.getTime()) / 86_400_000);
  if (days < 0) return days === -1 ? 'overdue by a day' : `overdue by ${-days} days`;
  if (days === 0) return 'due today';
  if (days === 1) return 'due tomorrow';
  return `due ${due.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}`;
}

/**
 * The subject line.
 *
 * It LEADS WITH THE NUMBER, not with "gyan" or with "Reminder". A subject is read in a list of
 * forty others and the only question it has to answer there is whether this one needs opening.
 */
export function subjectFor(o: Pick<RenderOptions, 'kind' | 'openCount' | 'overdueCount'>): string {
  if (o.kind === 'weekly') {
    return o.openCount === 1 ? '1 thing still open' : `${o.openCount} things still open`;
  }
  if (o.overdueCount > 0) {
    return o.overdueCount === 1 ? '1 thing is overdue' : `${o.overdueCount} things are overdue`;
  }
  return o.openCount === 1 ? '1 thing due soon' : `${o.openCount} things due soon`;
}

export function render(o: RenderOptions): Rendered {
  const base = o.appUrl.replace(/\/+$/, '');
  const hubUrl = `${base}/action-items`;
  const subject = subjectFor(o);
  const greeting = o.name ? `Hello ${o.name},` : 'Hello,';
  const lead =
    o.kind === 'weekly'
      ? 'Here is what is still open from your meetings.'
      : 'These came out of your meetings and are due soon.';

  const textLines: string[] = [greeting, '', lead, ''];
  const rows: string[] = [];

  if (o.mayNameThem) {
    for (const item of o.items) {
      const when = dueLabel(item, o.today);
      const note = (item.note_title ?? '').trim() || 'a note';
      textLines.push(`- ${item.text}`);
      textLines.push(`  ${when} · ${note}`);
      rows.push(`
        <tr><td style="padding:12px 0;border-bottom:1px solid ${C.border}">
          <div style="font-family:${BODY_FONT};font-size:15px;color:${C.text};line-height:22px">${escapeHtml(item.text)}</div>
          <div style="font-family:${BODY_FONT};font-size:13px;color:${item.overdue ? C.warn : C.quiet};padding-top:4px">
            ${escapeHtml(when)} &middot; ${escapeHtml(note)}
          </div>
        </td></tr>`);
    }
  } else {
    const count = o.openCount === 1 ? '1 thing' : `${o.openCount} things`;
    textLines.push(`${count} waiting. ${HELD_BACK_LINE}`);
    rows.push(`
      <tr><td style="padding:12px 0">
        <div style="font-family:${BODY_FONT};font-size:15px;color:${C.text}">${escapeHtml(count)} waiting.</div>
        <div style="font-family:${BODY_FONT};font-size:13px;color:${C.quiet};padding-top:4px">${escapeHtml(HELD_BACK_LINE)}</div>
      </td></tr>`);
  }

  textLines.push('', `See them all: ${hubUrl}`, '');
  textLines.push('You are getting this because you asked gyan to remind you.');
  textLines.push(`Turn reminders off: ${o.unsubscribeUrl}`);

  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:${C.page}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page};padding:24px 12px">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${C.panel};border:1px solid ${C.border};border-radius:16px;padding:28px">
      <tr><td style="font-family:${HEAD_FONT};font-size:22px;font-weight:700;color:${C.heading};padding-bottom:4px">${escapeHtml(subject)}</td></tr>
      <tr><td style="font-family:${BODY_FONT};font-size:15px;color:${C.text};padding-bottom:2px">${escapeHtml(greeting)}</td></tr>
      <tr><td style="font-family:${BODY_FONT};font-size:15px;color:${C.quiet};padding-bottom:12px">${escapeHtml(lead)}</td></tr>
      <tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.join('')}</table></td></tr>
      <tr><td style="padding-top:24px">
        <a href="${escapeHtml(hubUrl)}" style="display:inline-block;background:${C.brand};color:#FFFFFF;font-family:${BODY_FONT};font-size:15px;text-decoration:none;padding:12px 22px;border-radius:999px">See them all in gyan</a>
      </td></tr>
      <tr><td style="padding-top:26px;font-family:${BODY_FONT};font-size:12px;color:${C.quiet};line-height:18px">
        You are getting this because you asked gyan to remind you.
        <a href="${escapeHtml(o.unsubscribeUrl)}" style="color:${C.link}">Turn reminders off</a>.
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;

  return { subject, html, text: textLines.join('\n') };
}
