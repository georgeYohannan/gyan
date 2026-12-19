/**
 * The panel that makes a share link.
 *
 * THE TEST THIS FILE EXISTS FOR is the first one: making a link really shows the link. That
 * sounds too obvious to test until it broke -- the clearing of "the link you made last time"
 * was moved into the function that reads the list, to keep a lint rule happy about setting
 * state from an effect, and `make()` calls that function straight after making a link. So the
 * link was made, saved, and then wiped before anybody saw it. A browser script found it; this
 * is faster and says why.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { ShareDialog } from '@/components/notes/share-dialog';
import type { ShareLink } from '@/lib/sharing';

const mockList = jest.fn();
const mockCreate = jest.fn();
const mockRevoke = jest.fn();
jest.mock('@/lib/sharing', () => ({
  ...jest.requireActual('@/lib/sharing'),
  listShareLinks: (...a: unknown[]) => mockList(...a),
  createShareLink: (...a: unknown[]) => mockCreate(...a),
  revokeShareLink: (...a: unknown[]) => mockRevoke(...a),
}));
jest.mock('@/lib/clipboard', () => ({ copyText: jest.fn(async () => {}) }));

// Named CODE and not CODE for the reason given in tests/fixtures/fake-api.ts.
const CODE = 'ab12cd34'.repeat(8);

function link(over: Partial<ShareLink> = {}): ShareLink {
  return {
    id: 'l1',
    token: CODE,
    includeTranscript: false,
    expiresAt: '2099-01-01T00:00:00Z',
    revokedAt: null,
    viewCount: 0,
    lastViewedAt: null,
    createdAt: '2026-12-16T09:00:00Z',
    ...over,
  };
}

beforeEach(() => {
  mockList.mockReset().mockResolvedValue([]);
  mockCreate.mockReset().mockResolvedValue(link());
  mockRevoke.mockReset().mockResolvedValue(undefined);
});

async function open(props: Partial<React.ComponentProps<typeof ShareDialog>> = {}) {
  return render(
    <ShareDialog meetingId="n1" visible onClose={props.onClose ?? (() => {})} sharingAllowed={props.sharingAllowed ?? true} />,
  );
}

test('making a link shows the link, and does not wipe it a moment later', async () => {
  await open();
  await act(async () => fireEvent.press(screen.getByTestId('share-create')));

  // The link is on screen. Reading the list again after making one must not clear it.
  await waitFor(() => expect(screen.getByTestId('share-fresh-url')).toBeTruthy());
  expect(String(screen.getByTestId('share-fresh-url').props.children)).toContain(`/s/${CODE}`);
  expect(mockList).toHaveBeenCalled();
});

test('the transcript is off unless it is ticked, and the choice is passed on', async () => {
  await open();
  await act(async () => fireEvent.press(screen.getByTestId('share-create')));
  expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ includeTranscript: false, days: 7 }));

  mockCreate.mockClear();
  await act(async () => fireEvent.press(screen.getByTestId('share-with-transcript')));
  await act(async () => fireEvent.press(screen.getByTestId('share-days-30')));
  await act(async () => fireEvent.press(screen.getByTestId('share-create')));
  expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ includeTranscript: true, days: 30 }));
});

test('it says the thing that surprises people about highlights', async () => {
  await open();
  expect(
    screen.getByText(
      'Anything you have highlighted is shown even when the transcript is hidden, because a highlight quotes it.',
    ),
  ).toBeTruthy();
});

test('with sharing switched off for the account, there is nothing to press and it says why', async () => {
  await open({ sharingAllowed: false });
  expect(screen.getByTestId('share-switched-off')).toBeTruthy();
  expect(screen.queryByTestId('share-create')).toBeNull();
});

test('a refusal from the database is turned into words somebody can act on', async () => {
  mockCreate.mockRejectedValue(new Error('sharing_off'));
  await open();
  await act(async () => fireEvent.press(screen.getByTestId('share-create')));
  await waitFor(() =>
    expect(screen.getByText(/Link sharing is switched off for this account/)).toBeTruthy(),
  );
});

test('a link already made shows what it allows, how often it was opened, and can be turned off', async () => {
  mockList.mockResolvedValue([link({ includeTranscript: true, viewCount: 3 })]);
  await open();

  await waitFor(() => expect(screen.getByTestId('share-link-l1')).toBeTruthy());
  expect(screen.getByText('With the transcript')).toBeTruthy();
  expect(screen.getByText('Opened 3 times')).toBeTruthy();

  await act(async () => fireEvent.press(screen.getByTestId('share-revoke-l1')));
  expect(mockRevoke).toHaveBeenCalledWith('l1');
});

test('a link that is already off offers no Copy, because copying a dead address helps nobody', async () => {
  mockList.mockResolvedValue([link({ revokedAt: '2026-12-16T10:00:00Z' })]);
  await open();

  await waitFor(() => expect(screen.getByText(/^Turned off/)).toBeTruthy());
  expect(screen.queryByTestId('share-copy-l1')).toBeNull();
  expect(screen.queryByTestId('share-revoke-l1')).toBeNull();
});

test('an expired link says when it expired rather than just "not working"', async () => {
  mockList.mockResolvedValue([link({ expiresAt: '2020-01-01T00:00:00Z' })]);
  await open();
  // THE DATE IS NOT PINNED, and that is the point rather than a looseness. A date is shown in
  // the reader's own timezone, so midnight UTC on 1 January is 31 December for the founder and
  // 1 January in London -- the first version of this test pinned "Jan 1, 2020" and failed on a
  // machine in the United States, which is the only machine this project runs on.
  await waitFor(() => expect(screen.getByText(/^Expired on \w+ \d+, \d{4}/)).toBeTruthy());
});
