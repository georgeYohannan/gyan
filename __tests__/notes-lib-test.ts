import {
  classifyFile,
  currentMonthStart,
  getUsage,
  isLimitReached,
  noteTitle,
  prepareAttempt,
  safeFileName,
} from '@/lib/notes';

/**
 * A tiny stand-in for Supabase. `mockPlan` is what `get_plan_and_usage` answers with.
 *
 * IT USED TO STAND IN FOR TABLES INSTEAD, and does not any more. Until prompt 22.5 `getUsage`
 * joined account_members to accounts to plans here in the browser; it now asks the server,
 * because a grant is a separate row with dates on it rather than something written onto the
 * account's plan, and a join could not see one. The table stand-in went with the join: leaving
 * it behind would be scaffolding for a shape nothing in this file reaches for any more.
 */
let mockPlan: Record<string, unknown>;
jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    rpc: () => ({ single: async () => ({ data: mockPlan, error: null }) }),
  }),
}));

describe('monthly limit check', () => {
  test.each([
    [0, 5, false],
    [4, 5, false],
    [5, 5, true],
    [6, 5, true],
    [2, 3, false],
    [3, 3, true],
    [0, 0, true],
  ])('used %i of %i -> reached: %s', (used, limit, reached) => {
    expect(isLimitReached(used, limit)).toBe(reached);
  });

  test('the limit is read from the plans table, so changing 5 to 3 needs no code change', async () => {
    const answer = (limit: number, used: number) => ({
      account_id: 'acc-1',
      plan_name: 'Free',
      meetings_per_month: limit,
      meetings_used: used,
    });

    mockPlan = answer(5, 2);
    expect(await getUsage()).toEqual({ accountId: 'acc-1', planName: 'Free', used: 2, limit: 5 });

    mockPlan = answer(3, 2);
    const usage = await getUsage();
    expect(usage.limit).toBe(3);
    expect(isLimitReached(usage.used, usage.limit)).toBe(false);

    mockPlan = answer(3, 3);
    const full = await getUsage();
    expect(isLimitReached(full.used, full.limit)).toBe(true);
  });

  /**
   * A GRANT RAISES THE LIMIT HERE TOO, which is the whole reason this stopped being a join.
   *
   * The account's own plan is still Free -- a grant is a separate row with dates on it, and
   * nothing writes it onto the account. The server works out the better of the two and answers
   * with the one that is really in force, so Home and the Record screen show the same number
   * that decides whether an upload is allowed.
   */
  test('a granted plan is the one that comes back, not the account own plan', async () => {
    mockPlan = {
      account_id: 'acc-1',
      plan_name: 'Pro',
      meetings_per_month: 50,
      meetings_used: 7,
    };
    const usage = await getUsage();
    expect(usage.planName).toBe('Pro');
    expect(usage.limit).toBe(50);
    expect(isLimitReached(usage.used, usage.limit)).toBe(false);
  });

  test('no usage row yet means 0 used', async () => {
    mockPlan = { account_id: 'a', plan_name: 'Free', meetings_per_month: 5 };
    expect((await getUsage()).used).toBe(0);
  });

  test('the month starts on the 1st (UTC)', () => {
    expect(currentMonthStart(new Date('2026-11-16T10:00:00Z'))).toBe('2026-11-01');
    expect(currentMonthStart(new Date('2027-01-31T23:59:59Z'))).toBe('2027-01-01');
  });
});

describe('file types', () => {
  test.each([
    ['talk.mp3', 'audio/mpeg', 'audio'],
    ['talk.m4a', 'audio/x-m4a', 'audio'],
    ['talk.wav', '', 'audio'],
    ['call.mp4', 'video/mp4', 'video'],
    ['call.MOV', 'video/quicktime', 'video'],
    ['clip.webm', 'video/webm', 'video'],
    ['voice.webm', 'audio/webm', 'audio'],
    ['notes.txt', 'text/plain', 'text'],
    ['notes.md', '', 'text'],
    ['photo.png', 'image/png', undefined],
    ['report.pdf', 'application/pdf', undefined],
    ['noextension', '', undefined],
  ])('%s (%s) is %s', (name, mime, kind) => {
    expect(classifyFile(name, mime)).toBe(kind);
  });
});

describe('making a note ready to send', () => {
  test('files go under account id / note id, UNDER A RANDOM NAME', () => {
    const a = prepareAttempt('acc-1', { kind: 'file', title: 't', name: 'Acme layoffs Q3 - confidential.m4a', contentType: 'audio/mp4', body: new Blob(['x']) });
    expect(a.path.startsWith(`acc-1/${a.meetingId}/`)).toBe(true);
    // The ending is kept, because it is the only part anything downstream reads.
    expect(a.path.endsWith('.m4a')).toBe(true);
    // THE NAME THE FILE ARRIVED WITH IS NOT IN THE PATH. A file name often says what the
    // meeting was about, and a path travels further than the file: into logs, into error
    // reports, into the address of a signed link.
    expect(a.path).not.toContain('Acme');
    expect(a.path).not.toContain('confidential');
    expect(a.path).not.toContain('layoffs');
    // It is a random id, not a tidied-up name.
    const stored = a.path.split('/')[2];
    expect(stored).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.m4a$/);
    expect(a.source).toBe('upload');
    expect(a.created).toBe(false);
  });

  test('two uploads of the same file never land on the same name', () => {
    const one = prepareAttempt('acc-1', { kind: 'file', title: 't', name: 'call.mp3', contentType: 'audio/mpeg', body: new Blob(['x']) });
    const two = prepareAttempt('acc-1', { kind: 'file', title: 't', name: 'call.mp3', contentType: 'audio/mpeg', body: new Blob(['x']) });
    expect(one.path).not.toBe(two.path);
  });

  test('a file with an ending Gyan does not know gets a name with no ending at all', () => {
    const a = prepareAttempt('acc-1', { kind: 'file', title: 't', name: 'notes.weird', contentType: 'audio/mpeg', body: new Blob(['x']) });
    // The ending comes from our own short list, never from the name, so it cannot be used
    // to write anything of its own into the path.
    expect(a.path.split('/')[2]).toMatch(/^[0-9a-f-]{36}$/);
  });

  test('pasted text and text files are source "text", so they never count as meetings', () => {
    const pasted = prepareAttempt('acc-1', { kind: 'text', title: '', text: 'hello' });
    expect(pasted.source).toBe('text');
    const file = prepareAttempt('acc-1', { kind: 'file', title: 'n', name: 'n.txt', contentType: 'text/plain', body: new Blob(['x']) });
    expect(file.source).toBe('text');
  });

  test('file names are made safe', () => {
    expect(safeFileName('../../etc/passwd')).not.toContain('/');
    expect(safeFileName('')).toBe('file');
  });

  test('a note with no title gets a plain title', () => {
    expect(noteTitle({ title: null, source: 'text' })).toBe('Pasted text');
    expect(noteTitle({ title: '  ', source: 'upload' })).toBe('Untitled note');
    expect(noteTitle({ title: 'Standup', source: 'upload' })).toBe('Standup');
  });
});
