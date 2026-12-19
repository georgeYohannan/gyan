/**
 * "Never send an email without the person pressing Send", read out of the source itself.
 *
 * Every other test about this proves that one PATH does not send. This one proves there is no
 * other path at all -- which is the only version of the claim that stays true when somebody adds
 * a feature next month. It is the same trick __tests__/server-logging-test.ts uses: read the
 * server's own lines and insist on what is and is not in them.
 */
import fs from 'fs';
import path from 'path';

const root = path.join(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('nothing in Gyan can send a follow-up by itself', () => {
  test('summarize does not invoke the follow-up function when a note becomes Ready', () => {
    // summarize DOES invoke `recap` and `embed` there, which is exactly why this needs saying:
    // the hook a future automatic send would hang off already exists and already has two
    // things on it.
    const summarize = read('supabase/functions/summarize/index.ts');
    expect(summarize).toContain("admin.functions.invoke('recap'");
    expect(summarize).not.toContain('follow-up');
  });

  test('NO function in Gyan invokes the follow-up function at all', () => {
    const dir = path.join(root, 'supabase/functions');
    const offenders: string[] = [];
    const walk = (at: string) => {
      for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
        const full = path.join(at, entry.name);
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        if (!entry.name.endsWith('.ts')) continue;
        const relative = path.relative(dir, full);
        if (relative.startsWith('follow-up')) continue;
        if (/functions\.invoke\(\s*'follow-up'/.test(fs.readFileSync(full, 'utf8'))) offenders.push(relative);
      }
    };
    walk(dir);
    expect(offenders).toEqual([]);
  });

  test('the follow-up function has no internal-caller door, unlike every other function', () => {
    // `isOurOwnServer` is how one Gyan function proves itself to another. This is the one
    // function that deliberately does not accept that proof, so there is no caller it could
    // accept but a signed-in person.
    const index = read('supabase/functions/follow-up/index.ts');
    expect(index).not.toContain('isOurOwnServer');
    // And it says so out loud, so the next person to read it knows it was a choice.
    expect(index).toContain('ONE DOOR ONLY');
  });

  test('the recap function still HAS its automatic door, so this is a difference and not a habit', () => {
    const recap = read('supabase/functions/recap/index.ts');
    expect(recap).toContain('isOurOwnServer');
  });

  test('drafting and sending are two different exported functions', () => {
    // No flag turns one into the other, so there is no flag to get wrong.
    const pipeline = read('supabase/functions/follow-up/pipeline.ts');
    expect(pipeline).toContain('export async function runDraft');
    expect(pipeline).toContain('export async function runSend');
    // Only one of them knows how to send anything.
    const draft = pipeline.slice(pipeline.indexOf('export async function runDraft'), pipeline.indexOf('export type SendOptions'));
    expect(draft).not.toContain('o.send');
  });

  test('the app has no automatic send either', () => {
    const lib = read('src/lib/follow-ups.ts');
    // The only caller of sendFollowUp in the app is the dialog's Send button.
    expect(lib).toContain("mode: 'send'");
    const dialog = read('src/components/notes/follow-up-dialog.tsx');
    const calls = (dialog.match(/sendFollowUp\(/g) ?? []).length;
    expect(calls).toBe(1);
    // And that one call sits behind the confirm step rather than the button that opens it.
    expect(dialog).toContain('follow-up-send-now');
  });

  test('the mailbox is the one recaps and invites already use, so nothing new sends email', () => {
    const index = read('supabase/functions/follow-up/index.ts');
    expect(index).toContain("from '../_shared/mailer.ts'");
    // And nothing anywhere in this feature reaches for a second provider.
    expect(index.toLowerCase()).not.toContain('resend');
  });
});
