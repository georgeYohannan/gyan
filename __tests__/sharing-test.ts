/**
 * Share links, from the app's side: making one, reading one back, and knowing when one is dead.
 *
 * WHAT IS *NOT* TESTED HERE, because it is not decided here. What a shared page is allowed to
 * show lives in one SQL function, `read_share_link`, which the app cannot even call -- and it
 * is proved by the live database checks in scripts/db-check/02-behaviour-checks.sql, which
 * build a real Postgres and try to get the transcript out of a link that hides it. A test in
 * TypeScript could only prove that the app passes on whatever it is given, which is the point.
 */
import {
  createShareLink,
  deadReason,
  EXPIRY_CHOICES,
  isLive,
  listShareLinks,
  readSharedNote,
  revokeShareLink,
  shareUrl,
  type ShareLink,
} from '@/lib/sharing';

/** What the stand-in Supabase answers. */
let mockRpc: { data?: unknown; error?: unknown };
let mockRows: { data?: unknown; error?: unknown };
let mockInvoke: { data?: unknown; error?: unknown };
let mockCalls: { name: string; args?: unknown }[];

jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    rpc: async (name: string, args: unknown) => {
      mockCalls.push({ name, args });
      return mockRpc;
    },
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'order']) chain[m] = () => chain;
      chain.then = (resolve: (v: unknown) => void) => {
        mockCalls.push({ name: `from:${table}` });
        resolve(mockRows);
      };
      return chain;
    },
    functions: {
      invoke: async (name: string, args: unknown) => {
        mockCalls.push({ name: `invoke:${name}`, args });
        return mockInvoke;
      },
    },
  }),
}));

beforeEach(() => {
  mockCalls = [];
  mockRpc = { data: null, error: null };
  mockRows = { data: [], error: null };
  mockInvoke = { data: null, error: null };
});

function link(over: Partial<ShareLink> = {}): ShareLink {
  return {
    id: 'l1',
    token: 'a'.repeat(64),
    includeTranscript: false,
    expiresAt: '2026-12-23T09:00:00Z',
    revokedAt: null,
    viewCount: 0,
    lastViewedAt: null,
    createdAt: '2026-12-16T09:00:00Z',
    ...over,
  };
}

const NOW = new Date('2026-12-16T09:00:00Z');

describe('whether a link is working', () => {
  test('a link with time left on it is live', () => {
    expect(isLive(link(), NOW)).toBe(true);
    expect(deadReason(link(), NOW)).toBeUndefined();
  });

  test('a link whose date has passed is not', () => {
    const past = link({ expiresAt: '2026-12-15T09:00:00Z' });
    expect(isLive(past, NOW)).toBe(false);
    expect(deadReason(past, NOW)).toBe('expired');
  });

  /** The very second it expires, not a moment after. */
  test('a link expires at its own moment, not a second later', () => {
    const exactly = link({ expiresAt: NOW.toISOString() });
    expect(isLive(exactly, NOW)).toBe(false);
  });

  /**
   * TURNED OFF BEATS EXPIRED, and that is the right way round: somebody who turned a link off
   * on purpose should be told their link is off, not that it ran out of time.
   */
  test('a link that was turned off says so, even if it had also expired', () => {
    const both = link({ revokedAt: '2026-12-16T08:00:00Z', expiresAt: '2026-12-15T09:00:00Z' });
    expect(isLive(both, NOW)).toBe(false);
    expect(deadReason(both, NOW)).toBe('turned_off');
  });
});

describe('the address somebody opens', () => {
  test('is the app’s own address with the token on the end', () => {
    expect(shareUrl('https://gyan.expo.app', 'abc')).toBe('https://gyan.expo.app/s/abc');
  });

  test('a trailing slash does not become two', () => {
    expect(shareUrl('http://localhost:8081/', 'abc')).toBe('http://localhost:8081/s/abc');
    expect(shareUrl('http://localhost:8081///', 'abc')).toBe('http://localhost:8081/s/abc');
  });

  test('the lengths offered are all within the year the database allows', () => {
    for (const choice of EXPIRY_CHOICES) {
      expect(choice.days).toBeGreaterThan(0);
      expect(choice.days).toBeLessThanOrEqual(365);
    }
  });
});

describe('making and turning off a link', () => {
  test('it asks the database for one, with an expiry worked out from the days chosen', async () => {
    mockRpc = {
      data: [{ id: 'l9', token: 'b'.repeat(64), expires_at: '2027-01-15T09:00:00Z', include_transcript: true }],
      error: null,
    };
    const made = await createShareLink({ meetingId: 'n1', includeTranscript: true, days: 30 });

    expect(mockCalls[0].name).toBe('create_share_link');
    const args = mockCalls[0].args as Record<string, unknown>;
    expect(args.p_meeting_id).toBe('n1');
    expect(args.p_include_transcript).toBe(true);
    // Thirty days from now, give or take the moment the test took to run.
    const asked = new Date(args.p_expires_at as string).getTime() - Date.now();
    expect(asked).toBeGreaterThan(29.9 * 24 * 60 * 60 * 1000);
    expect(asked).toBeLessThan(30.1 * 24 * 60 * 60 * 1000);

    expect(made.token).toBe('b'.repeat(64));
    expect(made.includeTranscript).toBe(true);
    expect(made.revokedAt).toBeNull();
  });

  test('a refusal is raised rather than returning a link that does not exist', async () => {
    mockRpc = { data: null, error: new Error('sharing_off') };
    await expect(createShareLink({ meetingId: 'n1', includeTranscript: false, days: 7 })).rejects.toThrow(
      'sharing_off',
    );
  });

  test('turning one off names the link and nothing else', async () => {
    await revokeShareLink('l1');
    expect(mockCalls[0]).toEqual({ name: 'revoke_share_link', args: { p_id: 'l1' } });
  });

  test('the links on a note are read newest first', async () => {
    mockRows = {
      data: [
        {
          id: 'l1',
          token: 'c'.repeat(64),
          include_transcript: true,
          expires_at: '2026-12-23T09:00:00Z',
          revoked_at: null,
          view_count: 3,
          last_viewed_at: '2026-12-17T09:00:00Z',
          created_at: '2026-12-16T09:00:00Z',
        },
      ],
      error: null,
    };
    const links = await listShareLinks('n1');
    expect(links).toHaveLength(1);
    expect(links[0].viewCount).toBe(3);
    expect(links[0].includeTranscript).toBe(true);
  });
});

describe('opening a shared note', () => {
  test('a live link comes back with what the owner allowed', async () => {
    mockInvoke = {
      data: {
        ok: true,
        include_transcript: true,
        note: { title: 'Pricing call', created_at: '2026-12-16T09:00:00Z', spoken_language: 'en', duration_seconds: 600 },
        summary: { language: 'en', overview: 'We agreed.', key_points: [], decisions: [], open_questions: [] },
        action_items: [{ text: 'Email Sam', owner_name: null, due_text: null, done: false }],
        highlights: [{ quote: 'hold the price', note: null, start_ms: 1000 }],
        transcript: [{ speaker_label: 'Speaker 1', start_ms: 0, text: 'Hello.' }],
      },
      error: null,
    };
    const result = await readSharedNote('d'.repeat(64));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.shared.note.title).toBe('Pricing call');
    expect(result.shared.transcript).toHaveLength(1);
    expect(result.shared.highlights).toHaveLength(1);
    expect(mockCalls[0].name).toBe('invoke:share-view');
  });

  /**
   * A HIDDEN TRANSCRIPT COMES BACK AS NULL, NOT AS AN EMPTY LIST, and the page has to be able
   * to tell those apart: null means "the owner did not share it" and an empty list would mean
   * "there was nothing to say".
   */
  test('a link that hides the transcript gives null, not an empty list', async () => {
    mockInvoke = {
      data: {
        ok: true,
        include_transcript: false,
        note: { title: 'Pricing call', created_at: '2026-12-16T09:00:00Z', spoken_language: null, duration_seconds: null },
        summary: null,
        action_items: [],
        highlights: [],
        transcript: null,
      },
      error: null,
    };
    const result = await readSharedNote('e'.repeat(64));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.shared.transcript).toBeNull();
    expect(result.shared.includeTranscript).toBe(false);
  });

  test.each([
    ['expired', 'This link has expired.'],
    ['turned_off', 'This link has been turned off.'],
    ['not_found', 'This link does not work.'],
  ])('a %s link comes back with its own reason and its own words', async (reason, message) => {
    mockInvoke = { data: { ok: false, reason, message }, error: null };
    const result = await readSharedNote('f'.repeat(64));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe(reason);
    expect(result.message).toBe(message);
  });

  test('a reason nobody recognises is read as "does not work" rather than shown raw', async () => {
    mockInvoke = { data: { ok: false, reason: 'something_new' }, error: null };
    const result = await readSharedNote('f'.repeat(64));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('not_found');
  });

  test('a server that cannot be reached says so, instead of looking like a dead link', async () => {
    mockInvoke = { data: null, error: new Error('network') };
    const result = await readSharedNote('f'.repeat(64));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('problem');
  });
});
