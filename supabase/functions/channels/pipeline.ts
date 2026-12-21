// The work behind the `channels` function, with every outside thing passed in.
//
// Split out from index.ts so the tests can run it against a fake database, a fake Slack and a
// fake Microsoft -- which is also the only way to count what did NOT happen, and "nothing is
// posted without somebody pressing Post" is a promise about absence.

import {
  CHANNEL_MESSAGES,
  ChannelError,
  postToChannel,
  type ChannelKind,
  type ChannelPost,
  type FetchLike,
} from '../_shared/channels/index.ts';
import { keyFrom, open, seal, type Sealed } from '../_shared/channels/crypto.ts';
import { buildPost, type Claimed } from './message.ts';

export type AdminLike = {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

export type Options = {
  admin: AdminLike;
  appUrl: string;
  secretKey: string;
  fetcher?: FetchLike;
};

/** What the screen is shown before anybody presses anything. */
export type Preview = {
  post: ChannelPost;
  postingTo: string;
  heldBack: boolean;
};

function rowsOf(data: unknown): Record<string, unknown>[] {
  return Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
}

/** Turn a Postgres refusal into one of Gyan's own sentences, and an HTTP status. */
export function refusalFor(message: string): { message: string; status: number } {
  if (message.includes('not_connected')) return { message: CHANNEL_MESSAGES.notConnected, status: 409 };
  if (message.includes('auto_post_off')) return { message: CHANNEL_MESSAGES.autoPostOff, status: 409 };
  if (message.includes('not_ready')) return { message: CHANNEL_MESSAGES.notReady, status: 409 };
  if (message.includes('no_summary')) return { message: CHANNEL_MESSAGES.noSummary, status: 409 };
  if (message.includes('not_owner')) return { message: CHANNEL_MESSAGES.notOwner, status: 403 };
  if (message.includes('not_allowed')) return { message: CHANNEL_MESSAGES.notConnected, status: 403 };
  return { message: CHANNEL_MESSAGES.failed, status: 500 };
}

async function claim(
  o: Options,
  meetingId: string,
  userId: string | null,
  kind: ChannelKind,
  auto: boolean,
): Promise<Claimed & { account_id: string; posting_to: string; webhook_cipher: string; webhook_iv: string }> {
  const { data, error } = await o.admin.rpc('claim_channel_post', {
    p_meeting_id: meetingId,
    p_user_id: userId,
    p_kind: kind,
    p_auto: auto,
  });
  if (error) {
    const refusal = refusalFor(error.message);
    throw new ChannelError(refusal.message, refusal.status);
  }
  const row = rowsOf(data)[0];
  if (!row) throw new ChannelError(CHANNEL_MESSAGES.notConnected, 409);
  return row as never;
}

/**
 * Build the preview. NOTHING LEAVES GYAN HERE.
 *
 * It does not even decrypt the webhook: a preview has no use for one, and the less often a
 * credential is unwrapped the fewer places there are for it to end up.
 */
export async function runPreview(
  o: Options,
  meetingId: string,
  userId: string,
  kind: ChannelKind,
): Promise<Preview> {
  const claimed = await claim(o, meetingId, userId, kind, false);
  const post = buildPost(claimed, meetingId, o.appUrl);
  return { post, postingTo: claimed.posting_to ?? '', heldBack: post.heldBack };
}

/**
 * Post it, for real.
 *
 * `auto` is passed straight through to the database, which is the thing that decides whether an
 * automatic post is allowed -- the switch is checked in `claim_channel_post`, not here. A guard
 * in a TypeScript file is a habit; a guard in SQL is a rule.
 */
export async function runPost(
  o: Options,
  meetingId: string,
  userId: string | null,
  kind: ChannelKind,
  auto: boolean,
): Promise<{ postingTo: string; heldBack: boolean }> {
  const claimed = await claim(o, meetingId, userId, kind, auto);
  const post = buildPost(claimed, meetingId, o.appUrl);

  const key = await keyFrom(o.secretKey);
  const webhook = await open(
    { cipher: claimed.webhook_cipher, iv: claimed.webhook_iv } as Sealed,
    key,
  );

  await postToChannel(kind, webhook, post, o.fetcher);

  // Written down only AFTER it really went. A log line that says a post happened when it did not
  // is worse than no log at all, because it is the thing somebody checks when they are confused.
  await o.admin.rpc('log_channel_post', {
    p_account_id: claimed.account_id,
    p_user_id: userId,
    p_meeting_id: meetingId,
    p_kind: kind,
    p_auto: auto,
    p_held_back: post.heldBack,
  });

  return { postingTo: claimed.posting_to ?? '', heldBack: post.heldBack };
}

/** Encrypt an address and store it. Used by the Slack callback and by the Teams paste. */
export async function storeConnection(
  o: Options,
  accountId: string,
  userId: string,
  kind: ChannelKind,
  where: string,
  webhookUrl: string,
): Promise<void> {
  const sealed = await seal(webhookUrl, await keyFrom(o.secretKey));
  const { error } = await o.admin.rpc('save_channel_connection', {
    p_account_id: accountId,
    p_user_id: userId,
    p_kind: kind,
    p_where: where,
    p_cipher: sealed.cipher,
    p_iv: sealed.iv,
  });
  if (error) {
    const refusal = refusalFor(error.message);
    throw new ChannelError(refusal.message, refusal.status);
  }
}
