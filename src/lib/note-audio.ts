/**
 * Playing a note's recording back, in step with its transcript.
 *
 * THE LINK IS SHORT-LIVED AND IS RENEWED WHILE YOU LISTEN. The recording sits in a private
 * bucket, so playing it needs a signed address. Ten minutes is deliberate -- it is the same
 * number `supabase/functions/transcribe/settings.ts` hands Deepgram, and a link that leaks is
 * then worth very little. But ten minutes is shorter than a meeting, so a link that is simply
 * made once would stop working half way through the thing it was made for. `RENEW_AFTER_MS`
 * is what stops that: the player asks for a fresh address at eight minutes, puts the player
 * back where it was, and carries on.
 *
 * NO SERVER FUNCTION IS INVOLVED. The `Read files of own accounts` storage rule, written in
 * 20261117100000_notes_storage_and_create_note.sql, already lets a signed-in person sign a
 * path inside their own account -- so the app does it under the person's own login and the
 * database rules decide, exactly as they do for every other read.
 */
import { VIDEO_EXTENSIONS } from '@/lib/notes';
import { getSupabase } from '@/lib/supabase';
import type { NoteDetail, TranscriptLine } from '@/lib/transcripts';

/** The bucket every note's file lives in. */
const BUCKET = 'notes-files';

/** How long a playing address lasts. Ten minutes, the same as the transcription link. */
export const SIGNED_LINK_SECONDS = 600;

/**
 * When to ask for a fresh address: two minutes before the old one lapses.
 *
 * Not at the last second. A phone on a poor connection can take a while to answer, and the
 * gap is what stops a listener hearing the recording stop dead.
 */
export const RENEW_AFTER_MS = (SIGNED_LINK_SECONDS - 120) * 1000;

/** The speeds the one speed button cycles through. */
export const SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
export type Speed = (typeof SPEEDS)[number];

/** How far the back and forward buttons jump. */
export const SKIP_SECONDS = 15;

/**
 * Statuses where the recording has arrived and can be played.
 *
 * A bot note has no file at all until its call has ended, and a note still uploading has only
 * part of one. `Failed` is in the list on purpose: a note that failed while writing its
 * summary still has a perfectly good recording, and so does one whose transcript came out in
 * the wrong language -- which is exactly when somebody wants to listen for themselves.
 */
const PLAYABLE_STATUSES = ['Queued', 'Transcribing', 'Summarizing', 'Ready', 'Failed'];

/** The extension of a stored path, lower case and without the dot. '' when there is none. */
function extensionOf(path: string): string {
  const name = path.split('/').pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
}

/**
 * Is this file a video?
 *
 * Only an upload can ever be one: everything Gyan records itself is audio. `webm` is in both
 * lists and a browser recording is a `.webm` holding sound only, so the source decides first
 * and the extension second. It changes one line of wording, not what is played -- a video is
 * played as sound either way, because this is a player for listening to a meeting again.
 */
export function isVideoFile(note: Pick<NoteDetail, 'source' | 'file_path'>): boolean {
  if (note.source !== 'upload' || !note.file_path) return false;
  return VIDEO_EXTENSIONS.includes(extensionOf(note.file_path));
}

/**
 * The path to play for a note, or null when there is nothing to play.
 *
 * Pasted text has a file -- its own words -- and it is not a recording, so it is refused here
 * rather than handed to a player that would fail to load it.
 */
export function audioPathFor(note: Pick<NoteDetail, 'source' | 'status' | 'file_path'>): string | null {
  if (note.source === 'text') return null;
  if (!note.file_path) return null;
  if (!PLAYABLE_STATUSES.includes(note.status)) return null;
  if (TEXT_LIKE.includes(extensionOf(note.file_path))) return null;
  return note.file_path;
}

/** A text file uploaded as a note is not a recording either. */
const TEXT_LIKE = ['txt', 'md'];

/** A fresh playing address for one path. Throws if the database refuses, which is the answer. */
export async function signAudioLink(path: string): Promise<string> {
  const { data, error } = await getSupabase().storage.from(BUCKET).createSignedUrl(path, SIGNED_LINK_SECONDS);
  if (error) throw error;
  if (!data?.signedUrl) throw new Error('no_signed_url');
  return data.signedUrl;
}

/**
 * Which transcript line is being spoken at this moment.
 *
 * The LAST line that started at or before the moment, rather than only a line whose end has
 * not passed. Transcripts have gaps -- a pause, a cough, somebody thinking -- and during one
 * of those the honest answer is "the last thing said", not "nothing". Leaving the line lit
 * through a pause also stops the highlight flickering off and on through a conversation.
 *
 * Binary search, because this runs four times a second and an hour-long meeting is a few
 * thousand lines.
 */
export function lineAtMs(lines: TranscriptLine[], ms: number): string | undefined {
  if (lines.length === 0) return undefined;
  if (ms < lines[0].start_ms) return undefined;
  let low = 0;
  let high = lines.length - 1;
  let found = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].start_ms <= ms) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return lines[found].id;
}

/** The next speed in the cycle. 2 goes back round to 0.75. */
export function nextSpeed(current: number): Speed {
  const at = SPEEDS.indexOf(current as Speed);
  return SPEEDS[(at + 1) % SPEEDS.length];
}

/** "0:42". Seconds, not milliseconds, because that is what a player counts in. */
export function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** Keeps a seek inside the recording. A negative time throws on some platforms. */
export function clamp(seconds: number, duration: number): number {
  if (!Number.isFinite(seconds)) return 0;
  const end = Number.isFinite(duration) && duration > 0 ? duration : Number.MAX_SAFE_INTEGER;
  return Math.min(Math.max(seconds, 0), end);
}

export const MESSAGES = {
  /** Shown when a seek or a load failed because the address had lapsed. */
  linkTimedOut: 'That playing link timed out. Press play to start it again.',
  cannotPlay: 'Gyan could not play this recording.',
  soundOnly: 'This note is a video. Gyan plays the sound only.',
} as const;
