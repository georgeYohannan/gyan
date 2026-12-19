/**
 * Real names instead of "Speaker 1".
 *
 * THE TRANSCRIPT IS NEVER REWRITTEN. `transcript_segments.speaker_label` goes on saying
 * "Speaker 0" for ever, and a name is put on when the words are shown and when they are sent to
 * Claude. That is what makes a rename instant, free and undoable -- and it means the recording,
 * the transcript and the note can never end up disagreeing about what was actually said.
 *
 * A name belongs to the NOTE, not the person who typed it, exactly like a highlight: everybody
 * on the account sees it, because it travels into the summary, the export and a shared page.
 */
import { getSupabase } from '@/lib/supabase';

/** label -> real name, for one note. */
export type SpeakerNames = Record<string, string>;

export const MESSAGES = {
  loadFailed: 'Gyan could not load the names for this note.',
  saveFailed: 'Gyan could not save that name. Please try again.',
  empty: 'Please type a name.',
  unknownSpeaker: 'That speaker is not in this transcript.',
  notAllowed: 'Only somebody on this account can rename a speaker.',
} as const;

export function messageForError(message: string | undefined): string {
  const m = message ?? '';
  if (m.includes('not_allowed')) return MESSAGES.notAllowed;
  if (m.includes('empty_name')) return MESSAGES.empty;
  if (m.includes('unknown_speaker')) return MESSAGES.unknownSpeaker;
  return MESSAGES.saveFailed;
}

/** The names somebody has given the speakers on this note. */
export async function getSpeakerNames(meetingId: string): Promise<SpeakerNames> {
  const { data, error } = await getSupabase()
    .from('note_speakers')
    .select('speaker_label, name')
    .eq('meeting_id', meetingId);
  if (error) throw error;
  const out: SpeakerNames = {};
  for (const row of data ?? []) {
    const label = row.speaker_label as string;
    const name = row.name as string;
    if (label && name) out[label] = name;
  }
  return out;
}

/** Names one speaker on one note. Replaces whatever was there before. */
export async function saveSpeakerName(meetingId: string, label: string, name: string): Promise<void> {
  if (name.trim() === '') throw new Error(MESSAGES.empty);
  const { error } = await getSupabase().rpc('save_speaker_name', {
    p_meeting_id: meetingId,
    p_speaker_label: label,
    p_name: name,
  });
  if (error) throw new Error(messageForError(error.message));
}

/** Puts a speaker back to their label. */
export async function clearSpeakerName(meetingId: string, label: string): Promise<void> {
  const { error } = await getSupabase().rpc('clear_speaker_name', {
    p_meeting_id: meetingId,
    p_speaker_label: label,
  });
  if (error) throw new Error(messageForError(error.message));
}

/**
 * The names this account types most often, so the second meeting with the same team is one tap
 * rather than four. These are names SOMEBODY TYPED -- never anything read from a calendar, which
 * Gyan stores none of (see docs/decisions.md).
 */
export async function nameSuggestions(accountId: string): Promise<string[]> {
  const { data, error } = await getSupabase().rpc('speaker_name_suggestions', {
    p_account_id: accountId,
    p_limit: 8,
  });
  if (error) return [];
  return ((data ?? []) as { name: string }[]).map((row) => row.name).filter((name) => name.trim() !== '');
}

/**
 * The people who were invited to this meeting, when Gyan can still find out.
 *
 * NOTHING ABOUT A CALENDAR IS STORED, here or on the server. The names are read live for the
 * length of one request and forgotten; the only thing ever written down is a name somebody then
 * types on a note. That is the promise in Gyan's privacy policy and it is kept by not having a
 * column to break it with.
 *
 * AN EMPTY LIST IS AN ORDINARY ANSWER and the screen treats it as one. There are four everyday
 * reasons for it, none of which is anything the person did wrong: the note did not come from a
 * calendar meeting; it came from a teammate's calendar rather than theirs; the calendar has
 * since been disconnected; or the event has aged out of the service's own retention.
 */
export async function calendarAttendeeNames(meetingId: string): Promise<string[]> {
  try {
    const { data, error } = (await getSupabase().functions.invoke('calendar', {
      body: { action: 'attendees', meeting_id: meetingId },
    })) as { data?: { names?: unknown }; error: { message?: string } | null };
    if (error) return [];
    const names = Array.isArray(data?.names) ? data.names : [];
    return names.filter((name): name is string => typeof name === 'string' && name.trim() !== '');
  } catch {
    return [];
  }
}

/**
 * THE ONE FORMATTER. Every place that draws a speaker goes through this -- the Transcript tab,
 * the mind map's lines-behind-a-topic, the search results, all three export formats and the
 * shared page. Before today the `?? 'Speaker'` fallback was copied into six files with no shared
 * helper, which is exactly how five of them would have been missed.
 */
export function speakerName(label: string | null | undefined, names: SpeakerNames | null | undefined = {}): string {
  const plain = label ?? 'Speaker';
  const named = names?.[plain];
  return named && named.trim() !== '' ? named.trim() : plain;
}

/**
 * Puts real names into words Claude has already written.
 *
 * A summary and its action items hold whatever Claude wrote at the time, so a note summarised
 * before anybody was named still says "Speaker 1". Swapping the labels on the way to the screen
 * is instant and free, and the note offers to write the summary again properly beside it --
 * where `formatTranscript` carries the names and Claude writes natural sentences itself.
 *
 * Matched so that "Speaker 1" inside "Speaker 10" is left alone, with the longest label tried
 * first for the same reason.
 *
 * NOT with `\b`, which was the first attempt and is wrong for a label that does not begin and
 * end with a letter or a digit: `\b` needs a word character on one side, so a label like
 * `A (1)` would never have matched at all. The prefix is CAPTURED and put back instead of being
 * looked behind, because lookbehind is not safe on every version of the engine a phone runs.
 */
export function withNames(text: string, names: SpeakerNames | null | undefined): string {
  // Tolerant of a missing map on purpose: the shared page's names come back from a server
  // answer, and a page served by an older copy of share-view has no `speakers` key at all.
  const labels = Object.keys(names ?? {}).filter((label) => names?.[label]?.trim());
  if (labels.length === 0 || text === '') return text;
  let out = text;
  for (const label of labels.sort((a, b) => b.length - a.length)) {
    const safe = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const name = (names?.[label] ?? label).trim();
    out = out.replace(
      new RegExp(`(^|[^A-Za-z0-9])${safe}(?![A-Za-z0-9])`, 'g'),
      (_match, before: string) => `${before}${name}`,
    );
  }
  return out;
}

/** The same swap over a list of words, for a summary's sections. */
export function listWithNames(items: string[], names: SpeakerNames | null | undefined): string[] {
  if (Object.keys(names ?? {}).length === 0) return items;
  return items.map((item) => withNames(item, names));
}
