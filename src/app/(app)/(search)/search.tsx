import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { FilterBar } from '@/components/notes/filter-bar';
import { FilterSheet } from '@/components/notes/filter-sheet';
import { SearchField } from '@/components/notes/search-field';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { HighlightedText } from '@/components/ui/highlighted-text';
import { PageHeader } from '@/components/ui/page-header';
import { Pressable } from '@/components/ui/pressable';
import { Screen } from '@/components/ui/screen';
import { Skeleton } from '@/components/ui/skeleton';
import { TabBar } from '@/components/ui/tab-bar';
import { Colors, FontFamily, Radius, Spacing } from '@/constants/theme';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { formatMoment, shortDate } from '@/lib/dates';
import {
  EMPTY_VIEW,
  FIRST_PAGE,
  NEXT_PAGE,
  filtersFor,
  findPassages,
  viewFromParams,
  viewToParams,
  VIEW_KEYS,
  type Passage,
  type SearchMode,
  type ViewState,
} from '@/lib/notes-search';
import { searchByMeaning, MESSAGES, type MeaningHit } from '@/lib/search-by-meaning';

/** One result, whichever kind of search found it. The screen draws them the same way. */
type Hit = {
  key: string;
  meetingId: string;
  segmentId: string | null;
  noteTitle: string | null;
  noteCreatedAt: string;
  speaker: string | null;
  startMs: number;
  snippet: string;
};

type Load =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; hits: Hit[]; total: number; noteCount: number };

const TABS = ['Words', 'Meaning'] as const;
type Tab = (typeof TABS)[number];

const MODE_FOR_TAB: Record<Tab, SearchMode> = { Words: 'words', Meaning: 'meaning' };
const TAB_FOR_MODE: Record<SearchMode, Tab> = { words: 'Words', meaning: 'Meaning' };

const fromPassage = (p: Passage): Hit => ({
  key: p.segmentId,
  meetingId: p.meetingId,
  segmentId: p.segmentId,
  noteTitle: p.noteTitle,
  noteCreatedAt: p.noteCreatedAt,
  speaker: p.speaker,
  startMs: p.startMs,
  snippet: p.line,
});

const fromMeaning = (h: MeaningHit): Hit => ({
  key: h.chunkId,
  meetingId: h.meetingId,
  segmentId: h.segmentId,
  noteTitle: h.noteTitle,
  noteCreatedAt: h.noteCreatedAt,
  speaker: h.speaker,
  startMs: h.startMs,
  snippet: h.snippet,
});

/**
 * Search: every part of every note that matches, with the moment it was said.
 *
 * Home finds NOTES. This finds the LINES and PASSAGES inside them, which is what
 * docs/product-spec.md asks the Search screen for -- so a half-remembered sentence takes you to
 * the second of the recording it was said in.
 *
 * TWO KINDS OF SEARCHING, ONE SCREEN (prompt 16, founder's choice 2026-12-09). **Words** is what
 * Search has always done: the lines that hold the words you typed. **Meaning** finds the
 * passages that are ABOUT what you typed, blended with the ones that hold the words, so an exact
 * name or number is still found. They are two tabs rather than two screens, because two screens
 * that search the same notes differently is the kind of thing people find confusing -- and
 * rather than one blended box, because somebody hunting an exact phrase is owed the guarantee
 * that only exact matches come back.
 *
 * The results read like a script, which is what they are. Each one is a flat row with a
 * hairline under it, not a card, and the speaker's name is set small and spaced above the
 * line they said -- the one place in Gyan that uses letter spacing on purpose.
 */
export default function SearchScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<Record<string, string>>();

  const [chosen, setChosen] = useState<ViewState>(() => viewFromParams(params));
  const [typed, setTyped] = useState(chosen.query);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // The box owns the words and the sheet owns the filters, so a word typed just before opening
  // the sheet is not thrown away by it (docs/decisions.md 2026-11-21). The settled words are
  // WOVEN INTO the view rather than copied into it by an effect: copying meant a render where
  // the words and the results disagreed, and React rightly warns about setting state in an
  // effect to keep two pieces of state in step.
  const settled = useDebouncedValue(typed, 300);
  const view = useMemo<ViewState>(() => ({ ...chosen, query: settled }), [chosen, settled]);

  /** Everything that decides what comes back. A change here is a different search. */
  const query = view.query.trim();

  // Keep the address in step, so a search can be kept or shared. Keys that have gone are sent
  // empty rather than left behind, or a cleared filter would survive a refresh.
  const written = useRef(JSON.stringify(viewToParams(view)));
  useEffect(() => {
    const next = viewToParams(view);
    const asText = JSON.stringify(next);
    if (asText === written.current) return;
    written.current = asText;
    // Every key, including the ones that have gone -- otherwise a cleared filter would still
    // be in the address after a refresh. UNDEFINED for a key at its default, never an empty
    // string: an empty string leaves "mode=" sitting in the address, which is not the same as
    // not being there (docs/decisions.md 2026-11-21).
    const all: Record<string, string | undefined> = {};
    for (const key of VIEW_KEYS) all[key] = next[key];
    router.setParams(all as Record<string, string>);
  }, [view, router]);

  const filters = useMemo(() => filtersFor(view), [view]);

  /**
   * A name for this exact search, so an answer can say which question it belongs to.
   *
   * The screen is LOADING when the answer it has is for a different question, which is a thing
   * it can work out rather than a thing it has to be told. That is what keeps every setState in
   * a callback where something really happened, instead of in an effect.
   */
  const key = useMemo(() => JSON.stringify([view.mode, query, filters]), [view.mode, query, filters]);
  const [answer, setAnswer] = useState<{ key: string; load: Load }>();
  const [attempt, setAttempt] = useState(0);

  const load: Load =
    query === '' ? { state: 'idle' } : answer?.key === key ? answer.load : { state: 'loading' };

  const askFor = useCallback(
    (offset: number) =>
      view.mode === 'meaning'
        ? searchByMeaning(query, filters, { limit: offset === 0 ? FIRST_PAGE : NEXT_PAGE, offset }).then((page) => ({
            hits: page.hits.map(fromMeaning),
            total: page.total,
            noteCount: page.noteCount,
          }))
        : findPassages(query, { limit: offset === 0 ? FIRST_PAGE : NEXT_PAGE, offset }).then((page) => ({
            hits: page.passages.map(fromPassage),
            total: page.total,
            noteCount: page.noteCount,
          })),
    [query, view.mode, filters],
  );

  useEffect(() => {
    if (query === '') return;
    let alive = true;
    askFor(0)
      .then((page) => {
        if (alive) setAnswer({ key, load: { state: 'ready', ...page } });
      })
      .catch((e: unknown) => {
        if (alive) {
          setAnswer({ key, load: { state: 'error', message: e instanceof Error ? e.message : MESSAGES.failed } });
        }
      });
    return () => {
      alive = false;
    };
  }, [askFor, key, query, attempt]);

  /** Ask the same question again, after it went wrong. */
  const look = useCallback(() => setAttempt((n) => n + 1), []);

  const showMore = () => {
    if (load.state !== 'ready' || loadingMore) return;
    setLoadingMore(true);
    askFor(load.hits.length)
      .then((page) =>
        setAnswer((current) =>
          current?.key === key && current.load.state === 'ready'
            ? {
                key,
                load: { ...current.load, total: page.total, hits: [...current.load.hits, ...page.hits] },
              }
            : current,
        ),
      )
      .catch(() => undefined)
      .finally(() => setLoadingMore(false));
  };

  const open = (hit: Hit) => {
    router.push({
      pathname: '/note/[id]',
      params: hit.segmentId ? { id: hit.meetingId, line: hit.segmentId } : { id: hit.meetingId },
    });
  };

  const more = load.state === 'ready' && load.hits.length < load.total;
  const byMeaning = view.mode === 'meaning';

  return (
    <Screen testID="search-screen">
      <PageHeader title="Search" helpId="search" />

      <TabBar
        testIDPrefix="search-mode"
        tabs={TABS}
        selected={TAB_FOR_MODE[view.mode]}
        onSelect={(tab) => setChosen({ ...view, mode: MODE_FOR_TAB[tab] })}
      />

      <SearchField
        value={typed}
        onChange={setTyped}
        autoFocus
        placeholder={byMeaning ? 'What you are looking for' : 'A word somebody said'}
      />

      <FilterBar
        view={view}
        onChange={setChosen}
        onOpen={() => setFiltersOpen(true)}
        onClear={() => {
          // The mode is not a filter, so clearing the filters leaves you where you are.
          setTyped('');
          setChosen({ ...EMPTY_VIEW, mode: view.mode });
        }}
        testIDPrefix="search"
      />

      {load.state === 'ready' && load.total > 0 ? (
        <Body small color="textSecondary">
          {`${load.total} ${byMeaning ? (load.total === 1 ? 'passage' : 'passages') : load.total === 1 ? 'line' : 'lines'} in ` +
            `${load.noteCount} ${load.noteCount === 1 ? 'note' : 'notes'}`}
        </Body>
      ) : null}

      {load.state === 'idle' ? (
        <View style={{ gap: Spacing.two }}>
          <Heading level={3}>{byMeaning ? 'Search by what it was about' : 'Search across every note'}</Heading>
          <Body color="textSecondary">
            {byMeaning
              ? 'Describe what you are after, in your own words. Gyan finds the parts of your notes that are about it, even when nobody used those exact words.'
              : 'Type a word somebody said. Gyan looks through every transcript you can see and shows the lines that match, with the moment each one was said.'}
          </Body>
        </View>
      ) : load.state === 'loading' ? (
        <View accessibilityLabel="Looking through your notes">
          {[0, 1, 2].map((i) => (
            <View
              key={i}
              style={{
                gap: Spacing.two,
                paddingVertical: Spacing.three,
                borderBottomWidth: i === 2 ? 0 : 1,
                borderBottomColor: Colors.glassBorder,
              }}>
              <Skeleton width="55%" height={18} />
              <Skeleton width="90%" />
              <Skeleton width="30%" />
            </View>
          ))}
        </View>
      ) : load.state === 'error' ? (
        <GlassPanel>
          <Body color="danger" accessibilityRole="alert">
            {load.message}
          </Body>
          <Button label="Retry" variant="secondary" onPress={look} />
        </GlassPanel>
      ) : load.hits.length === 0 ? (
        <GlassPanel>
          <Heading level={3}>{byMeaning ? 'Nothing about that' : 'Nothing said that'}</Heading>
          <Body color="textSecondary">
            {byMeaning
              ? 'No part of your notes is about that. Try describing it differently, or search by words instead.'
              : 'No line in any of your notes matches those words. Try fewer words, or different ones.'}
          </Body>
          {byMeaning ? (
            // The honest limit, where somebody meets it rather than buried in the help.
            <Body small color="textSecondary">
              Searching by meaning only reaches notes Gyan has read through. A note made in the
              last few minutes may not be ready yet; searching by words still finds it.
            </Body>
          ) : null}
        </GlassPanel>
      ) : (
        <View>
          {load.hits.map((hit, i) => (
            <Pressable
              key={hit.key}
              accessibilityRole="link"
              accessibilityLabel={
                `${hit.noteTitle ?? 'Untitled note'}, ${shortDate(hit.noteCreatedAt)}, ` +
                `${hit.speaker ?? 'Speaker'} at ${formatMoment(hit.startMs)}`
              }
              onPress={() => open(hit)}>
              <View
                style={{
                  gap: Spacing.two,
                  paddingVertical: Spacing.three,
                  borderBottomWidth: i === load.hits.length - 1 ? 0 : 1,
                  borderBottomColor: Colors.glassBorder,
                }}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.three }}>
                  <Body weight="semibold" style={{ flex: 1 }} numberOfLines={2}>
                    {hit.noteTitle?.trim() || 'Untitled note'}
                  </Body>
                  <Body small color="textSecondary">
                    {shortDate(hit.noteCreatedAt)}
                  </Body>
                </View>

                {/* Speaker names are set small, spaced and in capitals so a transcript reads
                    like a script. This is the one place this project uses letter spacing on
                    purpose, and the capitals are `textTransform`, NEVER a changed string: the
                    screen reader label and `getByText('Speaker 1')` both read the real words.

                    NOT IN MEANING MODE. A passage is several lines and carries its own speakers
                    inline ("Speaker 2: It still feels slow"), so a label above it repeated the
                    name immediately below itself -- visible in the first help screenshot and in
                    nothing else. A passage covering several people has no one speaker anyway. */}
                {hit.speaker && !byMeaning ? (
                  <Body
                    small
                    color="textSecondary"
                    style={{ letterSpacing: 1, textTransform: 'uppercase', fontFamily: FontFamily.bodyMedium }}>
                    {hit.speaker}
                  </Body>
                ) : null}

                <HighlightedText snippet={hit.snippet} numberOfLines={byMeaning ? 4 : 3} />

                <View style={{ flexDirection: 'row' }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: Spacing.one,
                      paddingHorizontal: Spacing.two,
                      paddingVertical: Spacing.one,
                      borderRadius: Radius.pill,
                      borderWidth: 1,
                      borderColor: Colors.glassBorder,
                      backgroundColor: Colors.glass,
                    }}>
                    <Body small color="link" accessibilityElementsHidden>
                      {'▷'}
                    </Body>
                    <Body small color="textSecondary">
                      {formatMoment(hit.startMs)}
                    </Body>
                  </View>
                </View>
              </View>
            </Pressable>
          ))}

          {more ? (
            <View style={{ paddingTop: Spacing.four }}>
              <Button
                label={loadingMore ? 'Loading' : 'Show more'}
                variant="secondary"
                loading={loadingMore}
                onPress={showMore}
              />
            </View>
          ) : null}
        </View>
      )}

      <FilterSheet
        visible={filtersOpen}
        view={view}
        onApply={(next) => {
          setFiltersOpen(false);
          setChosen(next);
          if (next.query !== typed) setTyped(next.query);
        }}
        onClose={() => setFiltersOpen(false)}
        onClear={() => {
          setFiltersOpen(false);
          setTyped('');
          setChosen({ ...EMPTY_VIEW, mode: view.mode });
        }}
      />
    </Screen>
  );
}
