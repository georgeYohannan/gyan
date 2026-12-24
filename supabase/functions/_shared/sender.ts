// WHO GYAN'S EMAILS COME FROM, and the mailbox they go through.
//
// The one and only place the sender, the mail server and the port are written down. Every
// function that sends email reads them from here: recap (a note's summary) and team (an invite).

/**
 * WHO THE EMAIL COMES FROM.
 *
 * Both halves live together on purpose: `email` is what people see it came from, and `replyTo`
 * is where a reply lands. They are the same address today, which is why keeping them in one
 * object matters: change one and you will see the other right next to it.
 *
 * gyan@gyantechai.com is the app's OWN Hostinger mailbox, kept apart from hello@gyantechai.com,
 * which is the founder's own address for talking to people. An email sent by the app says so,
 * and a reply lands in the app's mailbox rather than among human conversations.
 *
 * This address is also the mailbox Gyan signs in to in order to send, so it has to be a real
 * mailbox with a real password, not a made up address.
 */
export const SENDER = {
  name: 'gyan',
  email: 'gyan@gyantechai.com',
  replyTo: 'gyan@gyantechai.com',
} as const;

/**
 * THE MAILBOX GYAN SENDS THROUGH: Hostinger's outgoing mail server.
 *
 * Port 465 is not a free choice. Hostinger offers 465 (SSL) and 587 (STARTTLS), and Supabase
 * says plainly that its server functions may not make outgoing connections on ports 25 and 587
 * (supabase.com/docs/guides/functions/limits, checked 2026-11-19). That leaves 465, which the
 * same page no longer lists as blocked. 465 uses TLS from the very first byte, which is what
 * `tls: true` means where this is used.
 *
 * If a send ever fails with nothing reaching the mailbox at all, this port is the first thing
 * to suspect: Supabase could close it, and it is the one part of this that their documentation
 * does not promise. The fall back would be an email service that works over the web instead of
 * a mail port, which is a change to _shared/mailer.ts alone.
 */
export const SMTP = {
  hostname: 'smtp.hostinger.com',
  port: 465,
} as const;

/** "gyan <gyan@gyantechai.com>", the way a mail server wants the From line written. */
export function fromHeader(sender: { name: string; email: string }): string {
  return `${sender.name} <${sender.email}>`;
}

/**
 * How many emails the mailbox may send in a day.
 *
 * Hostinger counts this per mailbox over a rolling 24 hours: 1,000 a day on Business Starter
 * and 3,000 on Business Premium, with at most 100 recipients on one message
 * (hostinger.com Parameters and Limits, checked 2026-11-19).
 *
 * THIS NUMBER NO LONGER ENFORCES ANYTHING, AND THAT IS THE POINT. It used to say so itself --
 * "Nothing in the code enforces it; it is written down here so the number is somewhere when
 * sends start being refused" -- which was honest and was also the whole problem: four different
 * senders (recaps, invites, follow-ups and reminders) shared a ceiling that nothing counted
 * towards. Going past it does not cost money. It costs DELIVERABILITY, which is worse, because
 * a throttled mailbox stops delivering the emails that matter without telling anybody.
 *
 * The real ceiling now lives in `security_settings` under the kind `mailbox_send`, is counted in
 * `rate_limits` under the scope 'service', and is asked about with `mailboxHasRoom()` below. The
 * constant stays here as the number the table is SEEDED with, and as the place the vendor's own
 * documented figure is written down -- raise it in the dashboard if the plan changes, not here.
 */
export const MAILBOX_DAILY_LIMIT = 1_000;

/** The narrow bit of a Supabase client this file needs: one rpc call. */
type RpcLike = {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ error: { message: string } | null }>;
};

/** Thrown when the mailbox has sent everything it may send today. */
export class MailboxFull extends Error {
  constructor() {
    super('mailbox_full');
    this.name = 'MailboxFull';
  }
}

/**
 * Counts `howMany` emails against the whole of today and throws `MailboxFull` if that is one too
 * many. Call it BEFORE sending, once per batch, with the number about to go.
 *
 * It counts for the whole service rather than per person, because the mailbox is one mailbox:
 * a thousand recaps from one busy account leave nothing for anybody else's invites.
 *
 * IT DOES NOT FAIL OPEN. Every other limit in Gyan deliberately does -- `underRateLimit` lets a
 * request through if it cannot reach its counter, because availability matters more than an
 * exact count, and the monthly and daily caps are behind it. This one is different and the
 * difference is argued rather than assumed: there is nothing behind it, the thing it protects is
 * the mailbox's standing with Hostinger rather than a bill, and getting throttled breaks the
 * emails Gyan cannot afford to lose -- a password reset, an invite -- not the ones it can.
 */
export async function mailboxHasRoom(db: RpcLike, howMany = 1): Promise<void> {
  const { error } = await db.rpc('check_mailbox_day_limit', { p_how_many: Math.max(howMany, 1) });
  if (!error) return;
  if ((error.message ?? '').includes('mailbox_full')) throw new MailboxFull();
  // Anything else is the counter itself being unreachable. Refuse, for the reason above.
  throw new MailboxFull();
}
