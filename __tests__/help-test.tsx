import fs from 'fs';
import path from 'path';
import { Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { HelpButton } from '@/components/help/help-button';
import { getHelp, HELP } from '@/content/help';
import { Motion } from '@/constants/theme';
import { useMotion } from '@/hooks/use-motion';

// Lets a test switch the phone's "reduce motion" setting on.
let mockReduced = false;
jest.mock('react-native-reanimated', () =>
  Object.create(jest.requireActual('react-native-reanimated'), {
    useReducedMotion: { value: () => mockReduced },
  }),
);
afterEach(() => {
  mockReduced = false;
});

describe('help content file', () => {
  test.each(Object.values(HELP))('"$id" has a title, 2 to 4 sentences, and an image', (entry) => {
    expect(entry.title.length).toBeGreaterThan(0);
    expect(entry.sentences.length).toBeGreaterThanOrEqual(2);
    expect(entry.sentences.length).toBeLessThanOrEqual(4);
    expect(entry.images.length).toBeGreaterThanOrEqual(1);
    for (const img of entry.images) expect(img.alt.length).toBeGreaterThan(0);
  });

  test('"home" and "newNote" explain statuses, the monthly limit, and file sizes', () => {
    const words = (id: string) =>
      [...HELP[id].sentences, ...(HELP[id].lists ?? []).flatMap((l) => [l.heading, ...l.items])].join(' ');
    for (const status of ['Uploading', 'Queued', 'Transcribing', 'Summarizing', 'Ready', 'Failed']) {
      expect(words('home')).toContain(status);
    }
    expect(words('home')).toMatch(/monthly limit/i);
    expect(words('newNote')).toContain('50 MB');
    expect(words('newNote')).toMatch(/MP3/);
  });

  // -------------------------------------------------------------------------------------
  // The connecting instructions. Added after the founder connected Slack and Outlook by hand
  // in production and found that the help explained what the integrations DO and never once
  // explained how to connect one, or what to do when the button would not work.
  // -------------------------------------------------------------------------------------
  const words = (id: string) =>
    [...HELP[id].sentences, ...(HELP[id].lists ?? []).flatMap((l) => [l.heading, ...l.items])].join(' ');

  test('"settingsIntegrations" walks through connecting a calendar', () => {
    const w = words('settingsIntegrations');
    expect(w).toContain('Connect Google Calendar');
    expect(w).toContain('Connect Outlook');
    expect(w).toContain('Upcoming meetings');
    expect(w).toMatch(/read-only/i);
  });

  test('"settingsIntegrations" explains a grey Connect button', () => {
    const w = words('settingsIntegrations');
    // The exact words the screen shows, so help and screen cannot drift apart.
    expect(w).toContain('Meeting bot is switched off for this account.');
    expect(w).toMatch(/nothing is broken/i);
    // It must say what to actually do, not only what happened.
    expect(w).toMatch(/ask (them|Gyan)/i);
  });

  test('"settingsIntegrations" says whose calendar is whose', () => {
    const w = words('settingsIntegrations');
    expect(w).toMatch(/anybody on the account can connect their own/i);
    expect(w).toMatch(/includes the account owner/i);
  });

  test('"channels" walks through Slack and Teams, and covers admin approval', () => {
    const w = words('channels');
    expect(w).toContain('Press Connect Slack.');
    expect(w).toMatch(/administrator/i);
    expect(w).toMatch(/request has been sent/i);
    // Teams: the four real steps, and how to tell a whole address from a cut-short one.
    expect(w).toContain('Workflows');
    expect(w).toContain('Send webhook alerts to a channel');
    expect(w).toContain('powerplatform.com');
    expect(w).toContain('logic.azure.com');
  });

  test('"channels" says connecting is owner-only, in the screen\u2019s own words', () => {
    expect(words('channels')).toContain('Only the account owner can change this.');
  });

  test('the design entry is marked for builders only', () => {
    expect(HELP.design.builderOnly).toBe(true);
  });
});

describe('HelpButton and HelpPanel', () => {
  test('opens with the title, sentences, and label, then closes', async () => {
    jest.useFakeTimers();
    await render(<HelpButton helpId="design" />);
    expect(screen.queryByText(HELP.design.title)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Help' }));
    expect(screen.getByText(HELP.design.title)).toBeTruthy();
    expect(screen.getByText('For builders only')).toBeTruthy();
    for (const s of HELP.design.sentences) expect(screen.getByText(s)).toBeTruthy();
    expect(screen.getByLabelText(HELP.design.images[0].alt)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await act(async () => {
      jest.advanceTimersByTime(Motion.revealMs + 50);
    });
    expect(screen.queryByText(HELP.design.title)).toBeNull();
    jest.useRealTimers();
  });

  test('shows nothing for an unknown help id', async () => {
    await render(<HelpButton helpId="nope" />);
    expect(screen.queryByRole('button', { name: 'Help' })).toBeNull();
  });

  /**
   * A SCREEN WITH TWO HELP BUTTONS HAS TO SAY WHICH IS WHICH.
   *
   * Settings, Integrations has the page's own "?" and a second one beside the Slack and Teams
   * section. While both answered to "Help" a screen reader read them out identically and there
   * was no way to ask for one of them. Written 2026-12-22, with the fix.
   */
  test('a second help button on one screen can be given its own name', async () => {
    await render(<HelpButton helpId="channels" label="Help with Slack and Teams" />);
    expect(screen.getByRole('button', { name: 'Help with Slack and Teams' })).toBeTruthy();
    // And it is NOT reachable as the page's help button, which is what stops the two colliding.
    expect(screen.queryByRole('button', { name: 'Help' })).toBeNull();
  });

  test('a help button with no name given still says Help', async () => {
    await render(<HelpButton helpId="channels" />);
    expect(screen.getByRole('button', { name: 'Help' })).toBeTruthy();
  });
});

describe('useMotion', () => {
  function Probe() {
    const m = useMotion();
    return <Text>{`${m.ui.duration}/${m.reveal.duration}`}</Text>;
  }
  test('uses 200 ms and 320 ms when motion is allowed', async () => {
    await render(<Probe />);
    expect(screen.getByText(`${Motion.uiMs}/${Motion.revealMs}`)).toBeTruthy();
  });

  test('uses 0 when reduce motion is on', async () => {
    mockReduced = true;
    await render(<Probe />);
    expect(screen.getByText('0/0')).toBeTruthy();
  });
});

/**
 * EVERY HELP PICTURE REALLY EXISTS ON DISK, AND IS A REAL PICTURE.
 *
 * This is here because the failure is circular and costs an hour every time. `help.ts` pulls its
 * pictures in with `require()`, which Metro resolves when the bundle is BUILT -- so a help entry
 * naming a picture that is not there yet does not fail quietly. It stops the web bundle from
 * building at all. And the browser script that generates those pictures needs the web bundle to
 * build before it can take them.
 *
 * So writing the help entry first and generating the pictures second cannot work, and the error
 * it produces ("Process from config.webServer was not able to start") says nothing about help or
 * about pictures. It has caught this project twice.
 *
 * The size check is the other half: a one-byte placeholder resolves perfectly well, so without
 * it the obvious way out of the circle -- make an empty file, build, shoot -- leaves a blank
 * image in the help if the shoot is then forgotten.
 */
describe('every help picture is on disk', () => {
  const fs = require('node:fs') as typeof import('fs');
  const path = require('node:path') as typeof import('path');

  const source = fs.readFileSync(path.join(__dirname, '..', 'src/content/help.ts'), 'utf8');
  const named = [...source.matchAll(/require\('\.\.\/\.\.\/(docs\/help\/images\/[^']+)'\)/g)].map(
    (m) => m[1],
  );

  test('there are pictures to check, so this cannot pass by finding none', () => {
    expect(named.length).toBeGreaterThan(50);
  });

  test.each(named)('%s exists and is a real picture', (file) => {
    const full = path.join(__dirname, '..', file);
    expect(fs.existsSync(full)).toBe(true);
    // A 1x1 placeholder is about 70 bytes. A real screenshot of a phone screen is tens of
    // thousands. Anything under 2,000 is a placeholder somebody forgot to replace.
    expect(fs.statSync(full).size).toBeGreaterThan(2_000);
  });
});

/**
 * EVERY HELP BUTTON IN THE APP POINTS AT A HELP ENTRY THAT EXISTS, AND EVERY ENTRY CAN BE REACHED.
 *
 * Both halves of this have gone wrong, in both directions, and neither failed loudly:
 *
 *   - `helpId="transcript"` pointed at an entry that HAS NEVER EXISTED, so the "What language was
 *     spoken?" picker had no help button at all from the day it was built until prompt 20 noticed.
 *     `HelpButton` returns `null` for an id it does not know, so a wrong id draws nothing.
 *   - The `channels` entry -- 48 lines about Slack and Teams, with four screenshots the browser
 *     scripts generate on every run -- had no button anywhere in the app. Prompt 22's newest
 *     feature shipped with help nobody could open. The second audit found it on 2026-12-22.
 *
 * So the ids are read out of the source as text. A test that rendered screens could not do this:
 * most of these screens need a signed-in account, a note and a server before they draw anything,
 * which is the same reason `__tests__/test-ids-test.ts` reads rather than renders.
 */
describe('help buttons and help entries agree with each other', () => {
  /** Every file under src/, so a new screen is covered the day it is written. */
  function everySourceFile(dir: string): string[] {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...everySourceFile(full));
      else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
    }
    return out;
  }

  const src = path.join(__dirname, '..', 'src');
  const files = everySourceFile(src);

  /** Only ids written as a plain string. The note screen picks one of four by its open tab. */
  /**
   * COMMENTS ARE STRIPPED FIRST, and that is not tidiness -- it is a fault this check caused on
   * its first run. The comment in `channel-section.tsx` explaining this very problem quotes the
   * old broken `helpId="transcript"` as the example of what went wrong, and the sweep read it as
   * a real help button and failed. A check that cannot tell a line of code from a line about
   * code reports the documentation as the bug.
   */
  const withoutComments = (text: string) =>
    text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  // TWO SWEEPS, because the two questions below want different strictness.
  //
  //   `used`      the ids this app definitely passes as a help id. Every one must be a real
  //               entry, so this one has to be exact.
  //   `reachable` everything that MIGHT be a help id, including both branches of a ternary.
  //               Only used to answer "can this entry be opened from anywhere", where a false
  //               positive costs nothing and a false negative costs a wrong failure.
  //
  // They are separate because a `helpId={...}` expression also contains strings that are not
  // help ids at all -- the note screen's reads `tab === 'Chat' ? 'noteChat' : ...` -- and one
  // sweep doing both jobs either reports 'Chat' as a missing entry or stops checking the real
  // ones.
  const used = new Map<string, string>();
  const reachable = new Set<string>();
  for (const file of files) {
    const text = withoutComments(fs.readFileSync(file, 'utf8'));
    // Two plain spellings: a JSX attribute, and a plain object field -- which is how the
    // sign-up and log-in screens pass theirs, both of them sharing one form component.
    for (const m of text.matchAll(/helpId(?:="([A-Za-z]+)"|:\s*'([A-Za-z]+)')/g)) {
      used.set(m[1] ?? m[2], path.relative(src, file));
    }
    // And the third spelling: `helpId={...}` holding an EXPRESSION, where the screen picks
    // which entry to open from what it is currently showing. Every quoted name inside the
    // braces counts.
    //
    // THIS USED TO BE A LIST OF FOUR ALLOWED NAMES, for the note screen's four tabs. By prompt
    // 22.5 three more screens had learned the same trick -- Sign up opens the access code entry
    // while the door is closed, and Plan and usage opens the grant entry while there is a grant
    // -- and the list had not been touched, so this swept up none of them and reported three
    // perfectly reachable entries as unreachable. A list of allowed names has to be edited every
    // time a screen learns a new state, and that edit is exactly the one that gets forgotten.
    for (const m of text.matchAll(/helpId=\{([^}]*)\}/g)) {
      for (const quoted of m[1].matchAll(/'([A-Za-z]+)'/g)) {
        reachable.add(quoted[1]);
      }
    }
  }

  test('the sweep really found the help buttons, rather than quietly finding none', () => {
    expect(used.size).toBeGreaterThanOrEqual(25);
  });

  test.each([...used.entries()])('helpId "%s" (used in %s) is a real entry', (id) => {
    expect(getHelp(id)).toBeDefined();
  });

  /**
   * And the other direction. An entry nobody can open is 48 lines of text and a handful of
   * screenshots that cost something to generate and help nobody.
   *
   * `design` is the one deliberate exception: it belongs to the builders-only design page, which
   * carries its own button and is not part of the app anybody buys.
   */
  test('every help entry can be opened from somewhere in the app', () => {
    const unreachable = Object.keys(HELP).filter((id) => !used.has(id) && !reachable.has(id));
    expect(unreachable).toEqual([]);
  });
});
