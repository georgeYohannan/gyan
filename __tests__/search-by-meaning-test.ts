/**
 * Asking the server to search by meaning. The real server is never called here.
 *
 * The test that matters most is the one about statuses: the app shows "Ready" and the database
 * writes "ready", and sending the wrong one returns nothing at all with no error anywhere --
 * a filter that silently finds nothing is worse than one that breaks.
 */
import { MESSAGES, searchByMeaning } from '@/lib/search-by-meaning';
import { EMPTY_VIEW, filtersFor } from '@/lib/notes-search';

const mockInvoke = jest.fn();
jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({ functions: { invoke: (...a: unknown[]) => mockInvoke(...a) } }),
}));

const row = {
  chunk_id: 'c1',
  meeting_id: 'n1',
  note_title: 'Weekly team call',
  note_created_at: '2026-11-18T09:00:00.000Z',
  start_ms: 4200,
  end_ms: 9000,
  speaker_label: 'Speaker 2',
  first_segment_id: 's2',
  snippet: 'It still feels slow on my phone.',
  total_count: 7,
  note_count: 3,
};

const noFilters = filtersFor(EMPTY_VIEW);

beforeEach(() => {
  jest.clearAllMocks();
  mockInvoke.mockResolvedValue({ data: { ok: true, results: [row] }, error: null });
});

describe('asking for passages', () => {
  test('the words, the filters and the page all go to the embed function', async () => {
    await searchByMeaning('what did we agree about cost', noFilters, { limit: 10, offset: 20 });

    expect(mockInvoke).toHaveBeenCalledTimes(1);
    const [name, options] = mockInvoke.mock.calls[0] as [string, { body: Record<string, unknown> }];
    expect(name).toBe('embed');
    expect(options.body).toMatchObject({ query: 'what did we agree about cost', limit: 10, offset: 20 });
  });

  // ======================================================================
  test('A STATUS IS TURNED INTO THE NAME THE DATABASE WRITES, not the one the app shows', async () => {
    const filters = filtersFor({ ...EMPTY_VIEW, statuses: ['Ready', 'In waiting room'] });
    await searchByMeaning('cost', filters, { limit: 10 });

    const [, options] = mockInvoke.mock.calls[0] as [string, { body: { filters: { statuses: string[] } } }];
    // Sending 'Ready' matches no note at all, and the filter quietly returns nothing.
    expect(options.body.filters.statuses).toEqual(['ready', 'waiting']);
  });

  test('a date range goes as the two moments it works out to', async () => {
    const filters = filtersFor({ ...EMPTY_VIEW, preset: 'last7' }, new Date('2026-12-10T12:00:00Z'));
    await searchByMeaning('cost', filters, { limit: 10 });

    const [, options] = mockInvoke.mock.calls[0] as [string, { body: { filters: { from: string | null } } }];
    expect(typeof options.body.filters.from).toBe('string');
  });

  test('an empty search asks nobody anything', async () => {
    expect(await searchByMeaning('   ', noFilters, { limit: 10 })).toEqual({ hits: [], total: 0, noteCount: 0 });
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  test('what comes back is read into the shape the screen draws', async () => {
    const page = await searchByMeaning('cost', noFilters, { limit: 10 });

    expect(page.total).toBe(7);
    expect(page.noteCount).toBe(3);
    expect(page.hits).toEqual([
      {
        chunkId: 'c1',
        meetingId: 'n1',
        noteTitle: 'Weekly team call',
        noteCreatedAt: '2026-11-18T09:00:00.000Z',
        startMs: 4200,
        endMs: 9000,
        speaker: 'Speaker 2',
        segmentId: 's2',
        snippet: 'It still feels slow on my phone.',
      },
    ]);
  });

  test('nothing found is nothing found, not a problem', async () => {
    mockInvoke.mockResolvedValue({ data: { ok: true, results: [] }, error: null });
    expect(await searchByMeaning('cost', noFilters, { limit: 10 })).toEqual({ hits: [], total: 0, noteCount: 0 });
  });
});

describe('when it goes wrong', () => {
  test.each([
    [429, MESSAGES.tooMany],
    [500, MESSAGES.notSetUp],
    [502, MESSAGES.failed],
    [undefined, MESSAGES.failed],
  ])('a %s is explained as something a person can act on', async (status, message) => {
    mockInvoke.mockResolvedValue({
      data: null,
      error: { message: 'boom' },
      response: status ? ({ status } as Response) : undefined,
    });
    await expect(searchByMeaning('cost', noFilters, { limit: 10 })).rejects.toThrow(message);
  });

  test('the server own wording never reaches the person', async () => {
    // It can quote the query, and the query is a line out of somebody's meeting.
    mockInvoke.mockResolvedValue({ data: null, error: { message: 'relation "chunks" does not exist' } });
    await expect(searchByMeaning('cost', noFilters, { limit: 10 })).rejects.toThrow(MESSAGES.failed);
  });
});
