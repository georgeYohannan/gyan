import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { Heading } from '@/components/ui/heading';
import { PillRow, QuickPill } from '@/components/ui/pills';
import { SlidePanel } from '@/components/ui/slide-panel';
import { TextField } from '@/components/ui/text-field';
import { Spacing } from '@/constants/theme';
import { dueLabel, type ActionItem } from '@/lib/action-items';
import type { Member } from '@/lib/team';

type Props = {
  item: ActionItem | undefined;
  people: Member[];
  onClose: () => void;
  onSave: (changes: { ownerUserId?: string | null; dueDate?: string | null }) => Promise<void>;
};

/** A date this many days from today, as the database writes one. */
function inDays(days: number): string {
  const day = new Date();
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** The coming Friday, or the one after if today is already Friday. */
function thisFriday(): string {
  const day = new Date();
  const ahead = (5 - day.getUTCDay() + 7) % 7 || 7;
  return inDays(ahead);
}

const WHEN: { key: string; label: string; spoken: string; value: () => string }[] = [
  { key: 'today', label: 'Today', spoken: 'Due today', value: () => inDays(0) },
  { key: 'tomorrow', label: 'Tomorrow', spoken: 'Due tomorrow', value: () => inDays(1) },
  { key: 'friday', label: 'Friday', spoken: 'Due on Friday', value: thisFriday },
  { key: 'week', label: 'Next week', spoken: 'Due in a week', value: () => inDays(7) },
];

const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Changing who a to-do is for and when it is due.
 *
 * THE OWNER IS PICKED FROM THE PEOPLE ON THIS ACCOUNT, AND NOT TYPED. A typed name looks more
 * flexible and would be worse: a reminder has to reach somebody, and a name is not an address.
 * The database refuses an owner from outside the account anyway (`set_action_item` raises
 * `not_on_this_account`), so a free text box would be offering something that cannot be saved.
 *
 * WHAT SOMEBODY SAID IS SHOWN BUT NEVER EDITED. "Priya" came out of the transcript and stays
 * there whatever happens here, which is the same promise speaker names make: the transcript is
 * never rewritten, the real name is drawn over it.
 *
 * FOUR QUICK DATES AND A TYPED ONE. A calendar grid is the obvious answer and is the wrong one
 * here: a to-do out of a meeting is almost always due today, tomorrow, Friday or next week, and
 * a grid makes those four into three taps each. The box underneath is there for the fifth case.
 */
export function ActionItemEditor({ item, people, onClose, onSave }: Props) {
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState<string | undefined>();

  // Start from what is saved each time a different to-do is opened, so reopening never shows the
  // last one's half-finished edit.
  useEffect(() => {
    setTyped(item?.dueDate ?? '');
    setProblem(undefined);
    setBusy(undefined);
  }, [item?.id, item?.dueDate]);

  // Nothing is drawn at all with no item open. It is NOT a hidden SlidePanel: `usePanelTurn`
  // counts mounted panels to stop two being on screen at once on a phone, so an always-mounted
  // one that happens to be invisible is a panel in that count for ever.
  if (!item) return null;

  const save = async (name: string, changes: Parameters<typeof onSave>[0]) => {
    setBusy(name);
    setProblem(undefined);
    try {
      await onSave(changes);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Gyan could not save that just now.');
    } finally {
      setBusy(undefined);
    }
  };

  const saveTyped = async () => {
    const value = typed.trim();
    if (value !== '' && !DATE_SHAPE.test(value)) {
      setProblem('Write the date as 2027-01-09: four digits, two, two.');
      return;
    }
    await save('typed', { dueDate: value === '' ? null : value });
  };

  return (
    <SlidePanel visible onClose={onClose} label="Change this to-do" testIDPrefix="item-edit">
      <View style={{ gap: Spacing.four }}>
        <View style={{ gap: Spacing.one }}>
          <Heading level={2}>Change this to-do</Heading>
          <Body color="textSecondary">{item.text}</Body>
        </View>

        {problem ? (
          <Body color="danger" accessibilityLiveRegion="polite" testID="item-edit-problem">
            {problem}
          </Body>
        ) : null}

        <View style={{ gap: Spacing.two }}>
          <Heading level={3}>Who it is for</Heading>
          {item.ownerName?.trim() ? (
            <Body small color="textSecondary">
              {`In the meeting somebody said “${item.ownerName.trim()}”. That stays whatever you pick here.`}
            </Body>
          ) : null}
          <PillRow>
            {people.map((person) => (
              <QuickPill
                key={person.userId}
                testID={`item-edit-owner-${person.userId}`}
                label={person.isYou ? `${person.name} (you)` : person.name}
                spokenLabel={`Give this to ${person.name}`}
                lit={item.ownerUserId === person.userId}
                onPress={() => save(person.userId, { ownerUserId: person.userId })}
              />
            ))}
            <QuickPill
              testID="item-edit-owner-nobody"
              label="Nobody"
              spokenLabel="Give this to nobody"
              lit={item.ownerUserId === null}
              onPress={() => save('nobody', { ownerUserId: null })}
            />
          </PillRow>
          {item.ownerUserId === null ? (
            <Body small color="textSecondary">
              {'A to-do with nobody picked is reminded to whoever made the note.'}
            </Body>
          ) : null}
        </View>

        <View style={{ gap: Spacing.two }}>
          <Heading level={3}>When it is due</Heading>
          <Body small color="textSecondary">
            {item.dueText?.trim()
              ? `In the meeting somebody said “${item.dueText.trim()}”. Now: ${dueLabel(item)}.`
              : `Now: ${dueLabel(item)}.`}
          </Body>
          <PillRow>
            {WHEN.map((choice) => {
              const value = choice.value();
              return (
                <QuickPill
                  key={choice.key}
                  testID={`item-edit-due-${choice.key}`}
                  label={choice.label}
                  spokenLabel={choice.spoken}
                  lit={item.dueDate === value}
                  onPress={() => save(choice.key, { dueDate: value })}
                />
              );
            })}
            <QuickPill
              testID="item-edit-due-none"
              label="No date"
              spokenLabel="Give this no date"
              lit={item.dueDate === null}
              onPress={() => save('nodate', { dueDate: null })}
            />
          </PillRow>

          <TextField
            label="Or a date of your own"
            placeholder="2027-01-09"
            value={typed}
            onChangeText={setTyped}
            autoCapitalize="none"
            testID="item-edit-due-typed"
          />
          <Button
            label="Save that date"
            variant="secondary"
            loading={busy === 'typed'}
            disabled={!!busy}
            onPress={saveTyped}
            testID="item-edit-save-typed"
          />
        </View>

        <Button label="Done" onPress={onClose} testID="item-edit-close" />
      </View>
    </SlidePanel>
  );
}
