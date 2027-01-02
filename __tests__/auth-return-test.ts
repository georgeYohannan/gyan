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
  test('NOTHING here mentions access codes any more, and that is the point', () => {
    // These two sentences used to say the code was for a different email address, because the
    // database refused to make the account at all when the held address and the Google address
    // disagreed. 20270102100000_born_locked.sql removed that refusal: signing up with Google
    // always works now, and the screen on the OTHER side asks for the code, where the person
    // can do something about it. A sentence about codes here would now be a guess about a cause
    // that no longer exists, read by somebody looking at a genuine fault.
    for (const raw of [
      'server_error access_code_required',
      'server_error Database error saving new user',
      'access_denied x',
      'mystery',
    ]) {
      expect(friendlyGoogleReturn(raw)).not.toMatch(/code/i);
    }
  });

  test('a real database fault is still worth its own sentence', () => {
    const said = friendlyGoogleReturn('server_error Database error saving new user');
    expect(said).toContain('something went wrong at our end');
    expect(said).toContain('Try again in a moment');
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
