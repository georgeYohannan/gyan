// The four emails that belong to access codes, grants and the waitlist.
//
// THIS FILE IS PURE. It builds strings and nothing else: no network, no keys, no database. That
// is what lets a test read every sentence, and lets a browser script photograph an email without
// one ever being sent. It is the same shape as team/invite-email.ts, for the same reason.
//
// The plain words version of each is written by hand rather than stripped out of the pretty one,
// because some mail apps show only that one and it has to carry the same facts on its own.
import { escapeHtml, oneLine } from '../_shared/html.ts';
import { SENDER } from '../_shared/sender.ts';

/** Handy for a test: the address these come from, never written into a layout below. */
export const ACCESS_CODE_SENDER = SENDER;

type Rendered = { subject: string; text: string; html: string };

/** The shell every one of these sits in, so four emails cannot drift into four looks. */
function shell(heading: string, rows: string): string {
  return `<!doctype html>
<html><body style="margin:0;padding:0;background:#0B1220;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0B1220;">
<tr><td align="center" style="padding:24px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#0F172A;border:1px solid rgba(255,255,255,0.14);border-radius:20px;">
<tr><td style="padding:32px 24px 8px 24px;">
<h1 style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:24px;line-height:32px;color:#FFFFFF;font-weight:bold;">${heading}</h1>
</td></tr>
${rows}
<tr><td style="padding:0 24px 28px 24px;">
<p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;color:#94A3B8;">gyan</p>
<p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;color:#94A3B8;">Reply to this email to reach us.</p>
</td></tr>
</table></td></tr></table></body></html>`;
}

function paragraph(words: string): string {
  return `<tr><td style="padding:8px 24px 0 24px;">
<p style="margin:0 0 16px 0;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:24px;color:#E2E8F0;">${words}</p>
</td></tr>`;
}

/** A code, set big and monospaced, because it is going to be typed by hand. */
function codeBlock(code: string): string {
  return `<tr><td align="center" style="padding:8px 24px 16px 24px;">
<p style="margin:0;font-family:'Courier New',Courier,monospace;font-size:22px;line-height:30px;letter-spacing:2px;color:#FFFFFF;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);border-radius:12px;padding:16px 20px;">${code}</p>
</td></tr>`;
}

function quiet(words: string): string {
  return `<tr><td style="padding:0 24px 16px 24px;">
<p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:20px;color:#94A3B8;">${words}</p>
</td></tr>`;
}

// ---------------------------------------------------------------------------
// 1. You are on the waitlist.
// ---------------------------------------------------------------------------
// It promises nothing it cannot keep. There is no date in it, because there is no date: the
// founder invites people when he is ready, and a made-up "within a week" would be a lie with a
// deadline on it.
export function renderWaitlistConfirmation(email: string): Rendered {
  const text = [
    'Thanks for asking about gyan.',
    '',
    'gyan is invite-only while it is being tested, so there is a list. You are on it.',
    'When a place opens we will email a code to this address.',
    '',
    'You do not need to do anything now. If you did not ask for this, you can ignore it:',
    'nothing has been created and no account exists.',
    '',
    'gyan',
  ].join('\n');

  return {
    subject: 'You are on the gyan waitlist',
    text,
    html: shell(
      'You are on the list',
      paragraph('gyan is invite-only while it is being tested, so there is a list. You are on it.') +
        paragraph(
          `When a place opens we will email a code to ${escapeHtml(oneLine(email, 200))}.`,
        ) +
        quiet(
          'You do not need to do anything now. If you did not ask for this, you can ignore it: nothing has been created and no account exists.',
        ),
    ),
  };
}

// ---------------------------------------------------------------------------
// 2. Here is your code.
// ---------------------------------------------------------------------------
export function renderWaitlistInvite(code: string, signUpUrl: string): Rendered {
  const clean = oneLine(code, 40);
  const text = [
    'A place has opened on gyan, and this is your code.',
    '',
    clean,
    '',
    'Sign up here, and put the code in the box at the top:',
    signUpUrl,
    '',
    'The code works once. Keep it to yourself.',
    '',
    'gyan',
  ].join('\n');

  return {
    subject: 'Your gyan code',
    text,
    html: shell(
      'Your gyan code',
      paragraph('A place has opened on gyan. This is your code.') +
        codeBlock(escapeHtml(clean)) +
        `<tr><td align="center" style="padding:0 24px 24px 24px;">
<a href="${escapeHtml(signUpUrl)}" style="display:inline-block;background:#0066FF;color:#FFFFFF;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;text-decoration:none;padding:14px 28px;border-radius:999px;">Sign up</a>
</td></tr>` +
        quiet('Put the code in the box at the top of the sign up screen. It works once.'),
    ),
  };
}

// ---------------------------------------------------------------------------
// 3 and 4. Your free plan is ending.
// ---------------------------------------------------------------------------
// TWO SENTENCES IN HERE ARE THE WHOLE POINT, and they are the same in both versions: nothing is
// deleted, and nobody is removed. Somebody reading "your plan is ending" assumes the worst, and
// the email has to answer that before they go looking for the cancel button.
export function renderGrantEnding(
  planName: string,
  endsOn: string,
  daysLeft: number,
): Rendered {
  const plan = oneLine(planName, 40);
  const today = daysLeft <= 0;
  const heading = today ? `Your free ${plan} plan ends today` : `Your free ${plan} plan ends in ${daysLeft} days`;

  const text = [
    today
      ? `Your free ${plan} plan on gyan ends today.`
      : `Your free ${plan} plan on gyan ends on ${endsOn}, in ${daysLeft} days.`,
    '',
    'After that the account goes back to the Free plan.',
    '',
    'Nothing is deleted. Every note you have made stays exactly where it is, and you can still',
    'read it, search it, export it and share it. Everybody on the account keeps their login and',
    'can still see every note.',
    '',
    'What changes is what you can make from then on: the Free plan allows fewer new notes a',
    'month, and you cannot add another person to the account until you are on a paid plan again.',
    '',
    'gyan',
  ].join('\n');

  return {
    subject: today ? `Your free ${plan} plan ends today` : `Your free ${plan} plan ends in ${daysLeft} days`,
    text,
    html: shell(
      escapeHtml(heading),
      paragraph(
        today
          ? `Your free ${escapeHtml(plan)} plan ends today. After that the account goes back to the Free plan.`
          : `Your free ${escapeHtml(plan)} plan ends on ${escapeHtml(endsOn)}. After that the account goes back to the Free plan.`,
      ) +
        paragraph(
          'Nothing is deleted. Every note you have made stays exactly where it is, and you can still read it, search it, export it and share it. Everybody on the account keeps their login and can still see every note.',
        ) +
        quiet(
          'What changes is what you can make from then on: the Free plan allows fewer new notes a month, and you cannot add another person to the account until you are on a paid plan again.',
        ),
    ),
  };
}
