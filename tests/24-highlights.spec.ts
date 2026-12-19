/**
 * Highlights: the star on a line, part of a line on a computer, and the list at the top.
 *
 * WHAT THIS FILE IS FOR, in order of how much it matters:
 *
 *   1. Starring a line really saves a highlight, and starring it again takes it off. The star
 *      is a toggle, and the database holds one highlight per line per person so that pressing
 *      it twice cannot leave two.
 *   2. Dragging across words on a computer highlights just those words. This is the half a
 *      phone cannot do at all (React Native cannot read a selection), so the browser is the
 *      only place it can be tested, and these scripts are the only real browser in the project.
 *   3. The list at the top of the note shows them, jumps to them, and says the one thing that
 *      surprises people: a highlight is a quote, so it is on a share link even when the
 *      transcript is hidden.
 */
import { expect, test, type Page } from '@playwright/test';

import { installFakes, openNote, signIn, TEXT_NOTE_ID, textNoteRow } from './fixtures/fake-api';
import { DESKTOP, PHONE, expectNoSideScroll } from './fixtures/nav';

const LINES = [
  { id: 'seg-a', speaker_label: 'Speaker 1', start_ms: 0, end_ms: 4000, text: 'Hi, thanks for joining.' },
  {
    id: 'seg-b',
    speaker_label: 'Speaker 2',
    start_ms: 65_000,
    end_ms: 70_000,
    text: 'We agreed to hold the price at forty pounds.',
  },
];

async function openTranscript(page: Page) {
  await openNote(page);
  await page.getByTestId('note-tab-transcript').click();
  await expect(page.getByTestId('transcript-star-seg-b')).toBeVisible();
}

test('starring a line saves it, and the star says it is on', async ({ page }) => {
  const recorder = await installFakes(page, { segments: LINES });
  await signIn(page);
  await openTranscript(page);

  const star = page.getByTestId('transcript-star-seg-b');
  await expect(star).toHaveAttribute('aria-checked', 'false');
  await star.click();
  await expect(star).toHaveAttribute('aria-checked', 'true');

  const saved = recorder.functionCalls.filter((c) => c.name === 'save_highlight');
  expect(saved).toHaveLength(1);
  const asked = saved[0].body as Record<string, unknown>;
  expect(asked.p_segment_id).toBe('seg-b');
  // The whole line, because the star marks a line.
  expect(asked.p_quote).toBe('We agreed to hold the price at forty pounds.');
});

test('starring it again takes the highlight off, rather than making a second one', async ({ page }) => {
  const recorder = await installFakes(page, { segments: LINES });
  await signIn(page);
  await openTranscript(page);

  const star = page.getByTestId('transcript-star-seg-b');
  await star.click();
  await expect(star).toHaveAttribute('aria-checked', 'true');
  await star.click();
  await expect(star).toHaveAttribute('aria-checked', 'false');

  expect(recorder.functionCalls.filter((c) => c.name === 'delete_highlight')).toHaveLength(1);
  expect(recorder.functionCalls.filter((c) => c.name === 'save_highlight')).toHaveLength(1);
});

test('a highlight appears in one list at the top of the note, with its moment', async ({ page }) => {
  await installFakes(page, { segments: LINES });
  await signIn(page);
  await openTranscript(page);
  await page.getByTestId('transcript-star-seg-b').click();

  await page.getByTestId('note-tab-summary').click();
  await expect(page.getByTestId('highlight-list')).toBeVisible();
  await expect(page.getByText('1 highlight')).toBeVisible();
  const list = page.getByTestId('highlight-list');
  await expect(list.getByText('We agreed to hold the price at forty pounds.')).toBeVisible();
  // Scoped to the list: the transcript shows the same moment, so an unscoped look finds two.
  await expect(list.getByText('1:05')).toBeVisible();
});

/** The fact a live database check turned up, said where somebody making a link will read it. */
test('the list says highlights are shared even when the transcript is hidden', async ({ page }) => {
  await installFakes(page, {
    segments: LINES,
    highlights: [
      { id: 'h1', segment_id: 'seg-b', start_ms: 65_000, quote: 'hold the price', note: null, created_by: 'u', created_at: '2026-12-16T09:00:00Z' },
    ],
  });
  await signIn(page);
  await openNote(page);
  await expect(
    page.getByText('Highlights are shown on a share link, even one that hides the transcript.'),
  ).toBeVisible();
});

test('a note can be written on a highlight, and it shows under the words', async ({ page }) => {
  const recorder = await installFakes(page, {
    segments: LINES,
    highlights: [
      { id: 'h1', segment_id: 'seg-b', start_ms: 65_000, quote: 'hold the price', note: null, created_by: 'u', created_at: '2026-12-16T09:00:00Z' },
    ],
  });
  await signIn(page);
  await openNote(page);

  await page.getByTestId('highlight-note-h1').click();
  await page.getByTestId('highlight-note-field').fill('Check this with Sam on Friday');
  await page.getByTestId('highlight-note-save').click();

  await expect(page.getByText('Check this with Sam on Friday')).toBeVisible();
  const wrote = recorder.functionCalls.filter((c) => c.name === 'set_highlight_note');
  expect(wrote).toHaveLength(1);
  expect((wrote[0].body as Record<string, unknown>).p_note).toBe('Check this with Sam on Friday');
});

test('tapping a highlight opens that line in the transcript, marked', async ({ page }) => {
  await installFakes(page, {
    segments: LINES,
    highlights: [
      { id: 'h1', segment_id: 'seg-b', start_ms: 65_000, quote: 'hold the price', note: null, created_by: 'u', created_at: '2026-12-16T09:00:00Z' },
    ],
  });
  await signIn(page);
  await openNote(page);

  await page.getByTestId('highlight-jump-h1').click();
  await expect(page.getByTestId('note-tab-transcript')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel(/We agreed to hold the price.*Highlighted/)).toBeVisible();
});

test('a highlight can be removed from the list', async ({ page }) => {
  const recorder = await installFakes(page, {
    segments: LINES,
    highlights: [
      { id: 'h1', segment_id: 'seg-b', start_ms: 65_000, quote: 'hold the price', note: null, created_by: 'u', created_at: '2026-12-16T09:00:00Z' },
    ],
  });
  await signIn(page);
  await openNote(page);

  await expect(page.getByTestId('highlight-list')).toBeVisible();
  await page.getByTestId('highlight-remove-h1').click();
  await expect(page.getByTestId('highlight-list')).toHaveCount(0);
  expect(recorder.functionCalls.filter((c) => c.name === 'delete_highlight')).toHaveLength(1);
});

test('a note with nothing marked shows no highlights heading at all', async ({ page }) => {
  await installFakes(page, { segments: LINES });
  await signIn(page);
  await openNote(page);
  await expect(page.getByTestId('highlight-list')).toHaveCount(0);
});

/**
 * THE HALF A PHONE CANNOT DO. React Native gives no way to read a text selection, so dragging
 * across words works in a browser and nowhere else -- which is said in the help rather than
 * left as a mystery, and is why this test exists here and not in Jest.
 */
test('dragging across words on a computer highlights just those words', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  const recorder = await installFakes(page, { segments: LINES });
  await signIn(page);
  await openTranscript(page);

  // Select the words "forty pounds" inside the second line, the way a mouse would.
  await page.evaluate(() => {
    const line = document.querySelector('[data-testid="transcript-line-seg-b"]');
    const text = [...(line?.querySelectorAll('*') ?? [])]
      .flatMap((el) => [...el.childNodes])
      .find((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.includes('forty pounds'));
    if (!text?.textContent) throw new Error('the line was not found');
    const from = text.textContent.indexOf('forty pounds');
    const range = document.createRange();
    range.setStart(text, from);
    range.setEnd(text, from + 'forty pounds'.length);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });

  const offer = page.getByTestId('highlight-selection');
  await expect(offer).toBeVisible();
  await expect(offer).toContainText('forty pounds');
  await offer.click();

  const saved = recorder.functionCalls.filter((c) => c.name === 'save_highlight');
  expect(saved).toHaveLength(1);
  // Just those words, not the whole line.
  expect((saved[0].body as Record<string, unknown>).p_quote).toBe('forty pounds');
});

test('a selection across two lines is not offered, because a highlight is one moment', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await installFakes(page, { segments: LINES });
  await signIn(page);
  await openTranscript(page);

  await page.evaluate(() => {
    const first = document.querySelector('[data-testid="transcript-line-seg-a"]');
    const second = document.querySelector('[data-testid="transcript-line-seg-b"]');
    if (!first || !second) throw new Error('lines were not found');
    const range = document.createRange();
    range.setStart(first, 0);
    range.setEnd(second, second.childNodes.length);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });

  await expect(page.getByTestId('highlight-selection')).toHaveCount(0);
});

test('a pasted note can be marked too, by paragraph', async ({ page }) => {
  const recorder = await installFakes(page, { notes: [textNoteRow()] });
  await signIn(page);
  await openNote(page, TEXT_NOTE_ID);
  await page.getByTestId('note-tab-transcript').click();

  await page.getByTestId('transcript-star-p1').click();
  const saved = recorder.functionCalls.filter((c) => c.name === 'save_highlight');
  expect(saved).toHaveLength(1);
  // `p1`, not a uuid -- which is exactly why highlights.segment_id is text.
  expect((saved[0].body as Record<string, unknown>).p_segment_id).toBe('p1');
});

test('a star that could not be saved says so instead of quietly doing nothing', async ({ page }) => {
  await installFakes(page, { segments: LINES, highlightError: 'quote_not_in_line' });
  await signIn(page);
  await openTranscript(page);

  await page.getByTestId('transcript-star-seg-b').click();
  await expect(page.getByText('Gyan could not save that highlight. Check your internet and try again.')).toBeVisible();
});

test('the stars fit a phone without pushing the transcript sideways', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await installFakes(page, { segments: LINES });
  await signIn(page);
  await openTranscript(page);
  await expect(page.getByTestId('transcript-star-seg-a')).toBeVisible();
  await expectNoSideScroll(page);
});
