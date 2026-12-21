import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { Pressable } from '@/components/ui/pressable';
import { TickBox } from '@/components/ui/tick-box';
import { Colors, MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import { dueLabel, isOverdue, ownerLabel, type ActionItem } from '@/lib/action-items';

type Props = {
  item: ActionItem;
  onToggle: (item: ActionItem) => void;
  onOpenNote: (item: ActionItem) => void;
  onEdit: (item: ActionItem) => void;
  saving?: boolean;
  testID?: string;
};

/**
 * One to-do in the hub, which is a different row from the one on a note.
 *
 * A NOTE'S ROW IS A TICK BOX WITH WORDS; THIS ONE IS THREE CONTROLS. On a note you already know
 * which meeting you are in, so the row says the to-do and that is all. Here the whole point is
 * that the to-dos come from everywhere, so each one has to say which meeting it came from, who
 * it is for and when it is due -- and two of those three are things you can change from here.
 *
 * So they are two components rather than one with flags. Trying to make the note's row do this
 * would mean four optional props that are all set on one screen and none on the other.
 *
 * THE TICK BOX IS ITS OWN CONTROL, not the whole row. On a note the whole row toggles, because
 * nothing else on it does anything. Here, tapping the words opens the note and tapping the owner
 * or the date edits it, so a row that also toggled on tap would fire whenever somebody missed.
 */
export function HubItemRow({ item, onToggle, onOpenNote, onEdit, saving, testID }: Props) {
  const overdue = isOverdue(item);
  const due = dueLabel(item);
  const owner = ownerLabel(item);

  return (
    <View
      style={{
        flexDirection: 'row',
        gap: Spacing.three,
        alignItems: 'flex-start',
        paddingVertical: Spacing.two,
        // The orange edge means "this one wants something from you", exactly as it does on a
        // note row on Home. It is a fill, never text, which is the rule for this colour.
        borderLeftWidth: overdue ? 3 : 0,
        borderLeftColor: Colors.record,
        paddingLeft: overdue ? Spacing.three : 0,
        borderBottomWidth: 1,
        borderBottomColor: Colors.glassBorder,
      }}>
      <Pressable
        testID={testID ? `${testID}-tick` : undefined}
        accessibilityRole="checkbox"
        accessibilityLabel={item.done ? `Mark not done: ${item.text}` : `Mark done: ${item.text}`}
        accessibilityState={{ checked: item.done, busy: !!saving, disabled: !!saving }}
        aria-checked={item.done}
        disabled={saving}
        onPress={() => onToggle(item)}
        style={{ minWidth: MinTouchTarget, minHeight: MinTouchTarget, justifyContent: 'center' }}>
        <TickBox checked={item.done} />
      </Pressable>

      <View style={{ flex: 1, gap: Spacing.one }}>
        <Pressable
          testID={testID ? `${testID}-open` : undefined}
          accessibilityRole="link"
          accessibilityLabel={`${item.text}. Open ${item.noteTitle}.`}
          onPress={() => onOpenNote(item)}
          style={{ minHeight: MinTouchTarget, justifyContent: 'center' }}>
          <Body
            color={item.done ? 'textSecondary' : 'text'}
            style={item.done ? { textDecorationLine: 'line-through' } : undefined}>
            {item.text}
          </Body>
        </Pressable>

        {/* THE NOTE'S NAME GETS ITS OWN LINE, ALWAYS.
            It used to sit beside the owner and the date in a wrapping row, which looked right
            for two of the three rows on the first real screenshot and clipped the third: the row
            only wrapped when the owner and date happened to be long enough to push it over, so a
            to-do with nobody picked and no date ran off the right edge. Accidentally correct is
            worse than plainly wrong, because it survives review. */}
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Pressable
            testID={testID ? `${testID}-edit` : undefined}
            accessibilityRole="button"
            accessibilityLabel={`Change who this is for and when it is due. Now: ${owner}, ${due}.`}
            onPress={() => onEdit(item)}
            style={({ pressed }) => ({
              minHeight: MinTouchTarget,
              justifyContent: 'center',
              paddingHorizontal: Spacing.two,
              marginLeft: -Spacing.two,
              borderRadius: Radius.pill,
              backgroundColor: pressed ? Colors.backgroundSelected : 'transparent',
            })}>
            <Body small color="link">
              {owner}
              {' · '}
              <Body small color={overdue ? 'danger' : 'link'}>
                {due}
              </Body>
            </Body>
          </Pressable>
        </View>

        <Body small color="textSecondary" numberOfLines={1}>
          {item.noteTitle}
        </Body>
      </View>
    </View>
  );
}
