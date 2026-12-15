/**
 * Searching by meaning: what prompt 16 added to the Search tab.
 *
 * No OpenAI is ever called here. tests/fixtures/fake-api.ts answers the `embed` function with
 * made-up passages, and those passages deliberately hold NONE of the words the scripts type --
 * which is the whole point of the feature and the only way to prove the two modes differ.
 *
 * WHAT THIS FILE IS FOR, in order of how much it matters:
 *
 *   1. A search by meaning finds a note that the same words would never find. The promise.
 *   2. The two modes really are two, and the address remembers which one you were in, so a
 *      kept link opens the search you kept.
 *   3. The filters work here, which they never did on this screen before today.
 *   4. A result opens the note at the right moment.
 *   5. The honest limit is on screen where somebody meets it, not only in the help.
 */
import { expect, test, type Page } from '@playwright/test';

import { installFakes, MEANING_HITS, gotoApp, signIn } from './fixtures/fake-api';
import { DESKTOP, PHONE, byId, expectNoSideScroll, goTo } from './fixtures/nav';

/** Only what a person can see: a panel sliding away is still in the page for a moment. */
const shown = (locator: import('@playwright/test').Locator) => locator.filter({ visible: true });

/** The Search tab, in the mode asked for. */
async function openSearch(page: Page, mode: 'Words' | 'Meaning' = 'Words') {
  await goTo(page, 'search');
  await expect(page.getByTestId('search-screen')).toBeVisible();
  if (mode === 'Meaning') await page.getByTestId('search-mode-meaning').click();
}

test('the Search tab offers both kinds of searching, and starts on words', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openSearch(page);

  await expect(page.getByRole('tab', { name: 'Words' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Meaning' })).toHaveAttribute('aria-selected', 'false');
  await expect(page.getByText('Search across every note')).toBeVisible();
});

test('switching to Meaning says what it does before anything is typed', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openSearch(page, 'Meaning');

  await expect(page.getByRole('tab', { name: 'Meaning' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Search by what it was about')).toBeVisible();
  await expect(page.getByText(/even when nobody used those exact words/)).toBeVisible();
});

// ======================================================================
test('A SEARCH BY MEANING FINDS A NOTE THAT THE SAME WORDS NEVER WOULD', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);

  // "cost" appears nowhere in the fake note. The transcript talks about sign up being slow.
  await openSearch(page, 'Words');
  await page.getByTestId('search-field').fill('cost');
  await expect(page.getByText('Nothing said that')).toBeVisible();

  // The same words, by meaning, reach the passage anyway.
  await page.getByTestId('search-mode-meaning').click();
  await expect(page.getByText(/It still feels slow on my phone/)).toBeVisible();
  await expect(page.getByText('1 passage in 1 note')).toBeVisible();

  const asked = recorder.searches.filter((s) => s.name === 'embed');
  expect(asked.length).toBeGreaterThan(0);
  expect(asked[asked.length - 1].body).toMatchObject({ query: 'cost' });
});

test('which kind of search you were doing is kept in the address', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openSearch(page, 'Meaning');
  await page.getByTestId('search-field').fill('cost');
  await expect(page.getByText(/It still feels slow on my phone/)).toBeVisible();

  await expect.poll(() => new URL(page.url()).searchParams.get('mode')).toBe('meaning');
  await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('cost');

  // And opening that address again opens the same search, not a different one.
  await gotoApp(page, '/search?q=cost&mode=meaning');
  await expect(page.getByRole('tab', { name: 'Meaning' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText(/It still feels slow on my phone/)).toBeVisible();
});

test('searching by words is the default, so it is left out of the address', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openSearch(page, 'Words');
  await page.getByTestId('search-field').fill('slow');
  await expect(page.getByText(/It still feels slow on my phone/)).toBeVisible();

  await expect.poll(() => new URL(page.url()).searchParams.get('mode')).toBeNull();
});

test('a result opens the note at the moment it came from', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openSearch(page, 'Meaning');
  await page.getByTestId('search-field').fill('cost');

  await page.getByText(/It still feels slow on my phone/).click();

  // The passage starts at the second transcript line, so that line is lit up.
  await expect(page.getByTestId('note-screen')).toBeVisible();
  await expect(page.getByLabel(/It still feels slow on my phone.*Highlighted/)).toBeVisible();
});

test('the filters are on this screen now, and they reach the server', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openSearch(page, 'Meaning');
  await page.getByTestId('search-field').fill('cost');
  await expect(page.getByText(/It still feels slow on my phone/)).toBeVisible();

  await page.getByTestId('search-filters').click();
  await shown(page.getByRole('checkbox', { name: 'Ready', exact: true })).first().click();
  await shown(page.getByRole('button', { name: 'Show these notes' })).first().click();

  // THE LIT PILL IS WHERE "Ready" NOW SHOWS, not a chip beside it. Until 2026-12-14 this row
  // was one Filters button and every filter that was on drew its own chip; picking Ready in the
  // sheet now lights the Ready pill instead, and the chip stands down rather than saying the
  // same thing twice. The script asserted the chip and was the only thing in the suite that
  // noticed the row had been rebuilt.
  await expect(shown(page.getByTestId('search-quick-ready')).first()).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('search-filter-chip-Ready')).toBeHidden();
  await expect(shown(page.getByText('Filters (1)')).first()).toBeVisible();

  await expect
    .poll(() => {
      const asked = recorder.searches.filter((s) => s.name === 'embed');
      return (asked[asked.length - 1]?.body as { filters?: { statuses?: string[] } })?.filters?.statuses ?? [];
    })
    .toEqual(['ready']);

  // And the filter is in the address beside the mode, so the whole view can be kept.
  await expect.poll(() => new URL(page.url()).searchParams.get('status')).toBe('Ready');
});

/**
 * ONE AT A TIME, which needs TWO filters on to mean anything.
 *
 * The older version of this script put one filter on and took it off again, which proves
 * nothing about "one at a time" -- it proves "off". It also used Ready, whose chip is
 * deliberately hidden now that the Ready pill says it, so there was nothing left to click.
 * Two filters, and only one of them removed: the other must still be on afterwards.
 */
test('a filter can be taken off again, one at a time', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openSearch(page, 'Meaning');
  await page.getByTestId('search-field').fill('cost');

  await page.getByTestId('search-filters').click();
  await shown(page.getByRole('checkbox', { name: 'Ready', exact: true })).first().click();
  // UPLOAD, NOT RECORDING. "Recording" is both a status (a note being recorded right now) and a
  // source (a note made on a phone), and the sheet offers both -- so asking for a checkbox named
  // Recording ticks whichever comes first and this script quietly tested two statuses instead of
  // a status and a source. Upload is only ever a source.
  await shown(page.getByRole('checkbox', { name: 'Upload', exact: true })).first().click();
  await shown(page.getByRole('button', { name: 'Show these notes' })).first().click();

  await expect(shown(page.getByTestId('search-filter-chip-Upload')).first()).toBeVisible();
  await expect(shown(page.getByText('Filters (2)')).first()).toBeVisible();

  await shown(page.getByRole('button', { name: 'Remove the Upload filter' })).first().click();

  // The one that was removed is gone; the one that was not is still on, still shown by its pill.
  await expect(page.getByTestId('search-filter-chip-Upload')).toBeHidden();
  await expect(shown(page.getByTestId('search-quick-ready')).first()).toHaveAttribute('aria-pressed', 'true');
  await expect(shown(page.getByText('Filters (1)')).first()).toBeVisible();
});

/**
 * THE FOUR QUICK PILLS, which no browser script had ever touched.
 *
 * They replaced the one Filters button on 2026-12-14 and shipped with Jest tests but nothing
 * that drives a real browser, on either screen that shows them. This is Search's half.
 */
test('the four quick filters are one tap, and a second tap puts them back', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openSearch(page, 'Meaning');
  await page.getByTestId('search-field').fill('cost');
  await expect(page.getByText(/It still feels slow on my phone/)).toBeVisible();

  for (const name of ['all', 'needs', 'working', 'ready']) {
    await expect(shown(page.getByTestId(`search-quick-${name}`)).first()).toBeVisible();
  }

  // Nothing is narrowed to begin with, so All is the one that is lit.
  await expect(shown(page.getByTestId('search-quick-all')).first()).toHaveAttribute('aria-pressed', 'true');

  await shown(page.getByTestId('search-quick-working')).first().click();
  await expect(shown(page.getByTestId('search-quick-working')).first()).toHaveAttribute('aria-pressed', 'true');

  // ONE TAP REALLY REACHES THE SERVER. Working is several statuses at once, which is the whole
  // reason it is a pill: it would be four ticks in the sheet.
  await expect
    .poll(() => {
      const asked = recorder.searches.filter((s) => s.name === 'embed');
      return ((asked[asked.length - 1]?.body as { filters?: { statuses?: string[] } })?.filters?.statuses ?? [])
        .length;
    })
    .toBeGreaterThan(1);

  // A lit pill says what its chips would say, so it does not also draw them.
  await expect(page.getByTestId('search-filter-chip-Ready')).toBeHidden();

  // Tapping the lit one puts it back rather than leaving no way out.
  await shown(page.getByTestId('search-quick-working')).first().click();
  await expect(shown(page.getByTestId('search-quick-all')).first()).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => new URL(page.url()).searchParams.get('status')).toBeNull();
});

test('nothing found by meaning says so, and says what it cannot reach', async ({ page }) => {
  await installFakes(page, { meaningHits: [] });
  await signIn(page);
  await openSearch(page, 'Meaning');
  await page.getByTestId('search-field').fill('something nobody discussed');

  await expect(page.getByText('Nothing about that')).toBeVisible();
  // The honest limit, where somebody meets it rather than buried in the help.
  await expect(page.getByText(/only reaches notes Gyan has read through/)).toBeVisible();
});

test('a search that will not run says so, and offers to try again', async ({ page }) => {
  await installFakes(page, { meaningStatus: 429 });
  await signIn(page);
  await openSearch(page, 'Meaning');
  await page.getByTestId('search-field').fill('cost');

  await expect(page.getByText(/searched a lot in the last hour/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
});

test('more results can be asked for, and they are added to the ones already shown', async ({ page }) => {
  const many = Array.from({ length: 14 }, (_, i) => ({
    ...MEANING_HITS[0],
    chunk_id: `c${i}`,
    snippet: `Passage number ${i} about the sign up screen.`,
    total_count: 14,
    note_count: 1,
  }));
  await installFakes(page, { meaningHits: many });
  await signIn(page);
  await openSearch(page, 'Meaning');
  await page.getByTestId('search-field').fill('cost');

  await expect(page.getByText('Passage number 0 about the sign up screen.')).toBeVisible();
  await expect(page.getByText('Passage number 10 about the sign up screen.')).toBeHidden();

  await page.getByRole('button', { name: 'Show more' }).click();
  await expect(page.getByText('Passage number 10 about the sign up screen.')).toBeVisible();
  // The first page is still there, not replaced.
  await expect(page.getByText('Passage number 0 about the sign up screen.')).toBeVisible();
});

for (const size of [PHONE, DESKTOP]) {
  test(`searching by meaning fits at ${size.width} pixels wide`, async ({ page }) => {
    await page.setViewportSize(size);
    await installFakes(page);
    await signIn(page);
    await openSearch(page, 'Meaning');
    await page.getByTestId('search-field').fill('cost');

    await expect(page.getByText(/It still feels slow on my phone/)).toBeVisible();
    await expect(byId(page, 'search-filters')).toBeVisible();
    await expectNoSideScroll(page);
  });
}
