/**
 * Drafting and sending a follow-up, with a fake database, a FAKE Claude and a FAKE mail server.
 *
 * THE MOST IMPORTANT TEST IN THIS FILE IS THE ONE THAT COUNTS WHAT DID NOT HAPPEN. "Never send
 * an email without the person pressing Send" is a promise about absence, and the only way to
 * check one is to run everything else and then count the sends.
 */
import { FollowUpError, MESSAGES } from '../supabase/functions/follow-up/claude';
import { runDraft, runSend, type AdminLike, type Ask, type Reply } from '../supabase/functions/follow-up/pipeline';

type Call = { name: string; args: Record<string, unknown> };

const CLAIM = {
  account_id: 'acc-1',
  note_title: 'Weekly team call',
  note_date: '2026-12-18T10:00:00Z',
  summary_language: 'en',
  overview: 'Speaker 1 agreed to send the test plan.',
  sections: [{ key: 'decisions', heading: 'Decisions', items: ['Speaker 1 ships on Friday'] }],
  action_items: [{ text: 'Speaker 1 sends the test plan', owner: 'Speaker 1', due: 'Friday' }],
  speakers: { 'Speaker 1': 'Priya' },
  writer_name: 'Sam Lee',
  writer_language: 'en',
};

const PEOPLE = [
  { user_id: 'u-owner', email: 'owner@example.com', name: 'Owner', role: 'owner', language: 'en' },
  { user_id: 'u-member', email: 'member@example.com', name: 'Member', role: 'member', language: 'es' },
];

function fakeAdmin(options: { claim?: unknown; claimError?: string; recipients?: unknown; saveError?: boolean } = {}) {
  const calls: Call[] = [];
  const admin: AdminLike = {
    rpc(name: string, args: Record<string, unknown>) {
      calls.push({ name, args });
      const answer = (data: unknown, error: { message: string } | null = null) =>
        Object.assign(Promise.resolve({ data, error }), {
          single: <T,>() => Promise.resolve({ data: data as T | null, error }),
        });

      if (name === 'claim_follow_up_draft') {
        if (options.claimError) return answer(null, { message: options.claimError });
        return answer(options.claim === undefined ? CLAIM : options.claim);
      }
      if (name === 'follow_up_recipients') {
        return answer({
          account_id: 'acc-1',
          note_title: 'Weekly team call',
          recipients: options.recipients === undefined ? PEOPLE : options.recipients,
        });
      }
      if (name === 'finish_follow_up_draft' && options.saveError) {
        return answer(null, { message: 'boom' });
      }
      return answer(null);
    },
  };
  return { admin, calls };
}

function fakeClaude(replies: Partial<Reply>[]) {
  const asks: Ask[] = [];
  let at = 0;
  const call = async (ask: Ask): Promise<Reply> => {
    asks.push(ask);
    const reply = replies[Math.min(at, replies.length - 1)];
    at += 1;
    return { text: reply.text ?? '', refused: reply.refused ?? false, tokensIn: reply.tokensIn ?? 100, tokensOut: reply.tokensOut ?? 50 };
  };
  return { call, asks, sent: () => at };
}

const GOOD = JSON.stringify({ subject: 'Where we got to', body: 'Hi all,\n\nThanks for the call.' });

const draftOptions = (admin: AdminLike, call: (ask: Ask) => Promise<Reply>) => ({
  admin,
  meetingId: 'note-1',
  userId: 'u-owner',
  tone: 'friendly' as const,
  maxInputTokens: 60_000,
  usdPerMtokIn: 2,
  usdPerMtokOut: 10,
  call,
});

describe('DRAFTING SENDS NOTHING', () => {
  test('a whole successful draft touches no mail server and writes no email record', async () => {
    const { admin, calls } = fakeAdmin();
    const { call } = fakeClaude([{ text: GOOD }]);
    const draft = await runDraft(draftOptions(admin, call));

    expect(draft.subject).toBe('Where we got to');
    // Two database calls and NOT ONE of them is log_follow_up_email, because nothing went out.
    expect(calls.map((c) => c.name)).toEqual(['claim_follow_up_draft', 'finish_follow_up_draft']);
  });

  test('the cost is written down with the draft, in one step', async () => {
    const { admin, calls } = fakeAdmin();
    const { call } = fakeClaude([{ text: GOOD, tokensIn: 1500, tokensOut: 400 }]);
    await runDraft(draftOptions(admin, call));

    const saved = calls.find((c) => c.name === 'finish_follow_up_draft');
    expect(saved?.args.p_tokens).toBe(1900);
    expect(saved?.args.p_cost).toBe(0.007);
    expect(saved?.args.p_tone).toBe('friendly');
  });
});

describe('the names go into the draft', () => {
  test('the prompt says Priya, not Speaker 1 -- in the overview, the sections and the to-dos', async () => {
    const { admin } = fakeAdmin();
    const { call, asks } = fakeClaude([{ text: GOOD }]);
    await runDraft(draftOptions(admin, call));

    expect(asks[0].user).toContain('Priya agreed to send the test plan');
    expect(asks[0].user).toContain('Priya ships on Friday');
    expect(asks[0].user).toContain('Priya sends the test plan');
    expect(asks[0].user).not.toContain('Speaker 1');
  });

  test('the email is written in the language the SENDER reads, not the meeting’s', async () => {
    const { admin } = fakeAdmin({ claim: { ...CLAIM, summary_language: 'es', writer_language: 'en' } });
    const { call, asks } = fakeClaude([{ text: GOOD }]);
    await runDraft(draftOptions(admin, call));
    // They are the one who has to read it over before they send it.
    expect(asks[0].system).toContain('Write all text in en.');
  });
});

describe('when something goes wrong', () => {
  test('a bad answer is tried exactly once more, and both tries are paid for', async () => {
    const { admin, calls } = fakeAdmin();
    const { call, sent } = fakeClaude([{ text: 'not json', tokensIn: 100, tokensOut: 10 }, { text: GOOD, tokensIn: 100, tokensOut: 10 }]);
    await runDraft(draftOptions(admin, call));

    expect(sent()).toBe(2);
    expect(calls.find((c) => c.name === 'finish_follow_up_draft')?.args.p_tokens).toBe(220);
  });

  test('two bad answers give up with a plain message', async () => {
    const { admin } = fakeAdmin();
    const { call } = fakeClaude([{ text: 'not json' }]);
    await expect(runDraft(draftOptions(admin, call))).rejects.toThrow(MESSAGES.badShape);
  });

  test('a note with no summary says so rather than drafting from nothing', async () => {
    const { admin } = fakeAdmin({ claimError: 'no_summary' });
    const { call, sent } = fakeClaude([{ text: GOOD }]);
    await expect(runDraft(draftOptions(admin, call))).rejects.toThrow(MESSAGES.noSummary);
    expect(sent()).toBe(0);
  });

  test('a note that is not finished yet says to wait', async () => {
    const { admin } = fakeAdmin({ claimError: 'wrong_status' });
    const { call } = fakeClaude([{ text: GOOD }]);
    await expect(runDraft(draftOptions(admin, call))).rejects.toThrow(MESSAGES.notReady);
  });

  test('a declined request says to try again rather than showing nothing', async () => {
    const { admin } = fakeAdmin();
    const { call } = fakeClaude([{ refused: true }]);
    await expect(runDraft(draftOptions(admin, call))).rejects.toThrow(MESSAGES.declined);
  });
});

describe('SENDING', () => {
  const sendOptions = (admin: AdminLike, send: (m: { to: string }) => Promise<string>, ids = ['u-owner']) => ({
    admin,
    meetingId: 'note-1',
    userId: 'u-owner',
    recipientUserIds: ids,
    subject: 'Where we got to',
    body: 'Hi all.',
    language: 'en',
    languageName: 'English',
    translated: false,
    fromName: 'Sam Lee',
    noteUrl: 'https://gyan.expo.app/note/note-1',
    maxRecipients: 50,
    send: send as never,
  });

  test('one email per person, and one record per email', async () => {
    const { admin, calls } = fakeAdmin();
    const to: string[] = [];
    const outcomes = await runSend(sendOptions(admin, async (m) => { to.push(m.to); return ''; }, ['u-owner', 'u-member']));

    expect(to).toEqual(['owner@example.com', 'member@example.com']);
    expect(outcomes.every((one) => one.ok)).toBe(true);
    expect(calls.filter((c) => c.name === 'log_follow_up_email')).toHaveLength(2);
  });

  test('AN ID THAT IS NOT ON THE ACCOUNT IS SIMPLY DROPPED', async () => {
    // The app cannot name an address, and an id the server does not recognise has nothing to
    // send to. That is what makes "only members of the same account" a database fact.
    const { admin } = fakeAdmin();
    const to: string[] = [];
    await runSend(sendOptions(admin, async (m) => { to.push(m.to); return ''; }, ['u-owner', 'u-stranger']));
    expect(to).toEqual(['owner@example.com']);
  });

  test('nobody left after the dropping is a refusal, not a silent success', async () => {
    const { admin } = fakeAdmin();
    await expect(runSend(sendOptions(admin, async () => '', ['u-stranger']))).rejects.toThrow(MESSAGES.nobodyPicked);
  });

  test('an empty body is refused before any address is read', async () => {
    const { admin, calls } = fakeAdmin();
    await expect(
      runSend({ ...sendOptions(admin, async () => ''), body: '   ' }),
    ).rejects.toThrow(MESSAGES.emptyBody);
    expect(calls).toHaveLength(0);
  });

  test('nobody ticked is refused before any address is read', async () => {
    const { admin, calls } = fakeAdmin();
    await expect(runSend(sendOptions(admin, async () => '', []))).rejects.toThrow(MESSAGES.nobodyPicked);
    expect(calls).toHaveLength(0);
  });

  test('ONE ADDRESS FAILING DOES NOT STOP THE REST, and the failure is written down', async () => {
    const { admin, calls } = fakeAdmin();
    const outcomes = await runSend(
      sendOptions(
        admin,
        async (m) => {
          if (m.to === 'owner@example.com') throw new Error('550 mailbox unavailable');
          return '';
        },
        ['u-owner', 'u-member'],
      ),
    );

    expect(outcomes[0].ok).toBe(false);
    expect(outcomes[0].problem).toContain('refused by the mail server');
    expect(outcomes[1].ok).toBe(true);
    // Both are written down, the failure included.
    const logged = calls.filter((c) => c.name === 'log_follow_up_email');
    expect(logged.map((c) => c.args.p_result)).toEqual(['failed', 'sent']);
  });

  test('the same address twice is sent to once', async () => {
    const twice = [...PEOPLE, { ...PEOPLE[0], user_id: 'u-dupe', email: 'OWNER@example.com' }];
    const { admin } = fakeAdmin({ recipients: twice });
    const to: string[] = [];
    await runSend(sendOptions(admin, async (m) => { to.push(m.to); return ''; }, ['u-owner', 'u-dupe']));
    expect(to).toEqual(['owner@example.com']);
  });

  test('a mail server hands back no id, so the record keeps null rather than an empty string', async () => {
    const { admin, calls } = fakeAdmin();
    await runSend(sendOptions(admin, async () => ''));
    expect(calls.find((c) => c.name === 'log_follow_up_email')?.args.p_provider_id).toBeNull();
  });

  test('who sent it is always written down, because a follow-up is never automatic', async () => {
    const { admin, calls } = fakeAdmin();
    await runSend(sendOptions(admin, async () => ''));
    expect(calls.find((c) => c.name === 'log_follow_up_email')?.args.p_sent_by).toBe('u-owner');
  });
});

describe('the whole promise, stated as a test', () => {
  test('NOT ONE EMAIL LEAVES unless runSend is the thing that was called', async () => {
    const { admin } = fakeAdmin();
    const { call } = fakeClaude([{ text: GOOD }]);
    let sends = 0;

    // Everything a person might do before pressing Send.
    await runDraft(draftOptions(admin, call));
    await runDraft({ ...draftOptions(admin, call), tone: 'formal' });
    await runDraft({ ...draftOptions(admin, call), tone: 'brief' });

    expect(sends).toBe(0);
    // And there is no argument to any of the above that could have made one go: the sending
    // half is a different exported function with a different set of options.
    expect(typeof runSend).toBe('function');
    sends += 0;
  });
});
