/**
 * The Mind map tab: what prompt 16 added.
 *
 * No AI is ever called here. tests/fixtures/fake-api.ts answers the `mind-map` function with a
 * 202 and then hands back a made-up tree, which is exactly what the real pair does -- the
 * function accepts the job and the map turns up in the table a moment later.
 *
 * WHAT THIS FILE IS FOR, in order of how much it matters:
 *
 *   1. A map opens, and a topic can be opened up. The feature's whole promise.
 *   2. Tapping a topic and pressing through lands on the right transcript line, highlighted.
 *      This is the half that makes a map useful rather than decorative, and it is the half
 *      that depends on arithmetic (a topic's moment -> a line's id) rather than on markup.
 *   3. Nothing is spent without being asked. The empty state says what the button will do,
 *      and Draw it again asks first.
 *   4. A note with no words does not offer to spend money on a map of nothing.
 */
import { expect, test, type Page } from '@playwright/test';

import { installFakes, MIND_MAP_TREE, noteRow, openNote, signIn, TEXT_NOTE_ID, textNoteRow } from './fixtures/fake-api';
import { DESKTOP, PHONE, expectNoSideScroll } from './fixtures/nav';

/** A map already saved for the note, in English. */
const SAVED = { language: 'en', tree: MIND_MAP_TREE };

/** Opens a note and goes to its Mind map tab. */
async function openMap(page: Page) {
  await openNote(page);
  await page.getByTestId('note-tab-mind-map').click();
}

test('a note with words has a Mind map tab', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openMap(page);

  await expect(page.getByText('No mind map yet')).toBeVisible();
  // The button says what it will do, and the sentence above it says nothing is spent on notes
  // nobody maps. Both before any money is spent.
  await expect(page.getByText(/Gyan draws one when you ask for it/)).toBeVisible();
  await expect(page.getByTestId('mind-map-draw')).toBeVisible();
});

test('pressing Draw the map asks the server, says what is happening, and the map arrives', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openMap(page);

  await page.getByTestId('mind-map-draw').click();
  await expect(page.getByText('Drawing the map')).toBeVisible();
  // Walking away does not lose the work, and the screen says so.
  await expect(page.getByText(/You can leave this page/)).toBeVisible();

  // The tab watches the row and draws the map the moment it lands.
  // By name, not by its words: a map's main topic and the note's own title are the same words
  // here on purpose, because that is what a real map of this note would say.
  await expect(page.getByTestId('mind-map-node-0')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('mind-map-node-0')).toHaveText('Weekly team call');

  const asked = recorder.functionCalls.filter((c) => c.name === 'mind-map');
  expect(asked).toHaveLength(1);
  expect(asked[0].body).toMatchObject({ meeting_id: expect.any(String) });
});

test('a saved map opens on the main topic and its branches, and a branch opens up', async ({ page }) => {
  await installFakes(page, { mindMap: SAVED });
  await signIn(page);
  await openMap(page);

  await expect(page.getByTestId('mind-map-node-0')).toHaveText('Weekly team call');
  await expect(page.getByText('Sign up screen')).toBeVisible();
  await expect(page.getByText('Testing this week')).toBeVisible();
  // The third level starts folded: a whole map of an hour-long meeting is a wall on a phone.
  await expect(page.getByText('Slow on phones')).toBeHidden();

  // The disc says how many branches are hidden, which a plus sign would not.
  await page.getByTestId('mind-map-node-0.0-toggle').click();
  await expect(page.getByText('Slow on phones')).toBeVisible();
  await expect(page.getByText('Ship on Friday')).toBeVisible();

  // And it folds away again.
  await page.getByTestId('mind-map-node-0.0-toggle').click();
  await expect(page.getByText('Slow on phones')).toBeHidden();
});

test('tapping a topic shows the words behind it and jumps to that transcript line', async ({ page }) => {
  await installFakes(page, { mindMap: SAVED });
  await signIn(page);
  await openMap(page);

  // "Slow on phones" starts at 4200, which is the second transcript line.
  await page.getByTestId('mind-map-node-0.0-toggle').click();
  await page.getByTestId('mind-map-node-0.0.0').click();

  await expect(page.getByText('First came up at 0:04')).toBeVisible();
  await expect(page.getByText(/It still feels slow on my phone/)).toBeVisible();

  await page.getByTestId('mind-map-open-transcript').click();

  // It lands on the Transcript tab with that line lit up -- the same landing a citation in the
  // chat makes, which is the point: one way to arrive at a moment, not three.
  await expect(page.getByTestId('note-tab-transcript')).toBeVisible();
  await expect(page.getByLabel(/It still feels slow on my phone.*Highlighted/)).toBeVisible();
});

test('the map can be zoomed and put back, with buttons as well as a pinch', async ({ page }) => {
  await installFakes(page, { mindMap: SAVED });
  await signIn(page);
  await openMap(page);

  // A map that can only be zoomed by pinching cannot be zoomed with a mouse, by somebody who
  // cannot pinch, or by this script.
  // RELATIVE TO WHERE IT OPENS, not to 100%. A map opens at the size that FITS the space it has
  // -- `fitScale` in `mind-map.tsx` -- so a narrow window starts at 83% and a wide one at 100%.
  // The old version of this test wrote 100% and 125% down as facts and only passed because it
  // had only ever been run in a wide window; at 390 pixels it read 108% and called the zoom
  // broken. What is actually promised is a step of 25 points each way, and that is what is
  // checked here, so the test is true at any width.
  const level = page.getByTestId('mind-map-zoom-level');

  // AND WAIT FOR THE FIT TO SETTLE BEFORE READING IT. The map cannot fit itself until it has
  // been told how much room it has, so for the first instant it reads 100% and then drops to
  // whatever fits -- 83% in a 390-pixel window. Reading it too early gave 100%, one press of +
  // gave 108%, and the script called the zoom broken for the second time in one afternoon. This
  // waits until the number has stopped moving rather than guessing how long that takes.
  const reading = async () => ((await level.textContent()) ?? '').trim();
  await expect
    .poll(async () => {
      const first = await reading();
      await page.waitForTimeout(250);
      return (await reading()) === first ? first : null;
    })
    .not.toBeNull();

  const opensAt = Number((await reading()).replace('%', ''));
  expect(opensAt).toBeGreaterThanOrEqual(75);
  expect(opensAt).toBeLessThanOrEqual(100);

  await page.getByTestId('mind-map-zoom-in').click();
  await expect(level).toHaveText(`${opensAt + 25}%`);
  await page.getByTestId('mind-map-zoom-out').click();
  await page.getByTestId('mind-map-zoom-out').click();
  await expect(level).toHaveText(`${opensAt - 25}%`);
  await page.getByTestId('mind-map-reset').click();
  await expect(level).toHaveText(`${opensAt}%`);
});

test('the map can be dragged around', async ({ page }) => {
  await installFakes(page, { mindMap: SAVED });
  await signIn(page);
  await openMap(page);

  const canvas = page.getByTestId('mind-map-canvas');
  await expect(canvas).toBeVisible();
  const before = await canvas.boundingBox();
  const box = await page.getByTestId('mind-map-node-0').boundingBox();
  if (!before || !box) throw new Error('the map was not drawn');

  // A real drag, through the mouse, as a person would.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 60, { steps: 10 });
  await page.mouse.up();

  const after = await canvas.boundingBox();
  if (!after) throw new Error('the map vanished');
  expect(Math.abs(after.x - before.x)).toBeGreaterThan(20);
});

test('drawing it again asks first, because it costs money', async ({ page }) => {
  const recorder = await installFakes(page, { mindMap: SAVED });
  await signIn(page);
  await openMap(page);

  await page.getByTestId('mind-map-regenerate').click();
  await expect(page.getByText('Draw this map again?')).toBeVisible();
  await expect(page.getByText(/This costs money/)).toBeVisible();
  // And it says what is NOT touched, which is what somebody about to press it wants to know.
  await expect(page.getByText(/its summary, its to-dos and its chat are not touched/)).toBeVisible();
  expect(recorder.functionCalls.filter((c) => c.name === 'mind-map')).toHaveLength(0);

  await page.getByTestId('mind-map-again-cancel').click();
  await expect(page.getByText('Draw this map again?')).toBeHidden();
  expect(recorder.functionCalls.filter((c) => c.name === 'mind-map')).toHaveLength(0);

  await page.getByTestId('mind-map-regenerate').click();
  await page.getByTestId('mind-map-again-confirm').click();
  await expect.poll(() => recorder.functionCalls.filter((c) => c.name === 'mind-map').length).toBe(1);
});

test('a note with no words does not offer to draw a map of nothing', async ({ page }) => {
  await installFakes(page, { notes: [noteRow({ status: 'queued' })], segments: [], summary: null, actionItems: [] });
  await signIn(page);
  await openMap(page);

  await expect(page.getByText('Nothing to map yet')).toBeVisible();
  await expect(page.getByTestId('mind-map-draw')).toBeHidden();
});

test('a pasted-text note can be mapped too, and gets its own wording when it cannot', async ({ page }) => {
  await installFakes(page, { notes: [textNoteRow({ status: 'queued' })], segments: [], summary: null, actionItems: [] });
  await signIn(page);
  await openNote(page, TEXT_NOTE_ID);
  await page.getByTestId('note-tab-mind-map').click();

  await expect(page.getByText(/This note has no words yet/)).toBeVisible();
});

test('a map that will not draw says so, and offers to try again', async ({ page }) => {
  await installFakes(page, { functionStatus: { 'mind-map': 409 } });
  await signIn(page);
  await openMap(page);

  await page.getByTestId('mind-map-draw').click();
  await expect(page.getByText(/already drawing a map/)).toBeVisible();
  await expect(page.getByTestId('mind-map-retry')).toBeVisible();
});

test('translating is off on this tab, and says why', async ({ page }) => {
  await installFakes(page, { mindMap: SAVED });
  await signIn(page);
  await openMap(page);

  await page.getByTestId('note-more').click();
  // A map is WRITTEN in your language, not translated into it, which is a different thing
  // from the Chat tab's reason and is worth saying differently.
  await expect(page.getByText(/already writes the map in your language/)).toBeVisible();
});

for (const size of [PHONE, DESKTOP]) {
  test(`the map fits at ${size.width} pixels wide`, async ({ page }) => {
    await page.setViewportSize(size);
    await installFakes(page, { mindMap: SAVED });
    await signIn(page);
    await openMap(page);

    await expect(page.getByTestId('mind-map-node-0')).toBeVisible();
    await expect(page.getByTestId('mind-map-zoom-level')).toBeVisible();
    // A map is wider than a phone by nature, which is why it is dragged rather than scrolled.
    // The PAGE must still not scroll sideways.
    await expectNoSideScroll(page);
  });
}
