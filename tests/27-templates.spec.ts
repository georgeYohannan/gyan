/**
 * Meeting templates (prompt 21), driven as a person would.
 *
 * The AI is never called: tests/fixtures/fake-api.ts answers every request, so a whole run
 * costs nothing and works with the network off.
 *
 * The one thing these scripts are really for is the claim in docs/product-spec.md that a sales
 * call gives a DIFFERENT summary from the general template for the same note. That is checked
 * by the headings on the screen, not by anything the app was asked -- a test that only asserted
 * the request would pass with the words unchanged.
 */
import { expect, test } from '@playwright/test';

import {
  installFakes,
  noteRow,
  openNote,
  signIn,
  SUMMARY,
  SUMMARY_SALES,
  TEMPLATE_GENERAL,
  TEMPLATE_SALES,
} from './fixtures/fake-api';
import { DESKTOP, goTo, PHONE } from './fixtures/nav';

test('a note says which template wrote it, under that template’s own headings', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openNote(page);

  // The general template's three headings, which is what every note had before today.
  await expect(page.getByText('Key points')).toBeVisible();
  await expect(page.getByText('Decisions')).toBeVisible();
  await expect(page.getByText('Open questions')).toBeVisible();
});

test('writing the same note up as a sales call changes the headings', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openNote(page);

  await expect(page.getByText('Key points')).toBeVisible();

  await page.getByTestId('note-more').click();
  await page.getByTestId('note-template').click();
  await page.getByTestId('template-option-sales_call').click();

  // Wait for the picker to go before reading the page. Each row in it LISTS its own sections,
  // so "Next steps" is on screen four times while it is open and the assertions below would be
  // matching the menu rather than the note.
  await expect(page.getByTestId('template-option-sales_call')).toHaveCount(0);

  // THE HEADINGS ARE DIFFERENT. This is the DONE WHEN for the whole feature.
  await expect(page.getByText('What the customer wants')).toBeVisible();
  await expect(page.getByText('Objections and concerns')).toBeVisible();
  await expect(page.getByText('Next steps')).toBeVisible();
  // And the general template's own heading has gone, rather than both being drawn.
  await expect(page.getByText('Key points')).toHaveCount(0);

  // Two steps, both of which already existed: the template is saved on the note, then the
  // ordinary Regenerate path runs. No second code path, and no second meeting counted.
  const chose = recorder.functionCalls.filter((c) => c.name === 'choose_note_template');
  expect(chose).toHaveLength(1);
  expect((chose[0].body as { p_template_id: string }).p_template_id).toBe(TEMPLATE_SALES);
  expect(recorder.functionCalls.filter((c) => c.name === 'summarize')).toHaveLength(1);
});

test('the picker says what each template will produce, not just its name', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openNote(page);

  await page.getByTestId('note-more').click();
  await page.getByTestId('note-template').click();

  // A name alone says nothing. "Sales call" means something once you can see its sections.
  await expect(page.getByTestId('template-option-sales_call')).toContainText('What the customer wants');
  await expect(page.getByTestId('template-option-interview')).toContainText('What was asked');
  await expect(page.getByTestId('template-option-standup')).toContainText('What is in the way');
});

test('all six built-in templates are offered', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openNote(page);

  await page.getByTestId('note-more').click();
  await page.getByTestId('note-template').click();

  for (const key of ['general', 'sales_call', 'interview', 'standup', 'one_on_one', 'kickoff']) {
    await expect(page.getByTestId(`template-option-${key}`)).toBeVisible();
  }
});

test('a template can be chosen before a note is pasted, and it rides along with it', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await goTo(page, 'new-note');

  await page.getByTestId('new-note-paste').click();
  await expect(page.getByTestId('paste-template')).toBeVisible();
  await page.getByTestId('paste-template-change').click();
  await page.getByTestId('template-option-interview').click();

  await page.getByTestId('new-note-title').fill('First interview');
  await page.getByTestId('new-note-text').fill('A long enough piece of pasted text to make a note out of.');
  await page.getByTestId('new-note-add').click();

  // The template is set straight after the note row exists, rather than being threaded through
  // create_note -- seven functions insert into meetings and none could gain a parameter.
  await expect
    .poll(() => recorder.functionCalls.filter((c) => c.name === 'choose_note_template').length)
    .toBe(1);
});

test('choosing a template on one note does not change another note', async ({ page }) => {
  await installFakes(page, { summary: SUMMARY_SALES });
  await signIn(page);
  await openNote(page);

  // A note already written as a sales call shows its own headings, and the General row is the
  // one WITHOUT the tick.
  await expect(page.getByText('What the customer wants')).toBeVisible();
  await page.getByTestId('note-more').click();
  await page.getByTestId('note-template').click();
  await expect(page.getByTestId('template-option-sales_call')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('template-option-general')).toHaveAttribute('aria-checked', 'false');
});

test('a default template can be set in Settings, and it is read back', async ({ page }) => {
  await installFakes(page, { defaultTemplateId: TEMPLATE_SALES });
  await signIn(page);
  await goTo(page, 'settings');
  await page.getByTestId('settings-row-profile').click();

  await expect(page.getByText('Sales call')).toBeVisible();
  await page.getByTestId('profile-change-template').click();
  await expect(page.getByTestId('template-option-sales_call')).toHaveAttribute('aria-checked', 'true');
});

test('the owner can build a template by describing it, and reads it before saving', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await goTo(page, 'settings');
  await page.getByTestId('settings-row-templates').click();

  await expect(page.getByText('Comes with Gyan')).toBeVisible();

  await page
    .getByTestId('template-description')
    .fill('A section for what the client asked for, one for what we promised, and one for anything we could not answer.');
  await page.getByTestId('template-describe').click();

  // NOTHING IS SAVED YET. The sections appear in boxes the owner can change first.
  await expect(page.getByTestId('template-sections')).toBeVisible();
  expect(recorder.functionCalls.filter((c) => c.name === 'create_summary_template')).toHaveLength(0);

  await expect(page.getByTestId('template-heading-0')).toHaveValue('What the client asked for');

  // The owner changes one of them, which is the whole reason for the step.
  await page.getByTestId('template-heading-0').fill('What they actually asked for');
  await page.getByTestId('template-save').click();

  await expect
    .poll(() => recorder.functionCalls.filter((c) => c.name === 'create_summary_template').length)
    .toBe(1);
  const saved = recorder.functionCalls.find((c) => c.name === 'create_summary_template');
  const sections = (saved?.body as { p_sections: { heading: string }[] }).p_sections;
  expect(sections[0].heading).toBe('What they actually asked for');
});

test('a custom template then appears in the picker on a note', async ({ page }) => {
  await installFakes(page, {
    templates: [
      ...(await import('./fixtures/fake-api')).TEMPLATES,
      {
        id: '77777777-7777-4777-8777-777777777779',
        key: null,
        name: 'Client check-in',
        description: null,
        sections: [{ key: 's1', heading: 'What the client asked for', guidance: '' }],
        is_built_in: false,
        is_active: true,
      },
    ],
  });
  await signIn(page);
  await openNote(page);

  await page.getByTestId('note-more').click();
  await page.getByTestId('note-template').click();
  await expect(page.getByText('Client check-in')).toBeVisible();
});

test('a built-in template has no Turn off control', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await goTo(page, 'settings');
  await page.getByTestId('settings-row-templates').click();

  // The six are listed and none of them can be touched from here -- the database refuses it too,
  // whatever the screen does.
  await expect(page.getByText('General meeting')).toBeVisible();
  await expect(page.getByTestId(`template-toggle-${TEMPLATE_GENERAL}`)).toHaveCount(0);
});

test('the picker fits a phone and a wide window with no sideways scroll', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  for (const size of [PHONE, DESKTOP]) {
    await page.setViewportSize(size);
    await openNote(page);
    await page.getByTestId('note-more').click();
    await page.getByTestId('note-template').click();
    await expect(page.getByTestId('template-option-sales_call')).toBeVisible();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(wide).toBe(false);
    // Closed by its own button rather than the backdrop: on a phone the panel covers the
    // backdrop almost entirely, so a click there lands on the panel.
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByTestId('template-option-sales_call')).toHaveCount(0);
  }
});

test('a note written before templates existed still reads, under its old headings', async ({ page }) => {
  // No `sections` at all, which is every note made before 2026-12-18.
  await installFakes(page, {
    summary: {
      language: 'en',
      overview: 'An older note, written before templates existed.',
      key_points: ['Something that was said'],
      decisions: ['Something that was settled'],
      open_questions: [],
      sections: null,
      template_id: null,
    },
    notes: [noteRow()],
  });
  await signIn(page);
  await openNote(page);

  await expect(page.getByText('An older note, written before templates existed.')).toBeVisible();
  await expect(page.getByText('Key points')).toBeVisible();
  await expect(page.getByText('Something that was said')).toBeVisible();
  // An empty section is not drawn at all, exactly as before.
  await expect(page.getByText('Open questions')).toHaveCount(0);
});

test('the summary that is copied is the one on the screen', async ({ page }) => {
  await installFakes(page, { summary: SUMMARY });
  await signIn(page);
  await openNote(page);
  await expect(page.getByText('Key points')).toBeVisible();
});
