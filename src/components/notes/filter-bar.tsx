/**
 * The row of filters: the button that opens them, and one removable chip per filter that is on.
 *
 * IT LIVES HERE BECAUSE TWO SCREENS DRAW IT. It was written inside Home, which was right while
 * Home was the only screen with filters. Search by meaning (prompt 16) needs the same row, and
 * the same row means the same row -- a second copy would be free to drift in its wording, its
 * spacing or which filters it offers, and nobody would notice until somebody filtered on one
 * screen and got different results on the other.
 */
import { Pressable, View } from 'react-native';

import { Body } from '@/components/ui/body';
import { Colors, MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import { describeRange, PRESET_LABEL } from '@/lib/dates';
import { SOURCE_LABEL } from '@/lib/notes';
import { filterCount, filtersFor, isEmptyView, type ViewState } from '@/lib/notes-search';

/** One filter that is on, which can be taken off on its own. */
function FilterChip({ label, onRemove, testIDPrefix }: { label: string; onRemove: () => void; testIDPrefix: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      testID={`${testIDPrefix}-filter-chip-${label}`}
      accessibilityLabel={`Remove the ${label} filter`}
      onPress={onRemove}
      style={({ pressed }) => ({
        minHeight: MinTouchTarget,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        paddingHorizontal: Spacing.three,
        borderRadius: Radius.pill,
        borderWidth: 1,
        borderColor: Colors.glassBorder,
        backgroundColor: pressed ? Colors.backgroundSelected : Colors.glass,
      })}>
      <Body small>{label}</Body>
      <Body small color="textSecondary" accessibilityElementsHidden>
        {'✕'}
      </Body>
    </Pressable>
  );
}

type FilterBarProps = {
  view: ViewState;
  onChange: (next: ViewState) => void;
  onOpen: () => void;
  /** "home" gives home-filters and home-filter-chip-Ready; "search" gives the same for Search. */
  testIDPrefix: string;
  /** Puts everything back, including the words in the box. Shown only when something is on. */
  onClear: () => void;
};

export function FilterBar({ view, onChange, onOpen, onClear, testIDPrefix }: FilterBarProps) {
  // Counted from the RESOLVED filters, not from the view. `filterCount` takes a NoteFilters,
  // whose `from` and `to` are the two moments "Last 7 days" works out to -- and a ViewState
  // happens to fit that type well enough for the compiler while having no `from` at all, so
  // passing the view straight in counts every date filter as no filter. It type-checks and it
  // is wrong, which is the worst combination; a Home test caught it.
  const on = filterCount(filtersFor(view));

  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two }}>
      <Pressable
        testID={`${testIDPrefix}-filters`}
        accessibilityRole="button"
        accessibilityLabel={on === 0 ? 'Filters' : `Filters, ${on} on`}
        onPress={onOpen}
        style={({ pressed }) => ({
          minHeight: MinTouchTarget,
          justifyContent: 'center',
          paddingHorizontal: Spacing.three,
          borderRadius: Radius.pill,
          borderWidth: 1,
          borderColor: on > 0 ? Colors.brand : Colors.glassBorder,
          backgroundColor: on > 0 || pressed ? Colors.backgroundSelected : Colors.glass,
        })}>
        <Body small>{on === 0 ? 'Filters' : `Filters (${on})`}</Body>
      </Pressable>

      {/* Each filter that is on says so, and can be taken off on its own. */}
      {view.preset !== 'any' ? (
        <FilterChip
          testIDPrefix={testIDPrefix}
          label={view.preset === 'custom' ? describeRange(view.custom) : PRESET_LABEL[view.preset]}
          onRemove={() => onChange({ ...view, preset: 'any', custom: {} })}
        />
      ) : null}
      {view.statuses.map((status) => (
        <FilterChip
          key={status}
          testIDPrefix={testIDPrefix}
          label={status}
          onRemove={() => onChange({ ...view, statuses: view.statuses.filter((s) => s !== status) })}
        />
      ))}
      {view.sources.map((source) => (
        <FilterChip
          key={source}
          testIDPrefix={testIDPrefix}
          label={SOURCE_LABEL[source]}
          onRemove={() => onChange({ ...view, sources: view.sources.filter((s) => s !== source) })}
        />
      ))}
      {view.openActions ? (
        <FilterChip
          testIDPrefix={testIDPrefix}
          label="Has something to do"
          onRemove={() => onChange({ ...view, openActions: false })}
        />
      ) : null}

      {/* Taking them all off at once, on the same row as taking one off. It is quiet, because
          it undoes rather than does. */}
      {!isEmptyView(view) ? (
        <Pressable
          testID={`${testIDPrefix}-clear-filters`}
          accessibilityRole="button"
          accessibilityLabel="Clear filters"
          onPress={onClear}
          style={{ minHeight: MinTouchTarget, justifyContent: 'center', paddingHorizontal: Spacing.two }}>
          <Body small color="link">
            Clear filters
          </Body>
        </Pressable>
      ) : null}
    </View>
  );
}
