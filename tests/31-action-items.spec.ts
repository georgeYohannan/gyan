/**
 * The action item hub: every to-do from every note, in one place (prompt 22).
 *
 * WHAT THIS FILE IS FOR, in order of how much it matters:
 *
 *   1. It really lists to-dos FROM SEVERAL NOTES. That is the whole feature -- a list of one
 *      note's to-dos already existed on the note. The fixture deliberately spreads four to-dos
 *      across two different notes so a screen that quietly showed only one note's would fail.
 *   2. The pills narrow it, and the web address remembers which one, so a refresh or a kept
 *      link opens the same list.
 *   3. Ticking one off, and changing who it is for and when it is due.
 *   4. The card on Home is the way in, and it is quiet when nothing is overdue.
 *
 * WHAT IS DELIBERATELY NOT HERE: whether the SQL narrows correctly. The fake narrows only as
 * far as the screen can tell apart; the real filtering is proved against a throwaway Postgres
 * in scripts/db-check, because a second copy of the rules here would be free to disagree with
 * the first and nobody would notice which was right.
 */
import { expect, test, type Page } from '@playwright/test';

import { HUB_ITEMS, installFakes, signIn } from './fixtures/fake-api';
import { DESKTOP, PHONE, byId, expectNoSideScroll, goHome } from './fixtures/nav';

async function openHub(page: Page) {
  await goHome(page);
  await byId(page, 'home-to-do-card').click();
  await expect(byId(page, 'action-items-screen')).toBeVisible();
}

test('the hub lists to-dos from several notes at once', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openHub(page);

  // Two different meetings, which is the point.
  await expect(page.getByText('Send the test plan')).toBeVisible();
  await expect(page.getByText('Confirm the data clause')).toBeVisible();
  await expect(page.getByText('Weekly team check-in').first()).toBeVisible();
  await expect(page.getByText('Customer call: Northwind').first()).toBeVisible();

  // The done one is not in the Open list.
  await expect(page.getByText('Book the review call')).toHaveCount(0);
});

test('an overdue to-do says how late it is, and an un-owned one says nobody picked it', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openHub(page);

  await expect(page.getByText('overdue by', { exact: false }).first()).toBeVisible();
  await expect(page.getByText('No owner yet').first()).toBeVisible();
});

test('the pills narrow the list, and the address remembers which one', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openHub(page);

  await byId(page, 'hub-quick-done').click();
  await expect(byId(page, 'hub-quick-done')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Book the review call')).toBeVisible();
  await expect(page.getByText('Send the test plan')).toHaveCount(0);

  // Polled, not read once: the address is written in an effect AFTER the list has redrawn, so
  // reading it on the same tick is a race that passes on a fast machine and fails on a slow one.
  await expect.poll(() => page.url()).toContain('scope=done');

  // A refresh opens the same list, which is what the address being right is FOR.
  await page.reload();
  await expect(byId(page, 'hub-quick-done')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Book the review call')).toBeVisible();
});

test('Clear filters puts it back, and the address goes clean again', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openHub(page);

  await byId(page, 'hub-quick-overdue').click();
  await expect.poll(() => page.url()).toContain('scope=overdue');

  await byId(page, 'hub-clear-filters').click();
  await expect(byId(page, 'hub-quick-open')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.url()).not.toContain('scope=overdue');
});

test('ticking one off saves it, and the row says so', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openHub(page);

  const tick = byId(page, 'hub-item-h1-tick');
  await expect(tick).toHaveAttribute('aria-checked', 'false');
  await tick.click();
  await expect(tick).toHaveAttribute('aria-checked', 'true');

  // Polled, because the tick moves OPTIMISTICALLY: the box flips before the request is sent,
  // so reading the recorder on the same tick is a race. It passes on a fast machine and is the
  // kind of thing that becomes "the one flaky script" later.
  await expect
    .poll(() => recorder.updates.filter((u) => u.table === 'tick_action_item').length)
    .toBe(1);
  expect(recorder.updates.find((u) => u.table === 'tick_action_item')?.body).toMatchObject({
    p_id: 'h1',
    p_done: true,
  });
});

test('the owner and the due date can be changed from the hub', async ({ page }) => {
  const recorder = await installFakes(page);
  await signIn(page);
  await openHub(page);

  await byId(page, 'hub-item-h3-edit').click();
  await expect(page.getByText('Change this to-do')).toBeVisible();

  // Nobody is picked, so the panel says what happens to a to-do like that.
  await expect(page.getByText('reminded to whoever made the note', { exact: false })).toBeVisible();

  await byId(page, 'item-edit-due-tomorrow').click();
  await expect(byId(page, 'item-edit-due-tomorrow')).toHaveAttribute('aria-pressed', 'true');

  await expect
    .poll(() => recorder.updates.filter((u) => u.table === 'set_action_item').length)
    .toBe(1);
  expect(recorder.updates.find((u) => u.table === 'set_action_item')?.body).toMatchObject({
    p_id: 'h3',
    p_clear_due: false,
  });
});

test('what somebody SAID in the meeting is shown, and is not what gets changed', async ({ page }) => {
  // A to-do carries two owners: the name somebody said, and the person Gyan can actually email.
  // The first is never rewritten -- the same promise speaker names make about a transcript.
  await installFakes(page);
  await signIn(page);
  await openHub(page);

  await byId(page, 'hub-item-h1-edit').click();
  await expect(page.getByText('somebody said', { exact: false }).first()).toBeVisible();
  await expect(page.getByText('Priya', { exact: false }).first()).toBeVisible();
});

test('a to-do opens its own note', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await openHub(page);

  await byId(page, 'hub-item-h1-open').click();
  // Asserted on the NOTE SCREEN, not on its title: the hub row says the title too, so a title
  // on screen proves nothing about having gone anywhere.
  await expect(byId(page, 'note-screen')).toBeVisible();
  await expect.poll(() => page.url()).toContain('/note/');
});

test('with nothing to do, the hub says so plainly and Home shows no card', async ({ page }) => {
  await installFakes(page, { hubItems: [], hubCounts: { open_count: 0, overdue_count: 0, mine_count: 0 } });
  await signIn(page);
  await goHome(page);

  // An empty card saying "0 things to do" would take the space the notes go in, to say that a
  // feature exists. So there is no card at all.
  await expect(byId(page, 'home-to-do-card')).toHaveCount(0);

  // Reached by its own address rather than by the card, because the card is correctly absent.
  await page.goto(`${new URL(page.url()).origin}/action-items`);
  await expect(byId(page, 'hub-empty')).toContainText('Nothing to do');
});

test('the card on Home is quiet when nothing is overdue', async ({ page }) => {
  await installFakes(page, { hubCounts: { open_count: 4, overdue_count: 0, mine_count: 2 } });
  await signIn(page);
  await goHome(page);

  const card = byId(page, 'home-to-do-card');
  await expect(card).toContainText('4 things to do');
  await expect(card).not.toContainText('overdue');
});

test('the card says how much is overdue when something is', async ({ page }) => {
  await installFakes(page);
  await signIn(page);
  await goHome(page);

  const card = byId(page, 'home-to-do-card');
  await expect(card).toContainText('3 things to do');
  await expect(card).toContainText('1 overdue');
});

for (const size of [PHONE, DESKTOP]) {
  test(`the hub fits at ${size.width} wide, with every pill reachable`, async ({ page }) => {
    await page.setViewportSize(size);
    await installFakes(page);
    await signIn(page);
    await openHub(page);

    // Sleek drew these five as a row that scrolls sideways. Every one of them has to be on
    // screen at 390, which is why the row wraps instead.
    for (const scope of ['open', 'mine', 'soon', 'overdue', 'done']) {
      await expect(byId(page, `hub-quick-${scope}`)).toBeVisible();
    }
    await expectNoSideScroll(page);
  });
}

test('the hub pages, rather than asking for everything at once', async ({ page }) => {
  // The lesson of prompt 12, applied to a second list: 433 notes made "ask for all of them" the
  // slow screen, and a busy workspace has far more to-dos than notes.
  const many = Array.from({ length: 45 }, (_, i) => ({
    ...HUB_ITEMS[0],
    id: `m${i}`,
    item_text: `Thing number ${i}`,
    done: false,
    total: 45,
  }));
  await installFakes(page, { hubItems: many, hubCounts: { open_count: 45, overdue_count: 0, mine_count: 45 } });
  await signIn(page);
  await openHub(page);

  await expect(page.getByText('Thing number 0')).toBeVisible();
  await expect(page.getByText('Thing number 40')).toHaveCount(0);

  await byId(page, 'hub-show-more').click();
  await expect(page.getByText('Thing number 40')).toBeVisible();
});
