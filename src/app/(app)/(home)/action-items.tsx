import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';

import { ActionItemEditor } from '@/components/notes/action-item-editor';
import { HubItemRow } from '@/components/notes/hub-item-row';
import { BackLink } from '@/components/ui/back-link';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { Heading } from '@/components/ui/heading';
import { FilterChip, PillRow, QuickPill } from '@/components/ui/pills';
import { Pressable } from '@/components/ui/pressable';
import { Screen } from '@/components/ui/screen';
import { Skeleton } from '@/components/ui/skeleton';
import { Colors, MinTouchTarget, Spacing } from '@/constants/theme';
import {
  EMPTY_VIEW,
  MESSAGES,
  PAGE_SIZE,
  SCOPE_LABEL,
  SCOPE_ORDER,
  SCOPE_SPOKEN,
  filterCount,
  isEmptyView,
  listActionItems,
  setActionItem,
  tickActionItem,
  viewFromParams,
  viewToParams,
  VIEW_KEYS,
  type ActionItem,
  type ActionView,
} from '@/lib/action-items';
import { listTeam, type Member } from '@/lib/team';

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready' };

/**
 * Every to-do from every note, in one place.
 *
 * THIS IS A SCREEN, NOT A SIXTH PLACE IN THE NAVIGATION, and that was a decision rather than an
 * oversight. The bar along the bottom has five places and both files that draw it are built
 * around that count; a sixth label at 390 pixels wide is four characters each. So the hub is
 * reached from a card at the top of Home -- which is where the "Needs you" pill has been
 * pointing since prompt 13 without having anywhere to point TO.
 */
export default function ActionItemsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<Record<string, string | string[]>>();
  const [view, setView] = useState<ActionView>(() => viewFromParams(params));
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [items, setItems] = useState<ActionItem[]>([]);
  const [total, setTotal] = useState(0);
  const [saving, setSaving] = useState<string | undefined>();
  const [editing, setEditing] = useState<ActionItem | undefined>();
  const [people, setPeople] = useState<Member[]>([]);
  const [problem, setProblem] = useState<string | undefined>();

  // THE FILTERS LIVE IN THE WEB ADDRESS, so a refresh, the back button or a kept link all open
  // the same list. The same six lines Home and Search use, including sending a cleared key as
  // EMPTY rather than leaving it out -- `setParams` ignores a key that is not there.
  const written = useRef(JSON.stringify(viewToParams(view)));
  useEffect(() => {
    const next = viewToParams(view);
    const key = JSON.stringify(next);
    if (key === written.current) return;
    written.current = key;
    const all: Record<string, string | undefined> = {};
    for (const name of VIEW_KEYS) all[name] = next[name];
    router.setParams(all as Record<string, string>);
  }, [view, router]);

  const refresh = useCallback(async () => {
    setLoad({ state: 'loading' });
    try {
      const page = await listActionItems(view, 0);
      setItems(page.items);
      setTotal(page.total);
      setLoad({ state: 'ready' });
    } catch (e) {
      setLoad({ state: 'error', message: e instanceof Error ? e.message : MESSAGES.loadProblem });
    }
  }, [view]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // The people are read once, and only for the editor. A to-do's owner has to be somebody on
  // this account, so the list is the same for every row.
  useFocusEffect(
    useCallback(() => {
      listTeam()
        .then((team) => setPeople(team.members))
        // Not being able to read the team is not a reason to hide the to-dos. The editor says
        // so itself if the list is empty.
        .catch(() => setPeople([]));
    }, []),
  );

  const showMore = async () => {
    try {
      const page = await listActionItems(view, items.length);
      // Appended rather than re-read, so pages already asked for are not thrown away.
      setItems((before) => [...before, ...page.items]);
      setTotal(page.total);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : MESSAGES.loadProblem);
    }
  };

  const toggle = async (item: ActionItem) => {
    setSaving(item.id);
    setProblem(undefined);
    // Optimistic, and put back on a failure. A tick that waits for a round trip feels broken.
    setItems((before) => before.map((i) => (i.id === item.id ? { ...i, done: !i.done } : i)));
    try {
      await tickActionItem(item.id, !item.done);
    } catch (e) {
      setItems((before) => before.map((i) => (i.id === item.id ? { ...i, done: item.done } : i)));
      setProblem(e instanceof Error ? e.message : MESSAGES.tickProblem);
    } finally {
      setSaving(undefined);
    }
  };

  const saveEdit = async (changes: { ownerUserId?: string | null; dueDate?: string | null }) => {
    if (!editing) return;
    await setActionItem(editing.id, changes);
    const owner =
      changes.ownerUserId === undefined
        ? {}
        : {
            ownerUserId: changes.ownerUserId,
            ownerDisplayName:
              people.find((p) => p.userId === changes.ownerUserId)?.name ?? null,
          };
    const due = changes.dueDate === undefined ? {} : { dueDate: changes.dueDate };
    const next = { ...editing, ...owner, ...due, edited: true };
    setItems((before) => before.map((i) => (i.id === next.id ? next : i)));
    setEditing(next);
  };

  const countLine = (() => {
    if (total === 0) return '';
    const overdue = items.filter((i) => !i.done && i.dueDate && i.dueDate < new Date().toISOString().slice(0, 10));
    const shown = `${total} ${total === 1 ? 'to-do' : 'to-dos'}`;
    return overdue.length > 0 ? `${shown}, ${overdue.length} overdue` : shown;
  })();

  return (
    <Screen testID="action-items-screen">
      <View style={{ gap: Spacing.four }}>
        <BackLink label="Home" href="/" helpId="actionItems" testID="action-items-back" />
        <Heading level={1}>Action items</Heading>

        <PillRow>
          {SCOPE_ORDER.map((scope) => (
            <QuickPill
              key={scope}
              testID={`hub-quick-${scope}`}
              label={SCOPE_LABEL[scope]}
              spokenLabel={SCOPE_SPOKEN[scope]}
              lit={view.scope === scope}
              onPress={() => setView({ ...view, scope })}
            />
          ))}
          {view.unassigned ? (
            <FilterChip
              testIDPrefix="hub"
              label="Nobody picked"
              onRemove={() => setView({ ...view, unassigned: false })}
            />
          ) : null}
          {view.owner ? (
            <FilterChip
              testIDPrefix="hub"
              label={people.find((p) => p.userId === view.owner)?.name ?? 'One person'}
              onRemove={() => setView({ ...view, owner: null })}
            />
          ) : null}
          {!isEmptyView(view) ? (
            <Pressable
              testID="hub-clear-filters"
              accessibilityRole="button"
              accessibilityLabel="Clear filters"
              onPress={() => setView(EMPTY_VIEW)}
              style={{ minHeight: MinTouchTarget, justifyContent: 'center', paddingHorizontal: Spacing.two }}>
              <Body small color="link">
                Clear filters
              </Body>
            </Pressable>
          ) : null}
        </PillRow>

        {/* Narrowing by one person, offered only when there IS anybody else to narrow to. */}
        {people.length > 1 ? (
          <PillRow>
            <Body small color="textSecondary">
              Whose:
            </Body>
            {people.map((person) => (
              <QuickPill
                key={person.userId}
                testID={`hub-owner-${person.userId}`}
                label={person.isYou ? `${person.name} (you)` : person.name}
                spokenLabel={`Show only ${person.name}’s to-dos`}
                lit={view.owner === person.userId}
                onPress={() =>
                  setView({
                    ...view,
                    owner: view.owner === person.userId ? null : person.userId,
                    unassigned: false,
                  })
                }
              />
            ))}
            <QuickPill
              testID="hub-owner-nobody"
              label="Nobody picked"
              spokenLabel="Show only to-dos with nobody picked"
              lit={view.unassigned}
              onPress={() => setView({ ...view, unassigned: !view.unassigned, owner: null })}
            />
          </PillRow>
        ) : null}

        {load.state === 'ready' && total > 0 ? (
          <Body small color="textSecondary" testID="hub-count">
            {countLine}
          </Body>
        ) : null}

        {problem ? (
          <Body color="danger" accessibilityLiveRegion="polite" testID="hub-problem">
            {problem}
          </Body>
        ) : null}

        {load.state === 'loading' ? (
          <View style={{ gap: Spacing.three }} testID="hub-loading">
            <Skeleton height={56} />
            <Skeleton height={56} />
            <Skeleton height={56} />
          </View>
        ) : null}

        {load.state === 'error' ? (
          <View style={{ gap: Spacing.three }}>
            <Body color="danger">{load.message}</Body>
            <Button label="Try again" variant="secondary" onPress={refresh} testID="hub-retry" />
          </View>
        ) : null}

        {load.state === 'ready' && items.length === 0 ? (
          <Body color="textSecondary" testID="hub-empty">
            {/* Two different empty states, because they mean two different things and only one of
                them is worth doing anything about. */}
            {filterCount(view) > 0 || view.scope !== EMPTY_VIEW.scope
              ? MESSAGES.emptyFiltered
              : MESSAGES.empty}
          </Body>
        ) : null}

        {load.state === 'ready' && items.length > 0 ? (
          <View style={{ borderTopWidth: 1, borderTopColor: Colors.glassBorder }}>
            {items.map((item) => (
              <HubItemRow
                key={item.id}
                testID={`hub-item-${item.id}`}
                item={item}
                saving={saving === item.id}
                onToggle={toggle}
                onOpenNote={(it) => router.push(`/note/${it.meetingId}`)}
                onEdit={setEditing}
              />
            ))}
          </View>
        ) : null}

        {load.state === 'ready' && items.length < total ? (
          <Button
            label={`Show ${Math.min(PAGE_SIZE, total - items.length)} more`}
            variant="secondary"
            onPress={showMore}
            testID="hub-show-more"
          />
        ) : null}
      </View>

      <ActionItemEditor
        item={editing}
        people={people}
        onClose={() => setEditing(undefined)}
        onSave={saveEdit}
      />
    </Screen>
  );
}
