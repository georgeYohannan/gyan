/**
 * Reading what Google left in the address when it sent somebody back without a sign in.
 *
 * This is here because the failure it fixes was SILENT. Nothing crashed, nothing went red, and
 * the only symptom was the sign in screen appearing again. A test that proves the words come out
 * is the only thing standing between that and happening twice.
 */
import { friendlyGoogleReturn } from '@/lib/auth-errors';
import { authReturn, clearAuthReturn, forgetAuthReturn, noteAuthReturn } from '@/lib/auth-return';

type FakeAddress = { hash: string; search: string; pathname: string };

function addressIs(parts: Partial<FakeAddress>): { replaced: string[] } {
  const replaced: string[] = [];
  Object.defineProperty(globalThis, 'location', {
    value: { hash: '', search: '', pathname: '/', ...parts },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'history', {
    value: {
      replaceState: (_a: null, _b: string, to: string) => {
        replaced.push(to);
      },
    },
    configurable: true,
    writable: true,
  });
  return { replaced };
}

describe('takeAuthReturn', () => {
  beforeEach(() => {
    forgetAuthReturn();
  });

  test('an address with nothing wrong in it says nothing', () => {
    addressIs({ pathname: '/log-in' });
    expect(authReturn()).toBeUndefined();
  });

  test('the hash is where Supabase puts it', () => {
    addressIs({
      hash: '#error=server_error&error_description=Database+error+saving+new+user',
      pathname: '/',
    });
    expect(authReturn()).toBe('server_error Database error saving new user');
  });

  test('the query is read too, because not every error arrives in the hash', () => {
    addressIs({ search: '?error=access_denied&error_description=The+user+said+no', pathname: '/' });
    expect(authReturn()).toBe('access_denied The user said no');
  });

  test('an error with no description still comes back', () => {
    addressIs({ hash: '#error_code=unexpected_failure', pathname: '/' });
    expect(authReturn()).toBe('unexpected_failure');
  });

  test('it is taken out of the address, so a refresh does not repeat it', () => {
    const { replaced } = addressIs({ hash: '#error=server_error', pathname: '/log-in' });
    authReturn();
    expect(replaced).toEqual(['/log-in']);
  });

  test('it is READ, not taken, because the screen that shows it mounts twice', () => {
    // On the way back from Google the auth screen mounts at `/` and again at `/log-in` after
    // the redirect. When this handed the message over once, whichever mount asked first got it
    // and the other got nothing -- so the sentence appeared or did not, by luck. That is
    // exactly how it behaved, and the test for it failed and then passed on a retry.
    addressIs({ hash: '#error=server_error', pathname: '/' });
    expect(authReturn()).toBe('server_error');
    expect(authReturn()).toBe('server_error');
  });

  test('a new sign-in attempt forgets it, so it cannot go stale', () => {
    addressIs({ hash: '#error=server_error', pathname: '/' });
    expect(authReturn()).toBe('server_error');
    clearAuthReturn();
    expect(authReturn()).toBeUndefined();
  });

  test('the address is read once per page load, whoever asks first', () => {
    // `(auth)/index.tsx` looks before its redirect can replace the address; the form asks
    // afterwards, by which time the address has gone. The answer has to survive that.
    addressIs({ hash: '#error=server_error&error_description=x', pathname: '/' });
    noteAuthReturn();
    addressIs({ pathname: '/log-in' }); // the redirect happened; the hash is gone
    expect(authReturn()).toBe('server_error x');
  });

  test('a browser that will not let us read the address takes nothing down', () => {
    Object.defineProperty(globalThis, 'location', {
      get() {
        throw new Error('blocked');
      },
      configurable: true,
    });
    expect(() => authReturn()).not.toThrow();
    expect(authReturn()).toBeUndefined();
  });
});

describe('friendlyGoogleReturn', () => {
  test("the database's own word gets the sentence written for it", () => {
    expect(friendlyGoogleReturn('server_error access_code_required')).toContain(
      'not for this email address',
    );
  });

  test("GoTrue's wrapper means the same thing and names the same reason", () => {
    const said = friendlyGoogleReturn('server_error Database error saving new user');
    expect(said).toContain('no account was made');
    // A CONDITION, NOT A CLAIM. They may have been logging in, and telling somebody their code
    // was wrong when they never typed one sends them hunting for a fault that is not there.
    expect(said).toContain('If you were signing up');
  });

  test('somebody who changed their mind is not told something went wrong', () => {
    expect(friendlyGoogleReturn('access_denied the user said no')).toContain('was cancelled');
  });

  test('anything else gets a plain sentence and a way forward', () => {
    expect(friendlyGoogleReturn('something_nobody_has_seen')).toContain(
      'email and password',
    );
  });

  test('not one of them shows the raw words Supabase used', () => {
    for (const raw of [
      'server_error access_code_required',
      'server_error Database error saving new user',
      'access_denied x',
      'mystery',
    ]) {
      const said = friendlyGoogleReturn(raw);
      expect(said).not.toMatch(/server_error|access_code_required|GoTrue|unexpected_failure/);
    }
  });
});
