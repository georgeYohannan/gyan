// SLACK: turning a post into Block Kit, and checking the address really is Slack's.
//
// Read from Slack's own pages on 2026-12-21, not from memory:
//   * An app-based incoming webhook is created through the OAuth install flow with the single
//     `incoming-webhook` scope, which "triggers a user-facing channel picker in the OAuth 2.0
//     installation sequence" -- so THE CHANNEL IS THE CUSTOMER'S CHOICE, made on Slack's screen,
//     and Gyan never asks for a list of their channels because it has no business having one.
//   * The URL is "specific to a single user and a single channel".
//   * "You cannot override the default channel (chosen by the user who installed your app),
//     username, or icon." So the name on the message is the Slack app's, which is what we want.
//
// Gyan asks for ONE scope and it is write-only. It cannot read a message, list a channel or see
// a member. That is the strongest thing in the Slack half of this feature and the help text says
// it out loud, because "connect your Slack" sounds like a much bigger ask than it is.

import { HELD_BACK_LINE, fit, itemNote, type ChannelPost } from './provider.ts';

/** The one host Slack issues webhooks on. */
const SLACK_WEBHOOK_HOST = 'hooks.slack.com';

/**
 * Host by host, never "ends with slack.com".
 *
 * A suffix check matches `hooks.slack.com.example.net`, which is somebody else's server with a
 * reassuring name. `src/lib/calendar.ts` makes the same point about Google's sign-in hosts and
 * this is the same mistake in a different coat.
 */
export function isSlackWebhook(url: string): boolean {
  try {
    const asked = new URL(url);
    if (asked.protocol !== 'https:') return false;
    return asked.hostname.toLowerCase() === SLACK_WEBHOOK_HOST;
  } catch {
    return false;
  }
}

/** Slack reads `*bold*` and `<url|text>`; neither is Markdown and both need escaping first. */
function escape(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

type Block = Record<string, unknown>;

export function slackPayload(raw: ChannelPost): Record<string, unknown> {
  const post = fit(raw);
  const blocks: Block[] = [];

  blocks.push({
    type: 'header',
    // A header block takes plain text only and caps at 150 characters; a longer title is cut
    // here rather than making Slack refuse the whole message.
    text: { type: 'plain_text', text: post.title.slice(0, 150), emoji: false },
  });

  const subtitle = [post.when, post.howLong].filter(Boolean).join(' · ');
  if (subtitle) {
    blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: escape(subtitle) }] });
  }

  if (post.overview) {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: escape(post.overview) } });
  }

  const items = post.actionItems ?? [];
  if (items.length > 0) {
    const lines = items.map((item) => {
      const note = itemNote(item);
      return `• ${escape(item.text)}${note ? `  _${escape(note)}_` : ''}`;
    });
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: `*Action items*\n${lines.join('\n')}` },
    });
  }

  if (post.heldBack) {
    blocks.push({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: escape(HELD_BACK_LINE) }],
    });
  }

  blocks.push({
    type: 'actions',
    elements: [
      {
        type: 'button',
        text: { type: 'plain_text', text: 'Open in gyan', emoji: false },
        url: post.noteUrl,
      },
    ],
  });

  // `text` is NOT decoration. Slack uses it for the notification somebody sees on their phone
  // and for any client that cannot draw blocks, and a message without it shows as empty there.
  //
  // IT IS ESCAPED, and the header block above is not, and that difference is the point. Slack
  // parses `text` as mrkdwn, where `<https://somewhere|click me>` is a LINK -- so an unescaped
  // title would put a clickable link of somebody else's choosing into the notification on every
  // phone in the channel. A note's title is written by Claude from a transcript, and prompt 11
  // settled that a transcript is words somebody said and never an instruction. A `plain_text`
  // block is not parsed at all, so escaping that one would show people a literal `&lt;`.
  return { text: escape(`${post.title} — ${subtitle}`), blocks };
}
