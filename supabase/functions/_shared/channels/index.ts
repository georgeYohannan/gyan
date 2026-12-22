// The one door to a channel. Nothing outside `_shared/channels/` names Slack or Microsoft.

import { CHANNEL_MESSAGES, type ChannelKind, type ChannelPost } from './provider.ts';
import { isSlackWebhook, slackPayload } from './slack.ts';
import { isTeamsWebhook, teamsPayload } from './teams.ts';

export * from './provider.ts';
export { isSlackWebhook } from './slack.ts';
export { isTeamsWebhook, whyNotATeamsWebhook } from './teams.ts';

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export class ChannelError extends Error {
  readonly status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = 'ChannelError';
    this.status = status;
  }
}

/** Does this address belong to the service it claims to? Checked again at POST time, not only
 *  when it was saved -- a row in a database is not a promise about what is in it. */
export function addressBelongsTo(kind: ChannelKind, url: string): boolean {
  return kind === 'slack' ? isSlackWebhook(url) : isTeamsWebhook(url);
}

export function payloadFor(kind: ChannelKind, post: ChannelPost): Record<string, unknown> {
  return kind === 'slack' ? slackPayload(post) : teamsPayload(post);
}

/**
 * Post it.
 *
 * WHAT COMES BACK FROM A SERVICE NEVER REACHES A SCREEN. Slack answers `invalid_payload` and
 * `channel_not_found`; a Logic App answers its own XML or JSON. Those are useful in a function
 * log and useless to a person, and one of them could carry text somebody else chose. So the
 * status code is mapped to one of Gyan's own sentences and the body is dropped on the floor.
 */
export async function postToChannel(
  kind: ChannelKind,
  url: string,
  post: ChannelPost,
  fetcher: FetchLike = fetch,
): Promise<void> {
  if (!addressBelongsTo(kind, url)) {
    // A stored address that no longer looks right is a refusal, never a request sent anyway.
    throw new ChannelError(
      kind === 'slack' ? CHANNEL_MESSAGES.badSlackAddress : CHANNEL_MESSAGES.badAddress,
      400,
    );
  }

  let res: Response;
  try {
    res = await fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadFor(kind, post)),
    });
  } catch {
    throw new ChannelError(CHANNEL_MESSAGES.failed, 502);
  }

  if (res.ok) return;

  // 404 and 410 both mean the far end is gone for good -- a deleted Slack webhook or a deleted
  // Teams workflow -- and that is the one failure where "try again" is the wrong advice.
  if (res.status === 404 || res.status === 410) {
    throw new ChannelError(CHANNEL_MESSAGES.gone, 410);
  }
  if (res.status === 413) throw new ChannelError(CHANNEL_MESSAGES.tooBig, 413);
  if (res.status === 400) throw new ChannelError(CHANNEL_MESSAGES.refused, 502);
  throw new ChannelError(CHANNEL_MESSAGES.failed, 502);
}
