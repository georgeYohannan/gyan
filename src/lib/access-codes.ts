/**
 * Access codes: the box on the sign up screen, the waitlist, and the box on Plan and billing.
 *
 * TWO DIFFERENT DOORS, and they are not interchangeable.
 *
 *   Signed OUT -- the `access-code` server function, which opens without a Supabase login
 *     because everybody it serves is signed out by definition.
 *   Signed IN  -- `redeem_grant_code` in the database, reached with the person's own login.
 *
 * NOTHING IN HERE IS EVER TOLD WHY A CODE FAILED, and that is on purpose rather than an
 * oversight. "No such code", "that one is used up" and "that one expired" are three different
 * facts about which codes exist, and somebody working through guesses would learn from the
 * difference. There is one sentence for all of them.
 */
import { getSupabase } from '@/lib/supabase';

export const MESSAGES = {
  wrongCode: 'That code did not work. Check it and try again.',
  tooMany: 'That is a lot of tries. Wait an hour and try again.',
  badEmail: 'That does not look like an email address. Check it and try again.',
  problem: 'Something went wrong at our end. Try again in a moment.',
  notOwner: 'Only the account owner can use a code.',
  /**
   * Shown when sign up itself was refused while the gate is on. It is the one case where the
   * person needs more than "that did not work": they got here by signing in with a Google
   * address other than the one they put the code against, and nothing on the screen would
   * otherwise tell them that.
   */
  wrongEmailForCode:
    'That code was not for this email address. Use the address you typed, or ask for a new code.',
} as const;

type Raw = Record<string, unknown>;

/** The server's own words if it sent any, else our own. Never the database's. */
function messageFrom(data: Raw | null, fallback: string): string {
  return typeof data?.message === 'string' && data.message !== '' ? data.message : fallback;
}

/**
 * Is sign up closed right now?
 *
 * FAILS OPEN. If this cannot be reached the screen draws no code box, and the gate still holds,
 * because the gate is a trigger in the database rather than this answer. Getting it wrong the
 * other way -- hiding the box from somebody who has a code -- is the worse mistake, because they
 * cannot get past it by trying harder.
 */
export async function inviteRequired(): Promise<boolean> {
  try {
    const { data, error } = (await getSupabase().functions.invoke('access-code', {
      body: { action: 'status' },
    })) as { data: Raw | null; error: unknown };
    if (error) return false;
    return data?.inviteRequired === true;
  } catch {
    // The whole call is wrapped, not just its error field. `getSupabase()` THROWS when the app
    // was built without a database address, and this runs on mount of the one screen somebody
    // sees before they have an account -- so an exception here is a white screen at the front
    // door, which is the worst place in the app to have one.
    return false;
  }
}

/**
 * Check a code and hold it for this address for half an hour.
 *
 * It is called BEFORE sign up, not after, so somebody with a bad code is told at the code box
 * rather than after typing a password. The hold is what the database trigger looks for when the
 * account is really made -- including when that happens through Google, which never touches
 * this screen.
 */
export async function checkAccessCode(
  code: string,
  email: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { data, error } = (await getSupabase().functions.invoke('access-code', {
    body: { action: 'check', code, email },
  })) as { data: Raw | null; error: { message?: string } | null };

  if (error) return { ok: false, message: messageFrom(data, MESSAGES.problem) };
  if (data?.ok === true) return { ok: true };
  return { ok: false, message: messageFrom(data, MESSAGES.wrongCode) };
}

/** Leave an address and why. Asking twice is not an error and keeps the original place. */
export async function joinWaitlist(
  email: string,
  reason: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { data, error } = (await getSupabase().functions.invoke('access-code', {
    body: { action: 'join-waitlist', email, reason },
  })) as { data: Raw | null; error: { message?: string } | null };

  if (error) return { ok: false, message: messageFrom(data, MESSAGES.problem) };
  if (data?.ok === true) return { ok: true };
  return { ok: false, message: messageFrom(data, MESSAGES.problem) };
}

/**
 * Put this account on a paid plan with a code, from Plan and billing. Owner only.
 *
 * THE GRANT IS A ROW IN GYAN'S OWN DATABASE. Nothing is created at Stripe, Apple or Google, no
 * card is asked for, and nothing renews. When the end date passes the account goes back to Free,
 * keeping every note and everybody on it.
 */
export async function redeemGrantCode(
  code: string,
): Promise<{ ok: true; planName: string; endsAt: string } | { ok: false; message: string }> {
  const { data, error } = await getSupabase().rpc('redeem_grant_code', { p_code: code }).single();

  if (error) {
    const text = error.message ?? '';
    if (text.includes('rate_limited')) return { ok: false, message: MESSAGES.tooMany };
    if (text.includes('not_owner')) return { ok: false, message: MESSAGES.notOwner };
    return { ok: false, message: MESSAGES.problem };
  }

  const row = (data ?? {}) as Raw;
  if (row.ok !== true) return { ok: false, message: MESSAGES.wrongCode };
  return {
    ok: true,
    planName: typeof row.plan_name === 'string' ? row.plan_name : '',
    endsAt: typeof row.ends_at === 'string' ? row.ends_at : '',
  };
}

/**
 * Should the code box appear on this device?
 *
 * On the web it always does. On a phone it reads a switch in the database, so that if an App
 * Store reviewer ever objects to a code box that turns on a paid plan, it can be taken off the
 * phones from the Supabase dashboard WITH NO NEW BUILD and the web box keeps working. It ships
 * on, which is what the founder chose.
 */
export async function grantBoxAllowed(isWeb: boolean): Promise<boolean> {
  if (isWeb) return true;
  try {
    const { data, error } = await getSupabase()
      .from('security_settings')
      .select('switched_on')
      .eq('kind', 'grant_box_on_phones')
      .maybeSingle();
    // A missing row or an unreadable one means on, because that is the shipped state and hiding
    // the box would leave a tester with a code and nowhere to type it.
    if (error) return true;
    return (data as Raw | null)?.switched_on !== false;
  } catch {
    return true;
  }
}
