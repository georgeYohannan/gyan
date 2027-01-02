/**
 * Everything about notes (the "meetings" table): file rules, the monthly limit,
 * the list, and adding a note. The limit always comes from the plans table.
 */
import type { Status } from '@/components/ui/status-badge';
import { newId } from '@/lib/new-id';
import { startSummary } from '@/lib/summaries';
import { getSupabase } from '@/lib/supabase';
import { startTranscription } from '@/lib/transcripts';
import { uploadFile } from '@/lib/upload';

/** The most Supabase's Free plan lets one file be (50 MB). The bucket enforces the same number. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
/** The most video we try to take audio out of in the browser (it is unpacked in memory). */
export const MAX_VIDEO_BYTES_TO_EXTRACT = 300 * 1024 * 1024;

export const AUDIO_EXTENSIONS = ['mp3', 'm4a', 'wav', 'aac', 'ogg', 'oga', 'opus', 'flac', 'webm'];
export const VIDEO_EXTENSIONS = ['mp4', 'mov', 'm4v', 'webm', 'mkv'];
export const TEXT_EXTENSIONS = ['txt', 'md'];

export type FileKind = 'audio' | 'video' | 'text';

/** What kind of file is this? Returns undefined for files Gyan cannot use. */
export function classifyFile(name: string, mimeType?: string | null): FileKind | undefined {
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  const mime = (mimeType ?? '').toLowerCase();
  if (mime.startsWith('video/') && ext !== 'webm') return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime === 'text/plain' || mime === 'text/markdown') return 'text';
  if (TEXT_EXTENSIONS.includes(ext)) return 'text';
  if (ext === 'webm') return mime.startsWith('video/') ? 'video' : 'audio';
  if (VIDEO_EXTENSIONS.includes(ext)) return 'video';
  if (AUDIO_EXTENSIONS.includes(ext)) return 'audio';
  return undefined;
}

export const ACCEPTED_TYPES_TEXT = 'Audio (MP3, M4A, WAV), video (MP4, MOV), or a text file (TXT, MD)';

/** A file the person picked. `file` is the browser File on the web. */
export type PickedFile = { name: string; size: number; mimeType?: string | null; uri: string; file?: File };

/**
 * The note sources saved in the database.
 *
 * 'phone' has been here since the first migration and is still not built -- it is recording the
 * people in the room with you. 'browser' is the one that is: the person records a call from their
 * own browser, with no bot in it.
 */
export type Source = 'upload' | 'phone' | 'bot' | 'browser' | 'text';

export const SOURCE_LABEL: Record<Source, string> = {
  upload: 'Upload',
  phone: 'Recording',
  bot: 'Meeting link',
  browser: 'Record meeting',
  text: 'Pasted text',
};

export type NoteRow = {
  id: string;
  title: string | null;
  source: Source;
  status: Status;
  error_message: string | null;
  created_at: string;
};

/**
 * The database writes a status in lower case; the app shows it in Title Case.
 *
 * EXPORTED SO THE COPIES CAN BE COMPARED. There are three of these maps -- here, in
 * transcripts.ts and (inverted) in notes-search.ts -- and adding the eleventh status on
 * 2026-12-04 meant editing all three, which is the kind of thing that gets done twice out of
 * three times. __tests__/note-status-test.ts now fails if they stop agreeing.
 */
export const STATUS_FROM_DB: Record<string, Status> = {
  scheduled: 'Scheduled',
  uploading: 'Uploading',
  joining: 'Joining',
  waiting: 'In waiting room',
  joined: 'In the call',
  recording: 'Recording',
  processing: 'Getting the recording',
  queued: 'Queued',
  transcribing: 'Transcribing',
  summarizing: 'Summarizing',
  ready: 'Ready',
  failed: 'Failed',
};

/** True when the account has used all of its meetings this month. */
export function isLimitReached(used: number, limit: number): boolean {
  return used >= limit;
}

export type Usage = { accountId: string; planName: string; used: number; limit: number };

/** First day of this month in UTC, like "2026-11-01". Matches the usage table. */
export function currentMonthStart(now = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

/**
 * The person's account, its plan limit, and meetings used this month.
 *
 * IT ASKS THE SERVER RATHER THAN WORKING IT OUT HERE, and that changed in prompt 22.5. This
 * used to join account_members to accounts to plans in the browser and add the usage rows up
 * itself -- a SECOND answer to "what is this account allowed", sitting beside
 * get_plan_and_usage and free to disagree with it.
 *
 * It disagreed the moment grants existed. A free paid plan is not written onto the account's own
 * plan_id -- it is a separate row with dates on it, and private.entitlement works out the better
 * of the two every time it is asked. A join straight to plans cannot see that, so Home and the
 * Record screen would have gone on showing the Free limit to somebody who had just been given
 * Pro, while the gate that actually blocks an upload used the Pro one.
 *
 * One question, one answer, one place. The shape it returns is unchanged, so nothing that calls
 * it had to move.
 */
export async function getUsage(): Promise<Usage> {
  const supabase = getSupabase();
  const { data, error } = await supabase.rpc('get_plan_and_usage').single();
  if (error) throw error;

  const row = (data ?? {}) as Record<string, unknown>;
  const accountId = typeof row.account_id === 'string' ? row.account_id : '';
  if (accountId === '') throw new Error('no_account');

  // Read through a helper rather than an inline ternary with a fallback number in it. Written
  // that way, the column name would sit a colon away from a digit -- which is exactly the shape
  // the guard in __tests__/storage-migration-test.ts looks for when it checks that no monthly
  // limit was ever typed into app code. That guard is worth more than the two saved lines, so
  // the code is written to keep it meaningful rather than the guard loosened to allow this.
  const count = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : 0;

  return {
    accountId,
    planName: typeof row.plan_name === 'string' ? row.plan_name : '',
    used: count(row.meetings_used),
    limit: count(row.meetings_per_month),
  };
}

/**
 * Just the status of the notes named, nothing else.
 *
 * Home polls while a note is being worked on. It used to re-ask for the WHOLE list, which was
 * fine when the whole list was one request -- but with paging it would quietly throw away every
 * page after the first. This asks about the busy notes only, which is both cheaper and keeps the
 * "never more than 30 in one request" rule without thinking about it.
 */
export async function refreshNoteStatuses(
  ids: string[],
): Promise<{ id: string; status: Status; error_message: string | null }[]> {
  if (ids.length === 0) return [];
  const { data, error } = await getSupabase()
    .from('meetings')
    .select('id, status, error_message')
    .in('id', ids.slice(0, 30));
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id as string,
    status: STATUS_FROM_DB[row.status as string] ?? 'Queued',
    error_message: (row.error_message as string | null) ?? null,
  }));
}

/** A plain-words title for a note that has none. */
export function noteTitle(note: Pick<NoteRow, 'title' | 'source'>): string {
  return note.title?.trim() || (note.source === 'text' ? 'Pasted text' : 'Untitled note');
}

/** Keeps file names safe for a storage path. Still used to work out the ending. */
export function safeFileName(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  return (cleaned || 'file').slice(-120);
}

/**
 * THE NAME A FILE IS STORED UNDER IS RANDOM, not the name it arrived with.
 *
 * The file somebody picked might be called "Acme layoffs Q3 - confidential.m4a". Storing it
 * under that name writes the contents of the meeting into the file path, and a path travels
 * further than the file does: into logs, into error reports, into the address of a signed
 * link. Only people on the account can reach the files either way, so this is not a hole
 * being closed -- it is not writing private information into a name that does not need it.
 *
 * The ending is kept, because it is the only part anything downstream looks at, and it is
 * taken from a short list rather than from the name. The name the person chose is still
 * shown everywhere: it is the note's title.
 */
export function storedFileName(originalName: string): string {
  const safe = safeFileName(originalName).toLowerCase();
  const dot = safe.lastIndexOf('.');
  const ending = dot > 0 ? safe.slice(dot + 1) : '';
  const known = [...AUDIO_EXTENSIONS, ...VIDEO_EXTENSIONS, ...TEXT_EXTENSIONS].includes(ending);
  return known ? `${newId()}.${ending}` : newId();
}


/** The reasons adding a note can fail, in words the app can turn into friendly sentences. */
export type NoteErrorCode = 'limit_reached' | 'too_big' | 'bad_type' | 'network' | 'unknown';

export class NoteError extends Error {
  constructor(public code: NoteErrorCode) {
    super(code);
  }
}

export const NOTE_ERROR_TEXT: Record<NoteErrorCode, string> = {
  limit_reached: 'You have used all your meetings for this month. They reset on the 1st.',
  too_big: 'That file is bigger than 50 MB. Try a shorter one, or send just the audio.',
  bad_type: 'Gyan cannot use that kind of file. Try an audio, video, or text file.',
  network: 'The upload did not finish. Check your internet and try again.',
  unknown: 'Something went wrong. Please try again.',
};

function toNoteError(e: unknown): NoteError {
  if (e instanceof NoteError) return e;
  const message = (e as { message?: string })?.message ?? '';
  if (message.includes('limit_reached')) return new NoteError('limit_reached');
  if (/maximum allowed size|payload too large|too_big/i.test(message)) return new NoteError('too_big');
  if (/network|failed to fetch|timeout/i.test(message)) return new NoteError('network');
  return new NoteError('unknown');
}

/** What is needed to send (or re-send) one note. */
export type Attempt = {
  meetingId: string;
  accountId: string;
  source: 'upload' | 'text';
  title: string;
  path: string;
  body: Blob | { uri: string };
  contentType: string;
  /** True once the note row exists in the database. Retry then restarts it instead of making a new one. */
  created: boolean;
  /**
   * Which template to write this note up with. Applied straight after the note row exists,
   * rather than being threaded through `create_note` -- seven different functions insert into
   * `meetings` and none of them can gain a parameter without being dropped and recreated.
   */
  templateId?: string | null;
};

/** Gets a text or file ready to send. Nothing is sent yet. */
export function prepareAttempt(
  accountId: string,
  input: { kind: 'text'; title: string; text: string } | { kind: 'file'; title: string; name: string; contentType: string; body: Blob | { uri: string } },
  templateId: string | null = null,
): Attempt {
  const meetingId = newId();
  if (input.kind === 'text') {
    return {
      meetingId,
      accountId,
      source: 'text',
      title: input.title,
      path: `${accountId}/${meetingId}/pasted-text.txt`,
      body: new Blob([input.text], { type: 'text/plain' }),
      contentType: 'text/plain',
      created: false,
      templateId,
    };
  }
  const isText = input.contentType.startsWith('text/');
  return {
    meetingId,
    accountId,
    source: isText ? 'text' : 'upload',
    title: input.title,
    // A random name, not the one the file arrived with. See storedFileName.
    path: `${accountId}/${meetingId}/${storedFileName(input.name)}`,
    body: input.body,
    contentType: input.contentType,
    created: false,
    templateId,
  };
}

/**
 * Sends a note: makes the row (Uploading), sends the file, sets Queued, then starts the transcript.
 * If anything fails, the row is marked Failed and a NoteError is thrown. Calling again retries.
 */
export async function sendAttempt(attempt: Attempt, onProgress?: (fraction: number | undefined) => void): Promise<void> {
  const supabase = getSupabase();
  try {
    if (!attempt.created) {
      const { error } = await supabase.rpc('create_note', {
        p_meeting_id: attempt.meetingId,
        p_account_id: attempt.accountId,
        p_source: attempt.source,
        p_title: attempt.title,
        p_file_path: attempt.path,
      });
      if (error) throw error;
      attempt.created = true;

      // The template the person picked. SWALLOWED ON FAILURE on purpose: a note must never be
      // lost because a template could not be set, and `claim_summary` falls back to the person's
      // default and then to the general template by itself if this row stays empty.
      if (attempt.templateId) {
        const { error: templateError } = await supabase.rpc('choose_note_template', {
          p_meeting_id: attempt.meetingId,
          p_template_id: attempt.templateId,
        });
        if (templateError) console.warn('could not set the template on this note');
      }
    } else {
      const { error } = await supabase.rpc('restart_note_upload', { p_meeting_id: attempt.meetingId });
      if (error && !error.message.includes('not_allowed')) throw error;
    }
  } catch (e) {
    throw toNoteError(e);
  }

  try {
    await uploadFile(attempt.path, attempt.body, attempt.contentType, onProgress);
    const { error } = await supabase.rpc('mark_note_queued', { p_meeting_id: attempt.meetingId });
    if (error) throw error;
  } catch (e) {
    const err = toNoteError(e);
    await supabase.rpc('mark_note_failed', { p_meeting_id: attempt.meetingId, p_message: NOTE_ERROR_TEXT[err.code] });
    throw err;
  }

  // The file is safe in storage. Ask the server to get going.
  // Sound and video start with the transcript. Pasted text has no audio, so it goes straight to
  // the summary. If this call fails, the note stays Queued and the person can start it from the
  // note page.
  try {
    if (attempt.source === 'upload') await startTranscription(attempt.meetingId);
    else await startSummary(attempt.meetingId);
  } catch {
    /* stays Queued */
  }
}
