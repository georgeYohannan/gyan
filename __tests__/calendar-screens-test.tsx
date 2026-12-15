/**
 * The Integrations page and the Upcoming meetings list.
 *
 * Four things get their own tests here, because they are the ones that would be expensive to get
 * wrong:
 *
 *   1. THE SWITCH BEING OFF STOPS BOTH SCREENS. Nothing can be connected, and a calendar
 *      connected before the switch was turned off is not offered a list of switches that would
 *      all refuse.
 *   2. THE SAFEST RULE IS THE ONE THAT IS SELECTED, on a page nobody has touched.
 *   3. A BROAD RULE SAVES NOTHING until the notice is confirmed.
 *   4. EVERY MEETING STARTS OFF.
 *
 * The browser scripts (tests/18-calendar.spec.ts) drive the same screens as a person would; these
 * are the cheap, fast version of the same promises, and they are the ones that run on `npm test`.
 */
import { PLATFORM_ROWS } from '../__mocks__/platform-rows';
import { readPlatforms } from '@/lib/meeting-links';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import IntegrationsScreen from '@/app/(app)/settings/integrations';
import UpcomingScreen from '@/app/(app)/(new)/upcoming';
import { attendeeSentence, calendarSummary, isOn, isWaiting, MESSAGES, rowSentence, whenSentence } from '@/lib/calendar';
import type { CalendarConnection, UpcomingMeeting } from '@/lib/calendar';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = jest.requireActual('react');
    useEffect(cb, [cb]);
  },
  Link: ({ children }: { children: React.ReactNode }) => children,
}));

const connection = (over: Partial<CalendarConnection> = {}): CalendarConnection => ({
  id: 'cal-1',
  provider: 'google',
  connectedEmail: 'sam.carter@example.com',
  status: 'connected',
  rule: 'chosen',
  skipWords: [],
  skipWithoutOutsideGuests: false,
  hasConsent: false,
  botEnabled: true,
  ...over,
});

const meeting = (over: Partial<UpcomingMeeting> = {}): UpcomingMeeting => ({
  id: 'event-1',
  title: 'Monday stand-up',
  startsAt: new Date(Date.now() + 2 * 3600_000).toISOString(),
  endsAt: null,
  platform: 'meet',
  attendees: [
    { email: 'sam.carter@example.com', name: 'Sam Carter' },
    { email: 'jo@acme.test', name: 'Jo Rivera' },
  ],
  mine: true,
  scheduled: false,
  noteId: null,
  phase: null,
  chosen: null,
  why: 'you have not turned this meeting on',
  ...over,
});

const mockGetCalendar = jest.fn();
const mockListUpcoming = jest.fn();
const mockChooseMeeting = jest.fn();
const mockSaveRules = jest.fn();
const mockConnect = jest.fn();
const mockDisconnect = jest.fn();

jest.mock('@/lib/calendar', () => ({
  ...jest.requireActual('@/lib/calendar'),
  getCalendar: (...a: unknown[]) => mockGetCalendar(...a),
  listUpcoming: (...a: unknown[]) => mockListUpcoming(...a),
  chooseMeeting: (...a: unknown[]) => mockChooseMeeting(...a),
  saveRules: (...a: unknown[]) => mockSaveRules(...a),
  connectCalendar: (...a: unknown[]) => mockConnect(...a),
  disconnectCalendar: (...a: unknown[]) => mockDisconnect(...a),
}));

const mockGetBotSettings = jest.fn();
const mockSaveBotName = jest.fn();
const mockListPlatforms = jest.fn();
jest.mock('@/lib/meeting-bot', () => ({
  ...jest.requireActual('@/lib/meeting-bot'),
  getBotSettings: (...a: unknown[]) => mockGetBotSettings(...a),
  saveBotName: (...a: unknown[]) => mockSaveBotName(...a),
  // Prompt 15.5: Upcoming meetings names each meeting with its platform's own label out of the
  // table, so it needs the rows. They are the real seed rows, not invented ones.
  listPlatforms: (...a: unknown[]) => mockListPlatforms(...a),
}));

const botSettings = (over: Record<string, unknown> = {}) => ({
  accountId: 'a1',
  isOwner: true,
  enabled: true,
  botName: '',
  effectiveName: 'gyan Notetaker (Sam Carter)',
  platforms: readPlatforms(PLATFORM_ROWS),
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  mockGetCalendar.mockResolvedValue(undefined);
  mockGetBotSettings.mockResolvedValue(botSettings());
  mockListPlatforms.mockResolvedValue(readPlatforms(PLATFORM_ROWS));
  mockListUpcoming.mockResolvedValue({ connection: connection(), meetings: [meeting()] });
  mockChooseMeeting.mockResolvedValue({ ok: true, scheduled: true, noteId: 'n1' });
  // Mirrors the server: saving a rule WITHOUT a consent argument keeps whatever consent is
  // already stored (`save_calendar_rules` does `have_version := p_consent_version or the
  // existing one`). A mock that cleared it made the notice reappear after every save.
  let storedConsent = false;
  mockSaveRules.mockImplementation(async (o: { rule: string; consenting?: boolean }) => {
    if (o.consenting) storedConsent = true;
    return {
      ok: true,
      connection: connection({
        rule: o.rule as CalendarConnection['rule'],
        hasConsent: storedConsent,
      }),
    };
  });
  mockConnect.mockResolvedValue({ ok: true });
  mockDisconnect.mockResolvedValue({ ok: true });
});

/**
 * Draw a screen and let its first reads land.
 *
 * `render` INSIDE the act, which is the pattern __tests__/settings-screens-test.tsx uses. Calling
 * render and then awaiting a separate act gives "You seem to have overlapping act() calls", and
 * the state update leaks into whichever test runs next -- so a suite passes one test at a time
 * and fails as a whole, which is the worst way for a test to be wrong.
 */
const draw = async (Component: React.ComponentType) => {
  await act(async () => {
    render(<Component />);
  });
};

// ---------------------------------------------------------------------------
// The switch
// ---------------------------------------------------------------------------

describe('the switch being off stops both screens', () => {
  test('Integrations says so, and neither Connect button can be pressed', async () => {
    mockGetBotSettings.mockResolvedValue(botSettings({ enabled: false }));
    await draw(IntegrationsScreen);

    expect(screen.getByTestId('integrations-switched-off')).toBeTruthy();
    expect(screen.getByText(/checked by a lawyer/)).toBeTruthy();
    expect(screen.getByTestId('integrations-connect-google').props.accessibilityState.disabled).toBe(
      true,
    );
    expect(
      screen.getByTestId('integrations-connect-microsoft').props.accessibilityState.disabled,
    ).toBe(true);
  });

  test('Upcoming meetings draws no list at all, and says why', async () => {
    // A list of switches that would all refuse is worse than no list.
    mockListUpcoming.mockResolvedValue({
      connection: connection({ botEnabled: false }),
      meetings: [meeting()],
    });
    await draw(UpcomingScreen);

    expect(screen.getByTestId('upcoming-switched-off')).toBeTruthy();
    expect(screen.queryByTestId('upcoming-row-event-1')).toBeNull();
    expect(screen.queryByTestId('upcoming-toggle-event-1')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// The rules
// ---------------------------------------------------------------------------

describe('the auto-join rules', () => {
  test('the safest one is selected on a page nobody has touched', async () => {
    mockGetCalendar.mockResolvedValue(connection());
    await draw(IntegrationsScreen);

    expect(screen.getByTestId('integrations-rule-chosen').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('integrations-rule-organizer').props.accessibilityState.checked).toBe(
      false,
    );
    expect(screen.getByTestId('integrations-rule-any-link').props.accessibilityState.checked).toBe(
      false,
    );
  });

  test('the safest one saves straight away, with no notice to read', async () => {
    mockGetCalendar.mockResolvedValue(connection({ rule: 'any_link', hasConsent: true }));
    mockSaveRules.mockResolvedValue({
      ok: true,
      connection: connection({ rule: 'chosen', hasConsent: true }),
    });
    await draw(IntegrationsScreen);

    await act(async () => {
      fireEvent.press(screen.getByTestId('integrations-rule-chosen'));
    });
    expect(mockSaveRules).toHaveBeenCalledWith(expect.objectContaining({ rule: 'chosen' }));
    expect(screen.queryByTestId('integrations-consent-panel')).toBeNull();
  });

  test('A BROAD RULE SAVES NOTHING until the notice is confirmed', async () => {
    mockGetCalendar.mockResolvedValue(connection());
    await draw(IntegrationsScreen);

    await act(async () => {
      fireEvent.press(screen.getByTestId('integrations-rule-any-link'));
    });

    // The notice appears...
    expect(screen.getByTestId('integrations-consent-panel')).toBeTruthy();
    expect(screen.getByText('Before Gyan joins by itself')).toBeTruthy();
    // ...and nothing has been saved.
    expect(mockSaveRules).not.toHaveBeenCalled();
  });

  test('all five lines of the notice are shown, not a summary of them', async () => {
    const { AUTO_JOIN_CONSENT_LINES } = jest.requireActual('@/content/bot-consent');
    mockGetCalendar.mockResolvedValue(connection());
    await draw(IntegrationsScreen);
    await act(async () => {
      fireEvent.press(screen.getByTestId('integrations-rule-organizer'));
    });

    for (const line of AUTO_JOIN_CONSENT_LINES) {
      expect(screen.getByText(line)).toBeTruthy();
    }
  });

  test('ticking the notice saves the rule, and the consent goes with it', async () => {
    mockGetCalendar.mockResolvedValue(connection());
    await draw(IntegrationsScreen);
    await act(async () => {
      fireEvent.press(screen.getByTestId('integrations-rule-organizer'));
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('integrations-consent'));
    });

    expect(mockSaveRules).toHaveBeenCalledWith(
      expect.objectContaining({ rule: 'organizer', consenting: true }),
    );
  });

  test('a connection that already has the consent needs no second tick', async () => {
    mockGetCalendar.mockResolvedValue(connection({ hasConsent: true }));
    mockSaveRules.mockResolvedValue({
      ok: true,
      connection: connection({ rule: 'any_link', hasConsent: true }),
    });
    await draw(IntegrationsScreen);
    await act(async () => {
      fireEvent.press(screen.getByTestId('integrations-rule-any-link'));
    });

    expect(screen.queryByTestId('integrations-consent-panel')).toBeNull();
    expect(mockSaveRules).toHaveBeenCalledWith(expect.objectContaining({ rule: 'any_link' }));
  });

  test('a refusal puts the rule back to what the server still has', async () => {
    mockGetCalendar.mockResolvedValue(connection({ hasConsent: true }));
    mockSaveRules.mockResolvedValue({ ok: false, message: 'Gyan could not save that.' });
    await draw(IntegrationsScreen);

    await act(async () => {
      fireEvent.press(screen.getByTestId('integrations-rule-any-link'));
    });

    await waitFor(() => expect(screen.getByText('Gyan could not save that.')).toBeTruthy());
    // Showing a setting that is not really set is the worse of the two failures.
    expect(screen.getByTestId('integrations-rule-chosen').props.accessibilityState.checked).toBe(true);
  });

  test('the skip words box is filled from what is saved, as a comma list', async () => {
    mockGetCalendar.mockResolvedValue(connection({ skipWords: ['private', '1:1'] }));
    await draw(IntegrationsScreen);

    expect(screen.getByTestId('integrations-skip-words').props.value).toBe('private, 1:1');
  });
});

// ---------------------------------------------------------------------------
// Connecting and disconnecting
// ---------------------------------------------------------------------------

describe('connecting and disconnecting', () => {
  test('with nothing connected, both services are offered', async () => {
    await draw(IntegrationsScreen);
    expect(screen.getByText('Connect Google Calendar')).toBeTruthy();
    expect(screen.getByText('Connect Outlook')).toBeTruthy();
    // And no rules, because there is nothing for them to apply to.
    expect(screen.queryByTestId('integrations-rule-chosen')).toBeNull();
  });

  test('coming back from a sign-in says what happened', async () => {
    mockParams = { calendar: 'connected' };
    mockGetCalendar.mockResolvedValue(connection());
    await draw(IntegrationsScreen);
    expect(screen.getByText('Your calendar is connected.')).toBeTruthy();
  });

  test('a word nobody recognises still says something, rather than nothing', async () => {
    mockParams = { calendar: 'something_new' };
    await draw(IntegrationsScreen);
    expect(screen.getByText(/could not finish connecting/)).toBeTruthy();
  });

  test('a disconnected Google calendar explains the seven days', async () => {
    // Google's own rule for an app it has not reviewed, not a fault in Gyan.
    mockGetCalendar.mockResolvedValue(connection({ status: 'disconnected' }));
    await draw(IntegrationsScreen);

    expect(screen.getByText(/has disconnected/)).toBeTruthy();
    expect(screen.getByText(/seven days/)).toBeTruthy();
    expect(screen.getByTestId('integrations-reconnect')).toBeTruthy();
    // And no Disconnect, because there is nothing to disconnect.
    expect(screen.queryByTestId('integrations-disconnect')).toBeNull();
  });

  test('a disconnected Outlook calendar does NOT claim the seven days', async () => {
    mockGetCalendar.mockResolvedValue(connection({ provider: 'microsoft', status: 'disconnected' }));
    await draw(IntegrationsScreen);
    expect(screen.queryByText(/seven days/)).toBeNull();
  });

  test('Disconnect asks first, and lists exactly what goes', async () => {
    mockGetCalendar.mockResolvedValue(connection({ hasConsent: true }));
    await draw(IntegrationsScreen);

    await act(async () => {
      fireEvent.press(screen.getByTestId('integrations-disconnect'));
    });

    expect(screen.getByText('Disconnect this calendar?')).toBeTruthy();
    // Regular expressions, because ConfirmDialog draws each detail with a bullet in front of it.
    expect(screen.getByText(/Gyan can no longer read your meetings/)).toBeTruthy();
    expect(screen.getByText(/Which meetings you turned on is deleted/)).toBeTruthy();
    expect(screen.getByText(/Notes already made are kept/)).toBeTruthy();
    // Nothing has happened yet.
    expect(mockDisconnect).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// The notetaker's name
// ---------------------------------------------------------------------------

describe('what the people in the meeting see', () => {
  test('the default is shown as the placeholder, so the box can be left empty', async () => {
    mockGetCalendar.mockResolvedValue(connection());
    await draw(IntegrationsScreen);
    const field = screen.getByTestId('integrations-bot-name');
    expect(field.props.placeholder).toBe('gyan Notetaker (Sam Carter)');
    expect(screen.getByText(/Leave it empty for gyan Notetaker \(Sam Carter\)/)).toBeTruthy();
  });

  test('a team member may read it but not change it', async () => {
    mockGetCalendar.mockResolvedValue(connection());
    mockGetBotSettings.mockResolvedValue(botSettings({ isOwner: false }));
    await draw(IntegrationsScreen);

    expect(screen.getByText('Only the account owner can change what the bot is called.')).toBeTruthy();
    expect(screen.getByTestId('integrations-bot-name').props.editable).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The Upcoming meetings list
// ---------------------------------------------------------------------------

describe('the Upcoming meetings list', () => {
  test('the notice about what everybody sees is first, and is not dismissible', async () => {
    await draw(UpcomingScreen);
    expect(
      screen.getByText(/Everybody in the meeting sees the notetaker by name/),
    ).toBeTruthy();
  });

  test('EVERY MEETING STARTS OFF', async () => {
    mockListUpcoming.mockResolvedValue({
      connection: connection(),
      meetings: [meeting({ id: 'a' }), meeting({ id: 'b' }), meeting({ id: 'c' })],
    });
    await draw(UpcomingScreen);

    for (const id of ['a', 'b', 'c']) {
      expect(screen.getByTestId(`upcoming-toggle-${id}`).props.accessibilityState.checked).toBe(false);
    }
  });

  test('a booked meeting says so in words, not only with a colour', async () => {
    mockListUpcoming.mockResolvedValue({
      connection: connection(),
      meetings: [meeting({ scheduled: true, noteId: 'n1', why: 'you turned this meeting on' })],
    });
    await draw(UpcomingScreen);

    expect(screen.getByText('A notetaker is booked for this meeting.')).toBeTruthy();
    expect(screen.getByTestId('upcoming-cancel-event-1')).toBeTruthy();
  });

  /**
   * THE SWITCH KEEPS ITS On OR Off AND LOSES THE WORD "Record" ABOVE IT.
   *
   * On and Off are the state in words, and tests/18-calendar.spec.ts holds the whole app to
   * that: colour must never be the only signal. "Record" was the redundant half -- the row has
   * one switch, the screen is called Upcoming meetings, the sentence under it begins "Not
   * recording", and a screen reader is told "Record this meeting" either way. Stacked above the
   * switch it also cost enough width that the switch did not fit on the line beside the title
   * on a 390 point phone, and wrapped underneath it.
   */
  test('the switch says On or Off, and does not also say what it is for', async () => {
    mockListUpcoming.mockResolvedValue({
      connection: connection(),
      meetings: [meeting({ why: 'you have not turned this meeting on' })],
    });
    await draw(UpcomingScreen);

    expect(screen.getByText('Off')).toBeTruthy();
    expect(screen.queryByText('Record')).toBeNull();
    // And the sentence underneath still says the thing the switch cannot.
    expect(screen.getByText('Not recording: you have not turned this meeting on.')).toBeTruthy();

    const toggle = screen.getByTestId('upcoming-toggle-event-1');
    expect(toggle.props.accessibilityLabel).toBe('Record this meeting');
    expect(toggle.props.accessibilityState.checked).toBe(false);
    // The web half of that (`aria-checked`) is enforced across the whole of src/ by
    // __tests__/accessibility-state-test.ts, which reads the source rather than the tree.
  });

  test('a meeting already under way offers the note rather than a switch', async () => {
    mockListUpcoming.mockResolvedValue({
      connection: connection(),
      meetings: [meeting({ scheduled: true, phase: 'recording', noteId: 'n1' })],
    });
    await draw(UpcomingScreen);

    expect(screen.getByText('Under way')).toBeTruthy();
    expect(screen.queryByTestId('upcoming-toggle-event-1')).toBeNull();
  });

  test('turning one on asks the server, and a refusal puts the switch back', async () => {
    mockChooseMeeting.mockResolvedValue({ ok: false, message: 'Out of hours.' });
    await draw(UpcomingScreen);

    await act(async () => {
      fireEvent.press(screen.getByTestId('upcoming-toggle-event-1'));
    });

    expect(mockChooseMeeting).toHaveBeenCalledWith('event-1', true);
    await waitFor(() => expect(screen.getByText('Out of hours.')).toBeTruthy());
    expect(screen.getByTestId('upcoming-toggle-event-1').props.accessibilityState.checked).toBe(false);
  });

  test('with nothing connected, it offers to connect rather than showing an error', async () => {
    mockListUpcoming.mockResolvedValue({ connection: undefined, meetings: [] });
    await draw(UpcomingScreen);
    expect(screen.getByTestId('upcoming-no-calendar')).toBeTruthy();
  });

  test('an empty list explains why it is empty', async () => {
    mockListUpcoming.mockResolvedValue({ connection: connection(), meetings: [] });
    await draw(UpcomingScreen);
    expect(screen.getByTestId('upcoming-empty')).toBeTruthy();
    expect(screen.getByText(/only lists meetings a notetaker could actually join/)).toBeTruthy();
  });

  test('a calendar it could not read offers Try again', async () => {
    mockListUpcoming.mockRejectedValue(new Error('Gyan could not read your calendar.'));
    await draw(UpcomingScreen);
    expect(screen.getByTestId('upcoming-retry')).toBeTruthy();
    expect(screen.getByText('Gyan could not read your calendar.')).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// The words
// ---------------------------------------------------------------------------

describe('the sentences the screens are built from', () => {
  test('the Settings row says what is connected and under which rule', () => {
    expect(calendarSummary(undefined)).toContain('Connect Google Calendar or Outlook');
    expect(calendarSummary(connection())).toBe(
      'Google Calendar, sam.carter@example.com. Only meetings I turn on.',
    );
    expect(calendarSummary(connection({ status: 'disconnected' }))).toContain('Connect it again');
  });

  test('a time is written the way somebody would say it', () => {
    const now = new Date('2026-12-03T08:00:00Z');
    expect(whenSentence('2026-12-03T15:00:00Z', now)).toMatch(/^Today, /);
    expect(whenSentence('2026-12-04T09:00:00Z', now)).toMatch(/^Tomorrow, /);
    // Inside the week, the day's name is more use than its number.
    expect(whenSentence('2026-12-06T09:00:00Z', now)).toMatch(/^(Sunday|Saturday|Friday), /);
    // Further out it needs a date, because "Thursday" could be any of several.
    expect(whenSentence('2027-01-15T09:00:00Z', now)).toMatch(/Jan/);
    expect(whenSentence('not a time', now)).toBe('');
  });

  test('the people are counted, and outside guests are counted separately', () => {
    const mine = 'sam.carter@example.com';
    expect(attendeeSentence(meeting(), mine)).toBe('2 people, 1 outside');
    expect(attendeeSentence(meeting({ attendees: [] }), mine)).toBe('Nobody else invited');
    expect(
      attendeeSentence(meeting({ attendees: [{ email: 'dev@example.com', name: null }] }), mine),
    ).toBe('1 person, all from your organisation');
    expect(
      attendeeSentence(
        meeting({ attendees: [{ email: 'jo@acme.test', name: null }] }),
        mine,
      ),
    ).toBe('1 person, all outside guests');
  });

  test('each row explains itself, and never shows a code', () => {
    expect(rowSentence(meeting({ scheduled: true }))).toBe(
      'A notetaker is booked for this meeting.',
    );
    expect(rowSentence(meeting({ why: 'somebody else organised it' }))).toBe(
      'Not recording: somebody else organised it.',
    );
  });

  /**
   * Turned on, and Gyan could not book it -- which is what happens when the account is out of bot
   * hours at that moment. The choice is kept so the next sync books it.
   *
   * The row used to read "Not recording: you turned this meeting on", beside a switch showing
   * Off. Both halves were true and together they said nothing anybody could act on, and worse,
   * Off was a lie about a meeting that was going to record itself.
   */
  test('a meeting turned on but not booked says so, and does not claim to be off', () => {
    const waiting = meeting({ chosen: 'on', scheduled: false, why: 'you turned this meeting on' });
    expect(isWaiting(waiting)).toBe(true);
    expect(isOn(waiting)).toBe(true);
    expect(rowSentence(waiting)).toBe(MESSAGES.waiting);
    expect(rowSentence(waiting)).not.toContain('Not recording');
  });

  test('booked and plain-off are not confused with waiting', () => {
    expect(isWaiting(meeting({ chosen: 'on', scheduled: true }))).toBe(false);
    expect(isWaiting(meeting({ chosen: 'off' }))).toBe(false);
    expect(isWaiting(meeting({ chosen: null }))).toBe(false);
    // A booked meeting is on, and so is one that is only waiting. An untouched one is not.
    expect(isOn(meeting({ scheduled: true, chosen: null }))).toBe(true);
    expect(isOn(meeting({ chosen: null }))).toBe(false);
  });
});

describe('a consent that did not save', () => {
  test('the tick goes back, so nobody is shown a confirmation they never gave', async () => {
    mockGetCalendar.mockResolvedValue(connection());
    mockSaveRules.mockResolvedValue({ ok: false, message: 'Gyan could not save that.' });
    await draw(IntegrationsScreen);

    await act(async () => {
      fireEvent.press(screen.getByTestId('integrations-rule-any-link'));
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('integrations-consent'));
    });

    await waitFor(() => expect(screen.getByText('Gyan could not save that.')).toBeTruthy());
    // Everything goes back: the rule to the safe one, and the notice out of the way with it --
    // there is nothing to confirm while the rule is 'chosen'. Pressing a broad rule again brings
    // it back with an empty box, which is the whole point.
    expect(screen.getByTestId('integrations-rule-chosen').props.accessibilityState.checked).toBe(true);
    expect(screen.queryByTestId('integrations-consent-panel')).toBeNull();

    mockSaveRules.mockResolvedValue({
      ok: true,
      connection: connection({ rule: 'any_link', hasConsent: true }),
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('integrations-rule-any-link'));
    });
    expect(screen.getByTestId('integrations-consent').props.accessibilityState.checked).toBe(false);
  });
});
