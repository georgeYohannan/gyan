import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';

import { getSupabase } from '@/lib/supabase';

/**
 * Posting a note's summary into a Slack or Microsoft Teams channel.
 *
 * TWO SERVICES, TWO COMPLETELY DIFFERENT WAYS IN, and the difference is Microsoft's doing rather
 * than a shortcut here. Slack has an install flow: the owner presses a button, picks a channel on
 * Slack's own screen, and comes back connected. Microsoft retired the equivalent -- their own
 * developer blog says Office 365 Connectors were "progressively disabled" between 18 and 22 May
 * 2026 and "will no longer function" -- so Teams needs the owner to make a workflow in Teams and
 * paste its address in. The screen says so rather than pretending the two are the same.
 *
 * NOTHING HERE EVER HOLDS A WEBHOOK ADDRESS. The app sends an address once, when it is pasted,
 * and never gets one back: `get_channel_settings` answers with where a post goes and nothing that
 * could be posted to.
 */

export type ChannelKind = 'slack' | 'teams';

export const CHANNEL_LABEL: Record<ChannelKind, string> = {
  slack: 'Slack',
  teams: 'Microsoft Teams',
};

export type ChannelSettings = {
  kind: ChannelKind;
  connected: boolean;
  /** "#general", or the label somebody typed for a Teams channel. */
  postingTo: string;
  autoPost: boolean;
  connectedAt?: string;
};

export type ChannelState = {
  isOwner: boolean;
  slack: ChannelSettings;
  teams: ChannelSettings;
};

export type ChannelPostPreview = {
  title: string;
  when: string;
  howLong: string;
  overview?: string;
  actionItems?: { text: string; owner?: string; due?: string }[];
  noteUrl: string;
  heldBack: boolean;
};

export const MESSAGES = {
  loadProblem: 'Gyan could not read your channel settings just now.',
  connectProblem: 'Gyan could not start connecting to Slack just now.',
  disconnectProblem: 'Gyan could not disconnect that channel just now.',
  saveProblem: 'Gyan could not save that address just now.',
  previewProblem: 'Gyan could not build the preview just now.',
  postProblem: 'Gyan could not post to that channel just now.',
  notOwner: 'Only the account owner can change this.',
} as const;

/** What a word in the web address means when Slack sends somebody back. */
export const OUTCOME_MESSAGE: Record<string, string> = {
  connected: 'Slack is connected. Notes can be posted to the channel you picked.',
  cancelled: 'Nothing was connected. You can try again whenever you like.',
  rejected: 'That sign-in did not look right to Gyan, so nothing was connected.',
  failed: 'Slack could not finish connecting. Try again, and tell George if it keeps happening.',
};

/**
 * Where Slack's install screen lives, checked HOST BY HOST rather than "ends with slack.com".
 *
 * A suffix check matches `slack.com.example.net`, which is somebody else's server with a
 * reassuring name. This is the same guard `src/lib/calendar.ts` keeps for Google and Microsoft,
 * and it exists because the server tells the app where to go -- so the app checks.
 */
export function isSlackSignIn(url: string): boolean {
  try {
    const asked = new URL(url);
    if (asked.protocol !== 'https:') return false;
    return asked.hostname.toLowerCase() === 'slack.com';
  } catch {
    return false;
  }
}

/** supabase-js throws the body away on a non-2xx, so the raw answer is read again. */
async function messageFrom(response: Response | undefined): Promise<string | undefined> {
  if (!response) return undefined;
  try {
    const body = (await response.clone().json()) as { message?: unknown };
    return typeof body.message === 'string' && body.message !== '' ? body.message : undefined;
  } catch {
    return undefined;
  }
}

const EMPTY = (kind: ChannelKind): ChannelSettings => ({
  kind,
  connected: false,
  postingTo: '',
  autoPost: false,
});

export async function getChannels(): Promise<ChannelState> {
  const { data, error } = await getSupabase().rpc('get_channel_settings');
  if (error) throw new Error(MESSAGES.loadProblem);

  const rows = (data ?? []) as {
    is_owner: boolean;
    kind: ChannelKind;
    connected: boolean;
    posting_to: string | null;
    auto_post: boolean;
    connected_at: string | null;
  }[];

  const read = (kind: ChannelKind): ChannelSettings => {
    const row = rows.find((r) => r.kind === kind);
    if (!row) return EMPTY(kind);
    return {
      kind,
      connected: row.connected === true,
      postingTo: row.posting_to ?? '',
      // Off unless the database says otherwise, the same way the meeting bot reads its switch.
      autoPost: row.auto_post === true,
      connectedAt: row.connected_at ?? undefined,
    };
  };

  return {
    isOwner: rows.some((r) => r.is_owner === true),
    slack: read('slack'),
    teams: read('teams'),
  };
}

/** Sends the person to Slack to pick a channel. */
export async function connectSlack(): Promise<{ ok: boolean; message?: string }> {
  const { data, error, response } = (await getSupabase().functions.invoke('channels', {
    body: { action: 'start' },
  })) as { data?: { url?: string; message?: string }; error: unknown; response?: Response };

  if (error || !data?.url) {
    const said = await messageFrom(response);
    return { ok: false, message: said ?? data?.message ?? MESSAGES.connectProblem };
  }

  if (!isSlackSignIn(data.url)) {
    // Our own server answered with something that is not Slack. Nothing is opened.
    return { ok: false, message: MESSAGES.connectProblem };
  }

  // THE PAGE ITSELF GOES THERE on the web, and does not open a second window. That was the
  // 2026-12-17 fault in the calendar: the new window became the screen the person was looking at
  // while the one they started from sat behind it, so coming back left two Gyans and no sign
  // anything had happened. A phone still opens the system browser, and must.
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.location.assign(data.url);
    return { ok: true };
  }
  await WebBrowser.openBrowserAsync(data.url);
  return { ok: true };
}

/** Saves the address somebody pasted out of Teams. */
export async function saveTeamsAddress(
  address: string,
  label: string,
): Promise<{ ok: boolean; message?: string }> {
  const { error, response } = (await getSupabase().functions.invoke('channels', {
    body: { action: 'teams-save', address, label },
  })) as { error: unknown; response?: Response };
  if (!error) return { ok: true };
  const said = await messageFrom(response);
  return { ok: false, message: said ?? MESSAGES.saveProblem };
}

export async function disconnectChannel(kind: ChannelKind): Promise<{ ok: boolean; message?: string }> {
  const { error } = await getSupabase().rpc('disconnect_channel', { p_kind: kind });
  if (!error) return { ok: true };
  return {
    ok: false,
    message: error.message.includes('not_owner') ? MESSAGES.notOwner : MESSAGES.disconnectProblem,
  };
}

export async function setAutoPost(
  kind: ChannelKind,
  on: boolean,
): Promise<{ ok: boolean; message?: string }> {
  const { error } = await getSupabase().rpc('set_channel_auto_post', { p_kind: kind, p_on: on });
  if (!error) return { ok: true };
  return {
    ok: false,
    message: error.message.includes('not_owner') ? MESSAGES.notOwner : MESSAGES.saveProblem,
  };
}

/** Builds the message WITHOUT sending it. Nothing leaves Gyan. */
export async function previewPost(
  meetingId: string,
  kind: ChannelKind,
): Promise<{ ok: true; post: ChannelPostPreview; postingTo: string } | { ok: false; message: string }> {
  const { data, error, response } = (await getSupabase().functions.invoke('channels', {
    body: { action: 'preview', meeting_id: meetingId, kind },
  })) as {
    data?: { post?: ChannelPostPreview; postingTo?: string; message?: string };
    error: unknown;
    response?: Response;
  };
  if (error || !data?.post) {
    const said = await messageFrom(response);
    return { ok: false, message: said ?? data?.message ?? MESSAGES.previewProblem };
  }
  return { ok: true, post: data.post, postingTo: data.postingTo ?? '' };
}

/** Posts it, for real. Only ever called from a button somebody pressed. */
export async function postToChannel(
  meetingId: string,
  kind: ChannelKind,
): Promise<{ ok: boolean; message?: string; postingTo?: string }> {
  const { data, error, response } = (await getSupabase().functions.invoke('channels', {
    body: { action: 'post', meeting_id: meetingId, kind },
  })) as { data?: { postingTo?: string }; error: unknown; response?: Response };
  if (!error) return { ok: true, postingTo: data?.postingTo };
  const said = await messageFrom(response);
  return { ok: false, message: said ?? MESSAGES.postProblem };
}

/** One short line for the Integrations row on the Settings list. */
export function channelSummary(state: ChannelState | undefined): string {
  if (!state) return 'Calendars, Slack and Teams';
  const on: string[] = [];
  if (state.slack.connected) on.push('Slack');
  if (state.teams.connected) on.push('Teams');
  if (on.length === 0) return 'Calendars, Slack and Teams';
  return `Posting to ${on.join(' and ')}`;
}
