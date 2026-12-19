/**
 * Reading one note and its transcript, and asking the server function to make the transcript.
 * The Deepgram key is never here. It lives only on the server.
 */
import type { Status } from '@/components/ui/status-badge';
import type { Source } from '@/lib/notes';
import { getSupabase } from '@/lib/supabase';

export type NoteDetail = {
  id: string;
  title: string | null;
  source: Source;
  status: Status;
  error_message: string | null;
  created_at: string;
  spoken_language: string | null;
  duration_seconds: number | null;
  /** Where the file sits in the private bucket. Pasted text keeps its words there too. */
  file_path: string | null;
  /** Which workspace owns it. Needed for anything that asks about the account, like the names
   * this account has given speakers before. */
  account_id: string;
};

export type TranscriptLine = {
  id: string;
  speaker_label: string | null;
  start_ms: number;
  end_ms: number;
  text: string;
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

/** One note, or undefined when it does not exist (or is not the person's). */
export async function getNote(id: string): Promise<NoteDetail | undefined> {
  const { data, error } = await getSupabase()
    .from('meetings')
    .select('id, title, source, status, error_message, created_at, spoken_language, duration_seconds, file_path, account_id')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return undefined;
  return { ...data, status: STATUS_FROM_DB[data.status as string] ?? 'Queued' } as NoteDetail;
}

/** The transcript lines of a note, in time order. */
export async function listSegments(meetingId: string): Promise<TranscriptLine[]> {
  const { data, error } = await getSupabase()
    .from('transcript_segments')
    .select('id, speaker_label, start_ms, end_ms, text')
    .eq('meeting_id', meetingId)
    .order('start_ms', { ascending: true });
  if (error) throw error;
  return (data ?? []) as TranscriptLine[];
}

/** 65000 -> "1:05". 3725000 -> "1:02:05". */
export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Asks the server to start the transcript. Resolves when the server has accepted the job. */
export async function startTranscription(meetingId: string): Promise<void> {
  const { error, response } = (await getSupabase().functions.invoke('transcribe', { body: { meeting_id: meetingId } })) as {
    error: { message?: string } | null;
    response?: Response;
  };
  if (!error) return;
  // 409 means it already started (for example a double tap). That is fine.
  if (response?.status === 409) return;
  throw new Error(error.message ?? 'transcribe_failed');
}

/**
 * Listens to the recording again, in a language somebody has named.
 *
 * This is the whole of "Transcribe again as Malayalam". It costs money and it throws away the
 * summary, the action items and every translation of this note, so the screen asks first.
 *
 * A 409 is NOT swallowed here, unlike above. On the ordinary path a double tap means the job is
 * already running and there is nothing to say. Here it means the note is not in a state that can
 * be done again -- somebody else started one, or it is mid-flight -- and the person is owed that.
 */
export async function transcribeAgain(meetingId: string, language: string): Promise<void> {
  const { error } = (await getSupabase().functions.invoke('transcribe', {
    body: { meeting_id: meetingId, language },
  })) as { error: { message?: string } | null };
  if (error) throw new Error(error.message ?? 'transcribe_failed');
}
