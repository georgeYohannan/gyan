/**
 * The founder's own screen: making codes, the waitlist, and who is on a free paid plan.
 *
 * EVERY DOOR HERE IS LOCKED IN SQL, not in this file and not in the screen. Each `admin_*`
 * function checks `profiles.is_admin` and raises `not_admin`, which is the same lock
 * `set_test_plan` has used since the Plan screen was built. Two things make that lock worth
 * trusting: no migration ever sets `is_admin`, and the app cannot write it -- the grant in
 * 20261116220100_row_level_security.sql names the columns the app may write and says
 * "-- never is_admin".
 *
 * So hiding the screen is a courtesy, not the protection. Somebody who types the address in
 * gets a screen that cannot load anything.
 */
import { getSupabase } from '@/lib/supabase';

export const MESSAGES = {
  notAdmin: 'This screen is only for the Gyan team.',
  loadProblem: 'Gyan could not read that just now. Please try again.',
  makeProblem: 'Gyan could not make those codes just now. Please try again.',
  inviteProblem: 'Gyan could not send that invite just now. Please try again.',
  badCount: 'Choose between 1 and 200 codes.',
  grantNeedsPlan: 'A code that gives a plan needs a plan and a number of months.',
  accessGrantsNothing: 'A sign-up-only code does not give a plan, so leave those empty.',
  badExpiry: 'Expires in days has to be a whole number between 1 and 730. Leave it empty for a code that never expires.',
} as const;

/** The longest a code may be given, in days. Two years. The reason is in expiryFromDays. */
export const MOST_DAYS = 730;

/**
 * Turns "30" into the moment the code stops working, and "" into no expiry at all.
 *
 * DAYS, NOT A DATE, and that is the whole point. A date box needs a format, and a format typed
 * wrong on a phone is an error message about formats rather than about codes. A number of days
 * cannot be typed in the wrong order and reads the same everywhere in the world.
 *
 * TWO YEARS IS THE CEILING because the mistake this guards against is a year typed into a days
 * box -- "2027" would quietly make a code that works for five and a half years. A code meant to
 * outlive that has a plainer way to say so: leave the box empty, which means never. So a number
 * too large is a slip rather than an intention, and it is answered rather than honoured.
 */
export function expiryFromDays(typed: string): string | undefined {
  const trimmed = typed.trim();
  if (trimmed === '') return undefined;
  // Digits only. Number('30 ') and Number('3e2') both parse, and neither is what was meant.
  if (!/^\d+$/.test(trimmed)) throw new Error(MESSAGES.badExpiry);
  const days = Number(trimmed);
  if (days < 1 || days > MOST_DAYS) throw new Error(MESSAGES.badExpiry);
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * What a code's expiry says in the list: "never expires", "expires 30 June", or -- once the day
 * has gone by -- "expired 30 June". The past tense matters: a founder scanning the list for a
 * code to send somebody needs to see at a glance which ones are already dead, and "expires" in
 * front of a date from last month reads as though it still works.
 */
export function expiryWords(expiresAt: string | undefined, sayDate: (at: string) => string): string {
  if (expiresAt === undefined) return 'never expires';
  const gone = new Date(expiresAt).getTime() <= Date.now();
  return `${gone ? 'expired' : 'expires'} ${sayDate(expiresAt)}`;
}

export type CodeKind = 'access' | 'access_grant' | 'grant';

export type AccessCode = {
  id: string;
  code: string;
  kind: CodeKind;
  planName?: string;
  grantMonths?: number;
  maxUses: number;
  usesUsed: number;
  expiresAt?: string;
  revokedAt?: string;
  createdAt: string;
  note?: string;
  /** Who has used it, one entry per use. A code used three times names three people. */
  usedBy: { email: string; at: string }[];
};

export type WaitlistEntry = {
  id: string;
  email: string;
  reason?: string;
  createdAt: string;
  invitedAt?: string;
  invitedCode?: string;
};

export type LiveGrant = {
  id: string;
  accountId: string;
  ownerEmail: string;
  planName: string;
  startsAt: string;
  endsAt: string;
  daysLeft: number;
  fromCode?: string;
};

/**
 * An account that exists but cannot be used: made while Gyan was invite-only, with no code
 * spent on it. See 20270102100000_born_locked.sql for why these can exist at all.
 */
export type LockedAccount = {
  accountId: string;
  ownerEmail: string;
  displayName?: string;
  createdAt: string;
};

type Raw = Record<string, unknown>;

const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const maybe = (v: unknown): string | undefined =>
  typeof v === 'string' && v !== '' ? v : undefined;
const num = (v: unknown, fallback = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

function fail(error: { message?: string } | null, fallback: string): Error {
  if (String(error?.message ?? '').includes('not_admin')) return new Error(MESSAGES.notAdmin);
  return new Error(fallback);
}

/** Can this person open the admin screen? The only one of these that answers instead of raising. */
export async function amIAdmin(): Promise<boolean> {
  const { data, error } = await getSupabase().rpc('am_i_admin');
  if (error) return false;
  return data === true;
}

/** Is sign up closed? The screen asks so it can show the reviewer warning. */
export async function signupGateOn(): Promise<boolean> {
  const { data, error } = await getSupabase().rpc('admin_signup_gate');
  if (error) return false;
  return data === true;
}

export async function listCodes(): Promise<AccessCode[]> {
  const { data, error } = await getSupabase().rpc('admin_list_codes', { p_limit: 200 });
  if (error) throw fail(error, MESSAGES.loadProblem);
  return ((data ?? []) as Raw[]).map((row) => ({
    id: text(row.id),
    code: text(row.code),
    kind: (text(row.kind) || 'access') as CodeKind,
    planName: maybe(row.plan_name),
    grantMonths: typeof row.grant_months === 'number' ? row.grant_months : undefined,
    maxUses: num(row.max_uses, 1),
    usesUsed: num(row.uses_used),
    expiresAt: maybe(row.expires_at),
    revokedAt: maybe(row.revoked_at),
    createdAt: text(row.created_at),
    note: maybe(row.note),
    usedBy: Array.isArray(row.used_by)
      ? (row.used_by as Raw[]).map((u) => ({ email: text(u.email), at: text(u.at) }))
      : [],
  }));
}

/**
 * Makes a batch and hands the codes back.
 *
 * THIS IS THE ONE MOMENT THEY ARE HANDED OVER in a form worth copying. After this they are read
 * off the list like any other row -- which is fine, because the whole table is admin-only, but
 * it means the founder should copy what he needs now rather than expect a second chance at a
 * tidy block of text.
 */
export async function createCodes(input: {
  howMany: number;
  kind: CodeKind;
  planId?: string;
  months?: number;
  maxUses: number;
  expiresAt?: string;
  note?: string;
}): Promise<string[]> {
  const { data, error } = await getSupabase().rpc('admin_create_codes', {
    p_how_many: input.howMany,
    p_kind: input.kind,
    p_plan_id: input.planId ?? null,
    p_months: input.months ?? null,
    p_max_uses: input.maxUses,
    p_expires_at: input.expiresAt ?? null,
    p_note: input.note ?? null,
  });
  if (error) {
    const why = String(error.message ?? '');
    if (why.includes('bad_count')) throw new Error(MESSAGES.badCount);
    if (why.includes('grant_needs_plan_and_months')) throw new Error(MESSAGES.grantNeedsPlan);
    if (why.includes('access_code_grants_nothing')) throw new Error(MESSAGES.accessGrantsNothing);
    // The database refuses a date that has already gone by. The screen cannot send one -- it
    // asks for days from today -- so this is for anything that is not the screen, and it says
    // the same sentence rather than showing the founder a word from Postgres.
    if (why.includes('expiry_in_the_past')) throw new Error(MESSAGES.badExpiry);
    throw fail(error, MESSAGES.makeProblem);
  }
  return ((data ?? []) as Raw[]).map((row) => text(row.code)).filter((c) => c !== '');
}

/** Revoking is not deleting: the row stays, shown struck through, so the two stay different. */
export async function revokeCode(id: string): Promise<void> {
  const { error } = await getSupabase().rpc('admin_revoke_code', { p_id: id });
  if (error) throw fail(error, MESSAGES.loadProblem);
}

export async function listWaitlist(): Promise<WaitlistEntry[]> {
  const { data, error } = await getSupabase().rpc('admin_list_waitlist', { p_limit: 500 });
  if (error) throw fail(error, MESSAGES.loadProblem);
  return ((data ?? []) as Raw[]).map((row) => ({
    id: text(row.id),
    email: text(row.email),
    reason: maybe(row.reason),
    createdAt: text(row.created_at),
    invitedAt: maybe(row.invited_at),
    invitedCode: maybe(row.invited_code),
  }));
}

/**
 * Makes a code for somebody waiting and emails it to them.
 *
 * It goes through the `grants` server function rather than straight to the database, because
 * only a server function can reach the mailbox. If the code was made but the email would not
 * send, it says so AND hands back the code: the code really exists and the person really is
 * marked invited, so claiming nothing happened would mean a second code on the next press.
 */
export async function inviteFromWaitlist(
  id: string,
): Promise<{ sent: true } | { sent: false; code?: string; message: string }> {
  const { data, error } = (await getSupabase().functions.invoke('grants', {
    body: { action: 'invite-from-waitlist', id },
  })) as { data: Raw | null; error: { message?: string } | null };

  if (error && !data) return { sent: false, message: MESSAGES.inviteProblem };
  if (data?.ok === true) return { sent: true };
  if (data?.made === true) {
    return {
      sent: false,
      code: maybe(data.code),
      message:
        'The code was made, but the email did not go. Copy it from the list and send it yourself.',
    };
  }
  return { sent: false, message: MESSAGES.inviteProblem };
}

export async function listGrants(): Promise<LiveGrant[]> {
  const { data, error } = await getSupabase().rpc('admin_list_grants');
  if (error) throw fail(error, MESSAGES.loadProblem);
  return ((data ?? []) as Raw[]).map((row) => ({
    id: text(row.id),
    accountId: text(row.account_id),
    ownerEmail: text(row.owner_email),
    planName: text(row.plan_name),
    startsAt: text(row.starts_at),
    endsAt: text(row.ends_at),
    daysLeft: num(row.days_left),
    fromCode: maybe(row.from_code),
  }));
}

/** The plans a grant can put somebody on. Free is not one: a grant that grants Free is nothing. */
export async function grantablePlans(): Promise<{ id: string; name: string }[]> {
  const { data, error } = await getSupabase()
    .from('plans')
    .select('id, name, is_active, rank')
    .eq('is_active', true)
    .order('rank', { ascending: true });
  if (error) throw new Error(MESSAGES.loadProblem);
  return ((data ?? []) as Raw[])
    .map((row) => ({ id: text(row.id), name: text(row.name) }))
    .filter((p) => p.id !== '' && p.name !== 'Free');
}

/**
 * The accounts waiting on a code.
 *
 * THESE WOULD OTHERWISE BE INVISIBLE, which is the only reason this exists. Since 2 January,
 * signing up with Google while the gate is on always works -- the account is simply born locked.
 * That is what makes "type a code, press Continue with Google" possible, and the price of it is
 * that anybody with a Google account can leave an empty locked account behind. Nothing in Gyan
 * would ever have mentioned them.
 *
 * Read only, deliberately. Removing one means deleting an auth user, which needs the service
 * key, and handing the app a door that can delete people is a far bigger thing than the problem
 * it solves. It is a dashboard job.
 */
export async function listLocked(): Promise<LockedAccount[]> {
  const { data, error } = await getSupabase().rpc('admin_list_locked', { p_limit: 200 });
  if (error) throw fail(error, MESSAGES.loadProblem);
  return ((data ?? []) as Raw[]).map((row) => ({
    accountId: text(row.account_id),
    ownerEmail: text(row.owner_email),
    displayName: maybe(row.display_name),
    createdAt: text(row.created_at),
  }));
}
