/**
 * Ticking a to-do, through the one door the database actually grants.
 *
 * WHY THIS FILE EXISTS, written on 2026-12-30 after the founder found the bug by pressing the
 * button. `tickActionItem` had NO test at all, while the thing it replaced -- a direct write to
 * the table -- had two, and both passed happily for the nine days the feature was broken in
 * production. The tested path was the broken one.
 */
import fs from 'fs';
import path from 'path';

import { MESSAGES, tickActionItem, setActionItem } from '@/lib/action-items';

let mockResult: { data: unknown; error: unknown };
const mockRpc = jest.fn();
const mockFrom = jest.fn();

jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    rpc: (...a: unknown[]) => {
      mockRpc(...a);
      return Promise.resolve(mockResult);
    },
    // Present so that a direct table write would be VISIBLE here rather than throwing. If
    // anything in action-items.ts ever reaches for a table again, the last test below fails.
    from: (...a: unknown[]) => {
      mockFrom(...a);
      const chain: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'update', 'insert', 'delete', 'order']) chain[m] = () => chain;
      chain.then = (resolve: (v: unknown) => void) => resolve(mockResult);
      return chain;
    },
  }),
}));

beforeEach(() => {
  mockRpc.mockReset();
  mockFrom.mockReset();
  mockResult = { data: null, error: null };
});

describe('ticking a to-do', () => {
  test('goes through tick_action_item, not through the table', () => {
    void tickActionItem('item-1', true);
    expect(mockRpc).toHaveBeenCalledWith('tick_action_item', { p_id: 'item-1', p_done: true });
    expect(mockFrom).not.toHaveBeenCalled();
  });

  test('un-ticking passes false rather than leaving it out', async () => {
    // `done` is not a toggle on the server: the function writes exactly what it is given, and
    // also clears done_at and done_by. Leaving the argument off would read as null.
    await tickActionItem('item-1', false);
    expect(mockRpc).toHaveBeenCalledWith('tick_action_item', { p_id: 'item-1', p_done: false });
  });

  test('a refusal from the database becomes a message a person can read', async () => {
    mockResult = { data: null, error: { code: '42501', message: 'permission denied for table action_items' } };
    await expect(tickActionItem('item-1', true)).rejects.toThrow(MESSAGES.tickProblem);
  });

  test("NO MESSAGE ABOUT A FAILED TICK BLAMES THE PERSON'S INTERNET", () => {
    /**
     * The note screen used to say "We could not save that tick. Check your internet and try
     * again." for every possible cause. When the real cause was the database refusing the write,
     * that sentence sent the founder to look at their wifi for a fault that was in the code. A
     * message naming the wrong culprit costs more than one naming none.
     *
     * BOTH PLACES ARE CHECKED, and that is the point: the sentence the founder actually read was
     * not in MESSAGES at all, it was written into the screen. A test that only checked MESSAGES
     * would have passed while the misleading words were still on screen -- which is exactly the
     * mistake the first version of this test made.
     */
    expect(MESSAGES.tickProblem).not.toMatch(/internet|connection|offline|wifi/i);

    const screen = fs.readFileSync(
      path.join(__dirname, '..', 'src/components/notes/summary-tab.tsx'),
      'utf8',
    );
    // ONLY the block that reports a failed tick. The same screen says "check your internet" in
    // four other places, all about STARTING a summary -- a different action, down a different
    // path, whose message has not been shown to be wrong. Widening this test to the whole file
    // would be changing a feature nobody reported, on the strength of a guess.
    const start = screen.indexOf('{itemError ?');
    expect(start).toBeGreaterThan(-1);
    const block = screen
      .slice(start, screen.indexOf(') : null}', start))
      // The words shown to a person, not the comment explaining why they are not there.
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
    expect(block).not.toMatch(/internet|connection|offline|wifi/i);
    expect(block).toMatch(/could not save that tick/i);
  });
});

describe('editing a to-do', () => {
  test('also goes through a function rather than the table', async () => {
    await setActionItem('item-1', { ownerUserId: 'user-9' });
    expect(mockRpc).toHaveBeenCalledWith(
      'set_action_item',
      expect.objectContaining({ p_id: 'item-1', p_owner_user_id: 'user-9' }),
    );
    expect(mockFrom).not.toHaveBeenCalled();
  });

  test('clearing the owner is asked for out loud, because null already means "leave it alone"', async () => {
    await setActionItem('item-1', { ownerUserId: null });
    expect(mockRpc).toHaveBeenCalledWith(
      'set_action_item',
      expect.objectContaining({ p_owner_user_id: null, p_clear_owner: true }),
    );
  });

  test('a stranger being named is told apart from any other problem', async () => {
    mockResult = { data: null, error: { message: 'not_on_this_account' } };
    await expect(setActionItem('item-1', { ownerUserId: 'x' })).rejects.toThrow(MESSAGES.notOnAccount);
  });
});
