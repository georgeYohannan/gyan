/**
 * Share links: showing one note, read only, to somebody who has no Gyan login.
 *
 * WHAT THIS FILE DOES NOT DECIDE. It does not decide what a shared page shows. That lives in
 * one SQL function, `read_share_link`, which the app cannot even call -- see the top of
 * supabase/migrations/20261216100000_highlights_and_sharing.sql. This file makes links, lists
 * them and turns them off, and that is all.
 */
import { getSupabase } from '@/lib/supabase';

export type ShareLink = {
  id: string;
  token: string;
  includeTranscript: boolean;
  expiresAt: string;
  revokedAt: string | null;
  viewCount: number;
  lastViewedAt: string | null;
  createdAt: string;
};

export type SharingSettings = {
  accountId: string;
  isOwner: boolean;
  /** False when the owner has switched link sharing off for the whole account. */
  allowed: boolean;
};

/** How long a new link lasts when nobody chooses. A week: long enough to read, short enough to forget. */
export const DEFAULT_DAYS = 7;

/** The lengths offered on the screen. A year is the longest the database will accept. */
export const EXPIRY_CHOICES = [
  { days: 1, label: '1 day' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
] as const;

export const MESSAGES = {
  problem: 'Gyan could not make that link. Check your internet and try again.',
  sharingOff: 'Link sharing is switched off for this account. The account owner can turn it back on in Settings, Data and privacy.',
  notYours: 'Only the person who made a note, or the account owner, can share it.',
  notReady: 'There is nothing to share until this note is finished and has a summary.',
  revokeProblem: 'Gyan could not turn that link off. Check your internet and try again.',
  /** What the dialog says above the tick box, because a live database check proved it true. */
  highlightsTravel: 'Anything you have highlighted is shown even when the transcript is hidden, because a highlight quotes it.',
  openProblem: 'Gyan could not open this link just now. Check your internet and try again.',
} as const;

/** Is this link working right now? The database decides again when it is opened; this is for the screen. */
export function isLive(link: ShareLink, now: Date = new Date()): boolean {
  if (link.revokedAt) return false;
  return new Date(link.expiresAt).getTime() > now.getTime();
}

/** Why a link is not working, in one word, or undefined when it is. */
export function deadReason(link: ShareLink, now: Date = new Date()): 'turned_off' | 'expired' | undefined {
  if (link.revokedAt) return 'turned_off';
  if (new Date(link.expiresAt).getTime() <= now.getTime()) return 'expired';
  return undefined;
}

/** The full address somebody opens. `base` is where the app is being served from. */
export function shareUrl(base: string, token: string): string {
  return `${base.replace(/\/+$/, '')}/s/${token}`;
}

function rowToLink(row: Record<string, unknown>): ShareLink {
  return {
    id: row.id as string,
    token: row.token as string,
    includeTranscript: !!row.include_transcript,
    expiresAt: row.expires_at as string,
    revokedAt: (row.revoked_at as string | null) ?? null,
    viewCount: (row.view_count as number) ?? 0,
    lastViewedAt: (row.last_viewed_at as string | null) ?? null,
    createdAt: row.created_at as string,
  };
}

/** Every link ever made for one note, newest first, turned-off ones included. */
export async function listShareLinks(meetingId: string): Promise<ShareLink[]> {
  const { data, error } = await getSupabase()
    .from('share_links')
    .select('id, token, include_transcript, expires_at, revoked_at, view_count, last_viewed_at, created_at')
    .eq('meeting_id', meetingId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map(rowToLink);
}

/** Makes one. `days` is how long it should last. */
export async function createShareLink(input: {
  meetingId: string;
  includeTranscript: boolean;
  days: number;
}): Promise<ShareLink> {
  const expires = new Date(Date.now() + input.days * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await getSupabase().rpc('create_share_link', {
    p_meeting_id: input.meetingId,
    p_include_transcript: input.includeTranscript,
    p_expires_at: expires,
  });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown>;
  return {
    id: row.id as string,
    token: row.token as string,
    includeTranscript: !!row.include_transcript,
    expiresAt: row.expires_at as string,
    revokedAt: null,
    viewCount: 0,
    lastViewedAt: null,
    createdAt: new Date().toISOString(),
  };
}

/** Turns one off. It stops working at once, for everybody holding it. */
export async function revokeShareLink(id: string): Promise<void> {
  const { error } = await getSupabase().rpc('revoke_share_link', { p_id: id });
  if (error) throw error;
}

/** The account switch. Any member may read it; only the owner may change it. */
export async function getSharingSettings(): Promise<SharingSettings> {
  const { data, error } = await getSupabase().rpc('get_sharing_settings');
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
  if (!row) throw new Error('no_account');
  return {
    accountId: row.account_id as string,
    isOwner: !!row.is_owner,
    allowed: !!row.sharing_allowed,
  };
}

/** Changes the account switch. Owner only; the database refuses anybody else. */
export async function saveSharingAllowed(allowed: boolean): Promise<boolean> {
  const { data, error } = await getSupabase().rpc('save_sharing_settings', { p_allowed: allowed });
  if (error) throw error;
  return !!data;
}

// ---------------------------------------------------------------------------
// Reading a shared note, from the page behind the link.
// ---------------------------------------------------------------------------

/**
 * What a shared page is given.
 *
 * NOTE WHAT IS NOT HERE: no note id, no account id, no file path, nobody's name, no mind map
 * and no chat. The database decides that, not this type -- but the type is written to match so
 * that adding a field here without adding it there is obviously wrong.
 */
export type SharedNote = {
  includeTranscript: boolean;
  note: {
    title: string | null;
    created_at: string;
    spoken_language: string | null;
    duration_seconds: number | null;
  };
  summary: {
    language: string;
    overview: string | null;
    /** The note's sections, in its template's order. Read through sharedSections, never direct. */
    sections: { key?: string; heading: string; items: string[] }[] | null;
    /** Which template wrote it, so the page can say so. */
    template_name: string | null;
    // The three old keys are still sent, so a page served by an older copy of the app works.
    key_points: string[] | null;
    decisions: string[] | null;
    open_questions: string[] | null;
  } | null;
  actionItems: { text: string; owner_name: string | null; due_text: string | null; done: boolean }[];
  highlights: { quote: string; note: string | null; start_ms: number }[];
  /**
   * The names the owner typed on the note, so the page says "Priya" in the summary and in the
   * transcript below it rather than one of each. The owner's own words about their own meeting,
   * like a highlight's note -- the share dialog says so before a link is made.
   */
  speakers: Record<string, string>;
  /** Null when the owner hid it. Not an empty list: nothing was read. */
  transcript: { speaker_label: string | null; start_ms: number; text: string }[] | null;
};

/**
 * The shared summary's sections. The same fallback the app and the SQL both use: a note written
 * before templates existed has its words in the three old keys and is shown under the headings
 * it has always had.
 */
export function sharedSections(summary: SharedNote['summary']): { heading: string; items: string[] }[] {
  if (!summary) return [];
  if (summary.sections && summary.sections.length > 0) {
    return summary.sections.map((one) => ({ heading: one.heading, items: one.items ?? [] }));
  }
  return [
    { heading: 'Key points', items: summary.key_points ?? [] },
    { heading: 'Decisions', items: summary.decisions ?? [] },
    { heading: 'Open questions', items: summary.open_questions ?? [] },
  ];
}

/** The ways a link can fail to open. The server picks one; anything else is read as not_found. */
export const FAIL_REASONS = ['not_found', 'expired', 'turned_off', 'problem'] as const;
export type FailReason = (typeof FAIL_REASONS)[number];

export type SharedResult = { ok: true; shared: SharedNote } | { ok: false; reason: FailReason; message: string };

/**
 * Opens one shared note by its token.
 *
 * Works with nobody signed in, which is the whole point: `share-view` is deployed with
 * `--no-verify-jwt` and the token in the address is the only identity there is.
 */
export async function readSharedNote(token: string): Promise<SharedResult> {
  try {
    const { data, error } = await getSupabase().functions.invoke('share-view', { body: { token } });
    if (error) {
      return { ok: false, reason: 'problem', message: MESSAGES.openProblem };
    }
    const answer = data as Record<string, unknown> | null;
    if (!answer || answer.ok !== true) {
      const said = String(answer?.reason ?? '');
      const reason = FAIL_REASONS.includes(said as FailReason) ? (said as FailReason) : 'not_found';
      return {
        ok: false,
        reason,
        message: typeof answer?.message === 'string' ? answer.message : MESSAGES.openProblem,
      };
    }
    return {
      ok: true,
      shared: {
        includeTranscript: !!answer.include_transcript,
        note: answer.note as SharedNote['note'],
        summary: (answer.summary as SharedNote['summary']) ?? null,
        actionItems: (answer.action_items as SharedNote['actionItems']) ?? [],
        highlights: (answer.highlights as SharedNote['highlights']) ?? [],
        speakers: (answer.speakers as Record<string, string>) ?? {},
        transcript: (answer.transcript as SharedNote['transcript']) ?? null,
      },
    };
  } catch {
    return { ok: false, reason: 'problem', message: MESSAGES.openProblem };
  }
}
