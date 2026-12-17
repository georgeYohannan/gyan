/**
 * Turning one note into a file: Markdown, Word, or a document ready to be printed as a PDF.
 *
 * EVERYTHING HERE IS A PURE FUNCTION over one `ExportNote`, so every format can be tested
 * exactly, including in Hindi and Arabic, without a browser, a phone or a print dialog.
 *
 * WHY THE PDF IS MADE BY THE DEVICE AND NOT BY GYAN'S SERVER. The founder chose this on
 * 2026-12-15, knowing the cost. A PDF carries its own letter shapes, and the languages Gyan
 * offers include ones whose letters JOIN (Arabic, Urdu) and ones whose letters STACK
 * (Hindi, Malayalam, Tamil and six more). No library that runs on a server does that
 * joining and stacking correctly without a text-shaping engine, so a server-made PDF would
 * hand an Indian or Arabic customer a page of broken letters -- and it would look fine in
 * English, so nobody would notice until a customer did. The phone's and the browser's own
 * print engines shape text properly in every language, because that is what they are for.
 * The cost is that on a computer the PDF arrives through the print box rather than as a
 * download. Word and Markdown are plain UTF-8 and are correct everywhere with nothing special.
 *
 * AN EXPORT CARRIES THE NOTE'S OWN WORDS, NOT A TRANSLATION. A translation in Gyan always
 * comes with "Translated by AI" and a Show original toggle beside it (rule 7 of CLAUDE.md), and
 * a file has nowhere to put a toggle. So an export is the note as it was written: the summary
 * in the language Gyan wrote it in, and the transcript in the language people spoke. The
 * dialog says so.
 */
import { languageFor } from '@/constants/languages';
import type { Highlight } from '@/lib/highlights';
import type { ActionItem, Summary } from '@/lib/summaries';
import { makeZip } from '@/lib/zip';

export type ExportTranscriptLine = { speaker: string; time: string; text: string };

export type ExportNote = {
  title: string;
  /** Already formatted, for example "Dec 16, 2026". */
  date: string;
  /** The spoken language's name, for example "English". Null when nobody spoke it. */
  spokenLanguage: string | null;
  /** The language code the words are in, which decides the font and the reading direction. */
  language: string;
  summary?: Summary;
  items: ActionItem[];
  highlights: Highlight[];
  /** Null when the transcript was left out on purpose. */
  transcript: ExportTranscriptLine[] | null;
};

/** The three things a note can be exported as. */
export const FORMATS = ['pdf', 'docx', 'md'] as const;
export type ExportFormat = (typeof FORMATS)[number];

export const FORMAT_LABEL: Record<ExportFormat, string> = {
  pdf: 'PDF',
  docx: 'Word',
  md: 'Markdown',
};

export const MESSAGES = {
  problem: 'Gyan could not make that file. Try again in a moment.',
  noSummary: 'There is nothing to export until this note is finished and has a summary.',
  /** Printed on the screen version of the PDF document, and hidden from the printed page. */
  printHint: 'Use your browser’s Print, and choose “Save as PDF” as the destination.',
  ownWords: 'An export has the note’s own words. A translation is a separate copy and is not exported.',
} as const;

/** A file name that is safe on every operating system, built from the note's title. */
export function fileNameFor(note: ExportNote, format: ExportFormat): string {
  const stem =
    note.title
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'Gyan note';
  return `${stem}.${format}`;
}

// ---------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------

/** The note as Markdown. Plain UTF-8, so every language Gyan offers is correct with no effort. */
export function buildMarkdown(note: ExportNote): string {
  const out: string[] = [];
  out.push(`# ${note.title}`, '');
  // Two facts, two lines -- the same reason the screens do not join them with a middle dot.
  out.push(note.date, '');
  if (note.spokenLanguage) out.push(`Spoken language: ${note.spokenLanguage}`, '');

  if (note.highlights.length > 0) {
    out.push('## Highlights', '');
    for (const h of note.highlights) {
      out.push(`> ${h.quote}`);
      if (h.note) out.push(`>`, `> ${h.note}`);
      out.push('');
    }
  }

  if (note.summary) {
    out.push('## Summary', '');
    if (note.summary.overview) out.push(note.summary.overview, '');
    pushList(out, 'Key points', note.summary.key_points);
    pushList(out, 'Decisions', note.summary.decisions);
    pushList(out, 'Open questions', note.summary.open_questions);
  }

  if (note.items.length > 0) {
    out.push('## Action items', '');
    for (const item of note.items) {
      const extra = [item.owner_name, item.due_text].filter(Boolean).join(', ');
      out.push(`- [${item.done ? 'x' : ' '}] ${item.text}${extra ? ` (${extra})` : ''}`);
    }
    out.push('');
  }

  if (note.transcript) {
    out.push('## Transcript', '');
    for (const line of note.transcript) {
      out.push(`**${line.speaker}**, ${line.time}`, '', line.text, '');
    }
  }

  out.push('---', '', 'Made with Gyan.');
  return out.join('\n');
}

function pushList(out: string[], heading: string, items: string[] | null | undefined): void {
  if (!items || items.length === 0) return;
  out.push(`### ${heading}`, '');
  for (const text of items) out.push(`- ${text}`);
  out.push('');
}

// ---------------------------------------------------------------------------
// The document a device prints as a PDF
// ---------------------------------------------------------------------------

/** Escapes text so it is text in an HTML document rather than markup. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * The font the printing engine should reach for first, by script.
 *
 * NAMED FAMILIES, NOT GYAN'S BUNDLED ONES. A print engine does not have the app's fonts, so
 * these are families an operating system really ships, with a generic at the end so there is
 * always something. This is the same decision `fontForLanguage` makes on screen and for the
 * same reason: naming a font that has no letters for a script shows boxes instead of words.
 */
function fontStack(script: string): string {
  if (script === 'arabic') return "'Noto Naskh Arabic', 'Geeza Pro', 'Arabic Typesetting', serif";
  if (script === 'devanagari') return "'Noto Sans Devanagari', 'Kohinoor Devanagari', 'Mangal', sans-serif";
  if (script === 'system') return "'Hiragino Sans', 'Noto Sans CJK JP', 'Microsoft YaHei', 'Malgun Gothic', sans-serif";
  return "'Helvetica Neue', Helvetica, Arial, sans-serif";
}

/**
 * A complete, self-contained HTML document to hand to a print engine.
 *
 * Black on white, not Gyan's navy: this is a page somebody prints, emails or files, and a dark
 * page would come out of a printer as a solid block of ink. No scripts in it at all, so it
 * satisfies the app's own Content-Security-Policy without an exception.
 */
export function buildPrintHtml(note: ExportNote): string {
  const lang = languageFor(note.language);
  const dir = lang.rtl ? 'rtl' : 'ltr';
  const body = fontStack(lang.script);
  const e = escapeHtml;
  const parts: string[] = [];

  parts.push(`<h1>${e(note.title)}</h1>`);
  parts.push(`<p class="meta">${e(note.date)}</p>`);
  if (note.spokenLanguage) parts.push(`<p class="meta">Spoken language: ${e(note.spokenLanguage)}</p>`);

  if (note.highlights.length > 0) {
    parts.push('<h2>Highlights</h2>');
    for (const h of note.highlights) {
      parts.push(`<blockquote><p>${e(h.quote)}</p>${h.note ? `<p class="meta">${e(h.note)}</p>` : ''}</blockquote>`);
    }
  }

  if (note.summary) {
    parts.push('<h2>Summary</h2>');
    if (note.summary.overview) parts.push(`<p>${e(note.summary.overview)}</p>`);
    parts.push(htmlList('Key points', note.summary.key_points, e));
    parts.push(htmlList('Decisions', note.summary.decisions, e));
    parts.push(htmlList('Open questions', note.summary.open_questions, e));
  }

  if (note.items.length > 0) {
    parts.push('<h2>Action items</h2><ul class="todo">');
    for (const item of note.items) {
      const extra = [item.owner_name, item.due_text].filter(Boolean).join(', ');
      parts.push(
        `<li>${item.done ? '☑' : '☐'} ${e(item.text)}${extra ? ` <span class="meta">${e(extra)}</span>` : ''}</li>`,
      );
    }
    parts.push('</ul>');
  }

  if (note.transcript) {
    parts.push('<h2>Transcript</h2>');
    for (const line of note.transcript) {
      parts.push(
        `<div class="line"><p class="who">${e(line.speaker)}, ${e(line.time)}</p><p>${e(line.text)}</p></div>`,
      );
    }
  }

  return `<!DOCTYPE html>
<html lang="${e(note.language)}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(note.title)}</title>
<style>
  @page { margin: 18mm; }
  body { font-family: ${body}; color: #111; background: #fff; line-height: 1.5; margin: 18mm; font-size: 11pt; }
  h1 { font-size: 20pt; margin: 0 0 4pt; }
  h2 { font-size: 13pt; margin: 18pt 0 6pt; border-bottom: 1px solid #ddd; padding-bottom: 3pt; }
  h3 { font-size: 11pt; margin: 12pt 0 4pt; }
  p { margin: 0 0 8pt; }
  .meta { color: #555; font-size: 9pt; }
  blockquote { margin: 0 0 10pt; padding-${lang.rtl ? 'right' : 'left'}: 10pt; border-${lang.rtl ? 'right' : 'left'}: 3px solid #0066FF; }
  ul { margin: 0 0 10pt; padding-${lang.rtl ? 'right' : 'left'}: 18pt; }
  ul.todo { list-style: none; padding-${lang.rtl ? 'right' : 'left'}: 0; }
  li { margin: 0 0 4pt; }
  .line { margin: 0 0 10pt; }
  .who { color: #555; font-size: 9pt; letter-spacing: 0.08em; text-transform: uppercase; margin: 0 0 2pt; }
  footer { margin-top: 18pt; padding-top: 8pt; border-top: 1px solid #ddd; color: #555; font-size: 9pt; }
  /* On screen only. The printed page must not carry instructions about printing it. */
  .hint { background: #fffbe6; border: 1px solid #e8d888; padding: 8pt; margin: 0 0 12pt; font-size: 10pt; }
  @media print { .hint { display: none; } body { margin: 0; } }
</style>
</head>
<body>
<p class="hint">${e(MESSAGES.printHint)}</p>
${parts.filter(Boolean).join('\n')}
<footer>Made with Gyan.</footer>
</body>
</html>`;
}

function htmlList(heading: string, items: string[] | null | undefined, e: (s: string) => string): string {
  if (!items || items.length === 0) return '';
  return `<h3>${e(heading)}</h3><ul>${items.map((t) => `<li>${e(t)}</li>`).join('')}</ul>`;
}

// ---------------------------------------------------------------------------
// Word
// ---------------------------------------------------------------------------

/** Escapes text for the XML inside a Word document. */
function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    // A control character is not allowed in XML at all, and Word answers a file holding one
    // with "the file is corrupt" rather than with anything a person could act on.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

/** One Word paragraph. `style` names one of the styles written in styles.xml below. */
function wordParagraph(text: string, style: string, rtl: boolean): string {
  const bidi = rtl ? '<w:bidi/>' : '';
  const runRtl = rtl ? '<w:rtl/>' : '';
  return (
    `<w:p><w:pPr><w:pStyle w:val="${style}"/>${bidi}</w:pPr>` +
    `<w:r><w:rPr>${runRtl}</w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`
  );
}

/**
 * The note as a Word document.
 *
 * A .docx IS A ZIP OF XML, which is the whole reason this needs no outside package: the four
 * files below, zipped by src/lib/zip.ts, are a document Word, Pages and Google Docs all open.
 * Nothing about the text needs a font embedded, because Word asks the computer it is opened on
 * -- so Hindi, Arabic, Japanese and the rest are correct with nothing special, which is exactly
 * what a PDF cannot say.
 */
export function buildDocx(note: ExportNote): Uint8Array {
  const lang = languageFor(note.language);
  const rtl = lang.rtl;
  const p = (text: string, style = 'Body') => wordParagraph(text, style, rtl);
  const body: string[] = [];

  body.push(p(note.title, 'Title'));
  body.push(p(note.date, 'Meta'));
  if (note.spokenLanguage) body.push(p(`Spoken language: ${note.spokenLanguage}`, 'Meta'));

  if (note.highlights.length > 0) {
    body.push(p('Highlights', 'Heading1'));
    for (const h of note.highlights) {
      body.push(p(h.quote, 'Quote'));
      if (h.note) body.push(p(h.note, 'Meta'));
    }
  }

  if (note.summary) {
    body.push(p('Summary', 'Heading1'));
    if (note.summary.overview) body.push(p(note.summary.overview));
    for (const [heading, items] of [
      ['Key points', note.summary.key_points],
      ['Decisions', note.summary.decisions],
      ['Open questions', note.summary.open_questions],
    ] as const) {
      if (!items || items.length === 0) continue;
      body.push(p(heading, 'Heading2'));
      for (const text of items) body.push(p(`• ${text}`));
    }
  }

  if (note.items.length > 0) {
    body.push(p('Action items', 'Heading1'));
    for (const item of note.items) {
      const extra = [item.owner_name, item.due_text].filter(Boolean).join(', ');
      body.push(p(`${item.done ? '☑' : '☐'} ${item.text}${extra ? ` (${extra})` : ''}`));
    }
  }

  if (note.transcript) {
    body.push(p('Transcript', 'Heading1'));
    for (const line of note.transcript) {
      body.push(p(`${line.speaker}, ${line.time}`, 'Meta'));
      body.push(p(line.text));
    }
  }

  body.push(p('Made with Gyan.', 'Meta'));

  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body>
</w:document>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const documentRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:styleId="Body"><w:name w:val="Body"/><w:pPr><w:spacing w:after="140"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:pPr><w:spacing w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:spacing w:before="320" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:spacing w:before="200" w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Meta"><w:name w:val="Meta"/><w:pPr><w:spacing w:after="80"/></w:pPr><w:rPr><w:color w:val="555555"/><w:sz w:val="18"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:pPr><w:ind w:left="360"/><w:spacing w:after="80"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>
</w:styles>`;

  const encoder = new TextEncoder();
  return makeZip([
    { name: '[Content_Types].xml', bytes: encoder.encode(contentTypes) },
    { name: '_rels/.rels', bytes: encoder.encode(rels) },
    { name: 'word/_rels/document.xml.rels', bytes: encoder.encode(documentRels) },
    { name: 'word/document.xml', bytes: encoder.encode(document) },
    { name: 'word/styles.xml', bytes: encoder.encode(styles) },
  ]);
}
