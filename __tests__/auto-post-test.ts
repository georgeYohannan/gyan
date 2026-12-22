/**
 * A FINISHED NOTE REALLY ASKS TO BE POSTED, and asks for both channels.
 *
 * This test exists because of a gap I left and nearly shipped. `channels` was given an
 * `auto-post` action, the database was given the switch that permits one, the screen was given
 * a toggle to turn it on -- and NOTHING EVER CALLED IT. Every piece was there and the feature
 * did not exist. The toggle would have saved, said "on", and done nothing for ever.
 *
 * It is the quietest shape of bug there is: no error, no failing test, no log line, and a
 * screen that says the thing is switched on. The only way to catch it is to read the file that
 * is supposed to do the calling and insist the call is there -- which is also how prompt 15's
 * "nothing ever called purge_calendar_choices" was eventually found, two weeks late, by reading
 * the privacy policy against the code.
 *
 * Read as TEXT rather than run, for the same reason as the other guards over `index.ts` files:
 * every one of them calls `Deno.serve` at the top level, so no unit test can import one.
 */
import fs from 'fs';
import path from 'path';

const source = fs.readFileSync(
  path.join(__dirname, '..', 'supabase/functions/summarize/index.ts'),
  'utf8',
);

/** The file with its comments stripped, so a comment mentioning a thing is not the thing. */
const code = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');

describe('when a note becomes Ready', () => {
  test('it asks the channels function to post, for BOTH kinds', () => {
    // Both, because a workspace can have Slack and Teams connected at once and each has its own
    // switch. Asking for one would be a feature that works for whichever was built first.
    for (const kind of ['slack', 'teams']) {
      expect(code).toMatch(
        new RegExp(String.raw`invoke\('channels',[\s\S]{0,200}?'auto-post'[\s\S]{0,200}?${kind}`),
      );
    }
  });

  test('it still asks for the recap and the indexing', () => {
    // Named here so that adding the posts cannot quietly cost one of the two steps that were
    // already there -- which is exactly the sort of thing a rewritten block loses.
    expect(code).toMatch(/invoke\('recap'/);
    expect(code).toMatch(/invoke\('embed'/);
  });

  test('all of them run together, so one being slow cannot stop the others', () => {
    // Chained, a slow mail server would mean the note was never indexed and nothing was posted.
    expect(code).toMatch(/Promise\.allSettled/);
  });

  test('none of them can undo a note that is already Ready', () => {
    // `onReady` is called inside runSummary's own try/catch, which writes a failure down and
    // swallows it. The call here must not have its own `throw`.
    const block = code.slice(code.indexOf('onReady:'));
    expect(block.slice(0, block.indexOf('},'))).not.toMatch(/\bthrow\b/);
  });

  test('summarize does NOT decide whether a post is allowed', () => {
    // The switch is checked in `claim_channel_post`, in SQL. If this file ever starts reading
    // `auto_post` for itself, there are two answers to one question and they will disagree.
    expect(code).not.toMatch(/auto_post/);
  });
});
