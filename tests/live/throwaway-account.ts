/**
 * The one throwaway account the live checks use, and the promise that it goes away again.
 *
 * WHY AN ACCOUNT HAS TO BE MADE AT ALL. Every other browser script in this project answers its
 * own network calls with made-up data (tests/fixtures/fake-api.ts), so it needs no account and
 * touches nothing. These ones are the opposite on purpose: they talk to the real website and the
 * real database, because the question they exist to answer is "does the live site work", and
 * nothing faked can answer that.
 *
 * WHY IT IS CREATED FROM THE ADMIN DOOR RATHER THAN BY SIGNING UP. Signing up sends a
 * confirmation email, and no script can read an inbox. So the SIGN-UP SCREEN is still driven by
 * a browser, as far as "check your email" -- that part is tested -- and the account these checks
 * then log in with is made directly, already confirmed. The alternative was leaving the whole
 * signed-in half of the site untested on the one address customers use.
 *
 * WHY .invalid. It is the domain the standards reserve for addresses that can never be delivered
 * (RFC 2606). A throwaway account on a real domain is somebody's real mailbox one typo away.
 *
 * WHAT IT IS NOT. It is not a way of putting test data into production. One account is made, used
 * for a few minutes, and deleted, and the deletion is verified rather than assumed -- see
 * `removeAndProve` below, which asks the database afterwards whether it is really gone and fails
 * if it is not. If a run is interrupted, `npm run e2e:live -- --grep nothing` will still run the
 * teardown; and any account left behind can be found by its address, which always begins
 * `gyan-smoke-`.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

export type Throwaway = {
  id: string;
  email: string;
  password: string;
};

/** Where the one account's details are left for the checks to pick up. */
export const DETAILS_FILE = path.join(os.tmpdir(), 'gyan-live-throwaway.json');

/**
 * The four settings, named one at a time rather than looked up by string.
 *
 * Reaching into process.env by a computed name is refused by the linter (expo/no-dynamic-env-var)
 * and it is right to: a name built at run time is a name no tool can check, and in app code it
 * would silently produce nothing, because the bundler replaces these by matching the text.
 */
const SETTINGS: Record<string, string | undefined> = {
  GYAN_LIVE_URL: process.env.GYAN_LIVE_URL,
  GYAN_LIVE_SUPABASE_URL: process.env.GYAN_LIVE_SUPABASE_URL,
  GYAN_LIVE_SUPABASE_SERVICE_KEY: process.env.GYAN_LIVE_SUPABASE_SERVICE_KEY,
};

function required(name: keyof typeof SETTINGS): string {
  const value = SETTINGS[name];
  if (!value) {
    throw new Error(
      [
        `${name} is not set, so the live checks cannot run.`,
        '',
        'These checks talk to the real website and the real database. They need:',
        '',
        '  GYAN_LIVE_URL                  the address to check, e.g. https://gyan.gyantechai.com',
        '  GYAN_LIVE_SUPABASE_URL         that site\'s Supabase project address',
        '  GYAN_LIVE_SUPABASE_SERVICE_KEY the project\'s service_role key, to make and remove',
        '                                 the throwaway account. It never enters the browser,',
        '                                 never enters a build, and must never be committed.',
        '',
        'See docs/runbook.md.',
      ].join('\n'),
    );
  }
  return value;
}

function adminFetch(pathname: string, init: RequestInit = {}): Promise<Response> {
  const url = required('GYAN_LIVE_SUPABASE_URL').replace(/\/+$/, '');
  const key = required('GYAN_LIVE_SUPABASE_SERVICE_KEY');
  return fetch(`${url}${pathname}`, {
    ...init,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
}

/** Makes the one account, already confirmed, and remembers it for the teardown. */
export async function createThrowaway(): Promise<Throwaway> {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const email = `gyan-smoke-${stamp}@gyan-smoke.invalid`;
  // Long and random. The password rules on the production project ask for at least 12
  // characters, and a short one here would fail for the wrong reason.
  const password = `Smoke-${stamp}-${Math.random().toString(36).slice(2, 10)}!`;

  const response = await adminFetch('/auth/v1/admin/users', {
    method: 'POST',
    body: JSON.stringify({ email, password, email_confirm: true }),
  });

  if (!response.ok) {
    throw new Error(
      `Could not create the throwaway account (${response.status}): ${await response.text()}`,
    );
  }

  const { id } = (await response.json()) as { id: string };
  const details: Throwaway = { id, email, password };
  fs.writeFileSync(DETAILS_FILE, JSON.stringify(details), 'utf8');
  return details;
}

/** Reads the details the setup left behind. */
export function throwaway(): Throwaway {
  if (!fs.existsSync(DETAILS_FILE)) {
    throw new Error('No throwaway account was set up. Run these through npm run e2e:live.');
  }
  return JSON.parse(fs.readFileSync(DETAILS_FILE, 'utf8')) as Throwaway;
}

/**
 * Deletes the account and then ASKS WHETHER IT IS GONE.
 *
 * The second half is the point. "The delete call returned 200" and "the account no longer
 * exists" are different statements, and only the second one is worth telling the founder.
 */
export async function removeAndProve(): Promise<{ gone: boolean; said: string }> {
  if (!fs.existsSync(DETAILS_FILE)) return { gone: true, said: 'there was nothing to remove' };
  const { id, email } = throwaway();

  const deleted = await adminFetch(`/auth/v1/admin/users/${id}`, { method: 'DELETE' });
  if (!deleted.ok && deleted.status !== 404) {
    return { gone: false, said: `the delete was refused (${deleted.status}): ${await deleted.text()}` };
  }

  // Now ask, rather than trust.
  const looked = await adminFetch(`/auth/v1/admin/users/${id}`);
  fs.rmSync(DETAILS_FILE, { force: true });

  if (looked.status === 404) {
    return { gone: true, said: `${email} is gone: the database answers "not found" for it` };
  }
  if (looked.ok) {
    return { gone: false, said: `${email} STILL EXISTS. Remove it by hand in the dashboard.` };
  }
  return { gone: false, said: `could not confirm either way (${looked.status})` };
}
