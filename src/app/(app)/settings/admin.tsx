import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { BackLink } from '@/components/ui/back-link';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { PageHeader } from '@/components/ui/page-header';
import { Screen } from '@/components/ui/screen';
import { Skeleton } from '@/components/ui/skeleton';
import { TextButton } from '@/components/ui/text-button';
import { TextField } from '@/components/ui/text-field';
import { Colors, MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import {
  amIAdmin,
  createCodes,
  expiryFromDays,
  expiryWords,
  grantablePlans,
  inviteFromWaitlist,
  listCodes,
  listGrants,
  listLocked,
  listWaitlist,
  revokeCode,
  signupGateOn,
  MESSAGES,
  type AccessCode,
  type CodeKind,
  type LiveGrant,
  type LockedAccount,
  type WaitlistEntry,
} from '@/lib/admin';
import { formatNoteDate } from '@/lib/dates';

/** What each kind of code does, in the founder's own words rather than the database's. */
const KINDS: { value: CodeKind; label: string }[] = [
  { value: 'access', label: 'Lets somebody sign up' },
  { value: 'access_grant', label: 'Sign up, and a plan free for some months' },
  { value: 'grant', label: 'An existing account gets a plan free for some months' },
];

/** The five reads that can fail on their own, in the founder's words rather than the database's. */
type Part = 'codes' | 'waitlist' | 'grants' | 'plans' | 'locked';

const PART_WORDS: Record<Part, string> = {
  codes: 'the codes',
  waitlist: 'the waitlist',
  grants: 'the live grants',
  plans: 'the plans',
  locked: 'the accounts waiting for a code',
};

/** "the codes and the plans", never "codes,plans". */
function inWords(parts: Part[]): string {
  const words = parts.map((part) => PART_WORDS[part]);
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** What a panel says instead of its empty state when its own read did not come back. */
const COULD_NOT_READ = 'Gyan could not read this just now.';

function kindWords(kind: CodeKind, planName?: string, months?: number): string {
  if (kind === 'access') return 'Lets somebody sign up';
  const plan = planName ?? 'a plan';
  const time = months === 1 ? '1 month' : `${months ?? 0} months`;
  return kind === 'access_grant'
    ? `Sign up, ${plan} free for ${time}`
    : `Existing account, ${plan} free for ${time}`;
}

/** "how long have they waited", in the roundest words that are still true. */
function waitedFor(since: string): string {
  const ms = Date.now() - new Date(since).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '';
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return 'Waiting less than an hour';
  if (hours < 24) return hours === 1 ? 'Waiting 1 hour' : `Waiting ${hours} hours`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'Waiting 1 day' : `Waiting ${days} days`;
}

/** One quiet row divider, so three lists look like three lists. */
function Divider() {
  return <View style={{ height: 1, backgroundColor: Colors.glassBorder }} />;
}

/**
 * The founder's screen: make codes, see who used them, read the waitlist, see live grants.
 *
 * WHY IT LIVES UNDER SETTINGS. It is not really a setting -- nothing here belongs to the account
 * the person is signed in to, it is about Gyan as a whole. It sits here anyway because the app's
 * navigation is five native tabs with five named triggers, and a sixth route beside them renders
 * into a tab that is never shown: the screen exists, loads, and is invisible. Settings is already
 * a stack of pages behind one tab, which is exactly the shape this needs. The row that opens it
 * is drawn only for an admin.
 *
 * THE LOCK IS IN SQL, NOT HERE. Every `admin_*` function checks `profiles.is_admin` and raises
 * `not_admin`. No migration ever sets that column and the app cannot write it, so this screen
 * being hidden is a courtesy and not the protection -- which is exactly how it should be, and
 * is what `tests/33-access-codes.spec.ts` proves by opening the address as an ordinary person.
 */
export default function AdminScreen() {
  const [allowed, setAllowed] = useState<boolean | undefined>(undefined);
  const [gateOn, setGateOn] = useState(false);
  const [codes, setCodes] = useState<AccessCode[]>([]);
  const [waiting, setWaiting] = useState<WaitlistEntry[]>([]);
  const [grants, setGrants] = useState<LiveGrant[]>([]);
  const [locked, setLocked] = useState<LockedAccount[]>([]);
  const [plans, setPlans] = useState<{ id: string; name: string }[]>([]);
  const [loadError, setLoadError] = useState<string>();
  /** Which of the five reads did not come back, so each panel can say so where it stands. */
  const [broken, setBroken] = useState<Part[]>([]);

  // The make-codes form.
  const [howMany, setHowMany] = useState('10');
  const [kind, setKind] = useState<CodeKind>('access');
  const [planId, setPlanId] = useState<string>();
  const [months, setMonths] = useState('3');
  const [maxUses, setMaxUses] = useState('1');
  const [expiresDays, setExpiresDays] = useState('');
  const [note, setNote] = useState('');
  const [making, setMaking] = useState(false);
  const [madeCodes, setMadeCodes] = useState<string[]>([]);
  const [makeError, setMakeError] = useState<string>();

  const [revoking, setRevoking] = useState<AccessCode>();
  const [inviting, setInviting] = useState<string>();
  const [inviteNote, setInviteNote] = useState<string>();

  /**
   * ONE BROKEN READ MUST NOT BLANK THE OTHER FOUR, and this used to be `Promise.all`.
   *
   * On 1 January `admin_list_grants` was broken -- it promised `owner_email text` and handed
   * back auth.users.email, which Supabase declares varchar(255). `Promise.all` rejects on the
   * first failure, so not one of the five setters ran: the screen showed "No codes yet" and
   * "0 people waiting" when there were neither, the plan buttons never appeared at all, and the
   * only clue was one sentence that did not say which part had failed. The screen LIED, and the
   * lie is worse than the error.
   *
   * `allSettled` keeps what came back, names what did not, and each panel below says so in its
   * own place rather than quietly reading as empty.
   */
  const refresh = useCallback(async () => {
    const [c, w, g, p, gate, l] = await Promise.allSettled([
      listCodes(),
      listWaitlist(),
      listGrants(),
      grantablePlans(),
      signupGateOn(),
      listLocked(),
    ]);

    const missed: Part[] = [];
    const whys: string[] = [];
    const note = (r: PromiseRejectedResult, part: Part) => {
      missed.push(part);
      whys.push(r.reason instanceof Error ? r.reason.message : '');
    };

    if (c.status === 'fulfilled') setCodes(c.value);
    else note(c, 'codes');
    if (w.status === 'fulfilled') setWaiting(w.value);
    else note(w, 'waitlist');
    if (g.status === 'fulfilled') setGrants(g.value);
    else note(g, 'grants');
    if (p.status === 'fulfilled') {
      setPlans(p.value);
      setPlanId((current) => current ?? p.value[0]?.id);
    } else note(p, 'plans');
    // signupGateOn answers false rather than raising, so there is nothing to catch.
    if (gate.status === 'fulfilled') setGateOn(gate.value);
    if (l.status === 'fulfilled') setLocked(l.value);
    else note(l, 'locked');

    setBroken(missed);
    if (missed.length === 0) setLoadError(undefined);
    else if (whys.includes(MESSAGES.notAdmin)) setLoadError(MESSAGES.notAdmin);
    else setLoadError(`Gyan could not read ${inWords(missed)} just now. The rest did load.`);
  }, []);

  useEffect(() => {
    void amIAdmin().then(async (yes) => {
      setAllowed(yes);
      if (yes) await refresh();
    });
  }, [refresh]);

  async function make() {
    setMakeError(undefined);
    setMadeCodes([]);
    setMaking(true);
    try {
      const made = await createCodes({
        howMany: Number(howMany) || 0,
        kind,
        planId: kind === 'access' ? undefined : planId,
        months: kind === 'access' ? undefined : Number(months) || 0,
        maxUses: Number(maxUses) || 1,
        // Inside the try on purpose: a number that makes no sense as days raises, and the same
        // catch below puts the reason under the button rather than next to the box. One place
        // to look for "why did that not work".
        expiresAt: expiryFromDays(expiresDays),
        note: note.trim() === '' ? undefined : note.trim(),
      });
      setMadeCodes(made);
      await refresh();
    } catch (e) {
      setMakeError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setMaking(false);
    }
  }

  async function invite(row: WaitlistEntry) {
    setInviting(row.id);
    setInviteNote(undefined);
    const result = await inviteFromWaitlist(row.id);
    setInviting(undefined);
    setInviteNote(
      result.sent
        ? `A code is on its way to ${row.email}.`
        : `${result.message}${result.code ? ` The code is ${result.code}.` : ''}`,
    );
    await refresh();
  }

  if (allowed === undefined) {
    return (
      <Screen testID="admin-screen">
        <Skeleton height={120} />
      </Screen>
    );
  }

  // NOT A SCARY PAGE. Somebody who lands here by accident is almost certainly the founder on
  // the wrong login, so it says what is true and offers the way back.
  if (!allowed) {
    return (
      <Screen testID="admin-screen">
        <BackLink label="Settings" href="/settings" />
        <PageHeader title="Admin" lead="This screen is only for the Gyan team." />
        <GlassPanel testID="admin-refused">
          <Body accessibilityRole="alert">
            This account cannot open the admin screen. If that is a surprise, you may be signed in
            on the wrong account.
          </Body>
        </GlassPanel>
      </Screen>
    );
  }

  return (
    <Screen testID="admin-screen">
      <BackLink label="Settings" href="/settings" />
      <PageHeader title="Admin" lead="Private · founder only" />

      {/* THE REVIEWER WARNING. It is first because it is the one thing on this screen that can
          cost weeks: an App Store or Play reviewer who cannot sign up rejects the app, and the
          rejection arrives days later saying something vague about the login. */}
      {gateOn ? (
        <GlassPanel
          testID="admin-reviewer-warning"
          style={{ borderColor: Colors.danger, backgroundColor: Colors.dangerFill }}>
          <Heading level={3}>Sign-up is code-only right now</Heading>
          <Body accessibilityRole="alert">
            Apple and Google reviewers need a working code, or the app gets rejected. Keep at
            least one unused code with no expiry date, and put it in the review notes.
          </Body>
          <Body small color="textSecondary">
            For the Android closed test track, turn this switch off instead. Google already
            decides who can install from a closed track, so a code is one more reason a tester
            gives up.
          </Body>
        </GlassPanel>
      ) : (
        <GlassPanel testID="admin-gate-open">
          <Body color="textSecondary">
            Sign-up is open to anybody. Turn <Body mono>invite_required</Body> on in the Supabase
            dashboard to close it.
          </Body>
        </GlassPanel>
      )}

      {loadError ? (
        <GlassPanel>
          <Body color="danger" accessibilityRole="alert">
            {loadError}
          </Body>
          <Button label="Try again" variant="secondary" onPress={() => void refresh()} />
        </GlassPanel>
      ) : null}

      {/* ---------------------------------------------------------------- Make codes */}
      <GlassPanel testID="admin-make-codes" style={{ gap: Spacing.three }}>
        <Heading level={3}>Access codes</Heading>
        <Body small color="textSecondary">
          Make a batch. Each code can be shared once it is made.
        </Body>

        <View style={{ flexDirection: 'row', gap: Spacing.three }}>
          <View style={{ flex: 1 }}>
            <TextField
              testID="admin-how-many"
              label="How many"
              value={howMany}
              onChangeText={setHowMany}
              keyboardType="number-pad"
            />
          </View>
          <View style={{ flex: 1 }}>
            <TextField
              testID="admin-max-uses"
              label="Uses per code"
              value={maxUses}
              onChangeText={setMaxUses}
              keyboardType="number-pad"
            />
          </View>
        </View>

        {/* ITS OWN FULL-WIDTH ROW, which is what Sleek drew rather than a third box squeezed
            into the row above: three number boxes side by side are each too narrow to read at
            390 pixels. Empty means never, and the hint says so rather than leaving it to be
            guessed -- a blank box that quietly means "forever" is the kind of thing somebody
            discovers a year later. */}
        <View style={{ gap: Spacing.one }}>
          <TextField
            testID="admin-expires-days"
            label="Expires in (days)"
            value={expiresDays}
            onChangeText={setExpiresDays}
            keyboardType="number-pad"
          />
          <Body small color="textSecondary">
            Leave empty and it never expires.
          </Body>
        </View>

        <View style={{ gap: Spacing.one }}>
          <Body small color="textSecondary">
            What the code does
          </Body>
          {KINDS.map((choice) => (
            <Button
              key={choice.value}
              testID={`admin-kind-${choice.value}`}
              label={choice.label}
              variant={kind === choice.value ? 'primary' : 'secondary'}
              onPress={() => setKind(choice.value)}
            />
          ))}
        </View>

        {/* Only for the two kinds that grant something. A plan and a number of months on a
            sign-up-only code would be two values that do nothing, and the database refuses
            them rather than quietly ignoring them. */}
        {kind !== 'access' ? (
          <View style={{ gap: Spacing.two }}>
            <Body small color="textSecondary">
              Plan
            </Body>
            {broken.includes('plans') ? (
              <Body color="danger" accessibilityRole="alert">
                {COULD_NOT_READ}
              </Body>
            ) : null}
            <View style={{ flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' }}>
              {plans.map((p) => (
                <Button
                  key={p.id}
                  testID={`admin-plan-${p.name}`}
                  label={p.name}
                  variant={planId === p.id ? 'primary' : 'secondary'}
                  onPress={() => setPlanId(p.id)}
                />
              ))}
            </View>
            <TextField
              testID="admin-months"
              label="Free months"
              value={months}
              onChangeText={setMonths}
              keyboardType="number-pad"
            />
          </View>
        ) : null}

        <TextField
          testID="admin-note"
          label="What is this batch for?"
          value={note}
          onChangeText={setNote}
          placeholder="App Store review, February testers, …"
          hint="Only you ever see this. It is here so a code makes sense in a month."
        />

        {makeError ? (
          <Body small color="danger" accessibilityRole="alert">
            {makeError}
          </Body>
        ) : null}

        <Button
          testID="admin-make"
          label="Make codes"
          loading={making}
          onPress={() => void make()}
        />

        {/* THE ONE MOMENT THE CODES ARE WORTH COPYING, so they are shown as a block rather than
            scattered down the list below. */}
        {madeCodes.length > 0 ? (
          <View
            testID="admin-made-codes"
            style={{
              gap: Spacing.one,
              padding: Spacing.three,
              borderRadius: Radius.panel,
              backgroundColor: Colors.glass,
            }}>
            <Body small color="success">
              {madeCodes.length === 1 ? '1 code made' : `${madeCodes.length} codes made`}. Copy
              them now.
            </Body>
            {madeCodes.map((c) => (
              <Body key={c} mono selectable>
                {c}
              </Body>
            ))}
          </View>
        ) : null}
      </GlassPanel>

      {/* ---------------------------------------------------------------- The code list */}
      <GlassPanel testID="admin-code-list">
        <Heading level={3}>Existing codes</Heading>
        {broken.includes('codes') ? (
          <Body color="danger" accessibilityRole="alert">
            {COULD_NOT_READ}
          </Body>
        ) : codes.length === 0 ? (
          <Body color="textSecondary">No codes yet.</Body>
        ) : (
          <View style={{ gap: Spacing.three }}>
            {codes.map((c, i) => {
              const dead = Boolean(c.revokedAt);
              return (
                <View key={c.id} style={{ gap: Spacing.one }}>
                  {i > 0 ? <Divider /> : null}
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: Spacing.two,
                      minHeight: MinTouchTarget,
                    }}>
                    {/* REVOKED IS DIMMED AND STRUCK THROUGH, not hidden. A month from now
                        "this code stopped working" and "this code never existed" are different
                        questions, and only one of them can be answered by a row that is gone. */}
                    <Body
                      mono
                      selectable
                      color={dead ? 'textSecondary' : 'text'}
                      style={dead ? { textDecorationLine: 'line-through' } : undefined}>
                      {c.code}
                    </Body>
                    {dead ? (
                      <Body small color="textSecondary">
                        Revoked
                      </Body>
                    ) : (
                      <TextButton
                        testID={`admin-revoke-${c.code}`}
                        label="Revoke"
                        onPress={() => setRevoking(c)}
                      />
                    )}
                  </View>
                  <Body small color="textSecondary">
                    {kindWords(c.kind, c.planName, c.grantMonths)}
                  </Body>
                  <Body small color="textSecondary">
                    {c.usesUsed} of {c.maxUses} used ·{' '}
                    {expiryWords(c.expiresAt, formatNoteDate)}
                    {c.note ? ` · ${c.note}` : ''}
                  </Body>
                  {c.usedBy.length > 0 ? (
                    <Body small color="textSecondary">
                      Used by {c.usedBy.map((u) => u.email).join(', ')}
                    </Body>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
      </GlassPanel>

      {/* ---------------------------------------------------------------- The waitlist */}
      <GlassPanel testID="admin-waitlist">
        <Heading level={3}>Waitlist</Heading>
        {broken.includes('waitlist') ? null : (
          <Body small color="textSecondary">
            {waiting.filter((w) => !w.invitedAt).length} people waiting
          </Body>
        )}
        {inviteNote ? (
          <Body small color="success" accessibilityRole="alert">
            {inviteNote}
          </Body>
        ) : null}
        {broken.includes('waitlist') ? (
          <Body color="danger" accessibilityRole="alert">
            {COULD_NOT_READ}
          </Body>
        ) : waiting.length === 0 ? (
          <Body color="textSecondary">Nobody is waiting.</Body>
        ) : (
          <View style={{ gap: Spacing.three }}>
            {waiting.map((row, i) => (
              <View key={row.id} style={{ gap: Spacing.one }}>
                {i > 0 ? <Divider /> : null}
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: Spacing.two,
                  }}>
                  <View style={{ flex: 1, gap: Spacing.half }}>
                    <Body selectable>{row.email}</Body>
                    {row.reason ? (
                      <Body small color="textSecondary" numberOfLines={1}>
                        {row.reason}
                      </Body>
                    ) : null}
                    <Body small color="textSecondary">
                      {row.invitedAt
                        ? `Invited ${formatNoteDate(row.invitedAt)}`
                        : waitedFor(row.createdAt)}
                    </Body>
                  </View>
                  {row.invitedAt ? null : (
                    <Button
                      testID={`admin-invite-${row.email}`}
                      label="Invite"
                      variant="secondary"
                      loading={inviting === row.id}
                      onPress={() => void invite(row)}
                    />
                  )}
                </View>
              </View>
            ))}
          </View>
        )}
      </GlassPanel>

      {/* ---------------------------------------------------------------- Live grants */}
      <GlassPanel testID="admin-grants">
        <Heading level={3}>Live grants</Heading>
        <Body small color="textSecondary">
          Accounts on a free paid plan, soonest ending first.
        </Body>
        {broken.includes('grants') ? (
          <Body color="danger" accessibilityRole="alert">
            {COULD_NOT_READ}
          </Body>
        ) : grants.length === 0 ? (
          <Body color="textSecondary">Nobody is on a free paid plan.</Body>
        ) : (
          <View style={{ gap: Spacing.three }}>
            {grants.map((g, i) => (
              <View key={g.id} style={{ gap: Spacing.half }}>
                {i > 0 ? <Divider /> : null}
                <Body selectable>{g.ownerEmail}</Body>
                <Body small color={g.daysLeft <= 7 ? 'danger' : 'textSecondary'}>
                  {g.planName} · ends {formatNoteDate(g.endsAt)} ·{' '}
                  {g.daysLeft <= 0 ? 'ends today' : `${g.daysLeft} days left`}
                </Body>
              </View>
            ))}
          </View>
        )}
      </GlassPanel>

      {/* ------------------------------------------------- Waiting for a code */}
      {/* LAST ON THE SCREEN, because it is the panel the founder will look at least often, and
          because the codes panel above it is the one they come here to use. It exists at all
          because since 20270102100000 these accounts CAN exist: signing up with Google while
          the gate is on always works now, and an account with no code is simply born locked.
          Without this panel nothing in Gyan would ever mention them. */}
      <GlassPanel testID="admin-locked">
        <Heading level={3}>Waiting for a code</Heading>
        <Body small color="textSecondary">
          Signed in with Google but no code yet. They see nothing until they enter one. Accounts
          are removed in the Supabase dashboard.
        </Body>
        {broken.includes('locked') ? (
          <Body color="danger" accessibilityRole="alert">
            {COULD_NOT_READ}
          </Body>
        ) : locked.length === 0 ? (
          <Body color="textSecondary">Nobody is waiting. Everybody who signed in had a code.</Body>
        ) : (
          <View style={{ gap: Spacing.three }}>
            {locked.map((a, i) => (
              <View key={a.accountId} style={{ gap: Spacing.half }}>
                {i > 0 ? <Divider /> : null}
                {/* The address on its own line. At 390 points an email address is the longest
                    thing on the row, and sharing a line with anything else cuts it in half. */}
                <Body selectable>{a.ownerEmail}</Body>
                {a.displayName ? (
                  <Body small color="textSecondary">
                    {a.displayName}
                  </Body>
                ) : null}
                {/* How long, not a date. Sleek drew it that way and it is right: a date tells
                    the founder nothing without arithmetic, and "Waiting 6 hours" next to
                    "Waiting 11 days" says which one is worth chasing. The same `waitedFor` the
                    waitlist panel above uses, so the two lists read as one thing. */}
                <Body small color="textSecondary">
                  {waitedFor(a.createdAt)}
                </Body>
              </View>
            ))}
          </View>
        )}
      </GlassPanel>

      <ConfirmDialog
        visible={Boolean(revoking)}
        title="Stop this code working?"
        message={
          revoking
            ? `${revoking.code} will stop working straight away. Anybody who already signed up with it keeps their account and their notes.`
            : ''
        }
        confirmLabel="Revoke it"
        testIDPrefix="admin-revoke-confirm"
        onCancel={() => setRevoking(undefined)}
        onConfirm={async () => {
          // CAUGHT, because this is the escape hatch. Revoking is how a code that has leaked is
          // shut off, and a revoke that silently did nothing would leave the founder believing
          // a live code was dead. Without this the rejection went nowhere and the dialog simply
          // closed.
          let failed: string | undefined;
          try {
            if (revoking) await revokeCode(revoking.id);
          } catch (e) {
            failed = e instanceof Error ? e.message : MESSAGES.loadProblem;
          }
          setRevoking(undefined);
          // The message is set AFTER the refresh, not before. refresh() clears loadError when
          // its five reads come back, so a message written first would be wiped by the very
          // next line and the failure would show for no time at all.
          await refresh();
          if (failed !== undefined) setLoadError(failed);
        }}
      />
    </Screen>
  );
}
