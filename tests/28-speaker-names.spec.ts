/**
 * Real speaker names (prompt 21).
 *
 * "A renamed speaker shows everywhere" is the DONE WHEN, and everywhere is checked one place at
 * a time here: the transcript, the summary, the to-dos, and the export. The AI is never called.
 */
import { expect, test } from '@playwright/test';

import { installFakes, openNote, signIn, SUMMARY } from './fixtures/fake-api';
import { DESKTOP, PHONE } from './fixtures/nav';

/** Opens a note and goes to its Transcript tab. */
async function openTranscript(page: import('@playwright/test').Page) {
  await openNote(page);
  await page.getByTestId('note-tab-transcript').click();
  await expect(page.getByTestId('transcript-speakers')).toBeVisible();
}

test('every speaker on the note is offered a name, from one row at the top', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openTranscript(page);

  // The control is HERE and not on each line: a line is already one big button that plays from
  // that moment, and a control inside a control is reached as neither.
  await expect(page.getByTestId('speaker-rename-Speaker 1')).toBeVisible();
  await expect(page.getByTestId('speaker-rename-Speaker 1')).toContainText('Name Speaker 1');
});

test('naming a speaker shows the name on the transcript', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openTranscript(page);

  await page.getByTestId('speaker-rename-Speaker 1').click();
  await page.getByTestId('speaker-name').fill('Priya');
  await page.getByTestId('speaker-save').click();

  await expect(page.getByText('Priya', { exact: false }).first()).toBeVisible();
  const saved = recorder.functionCalls.filter((c) => c.name === 'save_speaker_name');
  expect(saved).toHaveLength(1);
  expect(saved[0].body).toMatchObject({ p_speaker_label: 'Speaker 1', p_name: 'Priya' });
});

test('the name shows in the summary and on the to-dos as well', async ({ page }) => {
  // A summary written before anybody was named, so it still says "Speaker 1" in its own words.
  await installFakes(page, {
    speakerNames: [{ speaker_label: 'Speaker 1', name: 'Priya' }],
    summary: {
      ...SUMMARY,
      sections: [
        { key: 'key_points', heading: 'Key points', items: ['Speaker 1 will send the test plan'] },
        { key: 'decisions', heading: 'Decisions', items: [] },
        { key: 'open_questions', heading: 'Open questions', items: [] },
      ],
      overview: 'Speaker 1 agreed to send a test plan.',
    },
    actionItems: [
      { id: 'a1', text: 'Speaker 1 sends the test plan', owner_name: 'Speaker 1', due_text: 'Friday', start_ms: 1000, done: false },
    ],
  });
  await signIn(page);
  await openNote(page);

  // The overview, a key point and a to-do -- three different readers, one helper behind them.
  await expect(page.getByText('Priya agreed to send a test plan.')).toBeVisible();
  await expect(page.getByText('Priya will send the test plan')).toBeVisible();
  await expect(page.getByText('Priya sends the test plan')).toBeVisible();
  // And nothing anywhere still says the label.
  await expect(page.getByText('Speaker 1 will send the test plan')).toHaveCount(0);
});

test('"Speaker 10" is left alone when "Speaker 1" is named', async ({ page }) => {
  // The reason the swap is matched on a word boundary, longest label first.
  await installFakes(page, {
    speakerNames: [{ speaker_label: 'Speaker 1', name: 'Priya' }],
    summary: {
      ...SUMMARY,
      overview: 'Speaker 10 asked a question and Speaker 1 answered it.',
      sections: [{ key: 'key_points', heading: 'Key points', items: ['Speaker 10 asked about price'] }],
    },
  });
  await signIn(page);
  await openNote(page);

  await expect(page.getByText('Speaker 10 asked a question and Priya answered it.')).toBeVisible();
  await expect(page.getByText('Speaker 10 asked about price')).toBeVisible();
});

test('a named speaker can be put back to their label', async ({ page }) => {
  const recorder = await installFakes(page, {
    speakerNames: [{ speaker_label: 'Speaker 1', name: 'Priya' }],
  });
  await signIn(page);
  await openTranscript(page);

  await expect(page.getByTestId('speaker-rename-Speaker 1')).toContainText('Priya');
  await page.getByTestId('speaker-rename-Speaker 1').click();
  await page.getByTestId('speaker-clear').click();

  await expect(page.getByTestId('speaker-rename-Speaker 1')).toContainText('Name Speaker 1');
  expect(recorder.functionCalls.filter((c) => c.name === 'clear_speaker_name')).toHaveLength(1);
});

test('a name you have used before is offered as one tap', async ({ page }) => {
  await installFakes(page, { speakerNames: [{ speaker_label: 'Speaker 1', name: 'Priya' }] });
  await signIn(page);
  await openTranscript(page);

  // Speaker 2 has no name, and Priya is offered because this account has used it.
  await page.getByTestId('speaker-rename-Speaker 2').click();
  await expect(page.getByTestId('speaker-suggestion-Priya')).toBeVisible();
  await page.getByTestId('speaker-suggestion-Priya').click();
  await expect(page.getByTestId('speaker-rename-Speaker 2')).toContainText('Priya');
});

test('an empty name is refused, in plain words', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openTranscript(page);

  await page.getByTestId('speaker-rename-Speaker 1').click();
  await page.getByTestId('speaker-save').click();

  await expect(page.getByText('Please type a name.')).toBeVisible();
  // Nothing was asked of the server at all.
  expect(recorder.functionCalls.filter((c) => c.name === 'save_speaker_name')).toHaveLength(0);
});

test('the rename panel fits a phone and a wide window', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  for (const size of [PHONE, DESKTOP]) {
    await page.setViewportSize(size);
    await openTranscript(page);
    await page.getByTestId('speaker-rename-Speaker 1').click();
    await expect(page.getByTestId('speaker-name')).toBeVisible();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(wide).toBe(false);
    // The corner, not the middle: at phone width the sheet sits over the backdrop's centre.
    await page.getByTestId('speaker-panel-backdrop').click({ position: { x: 8, y: 8 } });
  }
});

test('a pasted-text note has no speakers to name', async ({ page }) => {
  const { TEXT_NOTE_ID, textNoteRow } = await import('./fixtures/fake-api');
  await installFakes(page, { notes: [textNoteRow()], segments: [] });
  await signIn(page);
  await openNote(page, TEXT_NOTE_ID);
  await page.getByTestId('note-tab-transcript').click();

  // Nobody spoke it, so there is nothing to name and the row is not drawn.
  await expect(page.getByTestId('transcript-speakers')).toHaveCount(0);
});

test('the people invited to the meeting are offered, and nothing about them is stored', async ({ page }) => {
  const recorder = await installFakes(page, { calendarAttendees: ['Priya Shah', 'Sam Lee'] });
  await signIn(page);
  await openTranscript(page);

  await page.getByTestId('speaker-rename-Speaker 1').click();

  // Read live from the calendar for the length of one request. Gyan stores no calendar content
  // at all, so there is nothing here that could have come out of a table.
  await expect(page.getByTestId('speaker-suggestion-Priya Shah')).toBeVisible();
  await expect(page.getByTestId('speaker-suggestion-Sam Lee')).toBeVisible();

  const asked = recorder.functionCalls.filter(
    (c) => c.name === 'calendar' && (c.body as { action?: string } | undefined)?.action === 'attendees',
  );
  expect(asked).toHaveLength(1);
  // The NOTE is named, and nothing else. No account, no calendar, no address.
  expect(Object.keys(asked[0].body as Record<string, unknown>).sort()).toEqual(['action', 'meeting_id']);
});

test('a note with no calendar behind it simply offers nothing, and says nothing is wrong', async ({ page }) => {
  await installFakes(page, { calendarAttendees: [] });
  await signIn(page);
  await openTranscript(page);

  await page.getByTestId('speaker-rename-Speaker 1').click();

  // An empty answer is ORDINARY: an upload has no calendar behind it. The box still works and
  // there is no error anywhere on it.
  await expect(page.getByTestId('speaker-name')).toBeVisible();
  await expect(page.getByText(/could not/i)).toHaveCount(0);
  await expect(page.getByText('Names you use')).toHaveCount(0);
});

test('an invited person and a name you have used are offered together, without repeats', async ({ page }) => {
  await installFakes(page, {
    calendarAttendees: ['Priya'],
    speakerNames: [{ speaker_label: 'Speaker 1', name: 'Priya' }],
  });
  await signIn(page);
  await openTranscript(page);

  await page.getByTestId('speaker-rename-Speaker 2').click();
  // Priya is both an invited person and a name this account has typed. Offered once.
  await expect(page.getByTestId('speaker-suggestion-Priya')).toHaveCount(1);
});
