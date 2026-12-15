/**
 * The row of filters: the button that opens them, and one removable chip per filter that is on.
 *
 * IT LIVES HERE BECAUSE TWO SCREENS DRAW IT. It was written inside Home, which was right while
 * Home was the only screen with filters. Search by meaning (prompt 16) needs the same row, and
 * the same row means the same row -- a second copy would be free to drift in its wording, its
 * spacing or which filters it offers, and nobody would notice until somebody filtered on one
 * screen and got different results on the other.
 */
import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { Pressable } from '@/components/ui/pressable';
import { WORKING_STATUSES, type Status } from '@/components/ui/status-badge';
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

/**
 * THE FOUR QUICK FILTERS, which are the whole filter sheet's four commonest answers.
 *
 * They came from the Sleek drawing of Home (`docs/design/sleek/main-screens/home.png`), which
 * showed a row of pills where this bar had one "Filters" button. The sheet is still there and
 * still holds everything; these are the four that were worth a thumb instead of three taps.
 *
 * Each one REPLACES the others rather than adding to them, because they answer one question --
 * what kind of note am I looking for -- and two answers to one question is a filter nobody can
 * read back. Dates, sources and the search words are untouched, so a quick filter narrows what
 * is already narrowed.
 */
type Quick = 'all' | 'needs' | 'working' | 'ready';

const QUICK_LABEL: Record<Quick, string> = {
  all: 'All',
  needs: 'Needs you',
  working: 'Working',
  ready: 'Ready',
};

const QUICK_ORDER: readonly Quick[] = ['all', 'needs', 'working', 'ready'];

/**
 * What a screen reader says, which is NOT what the pill says.
 *
 * "Ready" alone is the name of a status, and the sheet behind this bar has a Ready checkbox and
 * every row has a Ready badge. Three unrelated things answering to one name is unusable by
 * voice, so the pills say what pressing them does.
 */
const QUICK_SPOKEN: Record<Quick, string> = {
  all: 'Show every note',
  needs: 'Show notes that need you',
  working: 'Show notes being worked on',
  ready: 'Show notes that are ready',
};

function sameStatuses(a: readonly Status[], b: readonly Status[]): boolean {
  return a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|');
}

/**
 * Which pill is lit, if any. Undefined means the filters say something no pill can say -- two
 * statuses picked by hand, say -- and then no pill is lit and the sheet's chips do the talking.
 */
function quickOf(view: ViewState): Quick | undefined {
  if (view.openActions) return view.statuses.length === 0 ? 'needs' : undefined;
  if (view.statuses.length === 0) return 'all';
  if (sameStatuses(view.statuses, WORKING_STATUSES)) return 'working';
  if (sameStatuses(view.statuses, ['Ready'])) return 'ready';
  return undefined;
}

function withQuick(view: ViewState, quick: Quick): ViewState {
  if (quick === 'needs') return { ...view, statuses: [], openActions: true };
  if (quick === 'working') return { ...view, statuses: [...WORKING_STATUSES], openActions: false };
  if (quick === 'ready') return { ...view, statuses: ['Ready'], openActions: false };
  return { ...view, statuses: [], openActions: false };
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

  // A lit pill already says what its chips would say, so the chips stand down. Without this,
  // tapping Working drew seven chips for one tap.
  const quick = quickOf(view);
  const quietChips = quick !== undefined && quick !== 'all';

  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two }}>
      {QUICK_ORDER.map((name) => {
        const lit = quick === name;
        return (
          <Pressable
            key={name}
            testID={`${testIDPrefix}-quick-${name}`}
            accessibilityRole="button"
            accessibilityState={{ selected: lit }}
            // PHONES READ accessibilityState; THE WEB READS NEITHER OF IT. react-native-web
            // 0.21 handles `accessibilityState` only inside TouchableWithoutFeedback and its
            // disabled check -- a Pressable's selected/checked/busy is dropped without a word,
            // so a lit pill was telling a screen reader nothing at all and the blue border was
            // the only cue there was. Six other files in this app already pass both and say so
            // in a comment; this row was written on 2026-12-14 and missed the pattern. The
            // browser suite caught it.
            //
            // `aria-pressed` RATHER THAN `aria-selected`, because the role here is button and
            // ARIA only allows aria-selected on gridcell, option, row and tab. A pill that is
            // on is a button that is pressed, which is exactly what aria-pressed means.
            aria-pressed={lit}
            accessibilityLabel={QUICK_SPOKEN[name]}
            onPress={() => onChange(withQuick(view, lit ? 'all' : name))}
            style={({ pressed }) => ({
              minHeight: MinTouchTarget,
              justifyContent: 'center',
              paddingHorizontal: Spacing.three,
              borderRadius: Radius.pill,
              borderWidth: 1,
              borderColor: lit ? Colors.brand : Colors.glassBorder,
              backgroundColor: lit || pressed ? Colors.backgroundSelected : Colors.glass,
            })}>
            <Body small>{QUICK_LABEL[name]}</Body>
          </Pressable>
        );
      })}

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
      {(quietChips ? [] : view.statuses).map((status) => (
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
      {view.openActions && !quietChips ? (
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
