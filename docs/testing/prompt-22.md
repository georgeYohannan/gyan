# Prompt 22: Slack and Teams, the action item hub, reminders

Three things landed together:

1. **Post a summary into a channel.** Connect one Slack channel or one Microsoft Teams channel,
   see exactly what will be posted, and press Post. Or let it post by itself when a note is ready.
2. **The action item hub.** Every to-do from every note in one list, with filters, a tick box,
   and the ability to say who each one is for and when it is due.
3. **Reminder emails.** Gyan emails you about to-dos that are due soon or overdue, and once a
   week about everything open. Each person chooses their own, and every email has a way out.

This checklist takes about **forty-five minutes**. Part A is setup and is the slow bit; parts B
to F need nobody but you.

> **Your brief asked for this to be `prompt-20.md`.** That file already exists and holds the
> checklist for the player, highlights, share links and export, so this is `prompt-22.md` and
> nothing was overwritten.

---

## Part A — what you have to do before you can test (8 things)

Do these in order.

### 1. Make a Slack app (about five minutes, free)

You need a Slack workspace you can install an app into. A free personal one is fine for testing.

1. Go to **https://api.slack.com/apps** and press **Create New App** → **From scratch**.
2. Name it **gyan** and pick your test workspace.
3. In the left menu open **Incoming Webhooks** and turn **Activate Incoming Webhooks** on.
4. In the left menu open **OAuth & Permissions**. Under **Redirect URLs** press **Add New
   Redirect URL** and paste:

   Do not type it. Run this in the gyan folder and copy what it prints:

   ```
   echo "$(grep -m1 '^EXPO_PUBLIC_SUPABASE_URL=' .env.local | cut -d= -f2-)/functions/v1/channels-oauth"
   ```

   It prints one line that looks like
   `https://abcdefgh.supabase.co/functions/v1/channels-oauth`. **Check it starts with `https://`
   exactly once.** Press **Save URLs**.

   Keep that line. Step 3 needs the same one, character for character, and the whole connection
   turns on the two being identical.
5. In the left menu open **Basic Information** → **App Credentials**. You need two values from
   here: **Client ID** and **Client Secret** (press Show).

**You do NOT need to submit anything to Slack.** Slack's own distribution page says a review
applies only to being listed in their Marketplace, which gyan is not asking for.

### 2. Make the two random secrets

Run this once and keep the two lines it prints:

```
echo "CHANNEL_SECRET_KEY=$(openssl rand -base64 32)"
echo "CHANNEL_STATE_SECRET=$(openssl rand -base64 32)"
echo "REMINDER_TOKEN_SECRET=$(openssl rand -base64 32)"
```

**`CHANNEL_SECRET_KEY` is the only key in gyan that encrypts anything.** A connected channel's
address is stored encrypted with it, and it lives in Supabase's secrets rather than in the
database on purpose — so a copy of the database on its own decrypts to nothing. **If you lose
it, every connected channel has to be connected again, and nothing else breaks.**

### 3. Set five server secrets

```
npx supabase secrets set \
  SLACK_CLIENT_ID=... \
  SLACK_CLIENT_SECRET=... \
  CHANNEL_SECRET_KEY=... \
  CHANNEL_STATE_SECRET=... \
  REMINDER_TOKEN_SECRET=... \
  CHANNEL_REDIRECT_URI=<the line you kept from step 1.4>
```

**`CHANNEL_REDIRECT_URI` is the line you copied in step 1.4, whole and unchanged.** Paste it
after the `=` and nothing else — do not type `https://` in front of it, because it already has
one. If it ends up with two, Slack shows *"Something went wrong when authorizing gyan"* and names
a `redirect_uri` that did not match. gyan now catches this before sending you to Slack and says
which setting is wrong, but it cannot fix it for you: the address has to match the Slack app's
Redirect URL exactly, so repairing it quietly would just fail somewhere you could not see.

The redirect address must be **character for character** what you pasted into Slack in step 1.4.
If the two differ, Slack refuses with `bad_redirect_uri` and the screen just says it could not
connect — see "If something goes wrong" at the bottom for how to read the real reason.

**These six go into Supabase and nowhere else.** Run the command above as it is written. Do not
put any of them in `.env.local`, and above all do not paste the redirect address next to
`EXPO_PUBLIC_SUPABASE_URL` — that setting is the address the whole app talks to, so changing it
stops logging in from working, and the login screen can only say "Something went wrong. Please
try again." If that ever happens, open `.env.local` and check `EXPO_PUBLIC_SUPABASE_URL` appears
**once** and ends in `.supabase.co` with nothing after it.

### 4. Push the database

```
npx supabase db push --remote
```

**The `--remote` matters.** Without it the command pushes to a copy of Postgres on your own
laptop, prints *"Local database is up to date"*, and changes nothing in the project the app talks
to. This has caught us out before.

### 5. Deploy five server functions

Two of them need `--no-verify-jwt`, and they are the two that have to open without a login.

```
npx supabase functions deploy channels reminders summarize
npx supabase functions deploy channels-oauth --no-verify-jwt
npx supabase functions deploy unsubscribe --no-verify-jwt
```

`summarize` is in the list because it is what asks for an automatic post when a note is ready.
**Deploy every one.** A function you miss does not break loudly: the app asks for it, Supabase
says there is no such thing, and the screen shows the quiet "gyan could not do that just now"
message. On 2026-12-19 a missed function cost an afternoon for exactly this reason.

### 6. Make a Teams workflow (about three minutes)

Only if you want to test Teams as well as Slack. You need a Microsoft 365 account with Teams.

1. In Teams, open **Workflows** from the apps down the left.
2. Search for **"Send webhook alerts to a channel"**.
3. Pick the team and the channel you want notes posted into. Press **Save**.
4. **Copy the web address it gives you.** You will paste it into gyan in part C.

**The old way of doing this no longer exists.** Microsoft switched off Office 365 Connectors —
the "Incoming Webhook" every tutorial describes — between 18 and 22 May 2026. If you find an
older set of instructions, they will not work.

**The address will be a long one on `powerplatform.com`**, looking roughly like
`https://default<a-long-string>.d5.environment.api.powerplatform.com/powerautomate/...`. Older
tutorials show one on `logic.azure.com` instead; Microsoft moved these on 30 November 2025, and
gyan accepts either, because some tenants were never moved. Copy the whole thing, including
everything after the `?`.

### 7. Turn your own reminders on

In gyan: **Settings → Reminders**, and turn on **Remind me about to-dos due soon**. They start
off for everybody, so nothing arrives until you do this.

### 8. Switch the nightly sweep on (optional, and do it last)

Nothing in gyan runs on a timer unless you say so — the same decision the note tidy-up was given
in prompt 11, for the same reason: a job that emails your customers should be switched on by a
person, knowingly. Until you do this, reminders go out only when you ask for them by hand, which
is what part E does.

#### First, put the key somewhere a cron job can reach without writing it down

**This changed on 2026-12-22, and the old instruction was a real mistake of mine.** It told you to
paste the key straight into the job, like this:

```sql
'Authorization', 'Bearer <your secret key>'   -- DO NOT DO THIS
```

A cron job's command is stored as **plain text that anybody with dashboard access can read**, and
that key is the one that can email every one of your customers and delete every note in gyan. The
second security audit found it (`docs/security/audit-2.md`, finding S2).

Supabase has a place for exactly this. Run this **once**, in the SQL editor, with your real key:

```sql
select vault.create_secret('<your secret key>', 'gyan_service_key', 'For the gyan sweeps');
```

**If you have already made either cron job with the key pasted in, two things:** make the jobs
again using the form below, and then **rotate that key** in the dashboard, because it has been
sitting in a readable table.

#### Then make the job

**Supabase dashboard → Database → Cron**, new job, **every hour**:

```sql
select net.http_post(
  url := 'https://<your-project>.supabase.co/functions/v1/reminders',
  headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'Authorization', 'Bearer ' || (
      select decrypted_secret from vault.decrypted_secrets where name = 'gyan_service_key')),
  body := jsonb_build_object('kind', 'due_soon', 'confirm', true)
);
```

Add a second job the same way with `'kind', 'weekly'`. **Every hour, not every minute:** the
function works out whose local hour it is now, so running it hourly is what makes "8 am in your
zone" mean anything.

**Running it twice in the same hour is safe now, and it was not before 2026-12-22.** The sweep
used to decide who to email by one question — "is it their hour?" — with nothing asking whether
they had already had it, so a job that fired twice, or a job running while you also pressed the
button by hand, emailed everybody twice. It now checks what it has already sent (audit-2, finding
C1), and the mailbox has a real daily ceiling behind that (finding C2).

**If you only have ten minutes, do steps 1 to 5 and then just part B.**

---

## Part B — the one test that matters (5 minutes)

**A summary really lands in a Slack channel, and you saw it before it went.**

1. Open gyan and go to **Settings → Integrations**.
2. Scroll to **Post summaries to a channel** and press **Connect Slack**.
3. Slack asks which channel. Pick one. Press **Allow**.
4. You land back on Integrations. It should say **Posting to #whatever-you-picked**.
5. Open any finished note (one that says **Ready**).
6. Press **More** → **Post to a channel**.
7. Read the preview. Press **Post to #yourchannel**.
8. Go and look at Slack.

**What you should see:** the message in Slack has the note's title, the date and length, the
overview, the to-dos with who each is for, and a button reading **Open in gyan** that opens that
note.

**What to check beyond that:**

- The preview on screen and the message in Slack say the same thing. They are built by one piece
  of code on purpose, so if they differ, that is a real bug and worth telling me about.
- Press **Open in gyan** from Slack. It should take you to that note.
- Nothing was posted until you pressed the button. Open the sheet again and press **Cancel** —
  nothing new appears in Slack.

---

## Part C — Microsoft Teams (5 minutes, steps 9 to 13)

9. **Settings → Integrations**, find the **Microsoft Teams** panel.
10. Press **How do I get the address?** and read the four steps. They are the ones you followed
    in part A step 6.
11. First, paste something that is **not** a Teams address — `https://example.com/hello` will do
    — and press **Save**.

    **What you should see:** a refusal naming both what was expected and what arrived: *"gyan
    expected an address on powerplatform.com or logic.azure.com and got one on example.com."*
    The box keeps what you pasted, so you can look at it.

12. Now paste the real address from part A step 6, give it a name like **Sales channel**, and
    press **Save**.
13. Open a Ready note → **More** → **Post to a channel**. Now there are two choices. Pick
    **Microsoft Teams** and post.

**What to expect and not worry about:** in Teams the message shows under Microsoft's own
**Workflows** name rather than gyan's. That is Microsoft's rule for this kind of connection and
there is no setting for it. The alternative was an Azure app registration, an Azure Bot, a Teams
app package and a tenant admin's approval — weeks of work for a different avatar.

---

## Part D — the action item hub (10 minutes, steps 14 to 22)

14. Go to **Home**. Above your notes there should be a card reading something like **"7 things
    to do"**.

    **If there is no card at all**, that is correct and not a bug: it means no note of yours has
    an open to-do. Make one — record or paste a short note where somebody agrees to do something
    — and it will appear.

15. Press the card. You land on **Action items**.
16. Check the list really spans **more than one meeting**. Each row says which note it came from
    on its quiet second line.
17. Press the pills along the top: **Open**, **Mine**, **Due soon**, **Overdue**, **Done**. The
    list should narrow each time, and the web address should change with it.
18. **Press the back button.** You should land on the previous filter, not on an unfiltered list.
19. Tick something off. It should go immediately, not after a pause.
20. Press the **grey line under a to-do** (the one saying who it is for and when it is due).
    A panel opens.
21. Give it to somebody on your account, and give it a date. Press **Done**.

    **What to check:** if the meeting had somebody's name in it, the panel says *"In the meeting
    somebody said 'Priya'. That stays whatever you pick here."* The transcript is never rewritten
    — the real person is drawn over it, the same way speaker names work.

22. Press the **words** of a to-do. It should open that note.

**One thing that is deliberately NOT done, so you are not surprised:** if you write a note up
again under a different template, gyan keeps the owner and the date you typed — but only for a
to-do whose wording came back the same. If the AI words one differently the second time, it is a
new to-do and your owner and date are gone. Matching more loosely would quietly attach your due
date to a different promise, which is worse than losing it. It is written down in
`docs/decisions.md` and said in the help.

---

## Part E — reminders (10 minutes, steps 23 to 29)

23. **Settings → Reminders.** Both switches start **off**. That is deliberate: gyan does not
    begin emailing somebody because a feature shipped.
24. Read the line at the top: *"These are yours. Nobody else on your workspace is affected."*
    This is the only setting in this round that is not the account owner's.
25. Turn **Remind me about to-dos due soon** on. Pick an hour and your time zone.

    **For testing, these two have to agree with the clock.** A reminder goes out only in the
    hour you picked, read in the zone you picked, so for the rest of the day the sweep in step
    27 correctly finds nobody. Pick the zone in which it is **right now** 6 am, 8 am, midday or
    5 pm, and set the hour to match. Step 27 has a query that tells you which zone that is. In
    normal use this never comes up, because the sweep runs every hour on a timer and catches
    everybody's hour as it comes round.

26. Go to the hub and give a to-do a date **in the past**, so it is overdue.

    **It also has to be yours.** A reminder only ever covers a to-do with **you** as its owner,
    or one **nobody has claimed** on a note **you** made. An item owned by somebody else is
    their reminder, not yours. If you are not sure, set yourself as the owner in the hub while
    you are setting the date.
27. Now make the sweep run. First as a **dry run**, which sends nothing.

    **Which key:** Supabase dashboard → **Settings → API Keys**. Your project has **two** keys
    that both open everything, and gyan accepts **either**:

    - the **secret key**, starting `sb_secret_` — the one the dashboard shows you now;
    - the **legacy `service_role` key**, a long string starting `eyJ`, further down the same
      page. Supabase is retiring these in early 2027.

    Use whichever you can see. It is the master key either way — never put it in the app, in a
    file you commit, or in a message to anybody.

    > **`{"error":"not_allowed"}`?** That is the key being wrong, not the sweep. Check you
    > copied a key from **API Keys** and not the project URL or the publishable key, and that
    > nothing was cut off the end.

    ```
    curl -s -X POST \
      -H "Authorization: Bearer <your secret key>" \
      -H "Content-Type: application/json" \
      -d '{"kind":"due_soon"}' \
      https://<your-project>.supabase.co/functions/v1/reminders
    ```

    **What you should see:** something like `{"ok":true,"kind":"due_soon","considered":1,
    "sent":0,"failed":0,"dryRun":true}`. It looked, and it sent nothing.

    > **`considered` is 0?** The sweep looked and found nobody due. It is not an error, and
    > nothing was sent.
    >
    > Almost always this is the hour. **A reminder goes out only in the hour you picked, read in
    > the zone you picked** — so for 23 hours of the day the sweep correctly does nothing. gyan
    > offers four hours: 6 am, 8 am, midday and 5 pm.
    >
    > An earlier version of this checklist said "set your hour to the hour it is now", which you
    > cannot do — those four are the only choices. Instead, in Settings → Reminders pick the
    > **zone** in which it is currently one of those four hours, and set the hour to match. The
    > zone only decides which hour of your day email lands in, so changing it for a test costs
    > nothing. Run this in Supabase → **SQL Editor** to see which pairing is live:
    >
    > ```sql
    > select z.label as "zone to pick",
    >        extract(hour from (now() at time zone z.id))::int as "hour there now"
    > from (values
    >   ('UTC','UTC'),('Los Angeles','America/Los_Angeles'),('Denver','America/Denver'),
    >   ('Chicago','America/Chicago'),('New York','America/New_York'),('London','Europe/London'),
    >   ('Berlin','Europe/Berlin'),('Dubai','Asia/Dubai'),('India','Asia/Kolkata'),
    >   ('Singapore','Asia/Singapore'),('Sydney','Australia/Sydney')
    > ) as z(label, id)
    > where extract(hour from (now() at time zone z.id))::int in (6, 8, 12, 17)
    > order by 2;
    > ```
    >
    > If that returns nothing, no zone is at one of the four hours this minute. Wait and try
    > again — there is always one within the hour.

    **If it is still 0 after fixing the hour**, something else about the setup does not match.
    This query names which of the five conditions fails, for everybody with reminders on:

    ```sql
    select
      u.email,
      pr.reminder_due_soon                                   as "switch on?",
      pr.reminder_hour                                       as "hour picked",
      pr.reminder_zone                                       as "zone picked",
      extract(hour from (now() at time zone coalesce(
        (select pr.reminder_zone where exists (
           select 1 from pg_catalog.pg_timezone_names tz where tz.name = pr.reminder_zone)),
        'UTC')))::int                                        as "hour there now",
      (select count(*) from public.account_members am where am.user_id = pr.id)
                                                             as "workspaces",
      (select count(*)
         from public.account_members mine
         join public.meetings m on m.account_id = mine.account_id
         join public.action_items a on a.meeting_id = m.id
        where mine.user_id = pr.id and not a.done
          and (a.owner_user_id = pr.id
               or (a.owner_user_id is null and m.created_by = pr.id)))
                                                             as "open to-dos that are theirs",
      (select count(*)
         from public.account_members mine
         join public.meetings m on m.account_id = mine.account_id
         join public.action_items a on a.meeting_id = m.id
        where mine.user_id = pr.id and not a.done
          and (a.owner_user_id = pr.id
               or (a.owner_user_id is null and m.created_by = pr.id))
          and a.due_date is not null
          and a.due_date <= (now() at time zone 'UTC')::date
                            + (select r.due_soon_days from public.reminder_rules r limit 1))
                                                             as "...and due soon enough"
    from public.profiles pr
    join auth.users u on u.id = pr.id
    where pr.reminder_due_soon or pr.reminder_weekly
    order by u.email;
    ```

    Read it left to right. **No rows at all** means the switch in step 25 did not save.
    **"hour picked" different from "hour there now"** is the common one, above.
    **"open to-dos that are theirs" is 0** means the to-do is not yours: a reminder only covers
    a to-do with you as its owner, or one nobody has claimed on a note you made — set yourself
    as the owner in the hub. **"...and due soon enough" is 0** means it has no date, or a date
    further off than the `due_soon_days` setting.

    > **`{"ok":false,"error":"failed"}`?** Something inside the sweep stopped it. The answer now
    > also carries `stage` and `reason`, which say which part and why — read those out, they are
    > the whole diagnosis:
    >
    > - `"stage":"reading the list"` — the database refused. `reason` is its own words.
    >   `Could not find the function` means the database changes have not reached this project:
    >   run `npx supabase db push --remote` (step 21) and try again.
    >
    >   **`structure of query does not match function result type`** was a real bug in gyan,
    >   found on 22 December and fixed. The sweep could not run at all, for anybody. If you see
    >   it, you are missing the fix: run `npx supabase db push --remote` to pick up
    >   `20261222100000_reminders_email_type.sql`, then run the sweep again. Nothing of yours
    >   was wrong and nothing was lost — no reminder had been sent, because none could be.
    > - `"stage":"writing an email"` — the list came back but one person's email could not be
    >   built. `reason` is the kind of fault only; the function's logs in Supabase →
    >   **Edge Functions → reminders → Logs** have the same line.
    >
    > If you ran this **before 22 December** you will have seen a bare `failed` with nothing
    > else. That was a gap in gyan, not in your setup: the sweep knew why it had stopped and
    > threw the reason away. Redeploy with `npx supabase functions deploy reminders` and run it
    > again to see the real reason.

28. Now send it for real, by adding `"confirm":true`:

    ```
    curl -s -X POST \
      -H "Authorization: Bearer <your secret key>" \
      -H "Content-Type: application/json" \
      -d '{"kind":"due_soon","confirm":true}' \
      https://<your-project>.supabase.co/functions/v1/reminders
    ```

    **This command is the only thing that sends anything.** Nothing in gyan runs on a timer
    until you do part A step 8, which is deliberately last and deliberately yours. So there is
    no later moment at which the email turns up by itself -- if this command reports
    `"sent":0`, nothing was sent and nothing is queued.

    **Check `considered` and `sent` in the answer before you go looking in your inbox.** The
    one that matters is `"sent":1`. If it says `"considered":0,"sent":0`, go back to step 27:
    the hour and zone have to agree with the clock, and this command only ever sends for the
    hour it is run in.

29. **Check your email. It should already be there** -- the send happens while the command is
    running, not minutes later. It should list the overdue to-do, say how late it is, name the
    meeting it came from, and have a button reading **See them all in gyan**.

30. **Press "Turn reminders off" at the bottom of that email.**

    **What you should see:** a gyan page saying **Reminders are off**, with your name on it, and
    a line saying your notes and your account are unchanged. It happens on arrival — there is
    nothing to press.

31. Go back to **Settings → Reminders**. Both switches should now be off.

---

## Part F — the privacy setting (3 minutes, steps 32 to 34)

This is the one worth doing if you ever sell to anybody careful.

32. **Settings → Data and privacy**, and switch **off** whatever lets emails carry the summary.
33. Open a Ready note → **More** → **Post to a channel**.

    **What you should see:** the preview itself is now **shorter** — a title, a date and a link,
    and no overview and no to-dos — with a line under it explaining why. The preview shrinks
    rather than showing you one thing and posting another.

34. Post it, and look at Slack. The message should carry the title, the date and the link, and a
    line saying the workspace keeps what was said out of channels.

Run the reminder sweep again while this is off, and the email should say *how many* things are
waiting without naming any of them.

---

## Part G — the things only you can answer

1. **Is a channel post the right shape?** A posted message is readable by everybody in that
   channel, for ever, and **gyan cannot delete one** — a webhook has no such call. Does that
   match how you want customers using this?
2. **Does the Teams message look acceptable under Microsoft's "Workflows" name**, or is that
   enough of a problem to justify building a real Teams app later?
3. **Does the reminder email arrive at a useful time**, and does it say enough without being a
   wall? The cap is 20 to-dos per email and it is a row in `reminder_rules` you can change in the
   dashboard without a release.
4. **Is "Mine" the filter you reach for**, or is the hub really a list you read as a whole?

---

## If something goes wrong

| What you see | What it probably is |
|---|---|
| **Connect Slack does nothing, or says it could not start** | A secret from part A step 3 is missing. Run `npx supabase secrets list` and check all six are there. |
| **Slack sends you back and gyan says the sign-in did not look right** | `CHANNEL_STATE_SECRET` was changed between starting and finishing, or `channels-oauth` was deployed **without** `--no-verify-jwt`. |
| **Slack says "Something went wrong when authorizing gyan" and names a `redirect_uri`** | `CHANNEL_REDIRECT_URI` is wrong. Read the **Passed URI** in Slack's own error box — that is exactly what gyan sent. If it begins `https://https://`, the scheme is in there twice: set the secret again to the line from step 1.4, whole and unchanged. |
| **Slack sends you back and gyan says it could not finish** | The redirect address in the Slack app and `CHANNEL_REDIRECT_URI` are not identical. Supabase dashboard → Edge Functions → `channels-oauth` → Logs will show the real reason, one of `bad_redirect_uri`, `invalid_client_id` or `bad_client_secret`. |
| **"That channel is not connected"** on a note | The connection is on the **account**, not on you. If a teammate connected it and you are looking at a different account, that is why. |
| **The post goes, but nothing appears in Slack** | The webhook was deleted at the Slack end. Disconnect and connect again. gyan should say *"That channel no longer accepts posts from gyan"* rather than "try again" — tell me if it says the wrong one. |
| **A Teams address is refused that you are sure is right** | gyan accepts addresses on `powerplatform.com` and on `logic.azure.com`, and nothing else. Microsoft does not document where these live, so if they move again there is no page to check against — the refusal names the host it got, so send me that line and I will widen it. |
| **No card on Home** | Correct when nothing is open. An empty card saying "0 things to do" would take the space the notes go in. |
| **`considered: 0` from the reminder sweep** | Your chosen hour is not the hour it is now in your zone. The sweep is meant to be run every hour. |
| **The reminder email never arrives** | First read the answer the sweep gave you. `"sent":0` means it never tried, which is the hour (step 27), not the email. And nothing sends on a timer until part A step 8 is done, so waiting does not help — the command in step 28 is what sends. If it said `"sent":1` and still nothing came, check Supabase → Edge Functions → `reminders` → Logs. The mailbox caps at 1,000 a day, which you will not hit testing. |

---

**One thing to expect and not worry about:** the first time you post to Slack, the message may
take a second or two to appear. gyan waits for Slack to say it took the message before it says
Posted, so a slow Slack looks like a slow button rather than a lost post.
