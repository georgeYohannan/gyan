import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Platform, View } from 'react-native';

import { BackLink } from '@/components/ui/back-link';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { CollapsiblePanel } from '@/components/ui/collapsible-panel';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { Pressable } from '@/components/ui/pressable';
import { Screen } from '@/components/ui/screen';
import { SettingRow } from '@/components/ui/setting-row';
import { Skeleton } from '@/components/ui/skeleton';
import { Colors, Radius, Spacing } from '@/constants/theme';
import {
  CONFIRM_WORD,
  MESSAGES,
  canDeleteAccount,
  deleteAccount,
  deleteNote,
  exportMyData,
  plainSize,
  WHAT_STAYS,
  type DeleteCheck,
  type ExportResult,
} from '@/lib/account';
import { useAuth } from '@/lib/auth';
import {
  getSharingSettings,
  MESSAGES as SHARE_MESSAGES,
  saveSharingAllowed,
  type SharingSettings,
} from '@/lib/sharing';
import { formatNoteDate } from '@/lib/dates';
import { noteTitle, type NoteRow } from '@/lib/notes';
import { FIRST_PAGE, NEXT_PAGE, NO_FILTERS, findNotes, type NoteHit } from '@/lib/notes-search';
import { getSecuritySettings, saveSecuritySettings, type SecuritySettings } from '@/lib/security';

type Load = { state: 'loading' } | { state: 'error' } | { state: 'ready' };

/**
 * Is this an address Gyan is willing to hand to the browser or the phone?
 *
 * Only a secure address at the Supabase project this app was built against. Anything else --
 * another website, a javascript: address, a file on the machine -- is refused, whatever
 * came back from the server.
 */
export function isOurDownload(url: string): boolean {
  try {
    const asked = new URL(url);
    if (asked.protocol !== 'https:') return false;
    const ours = process.env.EXPO_PUBLIC_SUPABASE_URL;
    if (!ours) return false;
    return asked.origin === new URL(ours).origin;
  } catch {
    return false;
  }
}

/** How long notes may be kept. Null means for ever. */
const KEEPING_CHOICES: (number | null)[] = [null, 365, 90, 30];

function keepingLabel(days: number | null): string {
  if (days === null) return 'For ever';
  if (days === 365) return '1 year';
  return `${days} days`;
}

/**
 * One option in a short list. The chosen one is outlined in brand blue and a press is only
 * a fill, the rule settled in the prompt 8 design pass: otherwise the option you are on and
 * the row under your finger look the same.
 */
function Choice({
  label,
  chosen,
  disabled,
  onPress,
}: {
  label: string;
  chosen: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      role="radio"
      aria-checked={chosen}
      accessibilityRole="radio"
      accessibilityState={{ selected: chosen, checked: chosen, disabled: !!disabled }}
      style={({ pressed }) => ({
        paddingVertical: Spacing.two,
        paddingHorizontal: Spacing.three,
        borderRadius: Radius.pill,
        borderWidth: 1,
        borderColor: chosen ? Colors.brand : Colors.glassBorder,
        backgroundColor: pressed ? Colors.glass : 'transparent',
        opacity: disabled ? 0.5 : 1,
      })}
    >
      <Body small color={chosen ? 'text' : 'textSecondary'}>
        {label}
      </Body>
    </Pressable>
  );
}



/**
 * Data and privacy: the two ways to make something go away for good.
 *
 * Both are deliberately a little slow. Deleting a note names the note in the question. Deleting
 * an account makes you type a word, lists exactly what goes, and will not even start if other
 * people are still on the account.
 */
export default function DataPrivacyScreen() {
  const router = useRouter();
  const { signOut } = useAuth();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [notes, setNotes] = useState<NoteHit[]>([]);
  /** How many notes exist in all, which is almost always more than are drawn. */
  const [total, setTotal] = useState(0);
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreError, setMoreError] = useState<string>();
  const [check, setCheck] = useState<DeleteCheck>();
  const [privacy, setPrivacy] = useState<SecuritySettings>();
  const [privacyBusy, setPrivacyBusy] = useState(false);

  /**
   * Whether this account lets anybody share a note by LINK, to somebody with no Gyan login.
   *
   * It lives here rather than on its own page because it is the same kind of thing as how
   * long notes are kept and what emails may carry: an account-wide rule about where the
   * words in a note are allowed to go. Owner only, like the other two.
   */
  const [sharing, setSharing] = useState<SharingSettings>();
  const [sharingBusy, setSharingBusy] = useState(false);
  const [sharingError, setSharingError] = useState<string>();
  const [privacyError, setPrivacyError] = useState<string>();
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState<string>();
  const [exportResult, setExportResult] = useState<ExportResult>();

  const [askingNote, setAskingNote] = useState<NoteRow>();
  const [askingAccount, setAskingAccount] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();

  const refresh = useCallback(async () => {
    setLoad({ state: 'loading' });
    setMoreError(undefined);
    try {
      const [thePage, theCheck, thePrivacy, theSharing] = await Promise.all([
        // Only the 10 newest. This panel used to ask for EVERY note, which was fine at a
        // handful and slow at four hundred. It is the same paged read Home uses, so the
        // "never more than 30 in one request" rule holds here too.
        findNotes(NO_FILTERS, { limit: FIRST_PAGE }),
        canDeleteAccount(),
        // A problem reading the privacy settings must not stop somebody deleting a note,
        // so this one is allowed to come back empty and the panels say nothing rather than
        // the whole screen failing.
        getSecuritySettings().catch(() => undefined),
        // Same allowance: the sharing switch failing to load must not stop anything else here.
        getSharingSettings().catch(() => undefined),
      ]);
      setNotes(thePage.notes);
      setTotal(thePage.total);
      setCheck(theCheck);
      setPrivacy(thePrivacy);
      setSharing(theSharing);
      setLoad({ state: 'ready' });
    } catch {
      setLoad({ state: 'error' });
    }
  }, []);

  /** Turns link sharing on or off for the whole account. Owner only; the database refuses anybody else. */
  async function chooseSharing(allowed: boolean) {
    setSharingBusy(true);
    setSharingError(undefined);
    try {
      const now = await saveSharingAllowed(allowed);
      setSharing((current) => (current ? { ...current, allowed: now } : current));
    } catch {
      setSharingError(SHARE_MESSAGES.problem);
    }
    setSharingBusy(false);
  }

  /**
   * Twenty more, counted from the last note already drawn rather than by position, so a note
   * arriving while you read cannot make a row appear twice or skip one.
   */
  const showMore = useCallback(async () => {
    const last = notes[notes.length - 1];
    setMoreBusy(true);
    setMoreError(undefined);
    try {
      // With nothing drawn there is no note to count from, which happens after deleting every
      // note on screen while more are still below. Start again from the newest instead of
      // leaving a button that does nothing.
      const next = last
        ? await findNotes(NO_FILTERS, { limit: NEXT_PAGE, after: last })
        : await findNotes(NO_FILTERS, { limit: FIRST_PAGE });
      setNotes((shown) => {
        const already = new Set(shown.map((n) => n.id));
        return [...shown, ...next.notes.filter((n) => !already.has(n.id))];
      });
      setTotal(next.total);
    } catch {
      // The same sentence Home uses when a list will not load, so the app says one thing.
      setMoreError('We could not load your notes. Check your internet and try again.');
    } finally {
      setMoreBusy(false);
    }
  }, [notes]);

  /** Changes how long notes are kept. Owner only; the database says so out loud. */
  const chooseKeeping = useCallback(
    async (days: number | null) => {
      if (!privacy) return;
      setPrivacyBusy(true);
      setPrivacyError(undefined);
      const { error } = await saveSecuritySettings({ retentionDays: days });
      setPrivacyBusy(false);
      if (error) {
        setPrivacyError(error);
        return;
      }
      setPrivacy({ ...privacy, retentionDays: days });
    },
    [privacy],
  );

  /** Turns the summary in recap emails on or off. */
  const chooseEmails = useCallback(
    async (allowed: boolean) => {
      if (!privacy) return;
      setPrivacyBusy(true);
      setPrivacyError(undefined);
      const { error } = await saveSecuritySettings({ emailSummaries: allowed });
      setPrivacyBusy(false);
      if (error) {
        setPrivacyError(error);
        return;
      }
      setPrivacy({ ...privacy, emailSummaries: allowed });
    },
    [privacy],
  );

  /** Asks the server to put a copy of everything together. It can take a little while. */
  const makeExport = useCallback(async () => {
    setExportBusy(true);
    setExportError(undefined);
    const { result, error } = await exportMyData();
    setExportBusy(false);
    if (error || !result) {
      setExportError(error ?? MESSAGES.exportProblem);
      return;
    }
    setExportResult(result);
  }, []);

  /**
   * Opens the finished copy. On the web the browser downloads it; on a phone it opens.
   *
   * THE ADDRESS IS CHECKED FIRST. It comes from our own server, so this is belt and braces
   * rather than a hole being closed -- but handing an address straight to the operating
   * system is the one thing in this app that reaches outside it, and the check costs
   * nothing. Only https, and only to the project this app is built against; never a
   * javascript: or file: address, whatever came back.
   */
  const openExport = useCallback(async (url: string) => {
    if (!isOurDownload(url)) {
      setExportError(MESSAGES.exportProblem);
      return;
    }
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    await Linking.openURL(url);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function removeNote() {
    if (!askingNote) return;
    setBusy(true);
    setError(undefined);
    try {
      await deleteNote(askingNote.id);
      setDone(`${noteTitle(askingNote)} is deleted.`);
      setAskingNote(undefined);
      // A delete removes exactly one note, so take that row out and count down by one. The
      // whole list used to be re-read here, which with paging would have thrown away every
      // page the person had asked for.
      setNotes((shown) => shown.filter((n) => n.id !== askingNote.id));
      setTotal((count) => Math.max(0, count - 1));
      // The account panel names how many notes would go with it, so that one number is
      // worth re-reading. If it will not come back, the panel keeps what it had.
      const theCheck = await canDeleteAccount().catch(() => undefined);
      if (theCheck) setCheck(theCheck);
    } catch (e) {
      setError(e instanceof Error ? e.message : MESSAGES.noteProblem);
    } finally {
      setBusy(false);
    }
  }

  async function removeAccount() {
    setBusy(true);
    setError(undefined);
    const result = await deleteAccount();
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    // Everything is gone, so there is nothing left to come back to. Sign out and leave.
    setAskingAccount(false);
    await signOut();
    router.replace('/');
  }

  return (
    <Screen>
      <BackLink label="Settings" href="/settings" helpId="settingsData" />
      <Heading level={1}>Data and privacy</Heading>

      {load.state === 'loading' ? (
        <GlassPanel accessibilityLabel="Loading your notes">
          <Skeleton width="60%" height={18} />
          <Skeleton width="40%" />
        </GlassPanel>
      ) : null}

      {load.state === 'error' ? (
        <GlassPanel>
          <Heading level={3}>Gyan could not read your notes</Heading>
          <Body color="textSecondary">
            This usually means the connection dropped. Nothing has changed.
          </Body>
          <Button label="Try again" variant="secondary" onPress={() => void refresh()} />
        </GlassPanel>
      ) : null}

      {load.state === 'ready' ? (
        <>
          {/* ------------------------------------------------------------- */}
          {/* How long notes are kept                                       */}
          {/* ------------------------------------------------------------- */}
          <GlassPanel>
            <Heading level={3}>How long notes are kept</Heading>
            <SettingRow
              value={keepingLabel(privacy?.retentionDays ?? null)}
              note="Notes older than this are deleted on their own, with their recordings. Keeping less is safer if anything ever goes wrong, but nothing comes back once it is gone."
              error={privacyError}
            />
            {privacy?.isOwner ? (
              // See the note on the same wrapper in `settings/security.tsx`: four radios with
              // nothing grouping them are four unrelated controls to anybody listening.
              <View
                accessibilityRole="radiogroup"
                aria-label="How long notes are kept"
                accessibilityLabel="How long notes are kept"
                style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
                {KEEPING_CHOICES.map((days) => (
                  <Choice
                    key={String(days)}
                    label={keepingLabel(days)}
                    chosen={(privacy?.retentionDays ?? null) === days}
                    disabled={privacyBusy}
                    onPress={() => void chooseKeeping(days)}
                  />
                ))}
              </View>
            ) : (
              <Body small color="textSecondary">Only the account owner can change this.</Body>
            )}
          </GlassPanel>

          {/* ------------------------------------------------------------- */}
          {/* What emails may carry                                         */}
          {/* ------------------------------------------------------------- */}
          <CollapsiblePanel
            testID="data-emails"
            title="What recap emails carry"
            summary={privacy?.emailSummaries === false ? 'A link only' : 'The whole summary'}>
            <SettingRow
              value={privacy?.emailSummaries === false ? 'A link only' : 'The whole summary'}
              note={
                privacy?.emailSummaries === false
                  ? 'Recap emails carry the title, the date and a button to open the note. What was said never leaves gyan.'
                  : 'Recap emails carry the summary itself. An email sits in an inbox, gets forwarded and syncs to phones, so some workspaces would rather send only a link.'
              }
              action={
                privacy?.isOwner ? (
                  <Button
                    label={privacy?.emailSummaries === false ? 'Send the summary' : 'Send a link only'}
                    variant="secondary"
                    loading={privacyBusy}
                    onPress={() => void chooseEmails(privacy?.emailSummaries === false)}
                  />
                ) : undefined
              }
            />
          </CollapsiblePanel>

          {/* ------------------------------------------------------------- */}
          {/* Sharing a note by link                                        */}
          {/* ------------------------------------------------------------- */}
          <CollapsiblePanel
            testID="data-sharing"
            title="Sharing notes by link"
            summary={sharing?.allowed === false ? 'Switched off for this account' : 'Allowed'}>
            <SettingRow
              value={sharing?.allowed === false ? 'Switched off' : 'Allowed'}
              note={
                sharing?.allowed === false
                  ? 'Nobody on this account can make a share link, and every link anybody has already made stops working at once.'
                  : 'Anybody on this account can make a view-only link to a note they made. A link has an expiry date, never carries the recording, and can be turned off at any time.'
              }
              action={
                sharing?.isOwner ? (
                  <Button
                    testID="data-sharing-toggle"
                    label={sharing?.allowed === false ? 'Allow sharing' : 'Switch sharing off'}
                    variant="secondary"
                    loading={sharingBusy}
                    onPress={() => void chooseSharing(sharing?.allowed === false)}
                  />
                ) : undefined
              }
            />
            {sharingError ? (
              <Body small color="danger" accessibilityRole="alert">
                {sharingError}
              </Body>
            ) : null}
            {sharing && !sharing.isOwner ? (
              <Body small color="textSecondary">Only the account owner can change this.</Body>
            ) : null}
          </CollapsiblePanel>

          {/* ------------------------------------------------------------- */}
          {/* A copy of everything                                          */}
          {/* ------------------------------------------------------------- */}
          <CollapsiblePanel
            testID="data-export"
            title="Download a copy of everything"
            summary="Every note, transcript, summary and recording in one file">
            <Body small color="textSecondary">
              One file holding every note on this workspace, with its transcript, summary and
              to-dos, your own chats, and the recordings. It is yours to keep.
            </Body>
            {exportResult ? (
              <>
                <Body small color="success" accessibilityRole="alert">
                  Your copy is ready ({plainSize(exportResult.bytes)}
                  {exportResult.filesLinked > 0
                    ? `, and ${exportResult.filesLinked} recording${exportResult.filesLinked === 1 ? '' : 's'} linked inside it`
                    : ''}
                  ).
                </Body>
                <Button label="Download it" onPress={() => void openExport(exportResult.url)} />
                <Body small color="textSecondary">
                  The link works for one hour. Ask again any time for a fresh one.
                </Body>
              </>
            ) : (
              <Button
                label="Put my copy together"
                variant="secondary"
                loading={exportBusy}
                onPress={() => void makeExport()}
              />
            )}
            {exportError ? (
              <Body small color="danger" accessibilityRole="alert">
                {exportError}
              </Body>
            ) : null}
          </CollapsiblePanel>

          <CollapsiblePanel
            testID="data-delete-note"
            title="Delete a note"
            summary={total === 1 ? '1 note on this workspace' : `${total} notes on this workspace`}>
            <Body small color="textSecondary">
              Deleting a note removes its recording, its transcript, its summary, its to-dos and
              the chat about it. It does not give you the meeting back this month.
            </Body>

            {total === 0 ? (
              <Body color="textSecondary">You have no notes yet.</Body>
            ) : (
              <>
                <Body small color="textSecondary">
                  {total === 1 ? '1 note' : `${total} notes`}
                  {notes.length < total ? `, showing the ${notes.length} newest` : ''}
                </Body>

                {notes.map((note) => (
                  <View
                    key={note.id}
                    style={{
                      flexDirection: 'row',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: Spacing.two,
                      paddingVertical: Spacing.one,
                      borderTopWidth: 1,
                      borderTopColor: Colors.glassBorder,
                    }}>
                    <View style={{ flex: 1, minWidth: 180, gap: Spacing.half }}>
                      <Body>{noteTitle(note)}</Body>
                      <Body small color="textSecondary">
                        {formatNoteDate(note.created_at)}
                      </Body>
                      {note.canDelete ? null : (
                        <Body small color="textSecondary">
                          Somebody else made this note, so you cannot delete it.
                        </Body>
                      )}
                    </View>
                    {/*
                      A note a teammate made cannot be deleted by you, and the database refuses
                      it. The button used to be offered anyway, so the only way to find out was
                      to press it and read the refusal. Now it is simply not there.
                    */}
                    {note.canDelete ? (
                      <Button
                        label="Delete"
                        variant="secondary"
                        onPress={() => setAskingNote(note)}
                      />
                    ) : null}
                  </View>
                ))}

                {notes.length < total ? (
                  <Button
                    label={moreBusy ? 'Loading' : 'Show more'}
                    variant="secondary"
                    loading={moreBusy}
                    onPress={() => void showMore()}
                  />
                ) : null}

                {moreError ? (
                  <Body small color="danger" accessibilityRole="alert">
                    {moreError}
                  </Body>
                ) : null}
              </>
            )}

            {done ? (
              <Body small color="success" accessibilityRole="alert">
                {done}
              </Body>
            ) : null}
          </CollapsiblePanel>

          {/* ------------------------------------------------------------- */}
          {/* Deleting the whole account                                    */}
          {/*                                                               */}
          {/* FOLDED AWAY, and this is the one that the folding was for. It */}
          {/* used to be the bottom of about seven phone screens of          */}
          {/* scrolling -- so the place a thumb arrives at the END of this   */}
          {/* screen was the one thing on it that cannot be undone. It is    */}
          {/* not hidden: the heading sits in the list with everything else  */}
          {/* and its own summary line says "This cannot be undone" while     */}
          {/* shut, so you can see it is there and what it does without       */}
          {/* opening it. You just have to mean it.                          */}
          {/* ------------------------------------------------------------- */}
          <CollapsiblePanel
            testID="data-delete-account"
            title="Delete your account"
            summary="Everything you made goes. This cannot be undone.">
            <View
              style={{
                alignSelf: 'flex-start',
                paddingHorizontal: Spacing.three,
                paddingVertical: Spacing.one,
                borderRadius: Radius.pill,
                backgroundColor: Colors.dangerFill,
                borderWidth: 1,
                borderColor: Colors.dangerBorder,
                  marginBottom: Spacing.two,
              }}>
              <Body small color="danger">
                Cannot be undone
              </Body>
            </View>

            {check?.canDelete ? (
              <>
                <Body color="textSecondary">{check.whatGoes}</Body>

                {/*
                  WHAT DOES NOT GO, AND WHY.
                  Being straight about this matters more than the list being short. Somebody
                  told "everything is gone" who later finds a row with their account id on
                  it has been misled, and that is worse than saying so plainly now.
                */}
                <View style={{ gap: Spacing.two, paddingTop: Spacing.two }}>
                  <Body small>What stays, and why:</Body>
                  {WHAT_STAYS.map((item) => (
                    <View key={item.what} style={{ gap: 2 }}>
                      <Body small>{item.what}</Body>
                      <Body small color="textSecondary">
                        {item.why}
                      </Body>
                    </View>
                  ))}
                  <Body small color="textSecondary">
                    None of these holds a word anybody said in a meeting.
                  </Body>
                </View>

                <Button
                  label="Delete my account"
                  variant="secondary"
                  onPress={() => setAskingAccount(true)}
                />
              </>
            ) : (
              <>
                <Body color="danger" accessibilityRole="alert">
                  {check?.reason}
                </Body>
                <Button
                  label="Go to Team"
                  variant="secondary"
                  onPress={() => router.push('/settings/team')}
                />
              </>
            )}
          </CollapsiblePanel>
        </>
      ) : null}

      <ConfirmDialog
        visible={!!askingNote}
        title="Delete this note?"
        message={askingNote ? `${noteTitle(askingNote)} will be gone for good.` : ''}
        details={[
          'The recording you uploaded',
          'The transcript and who said what',
          'The summary, the decisions and the to-dos',
          'Any translations, and the chat about this note',
          'It does not give you the meeting back this month',
        ]}
        confirmLabel="Delete this note"
        busy={busy}
        error={error}
        onConfirm={removeNote}
        onCancel={() => {
          setAskingNote(undefined);
          setError(undefined);
        }}
      />

      <ConfirmDialog
        visible={askingAccount}
        title="Delete your account?"
        message={check?.whatGoes ?? ''}
        details={[
          'Every note, recording and transcript',
          'Every summary, to-do and mind map',
          'Your chats, and everything you have translated',
          'Your login, so you cannot sign in again',
          // NOT "gyan keeps no copy", which was not true: a few records stay, and the
          // screen behind this dialog lists them with the reason for each.
          'None of it can be put back',
        ]}
        typeToConfirm={CONFIRM_WORD}
        typeHint={`Type ${CONFIRM_WORD} to confirm`}
        confirmLabel="Delete everything"
        busy={busy}
        error={error}
        onConfirm={removeAccount}
        onCancel={() => {
          setAskingAccount(false);
          setError(undefined);
        }}
      />

      <View style={{ height: Spacing.six }} />
    </Screen>
  );
}
