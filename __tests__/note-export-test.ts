/**
 * Exporting one note as a file: Markdown, Word and the document a device prints as a PDF.
 *
 * THE WORD DOCUMENT IS CHECKED BY REALLY UNZIPPING IT with the computer's own unzip, the way
 * __tests__/zip-test.ts checks the data export. A .docx is a zip of XML, and the only question
 * worth answering is "would Word open this", which no amount of reading the bytes settles.
 *
 * AND EVERY FORMAT IS CHECKED IN HINDI AND ARABIC, not only in English. That is the whole
 * reason the PDF is made by the device rather than by Gyan's server -- see the header of
 * src/lib/note-export.ts -- and an export that quietly dropped the words of the nine Indian
 * languages Gyan offers would look perfect in every English test there is.
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

import type { Highlight } from '@/lib/highlights';
import {
  buildDocx,
  buildMarkdown,
  buildPrintHtml,
  escapeHtml,
  fileNameFor,
  FORMATS,
  type ExportNote,
} from '@/lib/note-export';

/** Writes the document to a temporary folder and unpacks it with the system unzip. */
function unzipForReal(bytes: Uint8Array): Record<string, string> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gyan-docx-'));
  const file = path.join(dir, 'note.docx');
  fs.writeFileSync(file, bytes);
  // `unzip -t` is the question "is this a valid archive". A wrong checksum opens in some tools
  // and fails in Word, which is exactly the failure that would reach a customer.
  execFileSync('unzip', ['-t', file], { encoding: 'utf8' });
  const out = path.join(dir, 'out');
  execFileSync('unzip', ['-q', file, '-d', out]);
  const files: Record<string, string> = {};
  const walk = (at: string, prefix = '') => {
    for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
      const full = path.join(at, entry.name);
      if (entry.isDirectory()) walk(full, `${prefix}${entry.name}/`);
      else files[`${prefix}${entry.name}`] = fs.readFileSync(full, 'utf8');
    }
  };
  walk(out);
  return files;
}

const HIGHLIGHT: Highlight = {
  id: 'h1',
  segmentId: 's2',
  startMs: 65_000,
  quote: 'hold the price at forty pounds',
  note: 'Check this with Sam',
  createdBy: 'u1',
  createdAt: '2026-12-16T09:00:00Z',
};

function note(over: Partial<ExportNote> = {}): ExportNote {
  return {
    title: 'Weekly team call',
    date: 'Dec 16, 2026',
    spokenLanguage: 'English',
    language: 'en',
    summary: {
      language: 'en',
      overview: 'We agreed the price and set a date.',
      key_points: ['The price holds at forty pounds', 'Sam will confirm on Friday'],
      decisions: ['Hold the price'],
      open_questions: ['Who tells the reseller?'],
      sections: null,
      template_id: null,
      template_name: null,
    },
    items: [
      { id: 'a1', text: 'Email the reseller', owner_name: 'Sam', due_text: 'Friday', start_ms: 1000, done: false },
      { id: 'a2', text: 'Update the pricing page', owner_name: null, due_text: null, start_ms: 2000, done: true },
    ],
    highlights: [HIGHLIGHT],
    transcript: [
      { speaker: 'Speaker 1', time: '0:00', text: 'Hi, thanks for joining.' },
      { speaker: 'Speaker 2', time: '1:05', text: 'We agreed to hold the price at forty pounds.' },
    ],
    ...over,
  };
}

// ---------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------

describe('Markdown', () => {
  test('has the title, the date, the summary, the to-dos, the highlights and the transcript', () => {
    const md = buildMarkdown(note());
    expect(md).toContain('# Weekly team call');
    // Two lines, not a middle-dot join: see docs/decisions.md on that tell.
    expect(md).toContain('Dec 16, 2026');
    expect(md).toContain('Spoken language: English');
    expect(md).toContain('## Highlights');
    expect(md).toContain('> hold the price at forty pounds');
    expect(md).toContain('> Check this with Sam');
    expect(md).toContain('## Summary');
    expect(md).toContain('We agreed the price and set a date.');
    expect(md).toContain('### Key points');
    expect(md).toContain('- The price holds at forty pounds');
    expect(md).toContain('### Decisions');
    expect(md).toContain('### Open questions');
    expect(md).toContain('## Action items');
    expect(md).toContain('## Transcript');
    expect(md).toContain('**Speaker 2**, 1:05');
  });

  test('a ticked to-do is ticked, and its owner and date travel with it', () => {
    const md = buildMarkdown(note());
    expect(md).toContain('- [ ] Email the reseller (Sam, Friday)');
    expect(md).toContain('- [x] Update the pricing page');
  });

  test('a transcript left out is left out, and nothing else changes', () => {
    const md = buildMarkdown(note({ transcript: null }));
    expect(md).not.toContain('## Transcript');
    expect(md).not.toContain('Hi, thanks for joining.');
    expect(md).toContain('## Summary');
    expect(md).toContain('## Highlights');
  });

  test('a note with no summary and no to-dos is still a readable file', () => {
    const md = buildMarkdown(note({ summary: undefined, items: [], highlights: [], transcript: null }));
    expect(md).toContain('# Weekly team call');
    expect(md).toContain('Made with Gyan.');
    expect(md).not.toContain('## Summary');
  });
});

// ---------------------------------------------------------------------------
// The document a device prints
// ---------------------------------------------------------------------------

describe('the document a device prints as a PDF', () => {
  test('is a whole HTML document, with its own styling and no scripts at all', () => {
    const html = buildPrintHtml(note());
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<title>Weekly team call</title>');
    expect(html).toContain('@page');
    // No script of any kind, so the app's own Content-Security-Policy needs no exception.
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/\bon[a-z]+\s*=/i);
  });

  test('prints black on white, not Gyan navy, because somebody may put it on paper', () => {
    const html = buildPrintHtml(note());
    expect(html).toContain('color: #111');
    expect(html).toContain('background: #fff');
    expect(html).not.toContain('#0B1220');
  });

  test('carries the line telling you to choose Save as PDF, and hides it from the printed page', () => {
    const html = buildPrintHtml(note());
    expect(html).toContain('Save as PDF');
    expect(html).toContain('@media print { .hint { display: none; }');
  });

  /**
   * THE ONE THAT MATTERS MOST HERE. A title is something a person types, so somebody could
   * call a note `<script>`. Everything in the document is text, never markup.
   */
  test('nothing a person or an AI wrote can become markup', () => {
    const nasty = '<script>alert(1)</script> & "quotes" \'and\'';
    const html = buildPrintHtml(
      note({
        title: nasty,
        summary: {
          language: 'en',
          overview: nasty,
          key_points: [nasty],
          decisions: [],
          open_questions: [],
          sections: null,
          template_id: null,
          template_name: null,
        },
        items: [{ id: 'x', text: nasty, owner_name: nasty, due_text: null, start_ms: 0, done: false }],
        highlights: [{ ...HIGHLIGHT, quote: nasty, note: nasty }],
        transcript: [{ speaker: nasty, time: '0:00', text: nasty }],
      }),
    );
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  test('the escaper does every character that matters', () => {
    expect(escapeHtml('<a href="x">&\'</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  });

  test('a transcript left out is absent from the document, not merely hidden by styling', () => {
    const html = buildPrintHtml(note({ transcript: null }));
    expect(html).not.toContain('Hi, thanks for joining.');
    expect(html).not.toContain('<h2>Transcript</h2>');
  });
});

// ---------------------------------------------------------------------------
// Languages other than English
// ---------------------------------------------------------------------------

/**
 * WHY THESE EXIST. The PDF is made by the device precisely so that Hindi letters stack and
 * Arabic letters join. That only helps if the document hands the print engine the right things:
 * a font family that HAS those letters, and the right reading direction.
 */
describe('languages other than English', () => {
  const HINDI = 'हमने कीमत चालीस पाउंड पर रखने का फैसला किया';
  const ARABIC = 'اتفقنا على إبقاء السعر عند أربعين جنيهاً';

  function inLanguage(code: string, words: string): ExportNote {
    return note({
      language: code,
      title: words,
      spokenLanguage: null,
      summary: {
        language: code,
        overview: words,
        key_points: [words],
        decisions: [],
        open_questions: [],
        sections: null,
        template_id: null,
        template_name: null,
      },
      items: [{ id: 'x', text: words, owner_name: null, due_text: null, start_ms: 0, done: false }],
      highlights: [{ ...HIGHLIGHT, quote: words, note: null }],
      transcript: [{ speaker: 'Speaker 1', time: '0:00', text: words }],
    });
  }

  test('Hindi asks for a font that has Devanagari letters, and reads left to right', () => {
    const html = buildPrintHtml(inLanguage('hi', HINDI));
    expect(html).toContain('lang="hi"');
    expect(html).toContain('dir="ltr"');
    expect(html).toContain('Noto Sans Devanagari');
    expect(html).toContain(HINDI);
  });

  test('Arabic asks for an Arabic font and reads right to left, including its quote bar', () => {
    const html = buildPrintHtml(inLanguage('ar', ARABIC));
    expect(html).toContain('lang="ar"');
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('Noto Naskh Arabic');
    // The bar beside a highlight moves to the other side, or it sits in the middle of the words.
    expect(html).toContain('border-right: 3px solid #0066FF');
    expect(html).toContain(ARABIC);
  });

  test('Japanese is left to the device’s own fonts, which every device has', () => {
    const html = buildPrintHtml(inLanguage('ja', '価格を据え置くことで合意しました'));
    expect(html).toContain('lang="ja"');
    expect(html).toContain('Hiragino Sans');
  });

  test('every format keeps the words themselves, in every script', () => {
    for (const words of [HINDI, ARABIC, '価格を据え置く', 'വില നാൽപ്പത് പൗണ്ടായി നിലനിർത്താൻ']) {
      const made = inLanguage('hi', words);
      expect(buildMarkdown(made)).toContain(words);
      expect(buildPrintHtml(made)).toContain(words);
      expect(new TextDecoder().decode(buildDocx(made))).toContain(words);
    }
  });

  test('Arabic in Word is marked as right to left, on the paragraph and on the words', () => {
    const files = unzipForReal(buildDocx(inLanguage('ar', ARABIC)));
    expect(files['word/document.xml']).toContain('<w:bidi/>');
    expect(files['word/document.xml']).toContain('<w:rtl/>');
    expect(files['word/document.xml']).toContain(ARABIC);
  });
});

// ---------------------------------------------------------------------------
// Word
// ---------------------------------------------------------------------------

describe('the Word document', () => {
  test('is a real archive the computer can open', () => {
    const files = unzipForReal(buildDocx(note()));
    expect(Object.keys(files).sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'word/_rels/document.xml.rels',
      'word/document.xml',
      'word/styles.xml',
    ]);
  });

  test('names its own parts, or Word refuses the whole file', () => {
    const files = unzipForReal(buildDocx(note()));
    expect(files['[Content_Types].xml']).toContain('/word/document.xml');
    expect(files['[Content_Types].xml']).toContain('/word/styles.xml');
    expect(files['_rels/.rels']).toContain('word/document.xml');
    expect(files['word/_rels/document.xml.rels']).toContain('styles.xml');
  });

  test('holds the title, the summary, the to-dos, the highlights and the transcript', () => {
    const body = unzipForReal(buildDocx(note()))['word/document.xml'];
    expect(body).toContain('Weekly team call');
    expect(body).toContain('We agreed the price and set a date.');
    expect(body).toContain('Email the reseller');
    expect(body).toContain('hold the price at forty pounds');
    expect(body).toContain('Hi, thanks for joining.');
    expect(body).toContain('Transcript');
  });

  test('a transcript left out is absent from the file', () => {
    const body = unzipForReal(buildDocx(note({ transcript: null })))['word/document.xml'];
    expect(body).not.toContain('Hi, thanks for joining.');
  });

  /**
   * A control character in a title is not allowed in XML AT ALL, and Word answers a file
   * holding one with "the file is corrupt" rather than with anything a person could act on.
   */
  test('awkward characters in a title cannot make a file Word refuses', () => {
    const files = unzipForReal(buildDocx(note({ title: 'Call <with> "Sam" & co\u0007' })));
    expect(files['word/document.xml']).toContain('Call &lt;with&gt; &quot;Sam&quot; &amp; co');
    expect(files['word/document.xml']).not.toContain('\u0007');
  });
});

// ---------------------------------------------------------------------------
// File names
// ---------------------------------------------------------------------------

describe('what the file is called', () => {
  test('it is named after the note', () => {
    expect(fileNameFor(note(), 'md')).toBe('Weekly team call.md');
    expect(fileNameFor(note(), 'docx')).toBe('Weekly team call.docx');
    expect(fileNameFor(note(), 'pdf')).toBe('Weekly team call.pdf');
  });

  test('a title that would break a file name is cleaned, not refused', () => {
    expect(fileNameFor(note({ title: 'Q3/Q4: plan? "final"' }), 'pdf')).toBe('Q3 Q4 plan final.pdf');
  });

  test('a note with no usable title still gets a name', () => {
    expect(fileNameFor(note({ title: '///' }), 'md')).toBe('Gyan note.md');
    expect(fileNameFor(note({ title: '   ' }), 'md')).toBe('Gyan note.md');
  });

  test('a very long title is shortened rather than making a name no system accepts', () => {
    const name = fileNameFor(note({ title: 'x'.repeat(400) }), 'docx');
    expect(name.length).toBeLessThanOrEqual(85);
    expect(name.endsWith('.docx')).toBe(true);
  });

  test('there are exactly three formats', () => {
    expect(FORMATS).toEqual(['pdf', 'docx', 'md']);
  });
});
