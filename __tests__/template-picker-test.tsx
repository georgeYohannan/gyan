/**
 * Which template is where in the list, which turned out to matter more than it sounds.
 *
 * ON 2026-12-19 THE FOUNDER MADE A TEMPLATE AND REPORTED IT MISSING from this picker, while
 * Settings → Meeting templates showed it perfectly well. It was not missing. The query orders
 * built-in templates first, so it sat underneath all six of Gyan's, in a sheet that covers 88%
 * of a phone and gives no sign that it scrolls. On a phone the one you have just made is the
 * one you cannot see.
 *
 * The database was checked rather than blamed: the read rule allows an account its own
 * templates, a new one is `is_active` by default, and `sort_order` defaults to 100. Nothing
 * was wrong down there.
 */
import { act, render, screen } from '@testing-library/react-native';

import { TemplatePicker } from '@/components/notes/template-picker';
import type { SummaryTemplate } from '@/lib/summary-templates';

function builtIn(key: string, name: string): SummaryTemplate {
  return {
    id: `id-${key}`,
    key,
    name,
    description: `What ${name} is for.`,
    sections: [{ key: 'one', heading: 'Key points', guidance: 'g' }],
    isBuiltIn: true,
  };
}

function mine(name: string): SummaryTemplate {
  return {
    id: `id-${name}`,
    key: null,
    name,
    description: null,
    sections: [{ key: 'asks', heading: 'Asks', guidance: 'g' }],
    isBuiltIn: false,
  };
}

/** The six that come with Gyan, in the order the database hands them over. */
const GYANS = [
  builtIn('general', 'General meeting'),
  builtIn('sales_call', 'Sales call'),
  builtIn('interview', 'Interview'),
  builtIn('standup', 'Daily standup'),
  builtIn('one_on_one', 'One-on-one'),
  builtIn('kickoff', 'Project kickoff'),
];

async function show(templates: SummaryTemplate[]) {
  await act(async () => {
    render(
      <TemplatePicker
        title="Write it up as"
        hint="The same recording, written up a different way."
        templates={templates}
        selectedId={null}
        visible
        onPick={() => undefined}
        onClose={() => undefined}
      />,
    );
  });
}

/** The names in the order somebody scrolling would meet them. */
function namesInOrder() {
  return screen
    .queryAllByRole('radio', { includeHiddenElements: true })
    .map((row) => String(row.props.accessibilityLabel).split('.')[0]);
}

describe('where your own templates sit', () => {
  test('THE BUG: yours comes first, not under all six of Gyan’s', async () => {
    await show([...GYANS, mine('Investor update')]);

    expect(namesInOrder()[0]).toBe('Investor update');
  });

  test('two of your own keep the order the database gave them, still above Gyan’s', async () => {
    await show([...GYANS, mine('Investor update'), mine('Board review')]);

    expect(namesInOrder().slice(0, 3)).toEqual(['Investor update', 'Board review', 'General meeting']);
  });

  test('nothing is lost on the way: every template is still listed', async () => {
    const all = [...GYANS, mine('Investor update')];
    await show(all);

    expect(namesInOrder()).toHaveLength(all.length);
    for (const one of all) {
      expect(screen.getByTestId(`template-option-${one.key ?? one.id}`)).toBeTruthy();
    }
  });

  test('Gyan’s six keep the order they were given', async () => {
    await show([...GYANS, mine('Investor update')]);

    expect(namesInOrder().slice(1)).toEqual(GYANS.map((one) => one.name));
  });
});

describe('the headings that say which is which', () => {
  test('a list with both groups says which is which', async () => {
    await show([...GYANS, mine('Investor update')]);

    expect(screen.getByRole('header', { name: 'Your templates' })).toBeTruthy();
    expect(screen.getByRole('header', { name: "Gyan's templates" })).toBeTruthy();
  });

  /**
   * An account that has never made a template -- which is every account on its first day --
   * should not be told that six templates are "Gyan's". There is nothing to tell them apart
   * from, so the heading is noise above a list that needs none.
   */
  test('an account with none of its own gets no headings at all', async () => {
    await show(GYANS);

    expect(screen.queryByRole('header', { name: "Gyan's templates" })).toBeNull();
    expect(screen.queryByRole('header', { name: 'Your templates' })).toBeNull();
    expect(namesInOrder()).toHaveLength(6);
  });

  test('each heading appears once, however many are under it', async () => {
    await show([...GYANS, mine('Investor update'), mine('Board review')]);

    expect(screen.getAllByRole('header', { name: 'Your templates' })).toHaveLength(1);
    expect(screen.getAllByRole('header', { name: "Gyan's templates" })).toHaveLength(1);
  });
});

describe('when the list could not be read', () => {
  test('it says so rather than showing an empty sheet', async () => {
    await show([]);

    expect(screen.getByText('Gyan could not load your templates just now.')).toBeTruthy();
    expect(namesInOrder()).toHaveLength(0);
  });
});
