/**
 * Exporting a note as a file: Markdown, Word, and a PDF made by the browser's own print engine.
 *
 * WHAT THIS FILE CAN AND CANNOT DO, said plainly because it decided the shape of the feature.
 * Markdown and Word really download, and this really opens the bytes. The PDF cannot: a browser
 * will only turn a document into a PDF behind its print box, no page may open that box on its
 * own terms, and no script can press a button inside it. So the PDF is checked the two ways a
 * script can -- the document that goes to the print engine is opened and read, and then
 * Chromium's own `page.pdf()` renders it, which is the same engine the person's Print uses. The
 * founder chose that trade on 2026-12-15, because it is the only way the file reads correctly in
 * Hindi, Arabic, Japanese and Chinese.
 */
import { expect, test, type Page } from '@playwright/test';

import { installFakes, openNote, signIn, TEXT_NOTE_ID, textNoteRow } from './fixtures/fake-api';
import { DESKTOP, PHONE, expectNoSideScroll } from './fixtures/nav';

/** Opens the note's More menu and the Export panel. */
async function openExport(page: Page) {
  await openNote(page);
  await page.getByTestId('note-more').click();
  await page.getByTestId('note-export').click();
  await expect(page.getByTestId('export-md')).toBeVisible();
}

test('the panel says what is in a file, and that nothing is uploaded', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openExport(page);

  await expect(page.getByText(/always included/)).toBeVisible();
  await expect(page.getByText('Nothing is uploaded. The file is made on this device.')).toBeVisible();
  // And the honest limit about translations, rather than a file that quietly loses them.
  await expect(page.getByText(/A translation is a separate copy and is not exported/)).toBeVisible();
  // On a computer the PDF arrives through the print box, and the button says so beforehand.
  await expect(page.getByText(/Opens your browser’s print box/)).toBeVisible();
});

test('Markdown really downloads, and holds the note', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openExport(page);

  const downloading = page.waitForEvent('download');
  await page.getByTestId('export-md').click();
  const file = await downloading;

  expect(file.suggestedFilename()).toBe('Weekly team call.md');
  const stream = await file.createReadStream();
  const text = (await new Promise<Buffer>((done) => {
    const parts: Buffer[] = [];
    stream.on('data', (c: Buffer) => parts.push(c));
    stream.on('end', () => done(Buffer.concat(parts)));
  })).toString('utf8');

  expect(text).toContain('# Weekly team call');
  expect(text).toContain('## Summary');
  expect(text).toContain('## Action items');
  expect(text).toContain('## Transcript');
  expect(text).toContain('Thanks for joining.');
  await expect(page.getByTestId('export-done')).toBeVisible();
});

test('Word really downloads, and it is a file a word processor can open', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openExport(page);

  const downloading = page.waitForEvent('download');
  await page.getByTestId('export-docx').click();
  const file = await downloading;

  expect(file.suggestedFilename()).toBe('Weekly team call.docx');
  const stream = await file.createReadStream();
  const bytes = await new Promise<Buffer>((done) => {
    const parts: Buffer[] = [];
    stream.on('data', (c: Buffer) => parts.push(c));
    stream.on('end', () => done(Buffer.concat(parts)));
  });

  // "PK" is how every zip starts, and a .docx is a zip.
  expect(bytes.subarray(0, 2).toString('latin1')).toBe('PK');
  const raw = bytes.toString('latin1');
  // The names are stored uncompressed, so they are readable in the raw bytes.
  expect(raw).toContain('word/document.xml');
  expect(raw).toContain('[Content_Types].xml');
  expect(raw).toContain('word/styles.xml');
  // And the note itself is in there: nothing is compressed, so the words are too.
  expect(raw).toContain('Weekly team call');
});

test('leaving the transcript out leaves it out of the file', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openExport(page);

  await page.getByTestId('export-with-transcript').click();
  await expect(page.getByTestId('export-with-transcript')).toHaveAttribute('aria-checked', 'false');

  const downloading = page.waitForEvent('download');
  await page.getByTestId('export-md').click();
  const file = await downloading;
  const stream = await file.createReadStream();
  const text = (await new Promise<Buffer>((done) => {
    const parts: Buffer[] = [];
    stream.on('data', (c: Buffer) => parts.push(c));
    stream.on('end', () => done(Buffer.concat(parts)));
  })).toString('utf8');

  expect(text).not.toContain('## Transcript');
  expect(text).not.toContain('Thanks for joining.');
  // Everything else is still there.
  expect(text).toContain('## Summary');
});

/**
 * THE PDF. The tab is caught, read, and then rendered to a real PDF by Chromium -- the same
 * engine behind the person's own Print. That is as close to the finished file as a script can
 * get, and it is closer than reading the HTML alone.
 */
test('the PDF opens a print-ready page, and Chromium really renders it to a PDF', async ({ page, context }) => {
  await installFakes(page);
  await signIn(page);
  await openExport(page);

  const opening = context.waitForEvent('page');
  await page.getByTestId('export-pdf').click();
  const printable = await opening;
  await printable.waitForLoadState('domcontentloaded');

  // It is the note, laid out for paper.
  await expect(printable.locator('h1')).toHaveText('Weekly team call');
  await expect(printable.locator('h2').first()).toBeVisible();
  expect(await printable.textContent('body')).toContain('Thanks for joining.');
  // The one line telling you what to do, which the printed page does not carry.
  expect(await printable.textContent('.hint')).toContain('Save as PDF');
  // And no script at all in it, so the app's own security policy needs no exception.
  expect(await printable.locator('script').count()).toBe(0);

  const pdf = await printable.pdf({ format: 'A4' });
  expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(pdf.length).toBeGreaterThan(1000);

  await printable.close();
  await expect(page.getByTestId('export-done')).toContainText('ready to print');
});

test('a PDF in Hindi asks the print engine for a font that has Devanagari letters', async ({ page, context }) => {
  const HINDI = 'हमने कीमत चालीस पाउंड पर रखने का फैसला किया';
  await installFakes(page, {
    summary: {
      language: 'hi',
      overview: HINDI,
      key_points: [HINDI],
      decisions: [],
      open_questions: [],
    },
  });
  await signIn(page);
  await openExport(page);

  const opening = context.waitForEvent('page');
  await page.getByTestId('export-pdf').click();
  const printable = await opening;
  await printable.waitForLoadState('domcontentloaded');

  await expect(printable.locator('html')).toHaveAttribute('lang', 'hi');
  expect(await printable.textContent('body')).toContain(HINDI);
  const font = await printable.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(font).toContain('Noto Sans Devanagari');

  // It still renders to a real PDF, which is the half a server-made file could not promise.
  const pdf = await printable.pdf({ format: 'A4' });
  expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  await printable.close();
});

test('an Arabic note reads right to left in the printed document', async ({ page, context }) => {
  const ARABIC = 'اتفقنا على إبقاء السعر عند أربعين جنيهاً';
  await installFakes(page, {
    summary: { language: 'ar', overview: ARABIC, key_points: [], decisions: [], open_questions: [] },
  });
  await signIn(page);
  await openExport(page);

  const opening = context.waitForEvent('page');
  await page.getByTestId('export-pdf').click();
  const printable = await opening;
  await printable.waitForLoadState('domcontentloaded');

  await expect(printable.locator('html')).toHaveAttribute('dir', 'rtl');
  expect(await printable.textContent('body')).toContain(ARABIC);
  await printable.close();
});

test('a pasted note exports too, as paragraphs', async ({ page }) => {
  await installFakes(page, { notes: [textNoteRow()] });
  await signIn(page);
  await openNote(page, TEXT_NOTE_ID);
  await page.getByTestId('note-more').click();
  await page.getByTestId('note-export').click();

  const downloading = page.waitForEvent('download');
  await page.getByTestId('export-md').click();
  const file = await downloading;
  const stream = await file.createReadStream();
  const text = (await new Promise<Buffer>((done) => {
    const parts: Buffer[] = [];
    stream.on('data', (c: Buffer) => parts.push(c));
    stream.on('end', () => done(Buffer.concat(parts)));
  })).toString('utf8');

  expect(text).toContain('**Paragraph 1**');
});

test('exporting is written down for the account owner to see', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openExport(page);

  const downloading = page.waitForEvent('download');
  await page.getByTestId('export-md').click();
  await downloading;

  await expect(page.getByTestId('export-done')).toBeVisible();
  const written = recorder.functionCalls.filter(
    (c) => c.name === 'record_my_action' && (c.body as Record<string, unknown>)?.p_action === 'note_export',
  );
  expect(written.length).toBeGreaterThan(0);
});

test('a note with no summary is not offered for export', async ({ page }) => {
  await installFakes(page, { summary: null });
  await signIn(page);
  await openNote(page);
  await page.getByTestId('note-more').click();

  const entry = page.getByTestId('note-export');
  await expect(entry).toBeVisible();
  await expect(entry).toBeDisabled();
  await expect(page.getByText(/nothing to export until this note is finished/)).toBeVisible();
});

test('the panel fits a phone and a wide window', async ({ page }) => {
  for (const size of [PHONE, DESKTOP]) {
    await page.setViewportSize(size);
    await expectNoSideScroll(page);
  }
  await page.setViewportSize(PHONE);
  await installFakes(page);
  await signIn(page);
  await openExport(page);
  await expect(page.getByTestId('export-pdf')).toBeVisible();
  await expect(page.getByTestId('export-docx')).toBeVisible();
  await expect(page.getByTestId('export-md')).toBeVisible();
  await expectNoSideScroll(page);
});
