import { friendlyAuthError, looksLikeEmail } from '@/lib/auth-errors';

describe('friendlyAuthError', () => {
  test.each([
    ['invalid_credentials', /do not match/],
    ['email_not_confirmed', /confirm your email/],
    ['user_already_exists', /already has an account/],
    ['weak_password', /at least 12/],
    ['over_email_send_rate_limit', /Wait a few minutes/],
    // Resetting a forgotten password. One sentence covers a wrong code and an expired one,
    // because Supabase does not tell them apart reliably -- see the note in auth-errors.ts.
    ['bad_reset_code', /ask for a new one/],
    ['same_password', /password you already have/],
  ])('%s gives plain words', (code, pattern) => {
    expect(friendlyAuthError({ code })).toMatch(pattern);
  });

  test('network problems are explained', () => {
    expect(friendlyAuthError({ message: 'Failed to fetch' })).toMatch(/internet/);
  });

  test('unknown errors never show raw technical text', () => {
    expect(friendlyAuthError({ code: 'x', message: 'PGRST301 jwt expired' })).toBe(
      'Something went wrong. Please try again.',
    );
  });
});

describe('looksLikeEmail', () => {
  test('accepts and rejects', () => {
    expect(looksLikeEmail('a@b.co')).toBe(true);
    expect(looksLikeEmail(' a@b.co ')).toBe(true);
    expect(looksLikeEmail('nope')).toBe(false);
    expect(looksLikeEmail('a@b')).toBe(false);
  });
});
