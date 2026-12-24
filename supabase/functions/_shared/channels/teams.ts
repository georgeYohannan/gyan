// MICROSOFT TEAMS: an Adaptive Card, and checking the address is really a Workflows one.
//
// READ THIS BEFORE CHANGING ANYTHING HERE, because the obvious way to do this no longer exists.
//
// Every tutorial about posting to Teams describes an "Incoming Webhook" connector. Microsoft
// RETIRED those. Their own developer blog says Office 365 Connectors were "progressively
// disabled" between 18 and 22 May 2026, and that "After these dates, Office 365 Connectors will
// no longer function." Read on 2026-12-21, seven months after that date. Anything built on a
// connector URL today would not work at all.
//
// What replaced it, and why Gyan uses it: the customer opens Workflows inside Teams, picks the
// "Send webhook alerts to a channel" template, chooses their own team and channel, and copies an
// address. Microsoft's page says "Using these templates and the Teams webhook trigger does not
// require a premium license." Gyan registers nothing, asks for no permission, and needs no
// Microsoft review -- the whole relationship is an address the customer hands over.
//
// THE PRICE, said out loud because it shows on every message: Microsoft's blog says "Messages
// posted via Workflows webhooks will display with the default Workflows bot (Flow bot) identity",
// and custom names and icons are not available. So a Gyan post in Teams appears under Microsoft's
// own Workflows name, not Gyan's. The alternative is an Azure app registration, an Azure Bot, a
// Teams app package and a tenant admin's consent -- weeks of work for a different avatar.
//
// The other route, for completeness: Microsoft Graph's `POST /teams/{id}/channels/{id}/messages`
// offers `ChannelMessage.Send` as a DELEGATED permission only. Its application permission is
// `Teamwork.Migrate.All`, and that page says "Application permissions are only supported for
// [migration]". So a service posting on its own behalf is not what Graph is for.

import { HELD_BACK_LINE, fit, itemNote, type ChannelPost } from './provider.ts';

/**
 * Where a Workflows webhook lives. There are TWO answers, and shipping only the first one was a
 * real fault: on 22 December the founder pasted a working address from their own tenant and Gyan
 * refused it.
 *
 * `.logic.azure.com` is where Azure Logic Apps issued these, and every article about Teams
 * workflows still shows one. Microsoft moved them. Their troubleshooting page says: "Starting on
 * November 30, 2025, Power Automate flows with HTTP triggers or Teams Webhook triggers that have
 * `logic.azure.com` in the URL move to a new URL", and "Starting on November 30, 2025, the old
 * URLs stop working and flows don't trigger." So Gyan shipped a check that accepted ONLY
 * addresses Microsoft had switched off a year earlier.
 *
 * `.environment.api.powerplatform.com` is where they live now, as in
 * `default<tenant>.<unit>.environment.api.powerplatform.com`. MICROSOFT DOES NOT DOCUMENT THIS
 * HOST. Their page says only that the new address is "displayed in the trigger card of your
 * flow's designer" and never writes one out. It is here on the evidence of a real address from a
 * real tenant, backed by community reports, and that is worth knowing if it ever needs changing
 * again -- there is no page to check it against.
 *
 * BOTH ARE ACCEPTED, and the old one is not refused as dead, because the same Microsoft page
 * says "If your environment is Self Host MultiTenant (MTA), you're not affected." Those tenants
 * keep a working `logic.azure.com` address, and refusing it would break them to tidy up.
 *
 * THE LEADING DOT IS LOAD-BEARING on both. Without it, `.logic.azure.com` matches
 * `evillogic.azure.com`. With it, only real subdomains match -- and a host merely CONTAINING one
 * of these, like `environment.api.powerplatform.com.attacker.test`, fails, because the test is
 * how the host ENDS.
 *
 * Only the host is checked, never the path. Microsoft changed the path again on 2 June 2026
 * ("/direct/cu/20/workflows/... instead of /direct/workflows/..."), so a path rule would be one
 * more thing to be broken by a change Gyan does not control.
 */
const TEAMS_HOST_SUFFIXES = ['.logic.azure.com', '.environment.api.powerplatform.com'] as const;

/**
 * Is this a Teams Workflows address?
 *
 * Deliberately narrow. A webhook address is a bearer credential Gyan will post meeting summaries
 * to for as long as it is connected; accepting any https URL would turn a typo, or a pasted link
 * from somewhere else entirely, into Gyan quietly sending somebody's meetings to a stranger's
 * server. A refusal costs one re-paste. The alternative costs a customer.
 */
export function isTeamsWebhook(url: string): boolean {
  try {
    const asked = new URL(url);
    if (asked.protocol !== 'https:') return false;
    const host = asked.hostname.toLowerCase();
    return TEAMS_HOST_SUFFIXES.some(
      (suffix) => host.endsWith(suffix) && host.length > suffix.length,
    );
  } catch {
    return false;
  }
}

/** What a refused address is told, which names what was expected AND what arrived. */
export function whyNotATeamsWebhook(url: string): string {
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    return 'That is not a web address at all. Copy the whole thing, starting with https://.';
  }
  if (!url.trim().toLowerCase().startsWith('https://')) {
    return 'That address does not start with https://. Copy the whole thing from Teams.';
  }
  return (
    `gyan expected an address on powerplatform.com or logic.azure.com and got one on ${host}. ` +
    'Open the workflow in Teams, go to the step called "When a Teams webhook request is ' +
    'received", and copy the whole address shown there.'
  );
}

type Element = Record<string, unknown>;

export function teamsPayload(raw: ChannelPost): Record<string, unknown> {
  const post = fit(raw);
  const body: Element[] = [];

  body.push({ type: 'TextBlock', text: post.title, weight: 'Bolder', size: 'Large', wrap: true });

  const subtitle = [post.when, post.howLong].filter(Boolean).join(' · ');
  if (subtitle) {
    body.push({ type: 'TextBlock', text: subtitle, isSubtle: true, spacing: 'None', wrap: true });
  }

  if (post.overview) {
    body.push({ type: 'TextBlock', text: post.overview, wrap: true });
  }

  const items = post.actionItems ?? [];
  if (items.length > 0) {
    body.push({ type: 'TextBlock', text: 'Action items', weight: 'Bolder', wrap: true });
    for (const item of items) {
      const note = itemNote(item);
      body.push({
        type: 'TextBlock',
        // A card has no list element, so the bullet is a character. `wrap` matters: without it a
        // long to-do is cut off mid-word with no sign that anything is missing.
        text: note ? `• ${item.text} — _${note}_` : `• ${item.text}`,
        wrap: true,
        spacing: 'Small',
      });
    }
  }

  if (post.heldBack) {
    body.push({ type: 'TextBlock', text: HELD_BACK_LINE, isSubtle: true, wrap: true });
  }

  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        // `contentUrl: null` IS NOT NOISE, and leaving it out was a real mismatch.
        //
        // Microsoft's connector reference gives the trigger's request body as a table, and its
        // row for this field reads: "contentUrl | contentUrl | yes | string | Value should always
        // be null". Required, and required to be null -- an odd pair, and theirs. Their own
        // JavaScript sample on the incoming-webhook page sends `"contentUrl": null` too.
        //
        // Their pages are not consistent about it: one Base64 example omits the field entirely,
        // which is why Gyan omitted it and why nothing caught it. But a field the schema calls
        // required is not a field to leave out on the strength of one example, and an attachment
        // the flow cannot parse is exactly how a request is accepted and no message appears.
        // Added 2026-12-23, when a post the founder sent reached Microsoft and never reached the
        // channel. It is NOT proven to have been the cause -- see audit-2 -- it is the one
        // difference between what Gyan sent and what Microsoft documents.
        contentUrl: null,
        content: {
          type: 'AdaptiveCard',
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          // 1.4 rather than the newest: Teams renders a card at the version its own client
          // supports, and asking for one it does not know is how a card arrives as a blank box.
          version: '1.4',
          body,
          actions: [{ type: 'Action.OpenUrl', title: 'Open in gyan', url: post.noteUrl }],
        },
      },
    ],
  };
}
