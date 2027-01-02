import fs from 'fs';
import path from 'path';

const dir = path.join(__dirname, '..', 'supabase', 'migrations');
const sql = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => fs.readFileSync(path.join(dir, f), 'utf8'))
  .join('\n');

const tables = [...sql.matchAll(/create table public\.(\w+)/g)].map((m) => m[1]);

/** Tables that only server functions may write to. */
const serverOnly = [
  'plans', 'usage', 'ai_usage', 'translations', 'summaries', 'mind_maps', 'transcript_segments',
  'accounts', 'account_members', 'meetings', 'chat_threads', 'chat_messages', 'email_log',
  'meeting_bots', 'calendar_connections', 'calendar_choices',
  // Prompt 15.5. meeting_platforms is the LIST OF PLATFORMS: the app reads it and the founder
  // changes it in the Supabase dashboard, exactly like the bot switch. bot_attempts is a count
  // the server keeps. Neither may ever be written from a screen.
  'meeting_platforms', 'bot_attempts',
  // Prompt 16. A passage and its embedding are built by the embed function and read by the
  // search. Nothing the app does may write one, or a search could be answered with passages
  // nobody ever said.
  'chunks',
  // Prompt 20. BOTH OF THESE ARE WRITTEN BY PEOPLE, and still never from a screen. A
  // highlight carries words that end up in an export and on a page somebody outside Gyan can
  // read, and `save_highlight` is what checks the quote really is part of the line it claims.
  // A share link is the only thing in Gyan that can be read without a login, so what it
  // exposes is decided in SQL and the app is never asked -- see the top of
  // 20261216100000_highlights_and_sharing.sql.
  'highlights', 'share_links',
  // Prompt 21. A template's text and a renamed speaker are both WRITTEN BY PEOPLE and still
  // never from a screen, for the same reason a highlight is not: a heading and a name both end
  // up inside a prompt, and the owner-only functions are where a newline is taken out of them.
  // A follow-up draft is written by the server and edited by one person through
  // `save_follow_up_draft`, which is the only thing that may touch somebody else's words.
  'summary_templates', 'note_speakers', 'follow_up_drafts',
];

describe('database migration files', () => {
  // 36 since 2026-12-21, when `reminder_rules` arrived with the action item hub -- one row
  // holding when reminders go out and how many, readable by anybody signed in and writable by
  // nobody from the app, exactly like `security_settings`. It was
  // 35 since 2026-12-18, when `summary_templates`, `note_speakers` and `follow_up_drafts`
  // arrived with meeting templates, real speaker names and follow-up email drafts. It was 32
  // from 2026-12-15 (`highlights`, `share_links`) and 30 from 2026-12-10, when `chunks` finally
  // arrived after waiting a month for the embedding model to be chosen -- the model fixes the
  // vector size and so fixes the column.
  // 37 since 2026-12-22, when `seen_webhooks` arrived with the second audit: the bot service
  // signs every delivery with an id, and until then Gyan checked that signature and threw the id
  // away, so the same event could be replayed inside its five-minute freshness window. Like
  // `rate_limits`, it is shut to the app completely.
  // 41 since 2026-12-31, when access codes arrived (prompt 22.5). Three of the four are shut to
  // the app completely, like `rate_limits`: `access_codes` because a table of codes is a table
  // of credentials, `access_code_reservations` because only the server ever touches it, and
  // `waitlist` because it is a list of people's addresses and their own words, and it belongs
  // to the founder alone. `plan_grants` is the exception and is readable by the account it
  // belongs to, so Plan and billing can say "free until 31 March" without a round trip.
  test('create the 41 tables from the data model', () => {
    expect(tables.sort()).toEqual([
      'access_code_reservations', 'access_codes',
      'account_members', 'account_privacy', 'accounts', 'action_items', 'ai_usage', 'audit_log',
      'bot_attempts', 'browser_recordings', 'calendar_choices', 'calendar_connections',
      'chat_messages', 'chat_threads', 'chunks', 'consent_records', 'email_log', 'export_log',
      'follow_up_drafts', 'highlights', 'integrations', 'invites', 'meeting_bots',
      'meeting_platforms', 'meetings', 'mind_maps', 'note_speakers', 'plan_grants', 'plans',
      'profiles',
      'rate_limits', 'reminder_rules', 'security_settings', 'seen_webhooks', 'share_links',
      'summaries', 'summary_templates',
      'transcript_segments', 'translations', 'usage', 'waitlist',
    ]);
  });

  test.each(tables)('%s has Row Level Security turned on', (table) => {
    expect(sql).toContain(`alter table public.${table} enable row level security`);
  });

  test('every table either has a read rule, or is shut to the app completely', () => {
    // Most tables are read by the app, and each needs a rule saying who may read what.
    // A few are purely the server's business (the rate limit counters), and those must
    // have NO permission at all rather than a rule nobody can reach. Both are safe; a
    // table with a permission and no rule would not be.
    for (const t of tables) {
      const hasReadRule = new RegExp(`create policy "[^"]+" on public\\.${t}\\s+for select`).test(sql);
      if (hasReadRule) continue;
      // No read rule, so it must be shut completely: nothing granted to the app, and the
      // permissions Supabase hands out by default explicitly taken back.
      expect(new RegExp(`grant [^;]* on public\\.${t} to (anon|authenticated)`).test(sql)).toBe(false);
      expect(sql).toContain(`revoke all on public.${t} from anon, authenticated`);
    }
  });

  test.each(serverOnly)('the app cannot write to %s', (table) => {
    expect(sql).not.toMatch(new RegExp(`create policy "[^"]+" on public\\.${table}\\s+for (insert|update|delete|all)`));
    expect(sql).not.toMatch(new RegExp(`grant [^;]*(insert|update|delete)[^;]* on public\\.${table} to`));
  });

  test('the app can never change is_admin', () => {
    expect(sql).toContain('grant update (display_name, preferred_language) on public.profiles');
    expect(sql).not.toMatch(/grant update[^;]*is_admin/);
  });

  // These two are what a NEW person starts with. They used to be checked against the live test
  // project, which was wrong: the founder is told to switch plans and to make themselves an
  // admin while testing, so doing as instructed broke the test (2026-11-20). Checked here
  // instead, against the SQL, where using the app cannot move them.
  test('a brand new person starts as an ordinary person, not an admin', () => {
    expect(sql).toContain('is_admin boolean not null default false');
  });

  test('a brand new person starts on the Free plan', () => {
    expect(sql).toMatch(/select id into free_plan_id[\s\S]{0,200}where name = 'Free' and is_active/);
    expect(sql).toContain('insert into public.accounts (owner_id, plan_id)');
    expect(sql).toContain('values (new.id, free_plan_id)');
  });

  test('signed out visitors get no table access', () => {
    expect(sql).toContain('revoke all on all tables in schema public from anon, authenticated');
    expect(sql).not.toMatch(/grant [^;]* to anon/);
    expect(sql).not.toMatch(/create policy[^;]*to anon/);
  });

  test('the Free plan has 5 meetings a month and the sign up trigger looks it up by name', () => {
    expect(sql).toMatch(/values \('Free', 5, 1\)/);
    expect(sql).toContain("where name = 'Free'");
  });

  test('helper functions pin the search path', () => {
    const fns = sql.match(/security definer/g) ?? [];
    const pinned = sql.match(/set search_path = ''/g) ?? [];
    expect(pinned.length).toBeGreaterThanOrEqual(fns.length);
  });

  test('no secret keys are written in the migrations', () => {
    // (The words service_role appear only as the name of the server's permission level, never as a key.)
    expect(sql).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}|sb_secret/);
  });
});

describe('transcription migration', () => {
  const file = fs.readdirSync(dir).find((f) => f.includes('transcription'))!;
  const t = fs.readFileSync(path.join(dir, file), 'utf8');

  test('it only adds things. It deletes no table, column, or row of data', () => {
    expect(t).not.toMatch(/drop (table|column|schema|function)/i);
    expect(t).not.toMatch(/truncate/i);
    // The only delete is clearing old lines of the SAME note before saving new ones (a retry).
    expect(t.match(/delete from/gi)).toHaveLength(1);
    expect(t).toContain('delete from public.transcript_segments s where s.meeting_id = p_meeting_id');
  });

  test.each([
    'claim_transcription(uuid, uuid)',
    'finish_transcription(uuid, text, numeric, numeric, jsonb)',
    'fail_transcription(uuid, text)',
  ])('only the server can run %s', (fn) => {
    expect(t).toContain(`revoke execute on function public.${fn} from public, anon, authenticated`);
    expect(t).toContain(`grant execute on function public.${fn} to service_role`);
    expect(t).not.toMatch(new RegExp(`grant execute on function public\\.${fn.replace(/[()]/g, '\\$&')} to (anon|authenticated)`));
  });

  // This file is history: the summaries migration later replaces finish_transcription so that the
  // note goes to Summarizing and the +1 happens at the very end. See the "summaries migration"
  // tests below for what happens now.
  test('finishing logs the Deepgram cost', () => {
    expect(t).toMatch(/insert into public\.ai_usage[\s\S]*'deepgram'/);
  });

  test('failing never touches usage or ai_usage', () => {
    const fail = t.slice(t.indexOf('create function public.fail_transcription'));
    expect(fail).not.toMatch(/usage/);
    expect(fail).toContain("set status = 'failed'");
  });

  test('starting checks the plan limit from the plans table and moves only Queued or Failed notes', () => {
    expect(t).toContain('private.assert_under_limit');
    expect(t).toContain("m.status in ('queued', 'failed')");
    expect(t).toContain("set status = 'transcribing'");
  });

  test('every new function pins the search path', () => {
    expect(t.match(/security definer/g)).toHaveLength(3);
    expect(t.match(/set search_path = ''/g)).toHaveLength(3);
  });
});

describe('summaries migration', () => {
  const file = fs.readdirSync(dir).find((f) => f.includes('summaries'))!;
  const t = fs.readFileSync(path.join(dir, file), 'utf8');

  test('it only adds things. It deletes no table, column, or row of other data', () => {
    expect(t).not.toMatch(/drop (table|column|schema|function)/i);
    expect(t).not.toMatch(/truncate/i);
    // The only deletes clear the old lines, summary and to-dos of the SAME note before saving new
    // ones (which is what a retry needs).
    expect(t.match(/delete from/gi)).toHaveLength(3);
    expect(t).toContain('delete from public.transcript_segments s where s.meeting_id = p_meeting_id');
    expect(t).toContain('delete from public.summaries s where s.meeting_id = p_meeting_id');
    expect(t).toContain('delete from public.action_items a where a.meeting_id = p_meeting_id');
  });

  test.each([
    'claim_summary(uuid, uuid)',
    'finish_summary(uuid, text, text, text, jsonb, jsonb, jsonb, jsonb, numeric, numeric)',
    'fail_summary(uuid, text)',
  ])('only the server can run %s', (fn) => {
    expect(t).toContain(`revoke execute on function public.${fn} from public, anon, authenticated`);
    expect(t).toContain(`grant execute on function public.${fn} to service_role`);
    expect(t).not.toMatch(new RegExp(`grant execute on function public\\.${fn.replace(/[()]/g, '\\$&')} to (anon|authenticated)`));
  });

  test('the transcript step now hands the note on to the summary step, and does NOT count it', () => {
    expect(t).toContain('create or replace function public.finish_transcription');
    const finish = t.slice(t.indexOf('create or replace function public.finish_transcription'), t.indexOf('create function public.claim_summary'));
    expect(finish).toContain("set status = 'summarizing'");
    expect(finish).not.toMatch(/insert into public\.usage/);
    // The Deepgram cost row stays here, because that money was already spent.
    expect(finish).toMatch(/insert into public\.ai_usage[\s\S]*'deepgram'/);
  });

  test('the meeting counts only when it becomes Ready, only once, and never for pasted text', () => {
    const finish = t.slice(t.indexOf('create function public.finish_summary'), t.indexOf('create function public.fail_summary'));
    expect(finish).toContain("set status = 'ready'");
    expect(finish).toMatch(/if note\.counted_at is null and note\.source <> 'text' then[\s\S]*insert into public\.usage/);
    expect(finish).toMatch(/insert into public\.usage[\s\S]*meetings_used \+ 1/);
    expect(finish).toMatch(/insert into public\.ai_usage[\s\S]*'anthropic'/);
    expect(t).toContain('add column if not exists counted_at timestamptz');
  });

  test('starting checks the plan limit from the plans table and locks the note', () => {
    const claim = t.slice(t.indexOf('create function public.claim_summary'), t.indexOf('create function public.finish_summary'));
    expect(claim).toContain('private.assert_under_limit');
    expect(claim).toContain("set status = 'summarizing'");
    expect(claim).toContain('summary_started_at = now()');
    // A run that is already going is left alone, so we never pay for two summaries of one note.
    expect(claim).toMatch(/summary_started_at > \(now\(\) - interval '3 minutes'\)/);
    // An upload with no transcript has nothing to summarize.
    expect(claim).toContain("raise exception 'no_transcript'");
  });

  test('failing keeps the transcript and never touches usage', () => {
    const fail = t.slice(t.indexOf('create function public.fail_summary'));
    expect(fail).not.toMatch(/public\.usage/);
    expect(fail).not.toMatch(/transcript_segments/);
    expect(fail).toContain("set status = 'failed'");
  });

  test('the app may tick an action item off, and change nothing else', () => {
    expect(t).toContain('grant update (done) on public.action_items to authenticated');
    expect(t).toMatch(/create policy "[^"]+" on public\.action_items\s+for update/);
    expect(t).toContain('private.can_read_meeting(meeting_id)');
    // No other column, and no insert or delete, is opened up to the app.
    expect(t).not.toMatch(/grant (insert|delete)[^;]* on public\.action_items/);
    expect(t).not.toMatch(/grant update \((?!done\))/);
  });

  test('every new function pins the search path', () => {
    expect(t.match(/security definer/g)).toHaveLength(4);
    expect(t.match(/set search_path = ''/g)).toHaveLength(4);
  });
});

describe('side chat migration', () => {
  const file = fs.readdirSync(dir).find((f) => f.includes('side_chat'))!;
  const t = fs.readFileSync(path.join(dir, file), 'utf8');

  test('it deletes no table, column, or row of data', () => {
    expect(t).not.toMatch(/drop (table|column|schema|function)/i);
    expect(t).not.toMatch(/truncate/i);
    expect(t).not.toMatch(/delete from/i);
    // The one thing it does replace is a read rule, named here on purpose, to make the chat
    // MORE private than it was. See the comment at the top of the migration.
    expect(t.match(/drop policy/gi)).toHaveLength(1);
    expect(t).toContain('drop policy if exists "Read chat threads of own accounts" on public.chat_threads');
    expect(t).toContain('create policy "Read own chat threads" on public.chat_threads');
  });

  test('THE DAILY LIMIT COMES FROM THE PLANS TABLE, never from code', () => {
    expect(t).toContain('alter table public.plans');
    expect(t).toContain('add column if not exists chat_messages_per_day integer');
    // The one and only place a number is written is the starting value for a plan row.
    const counter = t.slice(t.indexOf('create function private.chat_questions_left'), t.indexOf('create function public.claim_chat_message'));
    expect(counter).toContain('p.chat_messages_per_day');
    expect(counter).toContain('join public.plans p on p.id = a.plan_id');
    expect(counter).not.toMatch(/\b(10|20|50|100)\b/);
  });

  test('a person can only ever read THEIR OWN chat, not a teammate\'s', () => {
    const helper = t.slice(t.indexOf('create or replace function private.can_read_thread'), t.indexOf('drop policy'));
    expect(helper).toContain('t.user_id = (select auth.uid())');
    expect(t).toContain('create policy "Read own chat threads" on public.chat_threads\n  for select to authenticated using (user_id = (select auth.uid()))');
  });

  test('the day is counted from midnight UTC, like the monthly meeting count', () => {
    expect(t).toContain("date_trunc('day', now() at time zone 'utc')");
    expect(t).toContain("cm.role = 'user'");
  });

  test('asking and checking the limit happen in ONE step, so two taps cannot slip past it', () => {
    const claim = t.slice(t.indexOf('create function public.claim_chat_message'), t.indexOf('create function public.claim_chat_retry'));
    expect(claim).toContain('private.chat_questions_left');
    expect(claim).toContain("raise exception 'limit_reached'");
    expect(claim).toContain("raise exception 'not_allowed'");
    expect(claim).toContain('insert into public.chat_messages');
    // The limit is checked BEFORE the question is saved.
    expect(claim.indexOf('chat_questions_left')).toBeLessThan(claim.indexOf('insert into public.chat_messages'));
  });

  test('a retry never saves a second question, so it costs nobody an extra one', () => {
    const retry = t.slice(t.indexOf('create function public.claim_chat_retry'), t.indexOf('create function public.finish_chat_message'));
    expect(retry).not.toMatch(/insert into/i);
    // It still refuses to re-open somebody else's question.
    expect(retry).toContain('thread.user_id <> p_user_id');
  });

  test('one thread per person per note, so the chat is still there tomorrow', () => {
    expect(t).toContain('create unique index if not exists chat_threads_one_per_person_per_note_idx');
    expect(t).toContain('on public.chat_threads (user_id, meeting_id)');
  });

  test('saving an answer logs what it cost', () => {
    const finish = t.slice(t.indexOf('create function public.finish_chat_message'));
    expect(finish).toContain('insert into public.ai_usage');
    expect(finish).toContain("'chat', 'anthropic'");
  });

  test.each([
    'claim_chat_message(uuid, uuid, text)',
    'claim_chat_retry(uuid, uuid)',
    'finish_chat_message(uuid, uuid, uuid, text, jsonb, text, numeric, numeric)',
  ])('only the server can run %s', (fn) => {
    expect(t).toContain(`revoke execute on function public.${fn} from public, anon, authenticated`);
    expect(t).toContain(`grant execute on function public.${fn} to service_role`);
    expect(t).not.toMatch(new RegExp(`grant execute on function public\\.${fn.replace(/[()]/g, '\\$&')} to (anon|authenticated)`));
  });

  test('every new function pins the search path', () => {
    expect(t.match(/security definer/g)).toHaveLength(5);
    expect(t.match(/set search_path = ''/g)).toHaveLength(5);
  });
});

describe('translation migration', () => {
  const file = fs.readdirSync(dir).find((f) => f.includes('translation'))!;
  const t = fs.readFileSync(path.join(dir, file), 'utf8');

  test('it deletes no table, column, or row of data', () => {
    expect(t).not.toMatch(/drop (table|column|schema|function)/i);
    expect(t).not.toMatch(/truncate/i);
    expect(t).not.toMatch(/delete from/i);
    expect(t).toContain('This file only ADDS things. It deletes nothing');
  });

  test('it changes no existing rule, because the translations table already has its own', () => {
    expect(t).not.toMatch(/create policy/i);
    expect(t).not.toMatch(/drop policy/i);
    expect(t).not.toMatch(/alter table/i);
  });

  test('starting a translation checks the person belongs to the account first', () => {
    const claim = t.slice(
      t.indexOf('create function public.claim_translation'),
      t.indexOf('create function public.save_translation'),
    );
    expect(claim).toContain('public.account_members');
    expect(claim).toContain("raise exception 'not_allowed'");
    // The membership check comes before anything is read or handed back.
    expect(claim.indexOf('account_members')).toBeLessThan(claim.indexOf('public.translations'));
  });

  test('a translation that is already saved is handed straight back, so it is never bought twice', () => {
    const claim = t.slice(
      t.indexOf('create function public.claim_translation'),
      t.indexOf('create function public.save_translation'),
    );
    expect(claim).toContain('select t.content into saved');
    expect(claim).toContain('from public.translations t');
    expect(claim).toContain('t.kind = p_kind and t.source_id = found_source and t.language = btrim(p_language)');
  });

  test('only a summary or a transcript can be translated', () => {
    expect(t).toContain("p_kind not in ('summary', 'transcript')");
    expect(t).toContain("raise exception 'bad_kind'");
  });

  test('saving a translation also logs what it cost, in the same step', () => {
    const save = t.slice(t.indexOf('create function public.save_translation'));
    expect(save).toContain('insert into public.translations');
    expect(save).toContain('on conflict (kind, source_id, language) do update');
    expect(save).toContain('insert into public.ai_usage');
    expect(save).toContain("'translation', 'anthropic'");
    // The cost row is written next to the translation, never before it.
    expect(save.indexOf('insert into public.translations')).toBeLessThan(save.indexOf('insert into public.ai_usage'));
  });

  test.each([
    'claim_translation(uuid, uuid, text, text)',
    'save_translation(uuid, uuid, text, uuid, text, text, numeric, numeric)',
  ])('only the server can run %s', (fn) => {
    expect(t).toContain(`revoke execute on function public.${fn} from public, anon, authenticated`);
    expect(t).toContain(`grant execute on function public.${fn} to service_role`);
    expect(t).not.toMatch(new RegExp(`grant execute on function public\\.${fn.replace(/[()]/g, '\\$&')} to (anon|authenticated)`));
  });

  test('every new function pins the search path', () => {
    expect(t.match(/security definer/g)).toHaveLength(2);
    expect(t.match(/set search_path = ''/g)).toHaveLength(2);
  });
});

describe('recap email migration', () => {
  const file = fs.readdirSync(dir).find((f) => f.includes('recap_email'))!;
  const t = fs.readFileSync(path.join(dir, file), 'utf8');

  test('it deletes no table, column, or row of data', () => {
    expect(t).not.toMatch(/drop (table|column|schema|function)/i);
    expect(t).not.toMatch(/truncate/i);
    expect(t).not.toMatch(/delete from/i);
    expect(t).toContain('This file only ADDS things. It deletes nothing');
  });

  test('it changes no existing rule on any table that already had one', () => {
    expect(t).not.toMatch(/drop policy/i);
    // The only policy it writes is the read rule for its own new table.
    expect(t.match(/create policy/gi)).toHaveLength(1);
    expect(t).toContain('create policy "Read email_log of own accounts" on public.email_log');
  });

  test('every email is written down, and the app can read the log but never write it', () => {
    expect(t).toContain('create table public.email_log');
    for (const col of [
      'account_id', 'meeting_id', 'recipient_user_id', 'recipient_email', 'language',
      'translated', 'result', 'provider_id', 'error_message', 'sent_by', 'auto', 'created_at',
    ]) {
      expect(t).toContain(col);
    }
    expect(t).toContain("result text not null check (result in ('sent', 'failed'))");
    expect(t).toContain('grant select on public.email_log to authenticated');
    expect(t).not.toMatch(/grant [^;]*(insert|update|delete)[^;]* on public\.email_log/);
  });

  test('only people on the same account can read the log', () => {
    expect(t).toContain('private.is_account_member(account_id)');
    expect(t).toContain('revoke all on public.email_log from anon, authenticated');
  });

  test('the settings have ONE row per account, so saving them overwrites cleanly', () => {
    expect(t).toContain('create unique index if not exists integrations_account_kind_idx');
    expect(t).toContain('on public.integrations (account_id, kind)');
  });

  test('the defaults are the owner only, with no automatic sending', () => {
    // Written in 3 places on purpose: the gate, the read door and the save door. All agree.
    expect(t.match(/'to_owner', coalesce\(\(/g)).toHaveLength(2);
    expect(t.match(/coalesce\(\(saved ->> 'to_owner'\)::boolean, true\)/g)).toHaveLength(2);
    expect(t).toContain("coalesce((saved ->> 'to_members')::boolean, false)");
    expect(t).toContain("coalesce((saved ->> 'auto_send')::boolean, false)");
  });

  test('a recap is refused unless the person is on the account and the note is finished', () => {
    const claim = t.slice(t.indexOf('create function public.claim_recap'), t.indexOf('create function public.log_email'));
    expect(claim).toContain('public.account_members');
    expect(claim).toContain("raise exception 'not_allowed'");
    expect(claim).toContain("if note.status <> 'ready' then");
    expect(claim).toContain("raise exception 'not_ready'");
    expect(claim).toContain("raise exception 'no_summary'");
    // The person is checked before anything is read or handed back.
    expect(claim.indexOf('public.account_members am')).toBeLessThan(
      claim.indexOf('select * into the_summary from public.summaries s'),
    );
  });

  test('THE TO-DOS COME BACK IN THE SAME ORDER THE APP AND THE TRANSLATOR USE', () => {
    // A translated to-do is lined up against its original by position. If this order differed
    // from the one in supabase/functions/translate/pipeline.ts, a translated to-do would be
    // shown against the wrong person's name, and nothing would look broken.
    const claim = t.slice(t.indexOf('create function public.claim_recap'), t.indexOf('create function public.log_email'));
    expect(claim).toContain('order by a.start_ms nulls last, a.id');

    const translator = fs.readFileSync(
      path.join(__dirname, '..', 'supabase', 'functions', 'translate', 'pipeline.ts'),
      'utf8',
    );
    expect(translator).toContain(".order('start_ms', { ascending: true })");
    expect(translator).toContain(".order('id', { ascending: true })");
  });

  test('the automatic send only runs when it is switched on, and only once per note', () => {
    const claim = t.slice(t.indexOf('create function public.claim_recap'), t.indexOf('create function public.log_email'));
    expect(claim).toContain("raise exception 'auto_off'");
    expect(claim).toContain("raise exception 'already_sent'");
    expect(claim).toMatch(/from public\.email_log e[\s\S]*e\.auto and e\.result = 'sent'/);
  });

  test('the only addresses that exist come from the account, never from anything typed in', () => {
    const claim = t.slice(t.indexOf('create function public.claim_recap'), t.indexOf('create function public.log_email'));
    expect(claim).toContain('from public.account_members am');
    expect(claim).toContain('join auth.users u on u.id = am.user_id');
    expect(claim).toContain('where am.account_id = note.account_id');
    // Each person comes back with their own language, so the email can be in it.
    expect(claim).toContain("'language', coalesce(nullif(btrim(coalesce(pr.preferred_language, '')), ''), 'en')");
  });

  test('ONLY THE ACCOUNT OWNER can change the settings, and it says so out loud', () => {
    const save = t.slice(t.indexOf('create function public.save_recap_settings'));
    expect(save).toContain("am.role = 'owner'");
    expect(save).toContain("raise exception 'not_owner'");
    expect(save).toContain('auth.uid()');
    // Only the three switches are ever stored. Anything else sent in is thrown away.
    expect(save).toContain('clean := jsonb_build_object(');
    expect(save).toContain("on conflict (account_id, kind) do update set settings = excluded.settings");
  });

  test('a team member can still SEE the settings, without being able to read a token', () => {
    const read = t.slice(t.indexOf('create function public.get_recap_settings'), t.indexOf('create function public.save_recap_settings'));
    expect(read).toContain('is_owner');
    expect(read).toContain('auth.uid()');
    // It hands back the 3 switches only, never the whole integrations row.
    expect(read).not.toMatch(/select i\.\*/);
    expect(read).toContain('select i.settings into saved');
  });

  test.each([
    'claim_recap(uuid, uuid, boolean)',
    'log_email(uuid, uuid, uuid, text, text, boolean, text, text, text, uuid, boolean)',
  ])('only the server can run %s', (fn) => {
    expect(t).toContain(`revoke execute on function public.${fn} from public, anon, authenticated`);
    expect(t).toContain(`grant execute on function public.${fn} to service_role`);
    expect(t).not.toMatch(new RegExp(`grant execute on function public\\.${fn.replace(/[()]/g, '\\$&')} to (anon|authenticated)`));
  });

  test.each(['get_recap_settings()', 'save_recap_settings(jsonb)'])(
    'the settings screen can run %s, and a signed out visitor cannot',
    (fn) => {
      expect(t).toContain(`grant execute on function public.${fn} to authenticated`);
      expect(t).toContain(`revoke execute on function public.${fn} from public, anon`);
    },
  );

  test('every new function pins the search path', () => {
    expect(t.match(/security definer/g)).toHaveLength(4);
    expect(t.match(/set search_path = ''/g)).toHaveLength(4);
  });
});

describe('settings and team migration', () => {
  const file = fs.readdirSync(dir).find((f) => f.includes('settings_and_team'))!;
  const t = fs.readFileSync(path.join(dir, file), 'utf8');
  /**
   * The same file with the explaining comments taken out.
   * Used where the test is about what the SQL does, not about what it says: a comment naming
   * a token or a limit is the point, a second copy in the code is the problem.
   */
  const code = (text: string) => text.replace(/^\s*--.*$/gm, '');

  test('IT IS HONEST ABOUT THE TWO THINGS IT CHANGES, and changes nothing else', () => {
    expect(t).toContain('THIS FILE BREAKS THE RULE THAT MIGRATIONS ONLY ADD THINGS, IN TWO PLACES');
    expect(t).not.toMatch(/drop (table|schema)/i);
    expect(t).not.toMatch(/truncate/i);
    expect(t).not.toMatch(/drop column/i);
    // The only constraint it touches is the one that made account deletion impossible.
    expect(t.match(/drop constraint/gi)).toHaveLength(1);
    expect(t).toContain('alter table public.meetings drop constraint if exists meetings_created_by_fkey');
  });

  test('A NOTE CAN NOW OUTLIVE THE PERSON WHO MADE IT, which is what lets anybody delete their account', () => {
    expect(t).toContain('alter column created_by drop not null');
    expect(t).toContain('foreign key (created_by) references public.profiles (id) on delete set null');
    // Nothing in this file ever changes who made a note, or hands a note to somebody else.
    expect(code(t)).not.toMatch(/update public\.meetings set/);
    // The one place a note is deleted at all is delete_note, which a person asks for by name.
    expect(code(t).match(/delete from public\.meetings/g)).toHaveLength(1);
    const deleteNote = t.slice(t.indexOf('create function public.delete_note'));
    expect(deleteNote).toContain('delete from public.meetings where id = p_meeting_id');
  });

  test('invites can only be made through the door that counts seats', () => {
    expect(t).toContain('revoke insert, update, delete on public.invites from authenticated');
    for (const name of ['Owner adds invites', 'Owner edits invites', 'Owner deletes invites']) {
      expect(t).toContain(`drop policy if exists "${name}" on public.invites`);
    }
    // Reading is deliberately left alone: a member can still see who has been invited.
    expect(t).not.toMatch(/drop policy if exists "Read invites of own accounts"/);
  });

  test('there is one owner per account, and the database is what keeps it that way', () => {
    expect(t).toContain('create unique index if not exists account_members_one_owner_idx');
    expect(t).toContain("where role = 'owner'");
  });

  test('handing the account over steps the old owner DOWN first, and keeps both records in step', () => {
    const fn = t.slice(
      t.indexOf('create function public.change_member_role'),
      t.indexOf('create function public.remove_member'),
    );
    expect(fn).toContain("raise exception 'not_owner'");
    expect(fn).toContain("raise exception 'bad_role'");
    expect(fn).toContain("raise exception 'last_owner'");
    expect(fn).toContain('update public.accounts set owner_id = p_user_id');
    expect(fn.indexOf("set role = 'member'")).toBeLessThan(fn.indexOf("set role = 'owner'"));
  });

  test('A REMOVED PERSON KEEPS THEIR WAY IN TO GYAN, and leaves their notes behind', () => {
    const fn = t.slice(
      t.indexOf('create function public.remove_member'),
      t.indexOf('create function public.accept_invite'),
    );
    expect(fn).toContain("raise exception 'cannot_remove_owner'");
    expect(fn).toContain("raise exception 'cannot_remove_yourself'");
    // Their notes and their chats are not touched at all.
    expect(fn).not.toMatch(/meetings/);
    expect(fn).not.toMatch(/chat_threads/);
    // And they are never left with no account, which would be an app with no way out.
    expect(fn).toContain('insert into public.accounts (owner_id, plan_id)');
    expect(fn).toContain("where p.name = 'Free' and p.is_active");
  });

  test('AN INVITE BELONGS TO AN ADDRESS, not to whoever is holding the link', () => {
    const fn = t.slice(
      t.indexOf('create function public.accept_invite'),
      t.indexOf('create function public.delete_note'),
    );
    expect(fn).toContain('from auth.users u where u.id = me');
    expect(fn).toContain('lower(btrim(inv.email)) <> my_email');
    expect(fn).toContain("raise exception 'wrong_email'");
    expect(fn).toContain("raise exception 'invite_expired'");
    expect(fn).toContain("interval '14 days'");
    expect(fn).toContain("raise exception 'seats_full'");
    // Four separate reasons a workspace is worth keeping, all checked BEFORE it is removed.
    for (const code of ['own_notes', 'own_team', 'own_invites', 'own_plan']) {
      expect(fn).toContain(`raise exception '${code}'`);
      expect(fn.indexOf(`'${code}'`)).toBeLessThan(fn.indexOf('delete from public.accounts'));
    }
  });

  test('the sign up trigger is NOT changed, so joining always needs the link', () => {
    // Joining on the sign up address alone would let somebody type a colleague's address into
    // the form and walk into their workspace without ever holding the invite.
    expect(t).not.toMatch(/function public\.handle_new_user/);
    expect(t).not.toMatch(/on_auth_user_created/);
    // And nothing here ever trusts what somebody typed into the sign up form.
    expect(code(t)).not.toMatch(/raw_user_meta_data/);
    expect(code(t)).not.toMatch(/new\.email/);
  });

  test('AN INVITE TOKEN IS MADE BY THE SERVER AND NEVER LEAVES IT', () => {
    const fn = t.slice(
      t.indexOf('create function public.claim_invite'),
      t.indexOf('create function public.discard_invite'),
    );
    // Core Postgres, so this works in a brand new project with no extension turned on.
    expect(fn).toContain('pg_catalog.gen_random_uuid()');
    expect(fn).not.toMatch(/gen_random_bytes/);
    for (const code of ['not_owner', 'bad_email', 'already_member', 'already_invited', 'seats_full']) {
      expect(fn).toContain(`raise exception '${code}'`);
    }
    // The seat check happens BEFORE the invite exists.
    expect(fn.indexOf('seats_full')).toBeLessThan(fn.indexOf('insert into public.invites'));

    // And the team list never hands a token back to the app.
    const list = code(
      t.slice(t.indexOf('create function public.list_team'), t.indexOf('create function public.claim_invite')),
    );
    expect(list).not.toMatch(/\btoken\b/);
  });

  test('the team list reads addresses the one way this project reads addresses', () => {
    const list = t.slice(t.indexOf('create function public.list_team'), t.indexOf('create function public.claim_invite'));
    expect(list).toContain('join public.profiles pr on pr.id = am.user_id');
    expect(list).toContain('join auth.users u on u.id = am.user_id');
    expect(list).toContain("'is_you', am.user_id = me");
  });

  test('ONE DOOR ANSWERS THE WHOLE PLAN SCREEN, and no limit is written in it', () => {
    const fn = t.slice(
      t.indexOf('create function public.get_plan_and_usage'),
      t.indexOf('create function public.set_test_plan'),
    );
    for (const col of [
      'p.meetings_per_month', 'p.chat_messages_per_day', 'p.seats_included',
      'p.max_meeting_minutes', 'p.features', 'p.is_test',
    ]) {
      expect(fn).toContain(col);
    }
    expect(fn).toContain('private.chat_questions_left(my_account, me)');
    expect(fn).toContain('private.seats_used(my_account)');
    // Not one limit is written into this function.
    expect(fn).not.toMatch(/\b(5|20|50|100|200|500)\b/);
  });

  test('THE DAY AND THE MONTH ARE COUNTED EXACTLY AS THE GATES COUNT THEM', () => {
    const fn = t.slice(
      t.indexOf('create function public.get_plan_and_usage'),
      t.indexOf('create function public.set_test_plan'),
    );
    expect(fn).toContain("date_trunc('day', now() at time zone 'utc')");
    expect(fn).toContain("date_trunc('month', now() at time zone 'utc')::date");
  });

  test('a waiting invite holds a seat', () => {
    const fn = t.slice(
      t.indexOf('create function private.seats_used'),
      t.indexOf('create function public.get_plan_and_usage'),
    );
    expect(fn).toContain('from public.account_members am');
    expect(fn).toContain("i.status = 'pending'");
  });

  test('THE TEST-ONLY PLAN SWITCH CANNOT REACH A REAL PAID PLAN, by anybody, in any project', () => {
    const fn = t.slice(
      t.indexOf('create function public.set_test_plan'),
      t.indexOf('create function public.list_team'),
    );
    expect(fn).toContain("raise exception 'not_owner'");
    // The lock that does not travel inside this file: no migration ever sets is_admin.
    expect(fn).toContain('pr.is_admin');
    expect(fn).toContain("raise exception 'not_admin'");
    // You may only move TO a stand-in plan...
    expect(fn).toContain('target.is_test');
    expect(fn).toContain("raise exception 'not_a_test_plan'");
    // ...and only FROM one, so a real paid account is out of reach for good.
    expect(fn).toContain("raise exception 'real_plan'");
    expect(fn).toContain("raise exception 'too_many_people'");
    // Every lock is checked BEFORE the plan is changed.
    expect(fn.indexOf("raise exception 'real_plan'")).toBeLessThan(fn.indexOf('update public.accounts'));
    // And nothing in this file ever turns somebody into an admin.
    expect(t).not.toMatch(/update public\.profiles[^;]*is_admin/);
  });

  test('the stand-in plans say in their own words that they are stand-ins', () => {
    expect(t).toContain('add column if not exists is_test boolean not null default false');
    expect(t.match(/STAND-IN NUMBERS/g)).toHaveLength(2);
  });

  test('NO LIMIT IS EVER WRITTEN TWICE: a feature line names its column instead of repeating the number', () => {
    const seed = code(
      t.slice(t.indexOf("set description = 'For one person"), t.indexOf('-- 2. invites:')),
    );
    for (const name of ['{meetings_per_month}', '{chat_messages_per_day}', '{seats_included}', '{max_meeting_minutes}']) {
      expect(seed).toContain(name);
    }
    // Every feature line that mentions a number uses a placeholder, never a digit.
    for (const line of seed.match(/"[^"]+"/g) ?? []) {
      if (/\d/.test(line)) expect(line).toContain('{');
    }
  });

  test('deleting ONE note needs a door, because the app cannot delete a row itself', () => {
    const fn = t.slice(t.indexOf('create function public.delete_note'), t.indexOf('create function public.can_delete_account'));
    expect(fn).toContain('private.is_account_member(note.account_id)');
    expect(fn).toContain('note.created_by is distinct from me');
    expect(fn).toContain('private.is_account_owner(note.account_id)');
    expect(fn).toContain("raise exception 'not_yours'");
    expect(fn).toContain('note.file_path');
    // And no grant was opened up on meetings instead.
    expect(t).not.toMatch(/grant [^;]*delete[^;]* on public\.meetings/);
  });

  test('deleting an account says WHY NOT in plain words, and the server checks again', () => {
    const screenCheck = t.slice(
      t.indexOf('create function public.can_delete_account'),
      t.indexOf('create function public.claim_account_deletion'),
    );
    expect(screenCheck).toContain('Remove them on the Team screen first');
    expect(screenCheck).toContain('The notes you made stay in');
    // NOT "gyan keeps no copy": a few records stay (the audit log, the email log, the cost
    // rows) and the screen lists them with the reason for each. Corrected in
    // 20261121100000_honest_delete_wording.sql -- a sentence that contradicts the list
    // right under it is worse than no sentence.
    expect(screenCheck).toContain('This cannot be undone');
    const latest = fs.readFileSync(path.join(dir, '20261121100000_honest_delete_wording.sql'), 'utf8');
    expect(latest).toContain('This cannot be undone.');
    expect(latest).not.toMatch(/keeps no copy'/);

    const gate = t.slice(
      t.indexOf('create function public.claim_account_deletion'),
      t.indexOf('create function public.delete_account'),
    );
    expect(gate).toContain("raise exception 'team_not_empty'");
    expect(gate).toContain("raise exception 'invites_waiting'");
    // The gate changes nothing; it only says whether this may happen.
    expect(gate).not.toMatch(/delete from/i);
  });

  test.each([
    'claim_invite(uuid, text)',
    'discard_invite(uuid)',
    'log_account_email(uuid, text, text, text, text, uuid)',
    'claim_account_deletion(uuid)',
    'delete_account(uuid)',
  ])('only the server can run %s', (fn) => {
    expect(t).toContain(`revoke execute on function public.${fn} from public, anon, authenticated`);
    expect(t).toContain(`grant execute on function public.${fn} to service_role`);
    const escaped = fn.replace(/[()]/g, '\\$&');
    expect(t).not.toMatch(new RegExp(`grant execute on function public\\.${escaped} to (anon|authenticated)`));
  });

  test.each([
    'get_plan_and_usage()', 'set_test_plan(text)', 'list_team()', 'revoke_invite(uuid)',
    'change_member_role(uuid, text)', 'remove_member(uuid)', 'accept_invite(text)',
    'delete_note(uuid)', 'can_delete_account()',
  ])('the Settings screens can run %s, and a signed out visitor cannot', (fn) => {
    expect(t).toContain(`grant execute on function public.${fn} to authenticated`);
    expect(t).toContain(`revoke execute on function public.${fn} from public, anon`);
  });

  test('every new function pins its search path, so nothing can be swapped under it', () => {
    const definers = t.match(/security definer/g) ?? [];
    const pinned = t.match(/set search_path = ''/g) ?? [];
    expect(definers.length).toBeGreaterThan(0);
    expect(pinned).toHaveLength(definers.length);
  });
});

describe('the security baseline migration (prompt 11)', () => {
  const t = fs.readFileSync(path.join(dir, '20261120100000_security_baseline.sql'), 'utf8');
  /** The SQL with the comments taken out, for rules about what the code does. */
  const code = t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*--.*$/gm, '');

  test('it only adds things, apart from two drops it explains', () => {
    expect(code).not.toMatch(/drop table|drop column|drop schema/i);
    expect(code).not.toMatch(/truncate/i);
    // The two deliberate replacements: discard_invite gains an argument (so the old
    // signature has to go, or calling it would be ambiguous), and three integrations
    // write rules go because the app no longer has permission to use them.
    const drops = code.match(/drop (function|policy)[^;]*/gi) ?? [];
    expect(drops).toHaveLength(4);
    expect(code).toContain('drop function if exists public.discard_invite(uuid)');
    expect(code).toContain('drop policy if exists "Owner adds integrations" on public.integrations');
  });

  test('every function pins its search path', () => {
    const definers = t.match(/security definer/g) ?? [];
    const pinned = t.match(/set search_path = ''/g) ?? [];
    expect(definers.length).toBeGreaterThan(0);
    expect(pinned).toHaveLength(definers.length);
  });

  // -------------------------------------------------------------------------
  // The audit log
  // -------------------------------------------------------------------------

  test('THE AUDIT LOG HOLDS NO WORDS FROM A MEETING, only ids and fixed facts', () => {
    const table = t.slice(t.indexOf('create table public.audit_log'), t.indexOf('create index audit_log_account'));
    // Every column is an id, a timestamp, a small jsonb of facts, or one of a fixed list
    // of action names. A text column would be an invitation to log a transcript line.
    const freeText = table.match(/^\s+(\w+) text/gm) ?? [];
    expect(freeText.map((l) => l.trim())).toEqual(['action text', 'target_type text']);
    // And no column that would obviously hold personal information.
    expect(table).not.toMatch(/email|transcript|summary|content|message|title/i);
  });

  test('THE AUDIT LOG CANNOT BE CHANGED OR DELETED, by anybody, server key included', () => {
    // A rule cannot do this, because the server key skips rules. A trigger can.
    expect(t).toContain('create trigger audit_log_never_changes');
    expect(t).toContain('create trigger audit_log_never_deleted');
    expect(t).toMatch(/before update on public\.audit_log/);
    expect(t).toMatch(/before delete on public\.audit_log/);
    expect(t).toContain('append only and cannot be changed or deleted');
    // Nothing anywhere may grant the app permission to change it.
    expect(t).not.toMatch(/grant [^;]*(insert|update|delete)[^;]* on public\.audit_log to (anon|authenticated)/);
    expect(t).toContain('grant select on public.audit_log to authenticated');
  });

  test('the audit log outlives the things it talks about, so it has no foreign keys', () => {
    const table = t.slice(t.indexOf('create table public.audit_log'), t.indexOf('create index audit_log_account'));
    // "on delete cascade" from accounts would erase the record of an account being
    // deleted, which is the exact opposite of the point.
    expect(table).not.toMatch(/references/);
    const consent = t.slice(t.indexOf('create table public.consent_records'), t.indexOf('create unique index consent_records'));
    expect(consent).not.toMatch(/references/);
  });

  test('only the ACCOUNT OWNER reads the audit log', () => {
    expect(t).toMatch(/create policy "Owner reads audit_log of own accounts" on public\.audit_log\s+for select to authenticated using \(\(select private\.is_account_owner\(account_id\)\)\)/);
    const list = t.slice(t.indexOf('create function public.list_audit_log'), t.indexOf('revoke execute on function public.list_audit_log'));
    expect(list).toContain("raise exception 'not_owner'");
    expect(list).toContain("where am.user_id = me and am.role = 'owner'");
    // A name, never an email address. Comments stripped first: saying "never an email
    // address" in a note to the next person is the point, a column holding one is not.
    const listCode = code.slice(
      code.indexOf('create function public.list_audit_log'),
      code.indexOf('revoke execute on function public.list_audit_log'),
    );
    expect(listCode).not.toMatch(/auth\.users|email/i);
  });

  test('THE APP CAN ONLY LOG SOMETHING ABOUT ITSELF, and only three kinds of thing', () => {
    const mine = t.slice(t.indexOf('create function public.record_my_action'), t.indexOf('revoke execute on function public.record_my_action'));
    // The person always comes from the login, never from the request.
    expect(mine).toContain('me uuid := (select auth.uid())');
    expect(mine).toContain("if p_action not in ('sign_in', 'note_view', 'consent_accept') then");
    expect(mine).toContain("raise exception 'not_allowed'");
    // A note has to be one they can really read before it can be named.
    expect(mine).toContain('private.can_read_meeting(p_meeting_id)');
    // The guard against flooding the log, which would make it useless.
    expect(mine).toContain("interval '1 minute'");
  });

  // -------------------------------------------------------------------------
  // Limits
  // -------------------------------------------------------------------------

  test('EVERY LIMIT COMES FROM THE SETTINGS TABLE, never from the code', () => {
    const check = t.slice(t.indexOf('create function private.check_rate_limit'), t.indexOf('revoke execute on function private.check_rate_limit'));
    expect(check).toContain('from public.security_settings where kind = p_kind');
    expect(check).toContain('rule.per_person_per_hour');
    expect(check).toContain('rule.per_account_per_hour');
    // No number written into the checking code itself.
    expect(check).not.toMatch(/per_person_per_hour\s*(>|<|>=|<=)\s*\d/);
  });

  test('a refused go is not counted, so the limit is exact', () => {
    const check = t.slice(t.indexOf('create function private.check_rate_limit'), t.indexOf('revoke execute on function private.check_rate_limit'));
    // The raise undoes the counting with it, which is what keeps the count exact.
    expect(check).toContain("raise exception 'rate_limited'");
    expect(check).toMatch(/do update set used = public\.rate_limits\.used \+ 1/);
  });

  test('the limit check is the SERVER’s to make, not the app’s', () => {
    for (const fn of ['private.check_rate_limit(text, uuid, uuid)', 'public.check_rate_limit(text, uuid, uuid)']) {
      expect(t).toContain(`revoke execute on function ${fn} from public, anon, authenticated`);
      expect(t).toContain(`grant execute on function ${fn} to service_role`);
    }
    // Only functions in the public schema can be reached over the API, which is why
    // there is a public door at all.
    expect(t).toContain('create function public.check_rate_limit');
  });

  test('every limit in the settings table has a plain description', () => {
    const rows = [...t.matchAll(/\n\s+\('(\w+)',\s*([^,]+),\s*([^,]+),\s*([^,]+),\s*'([^']+)'\)/g)];
    expect(rows.length).toBeGreaterThanOrEqual(9);
    for (const [, kind, , , , description] of rows) {
      expect(description.length).toBeGreaterThan(20);
      expect(kind).toMatch(/^[a-z_]+$/);
    }
    // The one the app needs in order to sign somebody out.
    expect(t).toMatch(/\('inactivity',\s*null,\s*null,\s*30,/);
  });

  // -------------------------------------------------------------------------
  // Keeping, and throwing away
  // -------------------------------------------------------------------------

  test('AN ACCOUNT THAT ALREADY EXISTS KEEPS ITS NOTES FOR EVER', () => {
    // The founder chose 90 days for new accounts. Applying that to accounts that already
    // exist would delete somebody's work because of a default they never saw.
    const backfill = t.slice(t.indexOf('insert into public.account_privacy (account_id, retention_days)\nselect'), t.indexOf('create function private.start_account_privacy'));
    expect(backfill).toContain('select a.id, null from public.accounts a');
    // And the 90 days arrives only for accounts made after this.
    const starter = t.slice(t.indexOf('create function private.start_account_privacy'), t.indexOf('revoke execute on function private.start_account_privacy'));
    expect(starter).toContain('values (new.id, 90)');
    // The backfill has to run BEFORE the trigger exists, or new rows would get 90 too.
    expect(t.indexOf('select a.id, null from public.accounts a')).toBeLessThan(t.indexOf('create trigger accounts_start_privacy'));
  });

  test('every way of making an account gets a privacy row, through a trigger', () => {
    // Accounts are made in three places (signing up, being removed from a team, tidying
    // up). A trigger covers all three, and whatever is added next.
    expect(t).toContain('create trigger accounts_start_privacy');
    expect(t).toMatch(/after insert on public\.accounts/);
  });

  test('RETENTION IS A DRY RUN UNLESS SOMEBODY ASKS OUT LOUD', () => {
    expect(t).toContain('create function public.run_retention(p_dry_run boolean default true)');
    const run = t.slice(t.indexOf('create function public.run_retention'), t.indexOf('revoke execute on function public.run_retention'));
    expect(run).toContain('if not p_dry_run then');
    // Every delete sits inside that check.
    const deletes = [...run.matchAll(/delete from public\.meetings/g)];
    expect(deletes).toHaveLength(1);
    expect(run.indexOf('if not p_dry_run then')).toBeLessThan(run.indexOf('delete from public.meetings'));
    // A record is written BEFORE the note goes, so it survives it.
    expect(run.indexOf("'retention_delete'")).toBeLessThan(run.indexOf('delete from public.meetings'));
    // And it hands back the file paths, because database rules do not reach storage.
    expect(run).toContain('file_path');
  });

  test('only the server can run retention, never the app', () => {
    expect(t).toContain('revoke execute on function public.run_retention(boolean) from public, anon, authenticated');
    expect(t).toContain('grant execute on function public.run_retention(boolean) to service_role');
  });

  // -------------------------------------------------------------------------
  // Consent
  // -------------------------------------------------------------------------

  test('CONSENT IS WRITTEN DOWN WITH ITS VERSION, and cannot be edited afterwards', () => {
    expect(t).toContain('create trigger consent_records_never_changes');
    expect(t).toContain('create trigger consent_records_never_deleted');
    const record = t.slice(t.indexOf('create function public.record_consent'), t.indexOf('revoke execute on function public.record_consent'));
    // The person comes from the login, never from the request.
    expect(record).toContain('me uuid := (select auth.uid())');
    expect(record).toContain('on conflict (user_id, consent_version) do nothing');
    // Lengths are capped, so a huge string cannot be posted into the table.
    expect(record).toContain('length(p_version) > 40');
  });

  test('a person can read only their own consent record', () => {
    expect(t).toMatch(/create policy "Read own consent records" on public\.consent_records\s+for select to authenticated using \(user_id = \(select auth\.uid\(\)\)\)/);
  });

  // -------------------------------------------------------------------------
  // The hardening fixes
  // -------------------------------------------------------------------------

  test('A TABLE ADDED IN FUTURE CANNOT LAND WIDE OPEN', () => {
    // The revoke back in migration 2 only covered the tables existing at the time.
    expect(t).toContain('alter default privileges in schema public revoke all on tables from anon, authenticated');
    expect(t).toContain('alter default privileges in schema public revoke all on sequences from anon, authenticated');
  });

  test('the app can no longer write straight into integrations', () => {
    expect(t).toContain('revoke insert, update, delete on public.integrations from authenticated');
    // The three rules that permission existed for go with it.
    for (const name of ['Owner adds integrations', 'Owner edits integrations', 'Owner deletes integrations']) {
      expect(t).toContain(`drop policy if exists "${name}" on public.integrations`);
    }
  });

  test('a cost row cannot be billed to an account the chat does not belong to', () => {
    const fn = t.slice(t.indexOf('create or replace function public.finish_chat_message'), t.indexOf('revoke execute on function public.finish_chat_message'));
    expect(fn).toContain('select t.account_id into thread_account');
    expect(fn).toContain('if thread_account <> p_account_id then');
    expect(fn).toContain("raise exception 'wrong_account'");
    // The check happens before anything is written.
    expect(fn.indexOf('wrong_account')).toBeLessThan(fn.indexOf('insert into public.chat_messages'));
  });

  test('taking an invite back now has to name the account', () => {
    expect(t).toContain('create function public.discard_invite(p_invite_id uuid, p_account_id uuid)');
    const fn = t.slice(t.indexOf('create function public.discard_invite'), t.indexOf('revoke execute on function public.discard_invite'));
    expect(fn).toContain('where id = p_invite_id and account_id = p_account_id');
    expect(t).toContain('grant execute on function public.discard_invite(uuid, uuid) to service_role');
    expect(t).not.toMatch(/grant execute on function public\.discard_invite\(uuid, uuid\) to (anon|authenticated)/);
  });

  test.each([
    'record_audit(uuid, uuid, text, text, uuid, uuid, jsonb)',
    'run_retention(boolean)',
    'discard_invite(uuid, uuid)',
    'check_rate_limit(text, uuid, uuid)',
  ])('only the server can run %s', (fn) => {
    expect(t).toContain(`revoke execute on function public.${fn} from public, anon, authenticated`);
    expect(t).toContain(`grant execute on function public.${fn} to service_role`);
  });

  test.each([
    'record_my_action(text, uuid)',
    'record_consent(text, text, text)',
    'get_account_privacy()',
    'save_account_privacy(jsonb)',
    'list_audit_log(int, timestamptz)',
  ])('the app can run %s, and a signed out visitor cannot', (fn) => {
    expect(t).toContain(`revoke execute on function public.${fn} from public, anon`);
    expect(t).toContain(`grant execute on function public.${fn} to authenticated`);
  });

  test('it never claims Gyan is compliant with anything', () => {
    // Only a lawyer may change this sentence.
    expect(t).toMatch(/BUILT TO SUPPORT HIPAA\s*\n?--\s*AND GDPR REQUIREMENTS, PENDING LEGAL REVIEW|built to support HIPAA/i);
    expect(t).not.toMatch(/is HIPAA compliant|is GDPR compliant|fully compliant/i);
  });
});

describe('the search and paging migration (prompt 12)', () => {
  const file = fs.readdirSync(dir).find((f) => f.includes('search_and_paging'))!;
  const t = fs.readFileSync(path.join(dir, file), 'utf8');

  test("it only adds things. It deletes no table, column, or row of anybody's data", () => {
    expect(t).not.toMatch(/drop (table|column|schema|function)/i);
    expect(t).not.toMatch(/truncate/i);
    // The only two deletes are the fake-note door, which needs both marks before it removes
    // anything, and delete_notes, which is the whole point of Select mode.
    expect(t.match(/delete from/gi)).toHaveLength(2);
  });

  test('the searchable column keeps the language argument that makes it allowed at all', () => {
    // to_tsvector with ONE argument depends on a database setting, which makes it STABLE, and
    // Postgres refuses a stable expression in a stored column. Every call must name its config.
    const calls = t.match(/to_tsvector\(/g) ?? [];
    const named = t.match(/to_tsvector\('(english|simple)'/g) ?? [];
    expect(named.length).toBe(calls.length);
  });

  test('both tokenisings are there, so the other fifteen languages still find a word', () => {
    expect(t).toContain("to_tsvector('english', coalesce(title, ''))");
    expect(t).toContain("to_tsvector('simple', coalesce(title, ''))");
    // Title, summary and transcript are weighted apart, which is what lets a result say where
    // the words were found.
    expect(t).toMatch(/setweight\([\s\S]{0,200}'A'\)/);
    expect(t).toMatch(/setweight\([\s\S]{0,200}'B'\)/);
    expect(t).toMatch(/setweight\([\s\S]{0,200}'C'\)/);
  });

  test('every part of the searchable column is cut, so a long pasted note cannot be refused', () => {
    // Measured in scripts/db-check: 3 MB of different words is refused outright without this.
    expect(t.match(/left\(coalesce\(search_summary, ''\), 200000\)/g)).toBeTruthy();
    expect(t.match(/left\(coalesce\(search_transcript, ''\), 200000\)/g)).toBeTruthy();
  });

  test('searching runs as the person asking, and says whose notes it may see as well', () => {
    const fn = t.slice(t.indexOf('create function public.find_notes'), t.indexOf('create function public.find_passages'));
    expect(fn).toContain('security invoker');
    expect(fn).toContain('select private.is_account_member(m.account_id)');
  });

  test('a page can never be more than 30 notes, whatever the app asks for', () => {
    expect(t).toContain('least(greatest(coalesce(p_limit, 10), 1), 30)');
  });

  test('the number of matches is counted over the same rows the rules allow', () => {
    // A count taken anywhere else would say "none of these are yours, but there are nine of
    // them", which still tells somebody about another account. scripts/db-check turns the
    // handle on this one.
    const fn = t.slice(t.indexOf('create function public.find_notes'), t.indexOf('create function public.find_passages'));
    const where = fn.indexOf('where (select private.is_account_member');
    expect(fn.indexOf('count(*) over ()')).toBeLessThan(where);
    expect(fn).not.toMatch(/count\(\*\) from public\.meetings/);
  });

  test('a snippet is marked with characters, never with html', () => {
    // Postgres' own manual says a snippet is not safe to drop into a web page, and nothing in
    // this app renders html. chr(57344) and chr(57345) are private-use characters.
    expect(t).toContain('chr(57344)');
    expect(t).toContain('chr(57345)');
    expect(t).not.toMatch(/StartSel=</);
  });

  test('deleting several notes keeps the one-note rule, note by note', () => {
    const fn = t.slice(t.indexOf('create function public.delete_notes'));
    expect(fn).toContain("'not_yours'");
    expect(fn).toContain("'no_such_note'");
    expect(fn).toContain('private.is_account_owner(note.account_id)');
    expect(fn).toContain('note.created_by is distinct from me');
    // And a ceiling, like every other list here has one.
    expect(fn).toContain('too_many');
  });

  test('the fake-note doors need BOTH a gyan admin and your own account', () => {
    for (const fn of ['seed_test_notes', 'remove_test_notes']) {
      const body = t.slice(t.indexOf(`create function public.${fn}`));
      expect(body).toContain("raise exception 'not_admin'");
      expect(body).toContain("raise exception 'not_owner'");
    }
    // Removing them needs the title mark AND the account, never the title alone.
    const remove = t.slice(t.indexOf('create function public.remove_test_notes'));
    expect(remove).toMatch(/m\.account_id = my_account[\s\S]{0,120}m\.title like '\[test\] %'/);
  });

  test('a fake note never carries a file path, so it cannot point anywhere', () => {
    const seed = t.slice(t.indexOf('create function public.seed_test_notes'), t.indexOf('create function public.remove_test_notes'));
    expect(seed).not.toMatch(/file_path/);
  });

  test.each([
    'find_notes(\n  text, timestamptz, timestamptz, text[], text[], boolean, int, timestamptz, uuid, int\n)',
    'find_passages(text, int, int)',
    'delete_notes(uuid[])',
    'seed_test_notes(int)',
    'remove_test_notes()',
  ])('the app can run %s, and a signed out visitor cannot', (fn) => {
    expect(t).toContain(`revoke execute on function public.${fn} from public, anon`);
    expect(t).toContain(`grant execute on function public.${fn} to authenticated`);
  });
});

describe('ask across all notes migration', () => {
  const file = fs.readdirSync(dir).find((f) => f.includes('ask_all_notes'))!;
  const t = fs.readFileSync(path.join(dir, file), 'utf8');
  /**
   * The same file with its comments taken out.
   *
   * This migration's comments SAY the words "chunks", "embedding" and "chat_messages_per_day",
   * because saying what a file deliberately does not do is the point of them. So the tests
   * about what the file does not DO read the code, not the prose.
   */
  const code = t
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

  test('it deletes nothing and loosens nothing', () => {
    expect(t).not.toMatch(/drop (table|column|schema|function|policy)/i);
    expect(t).not.toMatch(/truncate/i);
    expect(t).not.toMatch(/delete from/i);
    expect(t).not.toMatch(/alter table[\s\S]{0,80}disable row level security/i);
  });

  test('it adds NO new table: an all-notes chat is a thread with no note on it', () => {
    expect(t).not.toMatch(/create table/i);
    expect(t).toContain('values (acct, p_user_id, null)');
  });

  test('there is no chunks table and no embedding, which stay open decisions', () => {
    // \bvector\b on purpose: tsvector is the plain text search this round really uses.
    expect(code).not.toMatch(/chunks|embedding|pgvector|\bvector\b/i);
  });

  test('one all-notes thread per person, which the side chat index could not enforce', () => {
    // Two NULLs are not equal in Postgres, so (user_id, meeting_id) lets a person have any
    // number of threads with no note. This partial index covers exactly those rows.
    expect(t).toContain('create unique index if not exists chat_threads_one_ask_per_person_idx');
    expect(t).toContain('on public.chat_threads (user_id, account_id)');
    expect(t).toContain('where meeting_id is null');
  });

  test('THE DAILY LIMIT IS NOT DUPLICATED: it comes from the one function that decides it', () => {
    expect(t).toContain('private.chat_questions_left');
    // No second limit: the plans table is not touched, and no number is written down.
    expect(code).not.toMatch(/chat_messages_per_day|ask_messages_per_day/);
    expect(code).not.toContain('alter table public.plans');
    const claim = t.slice(t.indexOf('create function public.claim_ask_message'), t.indexOf('create function public.claim_ask_retry'));
    expect(claim).not.toMatch(/\b(10|20|50|100)\b/);
  });

  test('asking and checking the limit happen in ONE step', () => {
    const claim = t.slice(t.indexOf('create function public.claim_ask_message'), t.indexOf('create function public.claim_ask_retry'));
    expect(claim).toContain("raise exception 'limit_reached'");
    expect(claim).toContain('insert into public.chat_messages');
    expect(claim.indexOf('chat_questions_left')).toBeLessThan(claim.indexOf('insert into public.chat_messages'));
  });

  test('a retry never saves a second question, and refuses somebody else thread', () => {
    const retry = t.slice(t.indexOf('create function public.claim_ask_retry'), t.indexOf('create function public.finish_ask_message'));
    expect(retry).not.toMatch(/insert into/i);
    expect(retry).toContain('thread.user_id <> p_user_id');
    // And it is the ask door only: a note chat's message cannot be retried through it.
    expect(retry).toContain('thread.meeting_id is not null');
  });

  test('picking the notes runs as the PERSON, so the same read rule guards it', () => {
    const find = t.slice(t.indexOf('create function public.find_ask_notes'), t.indexOf('create function public.claim_ask_message'));
    expect(find).toContain('security invoker');
    expect(find).toContain('private.is_account_member(m.account_id)');
    expect(find).toContain("raise exception 'not_signed_in'");
  });

  test('a question becomes an OR of its words, not an AND of all of them', () => {
    const q = t.slice(t.indexOf('create function private.ask_query'), t.indexOf('create function public.find_ask_notes'));
    expect(q).toContain("' | '");
    expect(q).not.toMatch(/websearch_to_tsquery|plainto_tsquery/);
    // Every word goes in quoted, so a stray & or ! cannot become tsquery syntax.
    expect(q).toContain('quote_literal(lexeme)');
  });

  test('an all-notes answer is logged as its own kind of spend, with no one meeting', () => {
    const finish = t.slice(t.indexOf('create function public.finish_ask_message'));
    expect(finish).toContain('insert into public.ai_usage');
    expect(finish).toContain("null, 'ask', 'anthropic'");
  });

  test.each([
    'claim_ask_message(uuid, text)',
    'claim_ask_retry(uuid, uuid)',
    'finish_ask_message(uuid, uuid, text, jsonb, text, numeric, numeric)',
  ])('only the server can run %s', (fn) => {
    expect(t).toContain(`revoke execute on function public.${fn} from public, anon, authenticated`);
    expect(t).toContain(`grant execute on function public.${fn} to service_role`);
    expect(t).not.toMatch(new RegExp(`grant execute on function public\\.${fn.replace(/[()]/g, '\\$&')} to (anon|authenticated)`));
  });

  test('the app can run find_ask_notes, and a signed out visitor cannot', () => {
    expect(t).toContain('revoke execute on function public.find_ask_notes(text, int) from public, anon');
    expect(t).toContain('grant execute on function public.find_ask_notes(text, int) to authenticated');
  });

  test('every new function pins the search path', () => {
    expect(t.match(/set search_path = ''/g)).toHaveLength(5);
    expect(t.match(/create function/g)).toHaveLength(5);
  });
});

describe('the meeting bot migration (prompt 14)', () => {
  const t = fs.readFileSync(path.join(dir, '20261125120000_meeting_bot.sql'), 'utf8');

  test('it says out loud that it changes existing rules, and which ones', () => {
    // Every other migration in this project opens by saying it only adds things. This one does
    // not, so it has to name what it changes -- the same promise the settings_and_team migration
    // and the path-climbing fix both make in their headers.
    expect(t).toContain('BREAKS THE RULE THAT MIGRATIONS ONLY ADD THINGS');
    expect(t).toContain('claim_transcription');
    expect(t).toContain('max_meeting_minutes = 60');
  });

  test('THE SWITCH IS OFF UNLESS SOMEBODY TURNED IT ON, and a missing row counts as off', () => {
    // coalesce(..., false) is the whole of it: no row, no bot. There must be no migration that
    // writes enabled: true for anybody.
    expect(t).toContain("where i.account_id = p_account and i.kind = 'meeting_bot'");
    expect(t).toMatch(/coalesce\(\s*\(select \(i\.settings ->> 'enabled'\)::boolean/);
    expect(t).not.toMatch(/'\{"enabled":\s*true/);
  });

  test('THE APP CANNOT TURN THE SWITCH ON, whatever it sends', () => {
    // save_meeting_bot_settings reads `enabled` out of the row that is already there and writes
    // it back unchanged. If it ever took the value from p_settings, this is the test that fails.
    const fn = t.slice(t.indexOf('create function public.save_meeting_bot_settings'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    expect(body).toContain("'enabled', already");
    expect(body).not.toMatch(/'enabled',\s*\(?\s*p_settings/);
    expect(body).toContain("raise exception 'not_owner'");
  });

  test('a bot cannot be created without consent, and the consent is stored on its own row', () => {
    const fn = t.slice(t.indexOf('create function public.start_bot_note'));
    expect(fn.slice(0, fn.indexOf('$$;'))).toContain("raise exception 'no_consent'");
    expect(t).toContain('consent_version text not null');
    expect(t).toContain('consent_text_hash text not null');
  });

  test('the switch is checked before the money, and both before anything is written', () => {
    const fn = t.slice(t.indexOf('create function private.assert_bot_allowed'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    expect(body.indexOf('bot_not_enabled')).toBeLessThan(body.indexOf('bot_no_hours'));
    const start = t.slice(t.indexOf('create function public.start_bot_note'));
    const startBody = start.slice(0, start.indexOf('$$;'));
    expect(startBody.indexOf('assert_bot_allowed')).toBeLessThan(startBody.indexOf('insert into public.meetings'));
  });

  test('NOT ONE LIMIT IS WRITTEN INTO A FUNCTION: every number comes out of a table', () => {
    // The hours, the caps and the longest meeting are all read from plans or security_settings.
    expect(t).toContain('select p.bot_hours_per_month into month_hours');
    expect(t).toContain('rule.bot_hours_per_day_account');
    expect(t).toContain('rule.bot_hours_per_day_service');
    expect(t).toContain('select p.max_meeting_minutes into allowed');
    // And the seeded numbers are an insert into a table, not a constant inside a function.
    expect(t).toMatch(/insert into public\.security_settings[\s\S]*?'meeting_bot', 10, 20, 2, 6/);
  });

  test('a bot cannot be moved backwards by a status event that arrives late', () => {
    const fn = t.slice(t.indexOf('create function public.record_bot_phase'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    expect(body).toContain("if bot.phase in ('ready', 'failed') then");
    expect(body).toContain("if new_rank <= bot.phase_rank and p_phase <> 'failed' then");
  });

  test('the meeting link is thrown away once the bot is in the call', () => {
    const fn = t.slice(t.indexOf('create function public.record_bot_phase'));
    expect(fn.slice(0, fn.indexOf('$$;'))).toMatch(
      /meeting_url = case when p_phase in \('recording', 'processing', 'failed'\) then null/,
    );
  });

  test('a bot recording cannot be written outside its own account folder', () => {
    // The same path rule create_note has, and for the same reason: three server functions read
    // meetings.file_path with the service key, which skips every storage rule.
    const fn = t.slice(t.indexOf('create function public.bot_recording_ready'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    expect(body).toContain("bot.account_id::text || '/' || p_meeting_id::text || '/%'");
    expect(body).toContain("p_file_path ~ '(^|/)\\.{1,2}(/|$)'");
    expect(body).toContain("raise exception 'bad_file_path'");
  });

  test('the bot cost is logged like every other cost: one row, same transaction', () => {
    const fn = t.slice(t.indexOf('create function public.bot_recording_ready'));
    expect(fn.slice(0, fn.indexOf('$$;'))).toMatch(
      /insert into public\.ai_usage \(account_id, meeting_id, kind, provider, units, cost\)[\s\S]*?'bot', p_provider/,
    );
  });

  test('every bot door is the server\'s alone, and the app can reach none of them', () => {
    for (const fn of [
      'start_bot_note(uuid, uuid, uuid, text, text, text, text, text)',
      'attach_bot(uuid, text)',
      'record_bot_phase(uuid, text, text)',
      'bot_recording_ready(uuid, text, integer, numeric, text)',
      'mark_bot_media_deleted(uuid)',
      'bot_for_stop(uuid, uuid)',
      'fail_bot(uuid, text)',
      'bot_note_for_event(text, text, uuid)',
    ]) {
      const escaped = fn.replace(/[()]/g, '\\$&');
      expect(t).toMatch(new RegExp(`revoke execute on function public\\.${escaped}\\s*\n?\\s*from public, anon, authenticated`));
      expect(t).not.toMatch(new RegExp(`grant execute on function public\\.${escaped}\\s*\n?\\s*to (anon|authenticated)`));
    }
  });

  test('the three things the app may ask about the bot are open to any member', () => {
    expect(t).toContain('grant execute on function public.get_meeting_bot_settings() to authenticated');
    expect(t).toContain('grant execute on function public.save_meeting_bot_settings(jsonb) to authenticated');
    expect(t).toContain('grant execute on function public.meeting_minutes_allowed() to authenticated');
  });

  test('the longest a meeting may be is enforced, and refusing it still records the spend', () => {
    const fn = t.slice(t.indexOf('create or replace function public.finish_transcription'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    expect(body).toContain('private.over_meeting_limit');
    // The transcription was already paid for, so the cost row is written before the note fails.
    const failAt = body.indexOf("set status = 'failed'");
    const costAt = body.indexOf("'transcription', 'deepgram'");
    expect(costAt).toBeGreaterThan(0);
    expect(costAt).toBeLessThan(failAt);
  });

  test('every new function pins the search path', () => {
    expect(t.match(/set search_path = ''/g)).toHaveLength(19);
    expect(t.match(/security definer/g)).toHaveLength(19);
  });
});

describe('the calendar migration (prompt 15)', () => {
  const t = fs.readFileSync(path.join(dir, '20261203100000_calendar.sql'), 'utf8');

  test('a calendar belongs to a person, not to an account', () => {
    // Narrower than every other read rule in Gyan on purpose: notes are shared across an
    // account because that is the product, but which mailbox a colleague connected is not.
    expect(t).toContain('unique (user_id, provider)');
    expect(t).toMatch(
      /create policy "Read your own calendar connections" on public\.calendar_connections\s+for select to authenticated using \(user_id = \(select auth\.uid\(\)\)\)/,
    );
  });

  test('no calendar content is stored: no title, no attendees, no meeting url, no token', () => {
    const choices = t.slice(t.indexOf('create table public.calendar_choices'));
    const body = choices.slice(0, choices.indexOf(');'));
    // starts_at is the only thing about the meeting itself, and only so the purge can find it.
    expect(body).toContain('starts_at timestamptz not null');
    for (const forbidden of ['title', 'attendee', 'meeting_url', 'summary', 'organizer']) {
      expect(body).not.toContain(forbidden);
    }
    // And nowhere in the file is there a column for a refresh token.
    expect(t).not.toMatch(/refresh_token\s+text/);
    expect(t).not.toMatch(/access_token\s+text/);
  });

  test('a choice about a meeting that has passed is swept up', () => {
    expect(t).toContain('create function public.purge_calendar_choices()');
    expect(t).toMatch(/delete from public\.calendar_choices\s+where starts_at < pg_catalog\.now\(\) - interval '1 day'/);
  });

  test('the switch is still the first refusal, for a calendar bot too', () => {
    const fn = t.slice(t.indexOf('create function public.start_calendar_bot_note'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    expect(body).toContain('private.assert_bot_allowed(conn.account_id)');
    expect(body).toContain('private.assert_under_limit(conn.account_id)');
  });

  test('a calendar bot cannot exist without a consent behind it', () => {
    const fn = t.slice(t.indexOf('create function public.start_calendar_bot_note'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    // Refused when the connection carries no consent...
    expect(body).toMatch(/raise exception 'no_consent'/);
    // ...and whatever it does carry is written onto the bot's own row.
    expect(body).toContain('conn.consent_version, conn.consent_text_hash');
  });

  test('a broad auto-join rule cannot be set without the auto-join consent', () => {
    const fn = t.slice(t.indexOf('create function public.save_calendar_rules'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    expect(body).toMatch(/if p_rule <> 'chosen' and \(have_version is null or have_hash is null\) then\s+raise exception 'no_auto_join_consent'/);
  });

  test('the safest rule is the default, so a fresh connection records nothing by itself', () => {
    expect(t).toContain("rule text not null default 'chosen' check (rule in ('chosen', 'organizer', 'any_link'))");
    expect(t).toContain('skip_without_outside_guests boolean not null default false');
  });

  test('a cancelled meeting can be turned back on', () => {
    // Cancelling marks the note failed but leaves the calendar and the event on the row. If the
    // "one live bot per meeting" index counted that dead row, it would hold the slot for ever
    // and the second go would be refused with a duplicate key -- and cancel-then-change-your-mind
    // is a thing people do constantly.
    const at = t.indexOf('create unique index if not exists meeting_bots_calendar_event_idx');
    expect(at).toBeGreaterThan(-1);
    const predicate = t.slice(at, t.indexOf(';', at));
    expect(predicate).toContain("phase <> 'failed'");
  });

  test('one bot may now feed several notes', () => {
    // The unique index is gone on purpose: see the header of the migration.
    expect(t).toContain('drop index if exists meeting_bots_external_idx');
    expect(t).toMatch(/create index meeting_bots_external_idx\s+on public\.meeting_bots \(provider, external_id\)/);
    expect(t).not.toMatch(/create unique index meeting_bots_external_idx/);
    expect(t).toContain('returns setof uuid');
  });

  test('A SERVER DOOR IS HANDED THE PERSON; AN APP DOOR READS auth.uid()', () => {
    // auth.uid() is null when a server function calls with the project's secret key, so a door
    // the server opens cannot read it -- it would raise 'not_signed_in' and the feature would be
    // dead on the first press. That really happened on 2026-12-03, which is why it is a test.
    const serverDoors = [
      'connect_calendar',
      'calendar_for_event',
      'calendar_for_user',
      'calendar_choices_for',
      'set_calendar_status',
      'disconnect_calendar',
      'bot_note_for_calendar_event',
      'bot_notes_for_calendar_events',
      'update_calendar_bot',
      'set_calendar_choice_for',
      'save_calendar_rules_for',
      'bot_enabled_for_user',
      'start_calendar_bot_note',
      'purge_calendar_choices',
    ];
    for (const name of serverDoors) {
      const at = t.indexOf(`create function public.${name}(`);
      expect(at).toBeGreaterThan(-1);
      const body = t.slice(at, t.indexOf('$$;', at));
      expect(body).not.toContain('auth.uid()');
    }

    // And the three the app opens read it, and take no person as an argument -- so there is no
    // id for a caller to swap for somebody else's.
    for (const name of ['get_my_calendar', 'save_calendar_rules', 'set_calendar_choice']) {
      const at = t.indexOf(`create function public.${name}(`);
      const body = t.slice(at, t.indexOf('$$;', at));
      expect(body).toContain('auth.uid()');
      expect(body).not.toMatch(/p_user_id uuid/);
    }
  });

  test('the app may open three doors and no more', () => {
    for (const fn of [
      'get_my_calendar()',
      'save_calendar_rules(text, text[], boolean, text, text)',
      'set_calendar_choice(text, text, text, timestamptz)',
    ]) {
      const escaped = fn.replace(/[()[\]]/g, '\\$&');
      expect(t).toMatch(new RegExp(`grant execute on function public\\.${escaped}\\s*\n?\\s*to\\s*\n?\\s*authenticated`));
    }
    for (const fn of [
      'connect_calendar(uuid, uuid, text, text, text)',
      'calendar_for_event(text)',
      'calendar_for_user(uuid)',
      'calendar_choices_for(uuid, text[])',
      'set_calendar_status(text, text)',
      'disconnect_calendar(uuid, uuid)',
      'bot_note_for_calendar_event(uuid, text)',
      'bot_notes_for_calendar_events(uuid, text[])',
      'update_calendar_bot(uuid, text, text)',
      'set_calendar_choice_for(uuid, text, text, text, timestamptz)',
      'save_calendar_rules_for(uuid, text, text[], boolean, text, text)',
      'bot_enabled_for_user(uuid)',
      'start_calendar_bot_note(uuid, uuid, text, text, text, text, text, text)',
      'purge_calendar_choices()',
    ]) {
      const escaped = fn.replace(/[()[\]]/g, '\\$&');
      expect(t).toMatch(new RegExp(`revoke execute on function public\\.${escaped}\\s*\n?\\s*from public, anon, authenticated`));
      expect(t).not.toMatch(new RegExp(`grant execute on function public\\.${escaped}\\s*\n?\\s*to\\s*\n?\\s*(anon|authenticated)`));
    }
  });

  test('connecting and disconnecting a calendar are both in the audit log', () => {
    expect(t).toContain("'calendar_connect'");
    expect(t).toContain("'calendar_disconnect'");
    // The whole list is remade, so none of the old words may be dropped by accident.
    for (const kept of [
      'sign_in', 'note_view', 'note_export', 'note_share', 'note_delete', 'settings_change',
      'team_change', 'account_delete', 'retention_delete', 'consent_accept', 'two_factor_on',
      'two_factor_off', 'data_export',
    ]) {
      expect(t).toContain(`'${kept}'`);
    }
  });

  test('every new function pins the search path', () => {
    const definers = t.match(/security definer/g) ?? [];
    expect(definers.length).toBeGreaterThan(0);
    expect(t.match(/set search_path = ''/g)).toHaveLength(definers.length);
  });
});

describe('the bot hours migration (prompt 15.1)', () => {
  const t = fs.readFileSync(path.join(dir, '20261204100000_bot_hours.sql'), 'utf8');

  test('a booking reserves what it expects, and max_minutes keeps its own job', () => {
    // The bug: one number was answering two questions. `max_minutes` is the hard stop that makes
    // a bot leave a runaway call. `reserved_minutes` is the budget guess. Conflating them meant a
    // thirty-minute meeting held three hours of a ten-hour allowance for four days.
    expect(t).toContain('add column if not exists reserved_minutes integer');
    expect(t).toContain('check (reserved_minutes is null or reserved_minutes > 0)');
    // Nullable, so every bot that already exists keeps exactly today's arithmetic.
    expect(t).not.toMatch(/reserved_minutes integer not null/);
  });

  test('the reservation can never exceed what the plan allows', () => {
    // greatest() on the inside and least() on the outside, in that order. The other way round, a
    // plan with a short maximum would reserve more than it would ever let a bot record.
    const matches = t.match(
      /least\(greatest\(30, p_expected_minutes \+ 30\),\s*coalesce\(\w+, p_expected_minutes \+ 30\)\)/g,
    );
    // Once where a booking is made, once where a moved meeting is rebooked.
    expect(matches).toHaveLength(2);
  });

  test('no expected length falls back to the old number rather than guessing low', () => {
    // Guessing low would let somebody book past an allowance that exists to stop a bill.
    expect(t).toMatch(/when p_expected_minutes is null or p_expected_minutes <= 0 then the_minutes/);
  });

  test('a booking for next week does not count against today', () => {
    // The daily caps are there to stop a large bill IN ONE DAY. Before this, one booking for next
    // Tuesday used up today's two hours, so you could turn on one meeting a day.
    const fn = t.slice(t.indexOf('create function private.bot_hours_today'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    expect(body).toContain('coalesce(mb.scheduled_start, mb.created_at) >= p_day_start');
    expect(body).toContain("coalesce(mb.scheduled_start, mb.created_at) < p_day_start + interval '1 day'");

    const gate = t.slice(t.indexOf('create or replace function private.assert_bot_allowed'));
    const gateBody = gate.slice(0, gate.indexOf('$$;'));
    // The two daily caps use the day view...
    expect(gateBody).toContain('private.bot_hours_today(p_account, day_start)');
    expect(gateBody).toContain('private.bot_hours_today(null, day_start)');
    // ...and the month still counts every booking whenever its meeting is, so the day-by-day
    // view cannot be used to book a year's worth in one afternoon.
    expect(gateBody).toContain('private.bot_hours_used(p_account, month_start)');
  });

  test('both sums prefer the reservation and count a scheduled booking', () => {
    for (const name of ['private.bot_hours_used', 'private.bot_hours_today']) {
      const at = t.indexOf(`function ${name}(`);
      expect(at).toBeGreaterThan(-1);
      const body = t.slice(at, t.indexOf('$$;', at));
      expect(body).toContain('coalesce(mb.reserved_minutes, mb.max_minutes, 60)');
      expect(body).toContain("mb.phase in ('scheduled', 'joining', 'waiting', 'recording')");
    }
  });

  test('scheduled is a real state everywhere it has to be', () => {
    // Four places. Miss one and either a booking cannot be written, or it is written and then
    // never counted, which is the silent half of the same bug.
    expect(t).toContain(
      "check (phase in ('scheduled', 'joining', 'waiting', 'recording', 'processing', 'ready', 'failed'))",
    );
    expect(t).toMatch(/check \(status in \('scheduled', 'uploading', 'joining'/);
    expect(t).toMatch(/create index meeting_bots_live_idx[\s\S]*?where phase in \('scheduled', 'joining', 'waiting', 'recording'\)/);
    expect(t).toMatch(/where mb\.phase in \('scheduled', 'joining', 'waiting', 'recording'\)/);
  });

  test('a scheduled booking can still start, although it shares a rank with joining', () => {
    // phase_rank is deliberately not renumbered. Without this one clause the out-of-order guard
    // would refuse the first real event and a booking could never become a recording.
    const fn = t.slice(t.indexOf('create or replace function public.record_bot_phase'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    expect(body).toContain("if bot.phase <> 'scheduled' and new_rank <= bot.phase_rank and p_phase <> 'failed' then");
    // And the note itself must be able to leave the new status.
    expect(body).toContain("m.status in ('scheduled', 'joining', 'waiting', 'recording', 'processing')");
  });

  test('a note can leave scheduled when the recording lands, too', () => {
    const fn = t.slice(t.indexOf('create or replace function public.bot_recording_ready'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    expect(body).toContain("m.status in ('scheduled', 'joining', 'waiting', 'recording', 'processing')");
  });

  test('stale bots are released before the money is counted, on both paths', () => {
    for (const name of ['public.start_bot_note', 'public.start_calendar_bot_note']) {
      const at = t.indexOf(`function ${name}(`);
      expect(at).toBeGreaterThan(-1);
      const body = t.slice(at, t.indexOf('$$;', at));
      const swept = body.indexOf('release_stale_bots()');
      const counted = body.indexOf('assert_bot_allowed');
      expect(swept).toBeGreaterThan(-1);
      // Order matters: giving the hours back after counting them gives them back too late.
      expect(swept).toBeLessThan(counted);
    }
  });

  test('the sweep is generous, so a bot in a long call is never killed by it', () => {
    const fn = t.slice(t.indexOf('create function public.release_stale_bots'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    // The meeting's own start, plus everything the plan would ever let it record, plus six hours.
    expect(body).toContain('coalesce(mb.scheduled_start, mb.created_at)');
    expect(body).toContain('pg_catalog.make_interval(mins => coalesce(mb.max_minutes, 60))');
    expect(body).toContain("interval '6 hours'");
    // Through the ordinary door, so the note gets a reason and the phase rules still hold.
    expect(body).toContain('perform public.fail_bot(');
    expect(body).not.toMatch(/delete from/i);
  });

  test('a meeting that has not started is not described as joining one', () => {
    const fn = t.slice(t.indexOf('create function public.start_calendar_bot_note'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    expect(body).toMatch(
      /the_phase := case\s*\n\s*when p_starts_at is not null and p_starts_at > pg_catalog\.now\(\) \+ interval '10 minutes'\s*\n\s*then 'scheduled' else 'joining' end;/,
    );
  });

  test('a moved meeting takes its time and its reservation with it', () => {
    const fn = t.slice(t.indexOf('create function public.update_calendar_bot'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    expect(body).toContain('scheduled_start = coalesce(p_starts_at, mb.scheduled_start)');
    expect(body).toContain('reserved_minutes = case');
  });

  test('no calendar content is stored by this migration either', () => {
    // scheduled_start is a timestamp. The 2026-12-03 rule is that Gyan keeps no title, no
    // attendee and no meeting link, and a time is none of those.
    expect(t).toContain('add column if not exists scheduled_start timestamptz');
    // Read the columns this migration adds, not its prose -- the comments say the words
    // "attendee" and "title" precisely because they explain why neither becomes a column.
    const added = (t.match(/add column if not exists \w+ \w+/g) ?? []).sort();
    expect(added).toEqual([
      'add column if not exists reserved_minutes integer',
      'add column if not exists scheduled_start timestamptz',
    ]);
  });

  test('the two recreated doors stay shut to the app', () => {
    for (const fn of [
      'release_stale_bots()',
      'start_calendar_bot_note(\n    uuid, uuid, text, text, text, text, text, text, timestamptz, integer)',
      'update_calendar_bot(uuid, text, text, timestamptz, integer)',
    ]) {
      const escaped = fn.replace(/[()[\]]/g, '\\$&').replace(/\s+/g, '\\s*');
      expect(t).toMatch(new RegExp(`revoke execute on function public\\.${escaped}\\s*\n?\\s*from public, anon, authenticated`));
      expect(t).not.toMatch(new RegExp(`grant execute on function public\\.${escaped}\\s*\n?\\s*to\\s*\n?\\s*(anon|authenticated)`));
    }
  });

  test('nothing in this migration deletes a row', () => {
    // It is a fix to arithmetic. It has no business removing anybody's data, and the founder is
    // going to run it against the project they are testing on.
    expect(t).not.toMatch(/\bdelete from\b/i);
    expect(t).not.toMatch(/\bdrop table\b/i);
    expect(t).not.toMatch(/\bdrop column\b/i);
    expect(t).not.toMatch(/\btruncate\b/i);
  });

  test('every function pins the search path', () => {
    const definers = t.match(/security definer/g) ?? [];
    expect(definers.length).toBeGreaterThan(0);
    expect(t.match(/set search_path = ''/g)).toHaveLength(definers.length);
  });
});

describe('the mind maps are written migration (prompt 16)', () => {
  const t = fs.readFileSync(path.join(dir, '20261210100000_mind_maps_are_written.sql'), 'utf8');

  test('the table it finally writes to was already there, so it creates no table at all', () => {
    // mind_maps has existed since 2026-11-16 with a read rule and no writer. This migration is
    // the writer. A new table here would mean the first one had been a mistake.
    expect(t).not.toMatch(/create table/i);
    expect(t).toContain('public.mind_maps');
  });

  test('a map is locked the way a summary is, with the same three-minute window', () => {
    expect(t).toContain('alter table public.meetings add column if not exists mind_map_started_at timestamptz');
    const fn = t.slice(t.indexOf('create function public.claim_mind_map'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    expect(body).toContain("mind_map_started_at > (pg_catalog.now() - interval '3 minutes')");
    // Taking the lock is the atomic step, so two taps cannot pay for two maps.
    expect(body).toMatch(/update public\.meetings m\s*\n\s*set mind_map_started_at = pg_catalog\.now\(\)/);
  });

  test('one map per note per language, so Draw it again replaces rather than piles up', () => {
    expect(t).toContain('create unique index if not exists mind_maps_one_per_note_per_language_idx');
    expect(t).toContain('on public.mind_maps (meeting_id, language)');
    expect(t).toContain('on conflict (meeting_id, language) do update set tree = excluded.tree');
  });

  test('drawing a map does not make the note look busy, and does not count a meeting', () => {
    const fn = t.slice(t.indexOf('create function public.claim_mind_map'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    // claim_summary sets status = 'summarizing'. This one deliberately does not touch status:
    // a Ready note stays Ready while its map is drawn, so Home does not start polling it.
    expect(body).not.toMatch(/set status =/);
    // And the meeting was counted when it became Ready. Looking at it from another angle is
    // not another meeting.
    expect(body).not.toContain('assert_under_limit');
    expect(body).not.toContain('counted_at');
  });

  test('a map can only be drawn for a note that has words', () => {
    const fn = t.slice(t.indexOf('create function public.claim_mind_map'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    expect(body).toContain("if note.status not in ('ready', 'summarizing', 'failed') then");
    expect(body).toContain('no_transcript');
    // A pasted-text note has no transcript lines, so it is allowed through on its file instead.
    expect(body).toMatch(/if note\.source = 'text' then\s*\n\s*if note\.file_path is null then/);
  });

  // ---------------------------------------------------------------------------
  // The one thing that makes this migration different in shape from the summary's.
  // ---------------------------------------------------------------------------
  test('a map that fails leaves the note alone, unlike a summary that fails', () => {
    const fn = t.slice(t.indexOf('create function public.fail_mind_map'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    // fail_summary sets status = 'failed' and writes error_message, because there the summary
    // IS the note. A map is one more way of looking at a note whose summary, transcript,
    // to-dos and chat are all fine, so this one lets the lock go and nothing else.
    expect(body).toContain('set mind_map_started_at = null');
    expect(body).not.toMatch(/status\s*=\s*'failed'/);
    expect(body).not.toMatch(/error_message\s*=/);
    expect(body).not.toMatch(/insert into/i);
  });

  test('a map of a transcript that has since been thrown away is refused', () => {
    // retranscribe clears the lock (section 7), which is what makes this refusal fire. Without
    // it, a map still being written would save itself as a map of words the note no longer has.
    const fn = t.slice(t.indexOf('create function public.finish_mind_map'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    expect(body).toContain('if not found or note.mind_map_started_at is null then');
    expect(body).toContain("raise exception 'wrong_status'");
  });

  test('retranscribe lets the map lock go, and changes nothing else', () => {
    const fn = t.slice(t.indexOf('create or replace function public.retranscribe'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    expect(body).toContain('mind_map_started_at = null');
    // The rest of it is the 2026-12-01 definition, unchanged. These are the things it has
    // always done, and a copy that quietly dropped one of them would be a real bug.
    for (const line of [
      'delete from public.transcript_segments ts',
      'delete from public.summaries s',
      'delete from public.action_items ai',
      'delete from public.mind_maps mm',
      'delete from public.translations t',
      'search_summary = null',
      'search_transcript = null',
    ]) {
      expect(body).toContain(line);
    }
  });

  test('the cost of a map is logged, as its own kind, against the right account', () => {
    const fn = t.slice(t.indexOf('create function public.finish_mind_map'));
    const body = fn.slice(0, fn.indexOf('$$;'));
    expect(body).toContain("values (note.account_id, p_meeting_id, 'mind_map', 'anthropic', p_tokens, p_cost)");
  });

  test('the limit on drawing maps is a row in the one table limits live in', () => {
    expect(t).toContain("('mind_map', 30, 120,");
    expect(t).toContain('insert into public.security_settings');
    // Never a number written into the code.
    expect(t).toContain('on conflict (kind) do nothing');
  });

  test('all three doors are shut to the app', () => {
    for (const fn of [
      'claim_mind_map(uuid, uuid, text)',
      'finish_mind_map(uuid, text, jsonb, numeric, numeric)',
      'fail_mind_map(uuid, text)',
    ]) {
      const escaped = fn.replace(/[()[\]]/g, '\\$&');
      expect(t).toMatch(new RegExp(`revoke execute on function public\\.${escaped} from public, anon, authenticated`));
      expect(t).toMatch(new RegExp(`grant execute on function public\\.${escaped} to service_role`));
      expect(t).not.toMatch(new RegExp(`grant execute on function public\\.${escaped} to (anon|authenticated)`));
    }
  });

  test('nothing in this migration deletes anybody data', () => {
    // It only adds a column, an index and three functions, plus the one line in retranscribe.
    // The delete lines inside retranscribe are that function's own, copied unchanged.
    expect(t).not.toMatch(/\bdrop table\b/i);
    expect(t).not.toMatch(/\bdrop column\b/i);
    expect(t).not.toMatch(/\btruncate\b/i);
    const outsideRetranscribe = t.slice(0, t.indexOf('create or replace function public.retranscribe'));
    expect(outsideRetranscribe).not.toMatch(/\bdelete from\b/i);
  });

  test('every function pins the search path', () => {
    const definers = t.match(/security definer/g) ?? [];
    expect(definers.length).toBe(4);
    expect(t.match(/set search_path = ''/g)).toHaveLength(definers.length);
  });
});

describe('the chunks and meaning migration (prompt 16)', () => {
  const t = fs.readFileSync(path.join(dir, '20261210110000_chunks_and_meaning.sql'), 'utf8');

  test('the extension goes in the schema Supabase puts extensions in, not in public', () => {
    expect(t).toContain('create extension if not exists vector with schema extensions');
    // Never into public: `set search_path = ''` is pinned on every function here, so a type or
    // an operator in public would be no easier to reach and would crowd the app's own names.
    expect(t).not.toMatch(/create extension[^;]*with schema public/);
  });

  test('EVERY vector type and operator is written out in full, because the search path is empty', () => {
    // This is not style. With `set search_path = ''` an unqualified `<=>` does not resolve at
    // all, and it fails when somebody searches rather than when the migration is applied.
    expect(t).toContain('embedding extensions.vector(1024) not null');
    expect(t).toContain('extensions.vector_cosine_ops');
    expect(t).toContain('OPERATOR(extensions.<=>)');
    // No bare operator anywhere: a single one would be a search that throws. The comments in
    // this file explain the operator by name, so they are taken out before looking.
    const code = t.replace(/^\s*--.*$/gm, '').replace(/OPERATOR\(extensions\.<=>\)/g, '');
    expect(code).not.toMatch(/<=>/);
  });

  test('a passage knows which note, which account and which line it starts at', () => {
    expect(t).toContain('meeting_id uuid not null references public.meetings (id) on delete cascade');
    // The account is denormalised so a search filters without joining meetings on every row of
    // a vector scan. audit_log and bot_attempts carry it the same way.
    expect(t).toContain('account_id uuid not null references public.accounts (id) on delete cascade');
    // TEXT, not uuid. A pasted note's paragraphs have ids like 'p1', and this is the value that
    // opens a note at a moment. A uuid column would quietly exclude every pasted note.
    expect(t).toContain('first_segment_id text');
    expect(t).not.toMatch(/first_segment_id uuid/);
    expect(t).toContain('unique (meeting_id, idx)');
  });

  test('the word half and the meaning half live in one table', () => {
    // Both tokenisations in one column, the same shape meetings.search_tsv has had since
    // 2026-11-21, so a blended search never has to leave this table.
    expect(t).toMatch(/to_tsvector\('english', left\(coalesce\(text, ''\), 200000\)\) \|\|/);
    expect(t).toContain("to_tsvector('simple', left(coalesce(text, ''), 200000))");
    expect(t).toContain('create index chunks_search_tsv_idx on public.chunks using gin (search_tsv)');
    expect(t).toContain('using hnsw (embedding extensions.vector_cosine_ops)');
  });

  test('the app can read its own passages and write none', () => {
    expect(t).toContain('alter table public.chunks enable row level security');
    expect(t).toContain('create policy "Read chunks of own meetings" on public.chunks');
    expect(t).toContain('for select to authenticated using ((select private.can_read_meeting(meeting_id)))');
    expect(t).toContain('revoke all on public.chunks from anon, authenticated');
    expect(t).toContain('grant select on public.chunks to authenticated');
    expect(t).not.toMatch(/grant [^;]*(insert|update|delete)[^;]* on public\.chunks/);
  });

  test('the two search functions run as the person asking, and check the account out loud', () => {
    // The same choice find_notes made on 2026-11-21: the caller's own row level security is
    // what keeps accounts apart, which is stronger than a check this function makes, because it
    // cannot be edited later into seeing more than the person can.
    for (const name of ['public.find_chunks', 'public.find_ask_chunks']) {
      const at = t.indexOf(`create function ${name}(`);
      expect(at).toBeGreaterThan(-1);
      const body = t.slice(at, t.indexOf('$$;', at));
      expect(body).toContain('security invoker');
      expect(body).not.toContain('security definer');
      expect(body).toContain('(select private.is_account_member(c.account_id))');
      expect(body).toContain("raise exception 'not_signed_in'");
    }
  });

  test('a search blends the two lists by rank, not by two numbers that cannot be compared', () => {
    // Reciprocal Rank Fusion: 1/(k + rank) from each list, added. A cosine distance and a
    // ts_rank are not on the same scale and never will be, which is why ranks are blended.
    for (const name of ['public.find_chunks', 'public.find_ask_chunks']) {
      const at = t.indexOf(`create function ${name}(`);
      const body = t.slice(at, t.indexOf('$$;', at));
      expect(body).toContain('k constant real := 50');
      expect(body).toContain('coalesce(1.0 / (k + m.rank), 0.0) + coalesce(1.0 / (k + w.rank), 0.0)');
      expect(body).toContain('full outer join by_words w on w.id = m.id');
      // Over-fetch, because filters cut the lists down after the index has chosen.
      expect(body).toMatch(/reach integer := least\(lim \* 4/);
    }
  });

  test('a snippet is marked with the private characters, never with html', () => {
    // ts_headline defaults to <b> tags, and Postgres own manual says its output is not safe to
    // put in a page. The same rule find_notes has followed since 2026-11-21.
    const at = t.indexOf('create function public.find_chunks(');
    const body = t.slice(at, t.indexOf('$$;', at)).replace(/^\s*--.*$/gm, '');
    expect(body).toContain('private.highlight_options()');
    expect(body).not.toMatch(/<b>|<\/b>/);
  });

  // ---------------------------------------------------------------------------
  // The "a failure does not break the note" requirement, said in SQL.
  // ---------------------------------------------------------------------------
  test('a note that cannot be indexed is left completely alone', () => {
    const at = t.indexOf('create function public.fail_chunks(');
    const body = t.slice(at, t.indexOf('$$;', at));
    expect(body).toContain('set chunks_started_at = null');
    expect(body).not.toMatch(/status\s*=\s*'failed'/);
    expect(body).not.toMatch(/error_message\s*=/);
    expect(body).not.toMatch(/insert into/i);
  });

  test('claiming a note does not change its status either', () => {
    const at = t.indexOf('create function public.claim_chunks(');
    const body = t.slice(at, t.indexOf('$$;', at));
    expect(body).not.toMatch(/set status =/);
    expect(body).toContain("chunks_started_at > (pg_catalog.now() - interval '3 minutes')");
  });

  test('a set of passages is replaced in one step, so a half-built set never exists', () => {
    const at = t.indexOf('create function public.save_chunks(');
    const body = t.slice(at, t.indexOf('$$;', at));
    const deleted = body.indexOf('delete from public.chunks');
    const inserted = body.indexOf('insert into public.chunks');
    expect(deleted).toBeGreaterThan(-1);
    expect(inserted).toBeGreaterThan(deleted);
    // And it refuses when the lock has gone, which is what a re-transcribe does.
    expect(body).toContain('if not found or note.chunks_started_at is null then');
    expect(body).toContain("'embedding', 'openai'");
  });

  test('the backfill asks the database what is left, so it is resumable by construction', () => {
    const at = t.indexOf('create function public.notes_needing_chunks(');
    const body = t.slice(at, t.indexOf('$$;', at));
    expect(body).toContain('m.chunks_built_at is null');
    // A note built by another model is as good as not built: two models numbers do not mean
    // the same thing and cannot be compared.
    expect(body).toContain('m.chunks_model is distinct from p_model');
    // And a note somebody is working on right now is left to them.
    expect(body).toContain("m.chunks_started_at <= (pg_catalog.now() - interval '3 minutes')");
  });

  test('retranscribe throws the passages away, and puts the note back in the queue', () => {
    const at = t.indexOf('create or replace function public.retranscribe(');
    const body = t.slice(at, t.indexOf('$$;', at));
    expect(body).toContain('delete from public.chunks c where c.meeting_id = p_meeting_id');
    expect(body).toContain('chunks_built_at = null');
    expect(body).toContain('chunks_model = null');
    // And everything the 2026-12-10 definition already did, unchanged.
    for (const line of ['delete from public.mind_maps mm', 'mind_map_started_at = null', 'search_summary = null']) {
      expect(body).toContain(line);
    }
  });

  test('the four building doors are shut to the app, and the two reading doors are open to it', () => {
    for (const fn of [
      'claim_chunks(uuid)',
      'save_chunks(uuid, text, jsonb, numeric, numeric)',
      'fail_chunks(uuid, text)',
      'notes_needing_chunks(integer, text)',
      'record_search_cost(uuid, numeric, numeric)',
    ]) {
      const escaped = fn.replace(/[()[\]]/g, '\\$&');
      expect(t).toMatch(new RegExp(`revoke execute on function public\\.${escaped} from public, anon, authenticated`));
      expect(t).toMatch(new RegExp(`grant execute on function public\\.${escaped} to service_role`));
    }
    expect(t).toMatch(/grant execute on function public\.find_chunks\([\s\S]*?\) to authenticated/);
    expect(t).toMatch(/grant execute on function public\.find_ask_chunks\(extensions\.vector, text, integer\) to authenticated/);
  });

  test('nothing is granted to signed-out visitors, extension or not', () => {
    expect(t).not.toMatch(/grant [^;]* to anon/);
  });

  test('the limit on embedding is a row in the one table limits live in', () => {
    expect(t).toContain("('embed', 120, 400,");
    expect(t).toContain('on conflict (kind) do nothing');
  });

  test('every function pins the search path', () => {
    const definers = t.match(/security definer/g) ?? [];
    expect(definers.length).toBeGreaterThan(0);
    // The two search functions are `security invoker` and pin it too, so the count is higher.
    expect((t.match(/set search_path = ''/g) ?? []).length).toBeGreaterThanOrEqual(definers.length);
  });

  test('nothing in this migration drops a table or a column', () => {
    expect(t).not.toMatch(/\bdrop table\b/i);
    expect(t).not.toMatch(/\bdrop column\b/i);
    expect(t).not.toMatch(/\btruncate\b/i);
  });
});

/**
 * PROMPT 17: recording the people in the room with you.
 *
 * THE HABIT THIS SECTION EXISTS FOR, written down in docs/decisions.md on 2026-12-01 after a
 * browser recording sat at Queued for ever: "when a feature adds a source, the test is not 'does
 * it reach the pipeline' but 'does the pipeline finish it'." The functions that decide which
 * sources have audio keep their own lists, they are recreated by later migrations, and the NEWEST
 * definition is the one that runs. So these read the last one rather than any one.
 */
describe('a phone recording can be transcribed', () => {
  /** The body of the LAST definition of a function, which is the one the database will have. */
  function newest(name: string): string {
    const starts = [...sql.matchAll(new RegExp(`create (?:or replace )?function public\\.${name}\\(`, 'g'))];
    expect(starts.length).toBeGreaterThan(0);
    const from = starts[starts.length - 1].index ?? 0;
    const end = sql.indexOf('$$;', from);
    return sql.slice(from, end === -1 ? undefined : end);
  }

  test.each(['claim_transcription', 'retranscribe'])(
    'the newest %s counts a phone recording as having audio',
    (name) => {
      const body = newest(name);
      expect(body).toMatch(/not in \('upload', 'bot', 'browser', 'phone'\)/);
    },
  );

  /**
   * The same two functions must still accept every source they accepted before. Rewriting one of
   * these from memory has already dropped a clause once (`spoken_language = wanted`, noted in the
   * 2026-12-01 migration), so the list is checked whole rather than only for the new word.
   */
  test.each(['claim_transcription', 'retranscribe'])(
    'the newest %s did not lose a source on the way',
    (name) => {
      const body = newest(name);
      for (const source of ['upload', 'bot', 'browser', 'phone']) {
        expect(body).toContain(`'${source}'`);
      }
    },
  );

  /** Pasted text is still the only source with no audio, and still the only one refused. */
  test.each(['claim_transcription', 'retranscribe'])('the newest %s still refuses pasted text', (name) => {
    expect(newest(name)).toMatch(/raise exception 'no_audio'/);
  });

  /** Recreating retranscribe must not have dropped what prompt 16 put in it. */
  test('retranscribe still clears the passages a note is found by', () => {
    const body = newest('retranscribe');
    expect(body).toContain('delete from public.chunks');
    expect(body).toContain('chunks_built_at = null');
    expect(body).toContain('spoken_language = wanted');
  });

  test('the recordings table knows which kind each row is', () => {
    expect(sql).toMatch(
      /alter table public\.browser_recordings[\s\S]{0,200}add column if not exists kind text not null default 'browser'/,
    );
    expect(sql).toMatch(/check \(kind in \('browser', 'phone'\)\)/);
  });

  test('starting a recording takes the kind, and refuses one it does not know', () => {
    const body = newest('start_browser_recording');
    expect(body).toContain("p_kind text default 'browser'");
    expect(body).toMatch(/not in \('browser', 'phone'\)[\s\S]{0,80}raise exception 'bad_kind'/);
  });

  /**
   * The path rule from 2026-11-21 is the most security-sensitive thing this function does -- it
   * was written after a review found that `<mine>/<mine>/../../<yours>/<yours>/recording.m4a`
   * passed a prefix check. Recreating the function is exactly when it could be lost.
   */
  test('and it keeps every part of the path rule it had before', () => {
    const body = newest('start_browser_recording');
    expect(body).toContain("p_file_path ~ '(^|/)\\.{1,2}(/|$)'");
    expect(body).toContain("p_file_path like '%//%'");
    expect(body).toContain("p_file_path like '%\\\\%'");
    expect(body).toContain("p_file_path like '/%'");
    expect(body).toMatch(/raise exception 'bad_file_path'/);
  });

  test('and it still checks the monthly limit before a second is recorded', () => {
    expect(newest('start_browser_recording')).toContain('private.assert_under_limit(p_account_id)');
  });

  test('and it still refuses a recording with no consent on it', () => {
    expect(newest('start_browser_recording')).toMatch(/raise exception 'no_consent'/);
  });

  /**
   * create_note is deliberately untouched (docs/decisions.md, 2026-11-30): it has the project's
   * most security-sensitive check in it and a feature with its own door has no business editing
   * it. So it must STILL refuse a phone recording, which is what proves the door is the door.
   */
  test('create_note is still not a way to make a phone recording', () => {
    const body = newest('create_note');
    expect(body).toMatch(/p_source not in \('upload', 'text'\)/);
    expect(body).not.toContain("'phone'");
  });

  /** The bucket already allowed audio/*, so this round must not have widened it. */
  test('the recordings bucket was not widened for this', () => {
    const allows = [...sql.matchAll(/allowed_mime_types[\s\S]{0,120}?\]/g)].map((m) => m[0]);
    for (const line of allows) {
      expect(line).not.toContain('audio/mp4');
      expect(line).not.toContain('*/*');
    }
  });
});

/**
 * THE STAND-IN MUST NOT BE KINDER THAN THE REAL DATABASE.
 *
 * On 22 December the reminder sweep could not run at all: `reminders_due` promised
 * `returns table (email text)` and handed back auth.users.email, which Supabase declares as
 * varchar(255). Postgres refuses that outright. All 374 live database checks passed anyway,
 * because the stand-in auth.users declared the column as `text`.
 *
 * A test double that is more forgiving than the thing it stands for does not merely fail to
 * catch a bug -- it certifies the bug as fixed. These two checks keep the column honest.
 */
describe('the Supabase stand-ins match the real thing where it bites', () => {
  const standIns = fs.readFileSync(
    path.join(__dirname, '..', 'scripts', 'db-check', '01-supabase-stand-ins.sql'),
    'utf8',
  );

  test('auth.users.email is varchar(255), as Supabase really declares it', () => {
    const table = standIns.slice(
      standIns.indexOf('create table auth.users'),
      standIns.indexOf(');', standIns.indexOf('create table auth.users')),
    );
    // Column definitions only -- the comment above the column quotes `(email text)` as the
    // thing that broke, and matching prose instead of SQL is how a guard starts crying wolf.
    const columns = table
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('--'));
    expect(columns).toContain('email varchar(255) unique,');
    // The exact shape that hid the fault. `text` here makes every reminder check meaningless.
    expect(columns.some((line) => /^email\s+text\b/.test(line))).toBe(false);
  });

  test('reminders_due casts that column rather than promising it is already text', () => {
    const fix = fs.readFileSync(
      path.join(dir, '20261222100000_reminders_email_type.sql'),
      'utf8',
    );
    expect(fix).toMatch(/create or replace function public\.reminders_due/);
    expect(fix).toMatch(/u\.email::text/);
    // The declared column stays `text`; it is the SELECT that converts. Changing the promise
    // instead would push varchar(255) out to every caller.
    expect(fix).toMatch(/email text/);
  });
});

/**
 * Born locked (20270102100000).
 *
 * These read the migration as text. That is the weaker half on purpose: the strong half is
 * `npm run check:db` sections 43n to 43s, which build a real Postgres, sign somebody up with no
 * code, and then try every door. What a text test is good for is the handful of lines whose
 * absence would be catastrophic and silent, and which a behaviour check can only catch AFTER
 * somebody has already been hurt by it.
 */
describe('born locked migration', () => {
  const file = fs.readFileSync(path.join(dir, '20270102100000_born_locked.sql'), 'utf8');

  test('THE BACKFILL: every account that already exists is admitted', () => {
    // The fear, and the only line in this file that cannot be undone by a later migration
    // without somebody first being locked out of their own notes. It must also come BEFORE the
    // functions that can refuse, so there is no window in which an existing account is locked.
    const backfill = file.indexOf('update public.accounts set admitted_at');
    const firstGate = file.indexOf('not private.is_admitted');
    expect(backfill).toBeGreaterThan(-1);
    expect(file).toMatch(/admitted_at = coalesce\(admitted_at, created_at, now\(\)\)/);
    expect(backfill).toBeLessThan(firstGate);
  });

  test('it only adds things. It drops no table, column or row of data', () => {
    expect(file).not.toMatch(/drop table|drop column|delete from|truncate/i);
    // `drop constraint if exists` and `drop function` are how a CHECK list and a function body
    // are replaced in Postgres; neither loses data. Nothing else may drop.
    const drops = file.match(/drop \w+/gi) ?? [];
    for (const drop of drops) {
      expect(drop.toLowerCase()).toMatch(/^drop (constraint|function)$/);
    }
  });

  test('the gate no longer refuses anybody', () => {
    // The whole point. If this raise ever comes back, signing up with Google breaks again and
    // the only symptom is a sign-in that flashes and returns.
    expect(file).toContain('create or replace function public.handle_new_user()');
    expect(file).not.toMatch(/raise exception 'access_code_required'/);
  });

  test('all five enforcement points ask whether the account is admitted', () => {
    for (const fn of [
      'private.assert_under_limit',
      'private.chat_questions_left',
      'private.over_meeting_limit',
      'private.seats_allowed',
      'private.assert_bot_allowed',
    ]) {
      const body = file.slice(file.indexOf(`function ${fn}`));
      expect(body.slice(0, body.indexOf('$$;'))).toContain('private.is_admitted');
    }
  });

  test('the new doors are shut to signed-out visitors, and one is shut to the app as well', () => {
    expect(file).toContain('revoke execute on function public.am_admitted() from public, anon;');
    expect(file).toContain(
      'revoke execute on function public.admit_with_code(text) from public, anon;',
    );
    // validate_access_code is reached ONLY through the server function, because only that knows
    // the caller's IP -- which is the thing standing between it and unlimited code guessing.
    expect(file).toMatch(
      /revoke execute on function public\.validate_access_code\(text, text\)\s*\n?\s*from public, anon, authenticated;/,
    );
  });

  test('every function in it pins the search path', () => {
    const definers = file.match(/security definer/g) ?? [];
    const pinned = file.match(/set search_path = ''/g) ?? [];
    expect(pinned.length).toBeGreaterThanOrEqual(definers.length);
  });
});

describe('removed from a team is not locked out', () => {
  const file = fs.readFileSync(
    path.join(dir, '20270102120000_removed_from_a_team_is_not_locked_out.sql'),
    'utf8',
  );

  test('the fresh workspace is given an admitted_at at all', () => {
    // The whole bug was a three-column insert where a four-column one was needed. scripts/db-check
    // 43t proves the behaviour by removing somebody from a real team; this is the cheap guard that
    // runs in npm run check and would notice the column going missing again.
    expect(file).toContain('insert into public.accounts (owner_id, plan_id, admitted_at)');
  });

  test('it INHERITS admission rather than always granting it', () => {
    // "Always admitted" would have passed 43t just as well, and would have turned remove_member
    // into a way out of a locked account: a locked owner removes somebody and hands them an
    // admitted workspace of their own. Inheriting says what is meant -- they could use Gyan a
    // moment ago, so they still can -- and says nothing more.
    expect(file).toContain('private.is_admitted(my_account)');
  });

  test('nothing else about remove_member changed', () => {
    // A create-or-replace of a whole function is a chance to change more than was intended. Every
    // refusal the November version made must still be in this one.
    for (const refusal of [
      'not_signed_in',
      'not_owner',
      'cannot_remove_yourself',
      'not_a_member',
      'cannot_remove_owner',
      'no_free_plan',
    ]) {
      expect(file).toContain(refusal);
    }
    // And it still hands them a workspace rather than leaving them with none.
    expect(file).toContain("values (fresh_account, p_user_id, 'owner')");
    // THE NOTES STAY. Nothing in this file may touch the meetings table.
    expect(file).not.toContain('meetings');
  });

  test('the file says for itself who may call it', () => {
    // NOT because it has to. create or replace keeps the privileges a function already had, so
    // these two lines change nothing -- I claimed otherwise about a different grant earlier on
    // 2027-01-01 and was wrong. They are house style: every migration that defines a function
    // states who may call it, so nobody has to read four files backwards to find out.
    expect(file).toContain('revoke execute on function public.remove_member(uuid) from public, anon');
    expect(file).toContain('grant execute on function public.remove_member(uuid) to authenticated');
  });

  test('search_path is pinned on every security definer function', () => {
    const definers = file.match(/security definer/g) ?? [];
    const pinned = file.match(/set search_path = ''/g) ?? [];
    expect(pinned.length).toBeGreaterThanOrEqual(definers.length);
  });
});
