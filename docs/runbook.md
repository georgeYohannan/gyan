# The runbook

**For: the founder, on a bad day.** Written to be followed while frightened, not read for
interest. Every instruction is a numbered step with the exact thing to type.

**Written 2026-12-23.**

If something is on fire right now, go straight to the box below.

---

## IF SOMETHING IS BROKEN RIGHT NOW

**1. Is it the website, or the database?**

Open `https://gyan.gyantechai.com`.

| What you see | What it is | Go to |
|---|---|---|
| Nothing loads at all, or an error page | The website | [Put the website back](#put-the-website-back-30-seconds) |
| The app loads but says "Something went wrong" | Usually the database | [When the database is the problem](#when-the-database-is-the-problem) |
| The app loads and one screen is wrong | A bug, not an outage | [Put the website back](#put-the-website-back-30-seconds) and tell me |
| It all works | Believe the site, not the alert | See [Alerts that are not emergencies](#alerts-that-are-not-emergencies) |

**2. Do the quickest safe thing first.** Putting the website back takes thirty seconds and cannot
lose anything. Do that before investigating.

**3. Do not touch the database to fix a website problem.** They are separate. A database restore
takes the whole thing offline and throws away everything that happened since the backup.

---

## Put the website back (30 seconds)

This is the one to know by heart. It is safe, it is fast, and it cannot lose any customer's work —
it only changes which already-built version of the website is being served.

```
1.  Open  https://expo.dev/projects/21f7db10-69e0-432f-a915-2e5df2dd3c54/hosting/deployments

    (That is the link `eas deploy` prints itself after every deploy. The long-hand
     route is expo.dev -> kygeorge -> gyan -> Hosting -> Deployments.)
```

**There is no command that lists deployments. The dashboard is the list.** This page used to say
`npx eas-cli@latest deploy:list`, and that command has never existed: the only hosting commands
are `deploy`, `deploy:alias` and `deploy:delete`. Checked against eas-cli 28.5.0 on 2026-12-30.
Step 3 below is correct and always was.

**If you cannot reach the dashboard:** the id of every version was printed by the `eas deploy`
command that made it, and step 8 of [Deploy a new version](#deploy-a-new-version) tells you to
write it down. Look there, or scroll back in your terminal.

You will see the deployments, newest first, each with an **id** like `or1170q9ix`.

```
2.  Find the newest one from BEFORE the problem started. Copy its id.

3.  npx eas-cli@latest deploy:alias --prod --id=PUT-THE-ID-HERE

4.  Open https://gyan.gyantechai.com and check.

5.  Tell me what broke, and roughly when.
```

**If step 4 still looks wrong, wait two minutes and look again before doing anything else.** On
23 December the deploy command said *"Promoted deployment to production"* and the live address
served the old version for several more minutes. That is normal. Doing it a second time does not
make it faster.

**Why this works:** every version of the website ever deployed is kept, unchanged, for 90 days.
Going back is not a rebuild — it is pointing the address at a version that already exists.

---

## Deploy a new version

Three stages. The point of three is that **the exact thing tested is the exact thing that goes
live** — stage 3 uploads nothing at all, it just points the live address at the version you
already checked.

### Why there are two builds of the same code

The database address is baked into the website while it is being built. So a website built against
the test database is permanently a test-database website and can never become the live one. There
is no way around this; it is how the builder works. The second build is not waste, and
`check:bundle` is what proves it came out right.

### Stage 1 — staging (uses the test database, costs nothing)

```
1.  npm run check

2.  EXPO_NO_DOTENV=1 \
    EXPO_PUBLIC_SUPABASE_URL=https://TEST-REF.supabase.co \
    EXPO_PUBLIC_SUPABASE_KEY=the-test-public-key \
    EXPO_PUBLIC_GYAN_ENVIRONMENT=staging \
    EXPO_PUBLIC_GYAN_TEST_TOOLS=0 \
    npx expo export -p web --clear

3.  node scripts/check-bundle.js test

4.  npx eas-cli@latest deploy --alias staging

5.  Open https://gyan--staging.expo.app and try the thing that changed.
```

Break whatever you like here. It is the test database, no customer is on it, and nothing you do
costs money worth thinking about.

### Stage 2 — the candidate (uses the LIVE database)

Same code, built again with the live settings. **Do not change any file between stage 1 and
stage 2.** If you change something, go back to stage 1.

```
6.  EXPO_NO_DOTENV=1 \
    EXPO_PUBLIC_SUPABASE_URL=https://PROD-REF.supabase.co \
    EXPO_PUBLIC_SUPABASE_KEY=the-live-public-key \
    EXPO_PUBLIC_GYAN_ENVIRONMENT=production \
    EXPO_PUBLIC_SENTRY_DSN=the-sentry-dsn \
    EXPO_PUBLIC_GYAN_TEST_TOOLS=0 \
    npx expo export -p web --clear

7.  node scripts/check-bundle.js prod        <-- STOP IF THIS FAILS

8.  npx eas-cli@latest deploy --alias next
```

Write down the **id** it prints. You need it in stage 3.

**`EXPO_PUBLIC_GYAN_TEST_TOOLS=0` was missing from this stage until 2026-12-30**, while stage 1 had
it. Step 7 checks that the builders-only switch is compiled out, so the gate would probably have
caught it -- but a production build should not depend on being caught. Both stages set it now.

**There is no command that lists deployments.** eas-cli 28.5.0 ships `deploy`, `deploy:alias` and
`deploy:alias:delete`, and nothing else, so the id above cannot be recovered from the terminal once
it scrolls away. If you lose it, the Hosting -> Deployments page in the Expo dashboard is the only
place it exists. `--json` on step 8 prints it as `identifier`, which is worth doing.

```
9.  node scripts/check-headers.js https://gyan--next.expo.app https://PROD-REF.supabase.co

10. node scripts/check-deployed.js https://gyan--next.expo.app

11. (nothing here -- see below. The live checks CANNOT pass against the candidate.)
```

**Step 11 used to say `GYAN_LIVE_URL=https://gyan--next.expo.app npm run e2e:live`, and that is a
test that cannot pass.** Found on 2026-12-31, the first time anybody ran it. The server functions
answer browsers from **one** origin, `GYAN_APP_URL`, which is `https://gyan.gyantechai.com`. Asked
directly, production returns `access-control-allow-origin` for that address and **nothing at all**
for `gyan--next.expo.app` or `gyan--staging.expo.app`. So on the candidate every
`functions.invoke` is thrown away by the browser, `notes.ts` swallows it and leaves the note
**Queued**, and the suite times out waiting for a summary that was never asked for. The build was
fine; the address could never work.

**Do not fix this by adding the alias to `GYAN_APP_URL`.** That widens production's CORS to a
preview address for ever, to make one test pass once.

So the live suite runs **after** stage 3, against the real domain:

```
11. (after step 12) GYAN_LIVE_URL=https://gyan.gyantechai.com npm run e2e:live
```

It needs `GYAN_LIVE_SUPABASE_URL` and `GYAN_LIVE_SUPABASE_SERVICE_KEY` as well, and the key is the
`sb_secret_...` one. **It signs up a real throwaway account in the live database and spends real
money** at Claude, so it is a deliberate act, not part of every deploy. The candidate is still
worth checking at steps 9 and 10 -- headers, policy, and every screen -- which need no login and
no function call.

Step 7 is the one that matters most. It reads the files that would be served and refuses if the
test database's address is in there, if the live one is missing, or if any secret key crept in.

**`--clear` is not optional, and this is why.** On 2026-12-30 stage 2 was built without it,
immediately after stage 1, with every setting on the command line correct. Step 7 **refused the
build**: the test project's address was in `entry-*.js` and `render.js`. The settings were right;
the bundler's cache was not. Stage 1 builds against the test database and leaves that result
cached, and stage 2 reuses part of it -- so the Supabase client pointed at production while the
**content security policy still named the test project**. A policy pinned to the wrong database is
a site that cannot talk to its own backend, and the only reason it was caught is that step 7 reads
the built files rather than the settings that made them. Building these two stages back to back is
the normal case, so assume the cache is dirty every time.

### Stage 3 — make it live

```
12. npx eas-cli@latest deploy:alias --prod --id=THE-ID-FROM-STEP-8

13. node scripts/check-headers.js https://gyan.gyantechai.com https://PROD-REF.supabase.co

14. node scripts/check-deployed.js https://gyan.gyantechai.com

15. Open https://gyan.gyantechai.com and look at it yourself.
```

Nothing is uploaded in step 12. It points the live address at the version you tested in stage 2.

**If step 15 looks wrong: [Put the website back](#put-the-website-back-30-seconds).** Do that
first and work out why afterwards.

---

## Change the database

**Read this whole section before you start.** This is the half that a thirty-second rollback does
not cover. There is no "put it back" for a database change — undoing one means a restore, and a
restore takes the whole thing offline and throws away everything customers did since the backup.

That is why there are three gates and why the last one makes you type a sentence you have to mean.

### Gate 1 — on your own computer, free, about two minutes

```
1.  npm run check:db
```

This builds a brand new empty database on your machine, applies every file in order, and runs 411
checks on the rules. It needs Docker running. **This is the gate that catches a file that will not
apply to an empty database — which is exactly what the live one was on day one.**

### Gate 2 — the test project

```
2.  node scripts/db-push.js test --check     (shows you what would go, changes nothing)
3.  npm run db:push:test
4.  Use the app against https://gyan--staging.expo.app and check the thing that changed.
```

### Before gate 3: take the backup yourself, because nobody else is taking one

**Gate 3 step 5 says "check today's backup exists". On the free Supabase plan there is no such
thing.** Supabase's own pricing page lists *"Automatic backups: Not included"* for Free, and their
backups guide tells free projects to export by hand. `docs/launch-checklist.md` Part 1 has the
table. So before an irreversible change, **make the backup that does not otherwise exist.**

The CLI needs the project ref and the database password. Put the password in a shell variable
rather than typing it into the command, so it does not sit in your shell history:

```
read -s PGPW            # type the live database password, press enter, nothing is echoed
DAY=$(date +%Y-%m-%d)
REF=<the live project ref>

npx supabase@latest db dump --remote=$REF -p "$PGPW" -f gyan-prod-schema-$DAY.sql
npx supabase@latest db dump --remote=$REF -p "$PGPW" --data-only --use-copy -f gyan-prod-data-$DAY.sql
```

**Check the files are not empty** before you trust them:

```
wc -l gyan-prod-schema-$DAY.sql gyan-prod-data-$DAY.sql
```

**Put them somewhere that is not this computer.** A backup on the same machine as everything else
is not a backup. And **never commit them** — a data dump holds every customer's rows.

**THIS DOES NOT BACK UP THE RECORDINGS.** Supabase's own words: *"Database backups do not include
objects you store via the Storage API."* Every recording and upload lives in the `notes-files`
bucket, and no Supabase backup on any plan contains them. That is what the separate recordings
backup is for — see "The recordings, which Supabase does not back up".

**The better answer, when there are real customers:** put the live project on Pro, which takes a
daily backup and keeps it for seven days. Then this section becomes a belt-and-braces step rather
than the only one.

### Gate 3 — the live project

```
5.  Check today's backup exists. See "Check the backup" below. WRITE DOWN ITS TIME.

6.  node scripts/db-push.js prod --check     (shows you what would go, changes nothing)

7.  Read what it printed. Read the Target line. It must say the LIVE project's id.

8.  GYAN_I_MEAN_PRODUCTION=1 node scripts/db-push.js prod --go
```

**About that Target line.** Supabase labels every project's only environment `production`, so the
*test* project's line also says `production`. The word tells you nothing. **The project id is the
only thing that identifies which one you are pointed at.** The script checks this for you and
refuses if it does not match, but read it anyway.

### After gate 3: prove the push did what it said

Run these in the SQL editor **on the live project**, straight after the push. They take a second
and they answer the only two questions that matter.

```sql
-- 1. NOBODY IS LOCKED OUT. This is the fear, and it is answerable in one line.
--    20270102100000 adds accounts.admitted_at and backfills it in the same statement, so every
--    account that already existed must come out admitted. `locked` must be 0.
select count(*) filter (where admitted_at is null) as locked,
       count(*)                                    as total
from public.accounts;
```

If `locked` is anything but 0, **stop and say so** before anybody signs in. Those people will meet
the code screen. `docs/runbook.md` → "When somebody cannot use Gyan and has no idea why" has the
one line that admits an account by hand.

```sql
-- 2. The new doors exist. Missing names mean a file did not apply.
select proname from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and proname in ('admit_with_code', 'am_admitted', 'admin_list_locked',
                  'validate_access_code', 'redeem_grant_code', 'remove_member')
order by proname;
```

Six rows. Fewer means a migration did not land, and the push's own output will say which.

```sql
-- 3. Is sign-up open or closed on THIS project? A row, not a release. Decide it deliberately.
select kind, switched_on from public.security_settings where kind = 'invite_required';
```

---

## When the database is the problem

### First: is it actually broken, or just unreachable?

```
1.  Open https://supabase.com/dashboard and look at the live project.
2.  Is it paused? (It should never be — the paid plan prevents that.)
3.  Is there an incident on https://status.supabase.com ?
```

If Supabase is having an incident, there is nothing to do but wait and tell customers. Do not
restore anything.

### Restore from a backup — the last resort

**Read all of this before doing any of it.**

**What a restore costs you:**

- **The whole project goes offline while it runs.** How long depends on the size of the database.
- **Everything that happened after the backup is gone.** Every note anybody made this morning.
- **The recordings do not come back.** Supabase say so themselves: *"Database backups do not
  include objects you store via the Storage API."* A restore brings back the row saying a
  recording exists and leaves the recording deleted. That is what the separate recordings backup
  below is for, and restoring those is a separate job.

**The steps:**

```
1.  STOP MAKING IT WORSE. If a script or a migration is running, stop it.

2.  Decide what you are actually trying to get back, and from when.
    A restore replaces everything. "Undo one deleted note" and "go back to last night"
    are the same action with the same cost.

3.  RESTORE INTO A NEW PROJECT FIRST, NOT OVER THE LIVE ONE.
    Supabase say this in so many words: "To preserve your current data, restore to a
    new project first." Then copy out only the rows you actually wanted.
    Restoring in place throws away everything since the restore point.

4.  Dashboard -> Database -> Backups. Pick the closest backup made BEFORE
    the moment things went wrong.

5.  Wait. The project is unreachable while this happens.

6.  Afterwards, by hand:
      - reset any custom database role passwords (backups do not carry them)
      - re-create any replication subscriptions
    Realtime's own slot is handled for you.

7.  The recordings are still not back. See "Put a recording back" below.
```

### What the plan actually gives you

| | |
|---|---|
| How often | **Once a day**, automatically |
| Kept for | **7 days** |
| Covers | The database: notes, summaries, accounts, settings |
| Does NOT cover | **The recordings and uploaded files.** Every one of them. |
| Downloadable | Yes on the paid plan (not on free) |

**Point-in-Time Recovery is not switched on**, deliberately. It costs $100/month and Supabase
recommend it *"if you expect your database size to be > 4 GB"*. Gyan is nowhere near that. It
would let you go back to any minute rather than to last night, with about two minutes of worst-case
loss. **Worth buying the day you take money from somebody.** Note that switching it on **stops**
the daily backups rather than adding to them.

---

## Before any scheduled job will work

**Three things have to exist in a project before a single `cron.schedule` line in this runbook
does anything, and none of them is created by Gyan's own database files.** They are set up by
hand, once per project, and the test project and the live project are separate — doing it in one
does nothing for the other.

If you run the check below and get

```
ERROR:  42P01: relation "cron.job" does not exist
```

that is not a broken query. It is this project telling you the first of the three is missing.

| What | Where | Why |
|---|---|---|
| **`pg_cron` extension** | Dashboard → Database → Extensions → search `pg_cron` → enable | This is what makes `cron.job` and `cron.schedule` exist at all. Without it there is no scheduler. |
| **`pg_net` extension** | Same page, search `pg_net` → enable | Every job below is `net.http_post(...)` — one of Gyan's server functions, called over HTTP. Without it the job exists and fails every night. |
| **A Vault secret named `gyan_service_key`** | Dashboard → Project Settings → Vault → New secret | Holds that project's **service role key**. Every job reads the key from here rather than carrying it in the job's own text, because a cron job's command is plain text anybody with dashboard access can read. |

Check all three at once:

```sql
-- 1 and 2: are the extensions on? Two rows means yes.
select extname from pg_extension where extname in ('pg_cron', 'pg_net');

-- 3: is the key there? One row means yes. It does NOT print the key.
select name from vault.secrets where name = 'gyan_service_key';
```

**None of this is urgent and nothing below is load-bearing.** Every limit in Gyan is correct
without a single scheduled job — see the two sections below, which each say so in their own
words. Jobs send emails and copy files. They do not decide what anybody is allowed to do.

---

## The recordings, which Supabase does not back up

This is the gap that `docs/launch-checklist.md` called the only item on the whole list that cannot
be fixed afterwards. It is now filled, and here is how to check it and how to use it.

### Check the backup

Run this in the Supabase SQL editor on the live project:

```sql
select * from private.backup_health();
```

You get six numbers. The ones to look at:

- **`files_waiting`** — how many recordings have no copy yet. **A small number is fine** (today's
  new ones, which tonight's run will take). A number that grows every day means it has stopped
  working.
- **`last_copy_at`** — when it last copied anything. **If this is more than two days ago,
  something is wrong.**

### Make it run

**It runs nightly ONLY IF the cron job below exists. Check before you believe it.**

**If this query says `relation "cron.job" does not exist`, read "Before any scheduled job will
work" above first** — `pg_cron` is not turned on in this project, and nothing here can work until
it is.

```sql
select jobname, schedule, active from cron.job;
```

There should be a row called `gyan-backup-files-nightly`. **On 31 December there was not**, in
either project: nothing in the database files creates that job and no checklist asked for it, so
"it runs on its own, nightly" was written here on 23 December and was never true of anywhere. If
the row is missing, make it -- the key is read from the Vault each night rather than written into
the job, because a cron job's command is plain text anybody with dashboard access can read
(audit-2, finding S2):

```sql
select cron.schedule(
  'gyan-backup-files-nightly',
  '17 3 * * *',
  $$
  select net.http_post(
    url := 'https://adotbrpocokagswkekur.supabase.co/functions/v1/backup-files',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets where name = 'gyan_service_key')),
    body := '{"confirm": true}'::jsonb,
    timeout_milliseconds := 300000
  );
  $$
);
```

To make it run now, by hand, from the SQL editor -- the same statement with `body` set to `'{}'`
reports what it WOULD copy and copies nothing:

```
Supabase dashboard -> Edge Functions -> backup-files -> and send:
  {"confirm": true}
```

**Which key.** `gyan-prod` is new enough that the functions hold a `sb_secret_...` key, not the
legacy `service_role` JWT the dashboard still shows under Legacy API keys. Both look equally
plausible and one of them is refused with `not_allowed` and no clue as to why; this cost an
evening on 31 December. Project Settings -> API Keys -> **Secret keys**, the one named `default`.

Sending `{}` instead tells you what it *would* do and copies nothing.

### Put a recording back

There is deliberately **no button for this**. Restoring a file is a thing a person does on purpose
after reading, not something a nightly job can do.

```
1.  Open the Cloudflare R2 bucket.
2.  Find the file. The path is the same as it was in Supabase:
    notes-files/<account>/<note>/<file>
3.  Download it.
4.  Upload it into the Supabase notes-files bucket at the SAME path.
5.  Open the note in Gyan. The player will work again.
```

---

## When something breaks and nobody has told you

Sentry emails you. If you get one:

```
1.  Open the email. It says which screen, and what the error was.
2.  Open https://gyan.gyantechai.com and see if you can make it happen.
3.  If customers are affected: Put the website back (30 seconds). Then tell me.
4.  If it is one person and one screen: tell me, and nothing else.
```

**What Sentry never sees, so do not go looking for it there:** nobody's transcript, summary, chat
question or email address, and never a share link. Gyan sends the *shape* of the address —
`/note/[id]`, never the actual note. That is on purpose: a share link's characters **are** the
password to somebody's meeting, and sending them would put live ones in a third party's logs.

**The phones are not watched.** Only the website and the server functions are. Doing phones
properly needs a package with native code in it, every phone build has to be remade, and it stops
working in the way the app is run day to day — and a native package has already taken a screen down
on both phones once here. It is a separate job with its own risk, and it is on the open list below.

### The alert rule itself, and how to prove it still works

**Set up and proved on 30 December 2026**, by sending a real error and receiving a real email.
Until that day the alert had never been received by anybody, which is a belief rather than an alert.

The rule lives in Sentry under **Monitors -> Alerts**. What it is set to, and why each part matters:

| Setting | Value | Why |
|---|---|---|
| Source | Alert on all issues in selected projects | The Gyan project, id `4512658598068224` |
| Filter Issues | `production` | Keeps laptop and staging noise out of your inbox |
| WHEN | **A new issue is created**, and nothing else | The other triggers email you when *you* resolve something |
| IF | empty | The environment filter above is already doing the filtering |
| THEN | Notify on preferred channel -> Member -> you | **A rule with no action saves happily and does nothing** |
| Throttling | Get notified on every trigger | Turn this down only once there is real traffic |

**Two things that look like a broken alarm but are not:**

1. **The same error twice does not email you twice.** Sentry groups identical errors into one
   *issue*, and the rule fires on a *new* issue. A repeat of something already reported is silent
   on purpose. So a test error must carry a word that has never been sent before, or it vanishes
   into the previous issue and the alarm looks dead when it is working perfectly.
2. **`production` is case-sensitive.** `Production` is a different environment and would not match.

**To prove the alarm still works**, ask me to send a deliberate test error. Expect an email within a
couple of minutes. If one does not come, the fault is almost always one of three settings rather
than the code -- the THEN action is empty, the rule is on the wrong project, or your own Sentry
notification settings have email switched off for alerts. The event itself will be in Sentry
regardless, so open the issue there first: if the event is present and the email is not, the rule
is the problem and the reporting is fine.

**What would make this go quiet without telling you:** a deploy that forgets
`EXPO_PUBLIC_GYAN_ENVIRONMENT=production` from stage 2 above. The website would then tag its errors
`web` instead of `production`, every one of them would be excluded by the filter, and nothing
anywhere would complain. `scripts/check-bundle.js` does not check this yet.

### Alerts that are not emergencies

| What you see | What it is |
|---|---|
| "Too many tries. Wait a few minutes." | Supabase refuses a second confirmation email to the same address inside 60 seconds. **Not a fault.** |
| No sign-up emails for an hour | The project may send 30 auth emails an hour. **Not a fault.** |
| A 429 from a vendor | A rate limit, working. **Not a fault.** |
| `files_waiting` is a few dozen | Tonight's backup run has not happened yet. **Fine.** |

---

## Keeping an eye on the bill

**What is set up for you:** Supabase's spend cap (on by default on the paid plan), and Expo's
usage budget.

**What only you can set, by hand, in each vendor's own console:**

| Vendor | Where |
|---|---|
| Anthropic (Claude) | console.anthropic.com -> Settings -> Limits |
| OpenAI | platform.openai.com -> Settings -> Limits |
| Deepgram | console.deepgram.com -> Settings -> Billing |
| Recall (meeting bot) | Their dashboard |

**What to set them to.** The most expensive hour of meeting Gyan can possibly buy is about
**$2.09** with everything used once. The limits inside Gyan bound a single account at roughly
**$34 an hour** at the very worst. So set an alert somewhere above the first number and below the
second — a monthly alert at **$50** will tell you something odd is happening long before it
matters.

---

## What is still not covered, said plainly

A runbook that only listed solved problems would be the whole problem with runbooks.

1. **The phones are not watched for errors.** See above. Needs `@sentry/react-native` and a fresh
   build of both apps.
2. **Nobody here has ever run a restore.** The steps above are read off Supabase's own pages and
   are correct as far as reading goes. **A backup nobody has restored is a belief, not a backup.**
   Rehearse it once into a throwaway project before you need it.
3. **Gyan cannot take money.** There is no payments SDK and no webhook. Upgrade is greyed out.
4. **DKIM is not set up** on gyantechai.com. Email still passes its checks because SPF does, so
   this is not a hole anybody can walk through — it is the difference between landing in the inbox
   and landing nowhere. A DNS change and an afternoon.
5. **A fuller set of live checks.** `npm run e2e:live` is about twenty checks. The ~1,300 local
   ones cannot run against the live site: they work by answering every network call with invented
   data, which is what makes them free and repeatable. Making them run live would mean rewriting
   all of them, paying for AI on every run, and writing test rows into the live database. If that
   is ever wanted, it is its own round.

---

## Warning people before a free plan ends

**READ THIS FIRST, because it is the opposite of every other sweep in this runbook: nothing here
is load-bearing.** A free plan grant ends because its end date passed, and
`private.entitlement` reads that date every single time it is asked. So the limits go back to
Free at the right moment whether or not anything below exists.

**If you never create this cron job, nobody loses anything and every limit is still exactly
right.** The only thing that does not happen is the warning email. That is deliberate: the
recordings backup above spent over a week copying nothing because its job was never created, and
nothing that matters is built on top of a hand-made job again.

### What it does

Two emails per grant, and no more: one **7 days before** it ends, and one **on the morning it
ends**. Which warnings have gone out is kept on the grant itself (`plan_grants.warned_days`) and
written only **after** a send succeeds — so a send that fails is tried again tomorrow rather than
counted as done.

The email says the two things somebody reading "your plan is ending" actually needs: **nothing is
deleted**, and **nobody is removed**. Every note stays readable, searchable, exportable and
shareable, and everybody on the account keeps their login.

### See what it would do, without sending anything

It is a **dry run unless you confirm**, like the retention sweep and the recordings backup.

```sh
curl -s -X POST \
  "https://<project-ref>.supabase.co/functions/v1/grants" \
  -H "Authorization: Bearer $SERVICE_KEY" \
  -H "Content-Type: application/json" \
  -d '{}'
```

It answers `{"ok":true,"dryRun":true,"wouldWarn":0}`. Nothing was sent.

### Make it run

**First read "Before any scheduled job will work" above.** If the query below answers
`relation "cron.job" does not exist`, `pg_cron` is not turned on in this project — which is the
normal state of a fresh Supabase project, and was the state of the test project on 1 January.

```sql
select jobname, schedule, active from cron.job;
```

There should be a row called `gyan-grant-warnings-daily`. If it is missing, make it — the key is
read from the Vault rather than written into the job, for the same reason as the backup above: a
cron job's command is plain text anybody with dashboard access can read.

```sql
select cron.schedule(
  'gyan-grant-warnings-daily',
  '0 9 * * *',
  $$
  select net.http_post(
    url := 'https://adotbrpocokagswkekur.supabase.co/functions/v1/grants',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets where name = 'gyan_service_key')),
    body := '{"confirm": true}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);
```

**Nine in the morning, not three.** Unlike the backup, this one puts something in somebody's
inbox, and an email timestamped 3am reads as a machine having a problem.

**Change the project ref** if you are setting this up on the test project.

---

## When Continue with Google does not sign anybody in

**First, get the real reason, because there is only one plain sentence on screen and it covers
several different causes.** Open the browser's developer tools (F12), go to **Console**, and
press Continue with Google. A line appears:

```
[gyan] Google sent you back with: <the real reason>
```

That line is the whole diagnosis. The same reason is in the Supabase dashboard under
**Logs -> Auth** if you would rather not open a console.

### `server_error Unable to exchange external code: 4/0A...`

**This is a credentials problem between Supabase and Google. Nothing in Gyan is wrong, and no
amount of redeploying will help.** It cost an evening on 2 January 2027 before anybody looked at
the raw text, which is why the console line above now exists.

What it means, in order:

1. Supabase sent the person to Google. **Google accepted it** -- so the Client ID is right and
   the callback address is registered. Google checks both of those before it shows a sign-in
   page at all; if either were wrong, the person would be stopped on Google's own screen and
   never come back.
2. They signed in. Google sent back a one-time code, the `4/0A...` in the message.
3. Supabase called Google to swap that code for an identity, using its **Client Secret**.
4. Google refused that call.

Only one credential is used in step 3 and not in step 1. **The Client Secret stored in Supabase
does not match the one in Google Cloud.**

**The fix.** Google Cloud Console -> APIs & Services -> Credentials -> the OAuth 2.0 **Web**
client. Under Client secrets, add one and copy it -- Google shows a secret once, so if the
original is lost, make a new one. Then Supabase -> the right project -> Authentication ->
Providers -> Google -> paste the Client ID and Secret -> Save.

**Two things that catch people here.** Test and live are separate Supabase projects with separate
provider settings, so fixing one does not fix the other -- and if both use the same Google
client, **add** a second secret rather than replacing the first, or you break whichever project
you did not update. And a secret pasted with a stray space, or truncated, fails in exactly this
way.

### Other reasons that line can carry

| What it says | What it is |
|---|---|
| `access_denied` | They pressed Cancel on Google's screen. Not a fault. |
| `redirect_to` or an address Gyan does not expect | The address the app came from is not in Supabase -> Authentication -> URL Configuration -> **Redirect URLs**. Add it. `localhost` has to be there too, for testing. |
| `Database error saving new user` | A real fault in `public.handle_new_user`. Run `npm run check:db` -- section 43 builds a database and signs people up for real. |
| Nothing at all, and the sign-in simply works | There is no problem. |

**What is NOT the cause, since 2 January:** an access code held against the wrong email address.
The code is no longer tied to a typed address at all. If the raw line mentions codes, something
has been put back that was deliberately removed -- see `docs/decisions.md` for that date.

---

## Clearing throwaway test accounts out of the admin screen

Accounts made while proving something works do not disappear on their own. They show up in the
**Waiting for a code** panel and the live-grants panel on the admin screen, and they hold uses of
whatever code made them, which makes a real code look more spent than it is.

Every one made by an agent checking behaviour is at `@example.com`, which is the reserved domain
for exactly this and can never be a real person's address.

**Look before you delete. Always run the select first:**

```sql
-- WHO would go. Read this list before running anything below it.
select u.id, u.email, u.created_at, a.id as account_id, p.name as plan
from auth.users u
left join public.accounts a on a.owner_id = u.id
left join public.plans p on p.id = a.plan_id
where u.email like '%@example.com'
order by u.created_at;
```

**Check nothing of yours is in that list.** If any address there is a real person, stop: narrow the
`where` to the exact addresses instead of the pattern.

**Then, and only then:**

```sql
-- Deleting the login deletes the profile, the workspace, and everything on it, by cascade.
-- THERE IS NO UNDO AND NO BACKUP OF THIS. That is acceptable for an @example.com probe account
-- and is never acceptable for anything else.
delete from auth.users where email like '%@example.com';
```

**What this does NOT do: it does not give back the code uses they spent.** `uses_used` stays where
it is, deliberately — a count that went down when a row was deleted would be a count nobody could
trust. If a code is short of uses because of probe accounts, make a new code rather than editing
that number.

**The Supabase dashboard does the same job** under Authentication → Users, one at a time, which is
slower and harder to get wrong. Prefer it when the list is short.

**Known leftovers as of 2027-01-02**, all mine, on the **test** project: `gate-probe-1798833093507`,
`pro-probe-1798840841`, `goog-code-1798845388`, `goog-shape-1798845388` and
`locked-probe-1798845280`, each `@example.com`. Between them they hold one use of
`GYAN-OLDREVIEW1` and two of `GYAN-EXAMPLE123`.

---

## When somebody cannot use Gyan and has no idea why

The screen says **"One last step — enter your access code"** to somebody who has never been sent a
code and was using Gyan perfectly well yesterday.

**What it means.** Their workspace is locked: `public.accounts.admitted_at` is null. Nothing else
locks an account, and **the invite-only switch makes no difference** — `private.is_admitted` and
`public.am_admitted` read that one column and never look at `security_settings`. That is deliberate
(switching the gate off must not admit a queue of strangers in one go) but it means a locked account
stays locked whatever the switch says.

**Who it has happened to.** One cause is known and was fixed on 2027-01-01:

| Cause | Fixed by | Still possible? |
|---|---|---|
| **You took them off your team.** `remove_member` hands the removed person a fresh workspace so they are not left belonging to nothing, and until `20270102120000` that workspace came out locked. | `20270102120000_removed_from_a_team_is_not_locked_out.sql` | No, once that migration is pushed |
| They signed up while sign-up was closed and never used a code. | nothing to fix; this is the gate working | Yes, by design |

**Check which it is:**

```sql
-- Locked workspaces, and who owns each one.
select u.email, a.id, a.created_at, a.admitted_at
from public.accounts a
join auth.users u on u.id = a.owner_id
where a.admitted_at is null;
```

The admin screen shows the same thing, in the **Waiting for a code** panel.

**To let somebody in**, the ordinary way is to send them an access code, which they type on that
screen. To do it by hand:

```sql
-- Admit one workspace. Put the owner's address in.
update public.accounts set admitted_at = now()
where owner_id = (select id from auth.users where email = 'them@example.com')
  and admitted_at is null;
```

**Do not admit every locked account at once** to clear a backlog. With sign-up closed, that list is
everybody who arrived without a code, which is exactly who the gate was there to stop.

**What it looks like from their side**, so it is recognisable in a support message: they can sign
in, the app opens, and then it asks for a code instead of showing Home. They are not locked out of
their *login* and nothing of theirs is gone.

---

## Opening and closing sign-up

Sign-up is closed by one row, in one table, **per project**. There is no code change and no new
build, which is the whole point of it living there.

```sql
-- Who can sign up right now?
select kind, switched_on, description from public.security_settings
where kind in ('invite_required', 'grant_box_on_phones');

-- Close the door: from now on, a code is needed to finish signing up.
update public.security_settings set switched_on = true where kind = 'invite_required';

-- Open it again.
update public.security_settings set switched_on = false where kind = 'invite_required';
```

**Closing the door locks nobody out who already has an account.** The gate runs when an account
is created and never again for somebody who already has one.

**What closing it actually does, since 2 January.** It no longer REFUSES anybody. An account
made with no code is created and left **locked**: it can sign in and can do nothing -- no notes,
no recording, no chat, no bot, no team -- until a code is typed on the screen the app puts in
front of everything else. That change is what makes "type a code, press Continue with Google"
possible at all; `docs/decisions.md` (2027-01-02) says why, and what it costs.

**So while the door is closed, watch the "Waiting for a code" panel** at the bottom of the admin
screen. Anybody with a Google account can leave a locked, empty account behind. They can do
nothing with it, but they are not nothing: if that list grows in a way you did not expect,
somebody has found the sign-up page.

```sql
-- The same list, without opening the app.
select a.id, u.email, a.created_at
from public.accounts a join auth.users u on u.id = a.owner_id
where a.admitted_at is null
order by a.created_at desc;
```

**Removing one is a dashboard job, deliberately.** Deleting an account means deleting an
`auth.users` row, which needs the service key, and the app is not given a door that can delete
people. Authentication -> Users in the Supabase dashboard.

**Before you close it, make a reviewer code and put it in the review notes.** See
`docs/store/submission-notes.md`. The admin screen shows a standing warning about this whenever
the switch is on, because an App Store or Play reviewer who cannot sign up rejects the app and
the rejection arrives days later saying something vague about the login.

**For the Android closed test track, leave it off.** Google already decides who can install from a
closed track, so a code adds nothing except one more reason a tester gives up — and testers
giving up is what resets the 14 days.

### Taking the code box off the phones

If an App Store reviewer ever objects to the "Have a code?" box on Plan and billing — Apple's
guideline 3.1.1 is about unlocking features with your own mechanism — it comes off the phones
with one row and **no new build**. The web box keeps working.

```sql
update public.security_settings set switched_on = false where kind = 'grant_box_on_phones';
```
