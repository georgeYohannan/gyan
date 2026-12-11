/**
 * Cutting a note into passages of about a minute and a half.
 *
 * This is the file that decides what "search by meaning" can ever find. A passage that is too
 * short is noise -- half the lines in a real meeting are "yes" and "can you hear me" -- and a
 * passage that is too long is about four things at once and matches none of them well. None of
 * that fails loudly: a badly cut note simply never turns up in a search, for ever.
 */
import {
  cutIntoChunks,
  cutTextIntoChunks,
  roughTokens,
  type Line,
} from '../supabase/functions/embed/chunk';
import { MAX_CHUNK_CHARS, MAX_CHUNKS_PER_NOTE, TARGET_SECONDS } from '../supabase/functions/embed/settings';

/** A transcript line, `seconds` into the meeting, lasting `lasts` seconds. */
function line(id: string, speaker: string | null, seconds: number, lasts: number, text: string): Line {
  return { id, speaker_label: speaker, start_ms: seconds * 1000, end_ms: (seconds + lasts) * 1000, text };
}

describe('cutting a transcript', () => {
  test('a short meeting is one passage, carrying its first line and its speaker', () => {
    const chunks = cutIntoChunks([
      line('s1', 'Speaker 1', 0, 4, 'Let us start with the sign up screen.'),
      line('s2', 'Speaker 1', 5, 4, 'It is slow on phones.'),
    ]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({ idx: 0, start_ms: 0, end_ms: 9000, speaker_label: 'Speaker 1', first_segment_id: 's1' });
    expect(chunks[0].text).toBe('Speaker 1: Let us start with the sign up screen.\nSpeaker 1: It is slow on phones.');
  });

  test('a passage covering more than one person is not labelled with the first of them', () => {
    // Half a name is worse than none: a passage of three people labelled "Speaker 1" says
    // something untrue, and that label is shown beside the result.
    const chunks = cutIntoChunks([
      line('s1', 'Speaker 1', 0, 4, 'What about pricing?'),
      line('s2', 'Speaker 2', 5, 4, 'We agreed it last week.'),
    ]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].speaker_label).toBeNull();
  });

  test('a long meeting is cut at about a minute and a half, never mid-line', () => {
    // Twelve lines, ten seconds apart: two minutes of talking.
    const lines = Array.from({ length: 12 }, (_, i) => line(`s${i}`, 'Speaker 1', i * 10, 9, `Sentence number ${i}.`));
    const chunks = cutIntoChunks(lines);

    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.end_ms - c.start_ms).toBeLessThanOrEqual((TARGET_SECONDS + 15) * 1000);
    }
    // Nothing is lost and nothing is repeated: every line appears exactly once, in order.
    const all = chunks.map((c) => c.text).join('\n');
    for (let i = 0; i < 12; i += 1) {
      expect(all.split(`Sentence number ${i}.`)).toHaveLength(2);
    }
    expect(chunks.map((c) => c.idx)).toEqual(chunks.map((_, i) => i));
  });

  test('each passage starts at a real line, so a result can open the note at that moment', () => {
    const lines = Array.from({ length: 12 }, (_, i) => line(`s${i}`, 'Speaker 1', i * 10, 9, `Sentence ${i}.`));
    const chunks = cutIntoChunks(lines);
    for (const c of chunks) {
      const start = lines.find((l) => l.id === c.first_segment_id);
      expect(start).toBeDefined();
      expect(start!.start_ms).toBe(c.start_ms);
    }
  });

  test('one person reading a prepared statement is cut by length as well as by the clock', () => {
    // Someone can put a great deal into ninety seconds, and the model stops reading at its own
    // limit rather than telling us it did.
    const huge = 'word '.repeat(2000);
    const chunks = cutIntoChunks([
      line('s1', 'Speaker 1', 0, 10, huge),
      line('s2', 'Speaker 1', 11, 10, huge),
      line('s3', 'Speaker 1', 22, 10, huge),
    ]);
    expect(chunks.length).toBeGreaterThan(1);
  });

  test('lines with no words in them are left out', () => {
    const chunks = cutIntoChunks([
      line('s1', 'Speaker 1', 0, 2, '   '),
      line('s2', 'Speaker 2', 3, 2, 'Something real.'),
    ]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].text).toBe('Speaker 2: Something real.');
    expect(chunks[0].first_segment_id).toBe('s2');
  });

  test('a note with no lines at all gives no passages rather than one empty one', () => {
    expect(cutIntoChunks([])).toEqual([]);
    expect(cutIntoChunks([line('s1', null, 0, 1, '  ')])).toEqual([]);
  });

  test('a line with no speaker is not given one', () => {
    const chunks = cutIntoChunks([line('s1', null, 0, 2, 'Nobody knows who said this.')]);
    expect(chunks[0].text).toBe('Nobody knows who said this.');
    expect(chunks[0].speaker_label).toBeNull();
  });

  test('a runaway transcript stops at the ceiling rather than embedding for ever', () => {
    const lines = Array.from({ length: MAX_CHUNKS_PER_NOTE + 200 }, (_, i) =>
      line(`s${i}`, 'Speaker 1', i * 200, 190, `Sentence ${i}.`),
    );
    expect(cutIntoChunks(lines).length).toBeLessThanOrEqual(MAX_CHUNKS_PER_NOTE);
  });
});

describe('cutting a pasted-text note', () => {
  test('one passage per paragraph, each carrying its paragraph id', () => {
    const chunks = cutTextIntoChunks('About pricing.\n\nAbout hiring.\n\nAbout the release.');
    expect(chunks).toHaveLength(3);
    expect(chunks.map((c) => c.first_segment_id)).toEqual(['p1', 'p2', 'p3']);
    expect(chunks.map((c) => c.text)).toEqual(['About pricing.', 'About hiring.', 'About the release.']);
    // No times, because nobody spoke it. 0 is honest; a made-up time would not be.
    expect(chunks.every((c) => c.start_ms === 0 && c.end_ms === 0)).toBe(true);
    expect(chunks.every((c) => c.speaker_label === null)).toBe(true);
  });

  test('a very long paragraph is broken up, preferring the end of a sentence', () => {
    const sentence = 'This is a sentence about pricing. ';
    const chunks = cutTextIntoChunks(sentence.repeat(300));
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
    // All the pieces of one paragraph still point at that paragraph, so a result opens the
    // note in the right place however the piece was cut.
    expect(new Set(chunks.map((c) => c.first_segment_id))).toEqual(new Set(['p1']));
    // Broken after a full stop, not in the middle of a word.
    expect(chunks[0].text.endsWith('.')).toBe(true);
  });

  test('a long paragraph with no sentence endings at all is still broken up', () => {
    const chunks = cutTextIntoChunks('word '.repeat(3000));
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
  });

  test('empty text gives no passages', () => {
    expect(cutTextIntoChunks('')).toEqual([]);
    expect(cutTextIntoChunks('   \n\n  ')).toEqual([]);
  });

  test('the numbers run 0, 1, 2 with no gaps, whatever the cutting did', () => {
    const chunks = cutTextIntoChunks('A.\n\n' + 'long '.repeat(2000) + '\n\nC.');
    expect(chunks.map((c) => c.idx)).toEqual(chunks.map((_, i) => i));
  });
});

describe('guessing how big a passage is', () => {
  test('it is a guess, and it guesses high rather than low', () => {
    // Only ever used to decide how many passages fit in one request. A guess that is too high
    // sends fewer passages; one that is too low gets the whole request refused.
    expect(roughTokens('')).toBe(1);
    expect(roughTokens('four')).toBe(1);
    expect(roughTokens('a'.repeat(400))).toBe(100);
  });
});
