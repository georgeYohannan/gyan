// Cutting a note into passages of about a minute and a half, ready to be embedded.
// Pure code, so Jest can test the cutting without ever calling anything.

import { MAX_CHUNK_CHARS, MAX_CHUNKS_PER_NOTE, TARGET_SECONDS } from './settings.ts';

/** A transcript line, as it comes out of the database. */
export type Line = { id: string; speaker_label: string | null; start_ms: number; end_ms: number; text: string };

/** One passage, ready to embed and to save. */
export type Chunk = {
  idx: number;
  start_ms: number;
  end_ms: number;
  /** The one person speaking, when it was one person. Null when the passage covers several. */
  speaker_label: string | null;
  /** The line this passage starts at, which is what opens a note at a moment. */
  first_segment_id: string | null;
  text: string;
};

/**
 * Cuts text into numbered paragraphs.
 *
 * IMPORTANT: this is copied word for word from src/lib/passages.ts, and lives in FOUR places
 * now -- the app, the chat function, the translate function and here. Supabase deploys each
 * function folder on its own, so sharing one copy across folders is a deploy risk for no gain.
 * `__tests__/passages-test.ts` reads all four and fails if they ever cut text differently,
 * which matters here because a passage's id is what a search result uses to open a note at a
 * paragraph: two copies that disagree would send somebody to the wrong one.
 */
export function splitPassages(raw: string): { id: string; text: string }[] {
  const text = raw.replace(/\r\n/g, '\n').trim();
  if (text === '') return [];

  let chunks = text.split(/\n\s*\n+/);
  if (chunks.length === 1) chunks = text.split(/\n+/);

  return chunks
    .map((c) => c.trim())
    .filter((c) => c !== '')
    .map((c, i) => ({ id: `p${i + 1}`, text: c }));
}

/** One line, written the way a passage reads it: who said it, then what they said. */
function asSpoken(line: Line): string {
  const words = line.text.trim();
  if (words === '') return '';
  return line.speaker_label ? `${line.speaker_label}: ${words}` : words;
}

/**
 * Cuts a transcript into passages of about TARGET_SECONDS of speech.
 *
 * WHY NOT ONE LINE PER PASSAGE, which would be simpler and would make every citation exact.
 * Because half the lines in a real meeting are "yes", "right" and "can you hear me", and a
 * passage of those embedded on its own is noise that will match any question about agreement.
 * A minute and a half is long enough that a passage is about something.
 *
 * WHY NOT A FIXED NUMBER OF WORDS, which is what most of the world does. Because Gyan has the
 * times, and a passage that starts where somebody started talking can be opened at that moment
 * in the transcript. Cutting mid-sentence would make the jump land in the middle of a thought.
 *
 * A passage is closed when the next line would take it past the time or the character limit,
 * and never in the middle of a line.
 */
export function cutIntoChunks(lines: Line[]): Chunk[] {
  const out: Chunk[] = [];
  let current: Line[] = [];

  const close = () => {
    if (current.length === 0) return;
    const text = current.map(asSpoken).filter((t) => t !== '').join('\n');
    if (text.trim() !== '') {
      const speakers = new Set(current.map((l) => l.speaker_label ?? ''));
      out.push({
        idx: out.length,
        start_ms: current[0].start_ms,
        end_ms: current[current.length - 1].end_ms,
        // Named only when one person held the whole passage. Half a name is worse than none:
        // a passage covering three people labelled with the first of them says something untrue.
        speaker_label: speakers.size === 1 ? (current[0].speaker_label ?? null) : null,
        first_segment_id: current[0].id,
        text,
      });
    }
    current = [];
  };

  for (const line of lines) {
    if (line.text.trim() === '') continue;
    if (out.length >= MAX_CHUNKS_PER_NOTE) break;

    if (current.length > 0) {
      const spanMs = Math.max(0, line.end_ms - current[0].start_ms);
      const soFar = current.map(asSpoken).join('\n').length;
      const tooLong = spanMs > TARGET_SECONDS * 1000;
      const tooBig = soFar + asSpoken(line).length > MAX_CHUNK_CHARS;
      if (tooLong || tooBig) close();
    }
    current.push(line);
  }
  close();

  return out.slice(0, MAX_CHUNKS_PER_NOTE);
}

/**
 * Cuts a pasted-text note into passages: one per paragraph.
 *
 * A pasted note has no times, so every passage says 0 and carries the paragraph id that the
 * Transcript tab already uses to show and highlight it. Those ids are why `chunks.first_segment_id`
 * is text rather than a uuid.
 */
export function cutTextIntoChunks(raw: string): Chunk[] {
  const paragraphs = splitPassages(raw).slice(0, MAX_CHUNKS_PER_NOTE);
  const out: Chunk[] = [];

  for (const p of paragraphs) {
    // A single very long paragraph is cut at the character limit rather than sent whole, on
    // sentence endings where there are any, so a passage is still about one thing.
    for (const piece of cutLongText(p.text)) {
      out.push({
        idx: out.length,
        start_ms: 0,
        end_ms: 0,
        speaker_label: null,
        first_segment_id: p.id,
        text: piece,
      });
      if (out.length >= MAX_CHUNKS_PER_NOTE) return out;
    }
  }
  return out;
}

/** Breaks one over-long paragraph into pieces, preferring to break after a sentence. */
function cutLongText(text: string): string[] {
  if (text.length <= MAX_CHUNK_CHARS) return [text];
  const out: string[] = [];
  let rest = text;
  while (rest.length > MAX_CHUNK_CHARS) {
    const window = rest.slice(0, MAX_CHUNK_CHARS);
    const sentence = Math.max(window.lastIndexOf('. '), window.lastIndexOf('! '), window.lastIndexOf('? '));
    const space = window.lastIndexOf(' ');
    const at = sentence > MAX_CHUNK_CHARS / 2 ? sentence + 1 : space > MAX_CHUNK_CHARS / 2 ? space : MAX_CHUNK_CHARS;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest !== '') out.push(rest);
  return out;
}

/**
 * Roughly how many tokens a passage is, for Ask's "will these fit in one request" sum.
 *
 * Deliberately a rough guess and not a real count: a real count means a round trip to Anthropic
 * per passage, and this number is only ever used to decide how many passages to send. Four
 * characters per token is the usual rule of thumb for English, and it OVERESTIMATES for
 * languages that need more room, which is the safe direction to be wrong in -- a guess that is
 * too high sends fewer passages, where one that is too low gets the request refused.
 */
export function roughTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}
