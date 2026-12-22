// WHAT GYAN POSTS INTO A CHANNEL, said once, in a way neither Slack nor Teams owns.
//
// This file holds the SHAPE of a post and the rules about what may be in one. The two files
// beside it turn that shape into the JSON each service wants. Nothing here knows about Slack's
// blocks or Microsoft's cards, and nothing in those two files decides what a post may contain.
//
// The split is the same one `_shared/meeting-bot/` uses for the notetaker, and for the same
// reason: a third service one day should be one new file, not a search through the codebase.

/** What a post is made of, before anybody turns it into JSON. */
export type ChannelPost = {
  title: string;
  /** The meeting's date, already written out for a reader: "Mon 5 Jan". */
  when: string;
  /** "48 min", or an empty string when the length is unknown -- a pasted note has none. */
  howLong: string;
  /** Absent when the privacy setting is on. */
  overview?: string;
  /** Absent when the privacy setting is on. */
  actionItems?: { text: string; owner?: string; due?: string }[];
  noteUrl: string;
  /** True when the workspace setting shortened this post, so the post can say so itself. */
  heldBack: boolean;
};

export const CHANNEL_KINDS = ['slack', 'teams'] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];

export function isChannelKind(value: unknown): value is ChannelKind {
  return typeof value === 'string' && (CHANNEL_KINDS as readonly string[]).includes(value);
}

export const CHANNEL_LABEL: Record<ChannelKind, string> = {
  slack: 'Slack',
  teams: 'Microsoft Teams',
};

/**
 * THE LINE THE POST CARRIES WHEN THE PRIVACY SETTING IS ON.
 *
 * It matters that this is on the POST and not only on the screen that sent it. Somebody reading
 * the channel has no idea a setting exists; without this line they would see a title and a link
 * and reasonably assume Gyan had nothing more to say about that meeting.
 */
export const HELD_BACK_LINE =
  'This workspace keeps what was said out of channels. Open the note in gyan to read the summary.';

/** Every refusal, in plain words, in one place. No vendor's wording ever reaches a screen. */
export const CHANNEL_MESSAGES = {
  notConnected: 'That channel is not connected. Connect it in Settings, then Integrations.',
  notOwner: 'Only the account owner can change this.',
  notReady: 'This note is not finished yet. Wait until it says Ready.',
  noSummary: 'This note has no summary yet, so there is nothing to post.',
  autoPostOff: 'Automatic posting is switched off for this channel.',
  badAddress:
    'That does not look like a Microsoft Teams webhook address. It should start with https:// and ' +
    'be on powerplatform.com, or on logic.azure.com if your workflow is an older one. Copy it ' +
    'again from the workflow you made in Teams.',
  badSlackAddress: 'That webhook address is not one of Slack’s.',
  refused:
    'The channel refused the message. It may have been deleted, or the connection may have been ' +
    'removed at the other end. Disconnecting and connecting again usually fixes it.',
  gone:
    'That channel no longer accepts posts from gyan. Somebody may have removed the connection in ' +
    'Slack or deleted the workflow in Teams. Connect it again.',
  tooBig: 'That summary is too long to post. Open the note in gyan instead.',
  failed: 'gyan could not post to that channel just now. Try again in a minute.',
  /**
   * Said to the account owner, who is the only person who can reach this, and who is the person
   * who would have to go and fix it. It names the setting and quotes what is in it, because
   * "something is misconfigured" sends somebody hunting through six secrets.
   */
  badRedirect: (problem: string) =>
    'gyan cannot start the Slack connection, because the CHANNEL_REDIRECT_URI setting on the ' +
    `server is not right: ${problem}. It has to be exactly the same address as the Redirect URL ` +
    'in the Slack app, and it should look like ' +
    'https://your-project.supabase.co/functions/v1/channels-oauth — with https:// only once.',
} as const;

/**
 * Slack caps a message at 40,000 characters and Teams caps a card at 28KB. Gyan stops well short
 * of either, because a channel post is a pointer to a note and not a copy of it -- a wall of text
 * in a busy channel is worse than no post at all.
 */
export const MAX_POST_CHARS = 3500;
export const MAX_ITEMS_IN_POST = 10;

/** One line of trailing detail for a to-do: "Sam Carter, by Friday". */
export function itemNote(item: { owner?: string; due?: string }): string {
  return [item.owner, item.due].map((v) => (v ?? '').trim()).filter(Boolean).join(', ');
}

/**
 * Shorten a post that would be too long, rather than letting the service refuse the whole thing.
 *
 * The overview is cut before the to-dos are, which is the right way round: a to-do is somebody's
 * promise with their name on it, and an overview is a paragraph they can read in the note.
 */
export function fit(post: ChannelPost): ChannelPost {
  const items = (post.actionItems ?? []).slice(0, MAX_ITEMS_IN_POST);
  let overview = post.overview;
  const lengthOf = (text: string | undefined) =>
    (text ?? '').length + items.reduce((n, i) => n + i.text.length + itemNote(i).length, 0);
  if (overview && lengthOf(overview) > MAX_POST_CHARS) {
    const room = Math.max(0, MAX_POST_CHARS - (lengthOf(undefined) + 1));
    overview = room > 40 ? `${overview.slice(0, room - 1).trimEnd()}…` : undefined;
  }
  return { ...post, overview, actionItems: post.actionItems ? items : undefined };
}
