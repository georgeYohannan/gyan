/**
 * The follow-up email: asking Claude for a draft, editing it, and sending it.
 *
 * NOTHING IN THIS FILE SENDS ANYTHING UNLESS `sendFollowUp` IS CALLED, and the only thing that
 * calls it is the Send button after a confirm step. There is no automatic path: the `follow-up`
 * server function has no internal-caller door at all, so Gyan itself cannot send one even by
 * mistake.
 *
 * AN ADDRESS IS NEVER AN INPUT. `sendFollowUp` takes user ids; the server turns an id into an
 * address only for a member of the same account, and drops any id that is not on it. That is the
 * same rule, enforced the same way, as the recap email.
 */
import { getSupabase } from '@/lib/supabase';

export const TONES = ['formal', 'friendly', 'brief'] as const;
export type Tone = (typeof TONES)[number];

/** What each tone is called on screen, and the one line saying what it will do. */
export const TONE_LABELS: Record<Tone, { label: string; note: string }> = {
  formal: { label: 'Formal', note: 'Full sentences. "Dear" and "Kind regards".' },
  friendly: { label: 'Friendly', note: 'Warm and plain, the way a colleague writes.' },
  brief: { label: 'Brief', note: 'As short as it can be and still be clear.' },
};

export type Draft = {
  /** The row's own id. A translation of a draft is saved against THIS, not against the note. */
  id: string;
  subject: string;
  body: string;
  tone: Tone;
  language: string;
  edited: boolean;
};

export type Recipient = {
  userId: string;
  email: string;
  name: string;
  role: string;
  language: string;
};

export type SendOutcome = { email: string; name: string; ok: boolean; problem?: string };

export const MESSAGES = {
  draftFailed: 'Gyan could not write a follow-up for this note. Please try again.',
  loadFailed: 'Gyan could not load this draft just now.',
  saveFailed: 'Gyan could not save your changes. Please try again.',
  sendFailed: 'Gyan could not send that email just now.',
  peopleFailed: 'Gyan could not work out who could receive this.',
  nobodyPicked: 'Please choose at least one person to send this to.',
  emptyBody: 'The email is empty. Please write something before sending it.',
} as const;

/** The draft already saved for this note, or undefined when there is none yet. */
export async function getDraft(meetingId: string): Promise<Draft | undefined> {
  const { data, error } = await getSupabase()
    .from('follow_up_drafts')
    .select('id, subject, body, tone, language, edited_at')
    .eq('meeting_id', meetingId)
    .maybeSingle();
  if (error) throw new Error(MESSAGES.loadFailed);
  if (!data) return undefined;
  return {
    id: (data.id as string) ?? '',
    subject: (data.subject as string) ?? '',
    body: (data.body as string) ?? '',
    tone: ((data.tone as Tone) ?? 'friendly') as Tone,
    language: (data.language as string) ?? 'en',
    // Whether these are still Claude's words or the person's. The screen uses it to ask before
    // replacing an edit with a fresh draft.
    edited: data.edited_at !== null && data.edited_at !== undefined,
  };
}

/** Asks Claude for a draft. Replaces whatever draft was there. SENDS NOTHING. */
export async function draftFollowUp(meetingId: string, tone: Tone): Promise<Draft> {
  const { data, error, response } = (await getSupabase().functions.invoke('follow-up', {
    body: { meeting_id: meetingId, mode: 'draft', tone },
  })) as {
    data?: { id?: string; subject?: string; body?: string; language?: string; message?: string };
    error: { message?: string } | null;
    response?: Response;
  };
  if (error || !data?.body) {
    if (response?.status === 429) throw new Error('Too many drafts just now. Please wait a minute.');
    throw new Error(typeof data?.message === 'string' ? data.message : MESSAGES.draftFailed);
  }
  return {
    // The server has just written the row; its id comes back on the next read. Until then the
    // draft cannot be translated, which is correct: there is nothing saved to translate against.
    id: data.id ?? '',
    subject: data.subject ?? '',
    body: data.body,
    tone,
    language: data.language ?? 'en',
    edited: false,
  };
}

/** Saves the person's own edits. Marks the draft as theirs rather than Claude's. */
export async function saveDraft(meetingId: string, subject: string, body: string): Promise<void> {
  const { error } = await getSupabase().rpc('save_follow_up_draft', {
    p_meeting_id: meetingId,
    p_subject: subject,
    p_body: body,
  });
  if (error) throw new Error(MESSAGES.saveFailed);
}

/** Who on this account could receive it. SENDS NOTHING -- this is the preview. */
export async function followUpRecipients(meetingId: string): Promise<Recipient[]> {
  const { data, error } = (await getSupabase().functions.invoke('follow-up', {
    body: { meeting_id: meetingId, mode: 'people' },
  })) as { data?: { recipients?: unknown }; error: { message?: string } | null };
  if (error) throw new Error(MESSAGES.peopleFailed);
  const rows = Array.isArray(data?.recipients) ? data.recipients : [];
  return rows.map((raw) => {
    const row = raw as Record<string, unknown>;
    return {
      userId: String(row.user_id ?? ''),
      email: String(row.email ?? ''),
      name: String(row.name ?? ''),
      role: String(row.role ?? 'member'),
      language: String(row.language ?? 'en'),
    };
  });
}

/**
 * Sends it. THE ONLY THING THAT SENDS ANYTHING.
 *
 * `translated` says whether the words being sent are a translation rather than what was
 * written, so the email can carry the "Translated by AI" label that rule 7 requires.
 */
export async function sendFollowUp(
  meetingId: string,
  recipientUserIds: string[],
  subject: string,
  body: string,
  language: string,
  translated: boolean,
): Promise<{ outcomes: SendOutcome[]; sent: number; failed: number }> {
  if (recipientUserIds.length === 0) throw new Error(MESSAGES.nobodyPicked);
  if (body.trim() === '') throw new Error(MESSAGES.emptyBody);

  const { data, error } = (await getSupabase().functions.invoke('follow-up', {
    body: {
      meeting_id: meetingId,
      mode: 'send',
      recipient_user_ids: recipientUserIds,
      subject,
      body,
      language,
      translated,
    },
  })) as {
    data?: { outcomes?: unknown; sent?: number; failed?: number; message?: string };
    error: { message?: string } | null;
  };
  if (error || !data?.outcomes) {
    throw new Error(typeof data?.message === 'string' ? data.message : MESSAGES.sendFailed);
  }
  const outcomes = (data.outcomes as SendOutcome[]) ?? [];
  return {
    outcomes,
    sent: data.sent ?? outcomes.filter((one) => one.ok).length,
    failed: data.failed ?? outcomes.filter((one) => !one.ok).length,
  };
}
