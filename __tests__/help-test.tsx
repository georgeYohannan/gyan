import { Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { HelpButton } from '@/components/help/help-button';
import { HELP } from '@/content/help';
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
