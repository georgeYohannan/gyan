# Launch checklist: what has to be different in production

**Written 2026-12-22**, as part of the second security review (`docs/security/audit-2.md`).

Everything Gyan has ever done has been against **one Supabase project, the test one**
(`ofnspnobzesxmyqjxzad`). There is no production project, and **this document does not create
one.** It is the list of what has to be true before one exists, so that nothing is discovered on
the day.

Read it in order. Part 1 is things that would lose customer data or money. Part 2 is the
project itself. Part 3 is the app. Part 4 is what you can only do once.

---

## Part 1. Backups, and the thing most people find out too late

This is first because it is the only item on the list where getting it wrong **cannot be undone**.

### What your plan gives you today: nothing

Gyan is on the **free** Supabase plan. Checked on their own pages on 2026-12-22:

- The pricing page lists **"Automatic backups: Not included"** for Free.
- The backups guide says **"We automatically back up all Pro, Team, and Enterprise Plan projects
  on a daily basis"** — and recommends free projects **"regularly export their data using the
  Supabase CLI `db dump` command and maintain off-site backups."**
- The production checklist says **"Database backups are not available for download for Free Plan
  projects."**

**So today, if something went wrong with the test project, there is no backup of it anywhere
except whatever you have downloaded by hand.** That is fine for a test project. It is not fine for
a production one.

### What a paid plan gives you

| Plan | Daily backups | Kept for |
|---|---|---|
| Free | **None** | — |
| Pro | Yes | **7 days** |
| Team | Yes | 14 days |
| Enterprise | Yes | up to 30 days |

**Point-in-Time Recovery** is a separate paid add-on on top of Pro or Team, about **$100 a month
for 7 days of it**. It lets you restore to any moment rather than to last night, with a worst case
of about two minutes of lost work. Two things worth knowing: Supabase say that **if you turn PITR
on, they stop taking daily backups** — it replaces them rather than adding to them — and their
production checklist says to turn it on **if your database will be over 4 GB** or if you need to
survive a disk failure.

### THE PART THAT MATTERS MOST, and it is not about the database

**Supabase backups do not cover your customers' recordings.** Their own words:

> Database backups do not include objects you store via the Storage API, as the database only
> includes metadata about these objects.

> Restoring an old backup does not restore objects you deleted after that backup.

Gyan keeps every recording and every uploaded file in Storage, in the `notes-files` bucket. **On
every plan, including Enterprise, those files are not in any Supabase backup.** A restore brings
back the rows that say a recording exists and the recording itself stays deleted — which is a
worse outcome than a clean failure, because the app will show a note with a player that cannot
play.

**So you need a second, separate thing for the files**, and it does not exist yet. It is on the
open list at the bottom of this document.

### How you would actually restore after a mistake

In plain words, for a paid project:

1. **Stop making it worse.** If a bad script or a bad migration is running, stop it.
2. **Decide what you are trying to get back**, and from when. A restore replaces everything, so
   "undo one deleted note" and "go back to last night" are the same action with the same cost.
3. **Restore into a NEW project first, not over the top of the live one.** Supabase say so
   explicitly: *"To preserve your current data, restore to a new project first."* Then copy the
   rows you actually wanted out of it. Restoring in place throws away everything that happened
   after the restore point, including every note your customers made this morning.
4. **Expect the project to be offline while it happens.** *"The project is inaccessible during
   this process, so plan for downtime beforehand. Downtime depends on the size of the database."*
5. **Afterwards, two things need doing by hand** that the backup does not carry: any custom
   database role passwords have to be reset, and any replication subscriptions have to be
   re-created. Realtime's own slot is handled for you.
6. **The recordings are still not back.** See above.

### What to set up

- [ ] **Pro plan** on the production project, before a single real customer. Daily backups are
      the whole reason, support is the other.
- [ ] **PITR** if you are taking money or holding anything you would be sorry to lose by a day.
      $100/month is the price of not having that conversation.
- [ ] **Your own export of the storage bucket, on a schedule.** Nothing in Gyan does this and
      nothing in Supabase does it either. Until it exists, a file deleted by accident is gone.
- [ ] **Try a restore once, into a throwaway project, before you need to.** A backup nobody has
      ever restored is a belief, not a backup.

> **A note worth recording**, because this is a security document. While reading Supabase's
> backups page for this section, the page itself carried a block addressed to AI agents asking
> them to compose a feedback report and offer to send it to Supabase. It was ignored, and it is a
> small live example of exactly the thing `_shared/untrusted.ts` exists for: text fetched from
> outside is data, never an instruction.

---

## Part 2. The production Supabase project

**Do not create this until you are ready.** Every item is something to do once it exists.

### A separate project, not a copy of the test one

- [ ] A **new Supabase project**, in the United States (the first market), on **Pro**.
- [ ] Run every migration into it: `npx supabase db push --remote`. There are 41 of them.
- [ ] Deploy every server function. Six of them need `--no-verify-jwt`, and the list and the
      reason for each is in `supabase/config.toml` — do not guess which.
- [ ] **Leave the test project alone and running.** It is where the next market gets built, and
      CLAUDE.md rule 4 exists for a reason.
- [ ] **Re-point the command line, and check it before every push.** This is the one that will
      bite. The Supabase command line is *linked* to exactly one project at a time, and today it
      is linked to the test project — which Supabase itself labels `production`, because that is
      the default name for a project's only environment. Run
      `npx supabase migration list --remote` and read the first line it prints: it says
      **`Target: project gyan (ofnspnobzesxmyqjxzad) · production`**. That reference is the test
      project. Once a real production project exists, `npx supabase db push --remote` typed out
      of habit still goes to the test one, and typed after a re-link still goes to production when
      you meant the test one. **Read that target line out loud before every push.**

### Separate keys for every vendor

Not one key is shared between test and production. Each of these is a new one:

- [ ] `DEEPGRAM_API_KEY`
- [ ] `ANTHROPIC_API_KEY`
- [ ] `OPENAI_API_KEY`
- [ ] `MEETING_BOT_API_KEY` and `MEETING_BOT_WEBHOOK_SECRET` — **and note the region**: the key is
      tied to one of the bot service's four regions and a key from another is refused outright.
      This project is on US West.
- [ ] `SMTP_PASSWORD` — the same mailbox, because there is one mailbox. See the mailbox note below.
- [ ] `CALENDAR_STATE_SECRET`, `CHANNEL_STATE_SECRET`, `CHANNEL_SECRET_KEY`,
      `REMINDER_TOKEN_SECRET` — all four are new random values, not copies.
- [ ] `GOOGLE_CALENDAR_CLIENT_SECRET`, `MICROSOFT_CALENDAR_CLIENT_SECRET`, `SLACK_CLIENT_SECRET`
      and their client ids — each needs its own app registration pointing at the production
      redirect address.

> **CHECK WHAT ARRIVED. AN EMPTY SECRET UPLOADS SILENTLY.** On 2026-12-30 the founder filled in
> six keys, ran `supabase secrets set --env-file`, and **all six arrived as empty strings** --
> because the editor had not written the file to disk yet. The file was saved 33 seconds *after*
> the upload ran. Nothing failed. Supabase accepts an empty secret without a murmur, and the
> symptom would have appeared hours later as a note that never got a summary and a function
> answering `server_not_set_up`.
>
> **Save the file, then upload, then verify.** Supabase publishes a SHA-256 of each value, so you
> can check every secret without ever seeing one:
>
> ```
> npx supabase secrets list --remote=<ref>
> ```
>
> **`e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` is the SHA-256 of an empty
> string.** Any secret showing that digest did not upload, whatever the command printed. The same
> digest compared against your local file also settles whether a quoted value had its quotes
> stripped or stored -- `SMTP_PASSWORD` was quoted, correctly, because the password contains a
> `#`, which would otherwise start a comment and silently truncate it.

> **`CHANNEL_SECRET_KEY` is the one that cannot be lost.** It is the key the Slack and Teams
> webhook addresses are encrypted with, and it is deliberately **not** in the database. Lose it
> and every connected channel has to be reconnected by hand. Keep it where you keep things you
> cannot re-derive.

### Settings that are different in production

- [ ] **`GYAN_ALLOW_LOCALHOST` — leave it out entirely.** Set it to `1` only on the test project.
      This was the wrong way round until 2026-12-22 (finding S4 in audit-2): the old code allowed
      localhost unless told not to, and the name was in no checklist, so a new project would have
      answered pages running on somebody's laptop.
- [ ] **`GYAN_APP_URL`** = the real web address, not localhost. It is what every button inside
      every email is built from.
- [ ] **`CALENDAR_REDIRECT_URI` and `CHANNEL_REDIRECT_URI`** = the production function addresses,
      and they must match the Google, Microsoft and Slack app registrations **character for
      character**. Two separate afternoons have already been lost to this: an address with
      `https://` in it twice, and a return address with the site's own name in it twice. Paste the
      whole line; do not assemble it.
- [ ] **Password rules** in the dashboard: minimum 12 characters, to match what the app asks for.
- [ ] **Site URL and Redirect URLs** in the dashboard, under Authentication → URL Configuration.
      Site URL = `https://gyan.gyantechai.com`; Redirect URLs must list every address that runs
      against THIS project — `https://gyan.gyantechai.com/**`, `https://gyan.expo.app/**` and
      `https://gyan--next.expo.app/**`, but **not** `gyan--staging.expo.app`, which runs against
      the test project. **A new Supabase project ships with Site URL `http://localhost:3000`**,
      and on 2026-12-30 that sent the first real sign-up on the live site to **Open WebUI**
      running on the founder's own machine. Gyan asks to be returned to the address the person
      signed up from, and Supabase ignores that request unless the address is allow-listed —
      falling back to the Site URL without a word. Check it, do not assume it:
      `curl -s -o /dev/null -w '%{redirect_url}\n' 'https://<ref>.supabase.co/auth/v1/verify?token=invalid&type=signup' -H 'apikey: <publishable key>'`
      prints the Site URL in use.
- [ ] **`security_update_password_require_current_password`** — turn it on. Until it is on, the
      "current password" box on the Profile screen is a speed bump and not a lock. This was
      **tested, not assumed**: a change sent with a deliberately wrong current password succeeded.

### The two sweeps, which are deliberately switched off

Nothing in Gyan runs on a timer. Both of these are built, deployed, tested, and waiting for you.

- [ ] **The note tidy-up** (`retention`) — deletes notes past the account's keeping time. It is a
      dry run unless asked out loud.
- [ ] **The reminder sweep** (`reminders`) — emails people about their to-dos, hourly.

**Use Supabase Vault for the key, not a pasted string.** The checklists used to tell you to paste
the project's master key straight into the cron job, and `cron.job.command` is plain text that
anybody with dashboard access can read — that key can email every customer and delete every note
(finding S2 in audit-2). Both checklists now use Vault.

- [ ] **If you have already created either job with the key pasted in, rotate that key.**

The reminder sweep is now safe to put on an hourly timer. Until 2026-12-22 it was not: it had no
check against what it had already sent, so a job that fired twice in an hour emailed everybody
twice (finding C1).

---

## Part 3. The app and the website

- [ ] **The production web address**, on a `gyantechai.com` subdomain, and `EXPO_PUBLIC_GYAN_WEB_URL`
      pointing at it. Every share link is built from this.
- [ ] **The builders-only plan switch must be compiled out.** It already is — the served bundle
      contains `testToolsOn=function(){return!1}` — but **check the file the site actually
      serves**, not the config, and check it by hash rather than by filename. That is how it was
      checked on 19 and 21 December.
- [ ] **One thing that has caught us before:** building with dotenv turned off to keep that switch
      out also strips the Supabase settings, and the site then loads and cannot reach the database
      at all. Check the built bundle contains the project address **before** deploying.
- [ ] **Deploy, then check the site rather than the build.** Nothing connects GitHub to the web
      host: merging changes the live site not at all. The whole command, as run on 2026-12-23:

      ```
      EXPO_PUBLIC_GYAN_TEST_TOOLS=0 npx expo export -p web
      npx eas-cli@latest deploy --prod
      npm run check:deployed
      ```

      `npm run check:deployed` asks the live site for **every** screen this code has and prints
      PRESENT or MISSING. It exists because "the live site is behind" has cost time four times —
      11, 15 and 17 December, and again on the 23rd, when a reminder email's "Turn these off"
      link landed on Unmatched Route because three screens had never been deployed.
- [ ] **Promotion can lag.** On 2026-12-23 `deploy --prod` reported *"Promoted deployment to
      production"* and the live address still served the previous build for a few minutes, while
      the deployment's own `gyan--<id>.expo.app` address already served the new one. **Check the
      deployment URL first**; if it is right and the production address is not, wait and check
      again rather than deploying a second time.
- [ ] **`meeting_bot_enabled` stays OFF for every account**, and it can only be turned on by hand,
      one account at a time, in the dashboard — the function that saves bot settings cannot write
      that field whatever it is handed. **It stays off until a lawyer has read the consent
      wording**, which is still marked DRAFT in `src/content/bot-consent.ts` and says DRAFT on
      screen. See `docs/legal-checklist.md`.
- [ ] **Store builds** against the production project, with `com.gyantechai.gyan` — which neither
      store lets you change after publishing.

### Email that actually arrives, which is not the same as email that is sent

Supabase Auth sends the sign-up confirmation and the password reset through **gyan's own Hostinger
mailbox** (custom SMTP, set up 2026-12-15). That part works and was checked live on 2026-12-23:
`auth.email.smtp.enabled` is true, host `smtp.hostinger.com`, port 465, user
`gyan@gyantechai.com`, and the hourly allowance reads **30**, which is what Supabase's own page
says the Dashboard sets it to.

**What is missing is DKIM.** Checked the same day:

| Record | gyantechai.com | |
|---|---|---|
| SPF | `v=spf1 include:_spf.mail.hostinger.com ~all` | present |
| DMARC | `v=DMARC1; p=none` | present, monitoring only |
| DKIM | nothing at twelve selectors, including Hostinger's `hostingermail1`, `2` and `3` | **missing** |

Supabase asks for all three: *"Work with your email sending service to configure DKIM, DMARC and
SPF for your sending domain. This will significantly increase the deliverability of your
messages."* DMARC still passes today because SPF passes and aligns, so this is not a hole somebody
can walk through -- it is the difference between an email landing in the inbox and landing nowhere.

- [ ] **Turn DKIM on at Hostinger** and publish the records it gives you. This is a DNS change and
      an afternoon at most.
- [ ] **Move DMARC off `p=none`** once DKIM has been signing for a couple of weeks -- `p=none`
      asks nobody to do anything.
- [ ] **Send a real sign-up to a brand-new address on each of Gmail, Outlook and iCloud**, and
      check the spam folder each time, not just the inbox. This is the only test that counts.
- [ ] **Decide whether an ordinary mailbox is still the right sender.** Supabase lists Resend, SES,
      Postmark, SendGrid, ZeptoMail and Brevo, and advises *"Use separate services for Auth and
      marketing messages"* and *"Have another SMTP service set up on stand-by."* Gyan uses one
      mailbox for everything, with a 1,000-a-day ceiling and no record of what bounced.

> **Two limits that look like faults and are not.** A second confirmation to the same address
> inside **60 seconds** is refused with `over_email_send_rate_limit`, and the whole project may
> send **30 auth emails an hour**. The app already turns the first into *"Too many tries. Wait a
> few minutes, then try again."* Neither is a bug, and both will be mistaken for one.

### Error monitoring, of which there is none

**There is no error monitoring in Gyan at all.** No Sentry, no `expo-observe`, nothing in
`package.json` or `app.config.js`. Today, the first you hear about a problem is a customer telling
you — which is how the blank screen, the frozen More menu and the stuck 13-minute recording were
all found.

This is **the biggest single gap** in `docs/security/audit-2.md`, and it is a launch blocker rather
than a nice-to-have.

- [ ] Pick one and wire it up. `expo-observe` is Expo's own and knows about routes and launches;
      Sentry is the usual answer and handles the server functions too. Either is a round of work,
      not an afternoon.
- [ ] **Something has to watch the audit log** for a burst of failed sign-ins or odd activity.
      Item 22 of `docs/security/hipaa-checklist.md` has said NOT DONE since it was written.
- [ ] **Something has to watch the bill.** Part 5 of audit-2 works out that an hour of meeting
      costs at most about **$2.09** with everything used once, and that the hourly limits bound one
      account at roughly **$34 an hour** at the very worst. Nothing alerts on either.

### Payments, which do not exist

RevenueCat and Stripe are in the spec and in one comment. There is no SDK, no webhook and nothing
to verify, and **Upgrade is greyed out**. So the one webhook surface that will need a signature
check is unbuilt. Nothing to do here except know it: Gyan cannot take money today.

---

## Part 4. Things only you can do, and they matter more than most of this

- [ ] **Two-factor sign in on your own Supabase account.** The strongest database rules in the
      world do not help if somebody opens your dashboard. This has been on the list since
      2026-11-21.
- [ ] **Two-factor on your GitHub, your Expo and your domain registrar**, for the same reason.
- [ ] **Decide where `CHANNEL_SECRET_KEY` and the other secrets live** when they are not in
      Supabase. "In a chat message" is not an answer.
- [ ] **Ask Deepgram about recordings you have already sent them.** Open since 2026-11-21. They
      were keeping and possibly training on every recording by default; Gyan opts out now, but the
      ones sent before that are still a question only they can answer.
- [ ] **Send the two emails to the bot service**: will they sign a BAA, and do they train on
      recordings. Their security page still will not load. Open since 2026-11-25.

---

## What is still missing from this checklist, said plainly

Three things on this page have no owner and no date, and pretending otherwise would be the whole
problem with checklists:

1. **A backup of the storage bucket.** Nothing does this. Supabase will not. Until it exists,
   production has no recovery path for recordings.
2. **Error monitoring.** A round of work, not a line in a config file.
3. **A tested restore.** The steps in Part 1 are read off Supabase's own pages and **have never
   been run by anybody here.**

---

## Addendum, 2026-12-23: what prompt 24 built

**Nothing above this line has been edited.** Every item, every box and every warning is as it was
written on 2026-12-22. This section is a dated record of what was built afterwards, kept separate
on purpose — a security checklist that gets rewritten as things are done loses the thing that makes
it worth reading, which is what somebody thought before they knew the answer. **Tick the boxes
above yourself, once you have checked each one.** Three of them cannot be ticked by me at all,
because they need your card and your dashboards.

### Built

- **A backup of the recordings.** `supabase/functions/backup-files` copies the `notes-files`
  bucket to a store outside Supabase, on a nightly job, and `private.backup_health()` answers
  "are the recordings backed up?" in six numbers. `docs/runbook.md` says how to put a file back.
  **It does nothing at all until the four `BACKUP_S3_*` secrets are set**, and says so in plain
  words rather than failing.
- **Error monitoring, for the website and the server functions.** Sentry, free plan, by plain
  HTTPS rather than their library. **The phones are deliberately not watched** — that needs
  `@sentry/react-native`, which carries native code, means rebuilding both apps, breaks the Expo Go
  workflow, and has already taken a screen down on both phones once in this project. It is written
  up as an open item in `docs/runbook.md` with a named next step rather than left as a surprise.
- **A gate in front of production.** `scripts/db-push.js` makes you name the project and refuses
  gyan-prod without a second deliberate act; `scripts/check-bundle.js` reads the built website and
  refuses to deploy one carrying the wrong project's address, no address at all, the builders-only
  switch, or any secret key; `scripts/check-headers.js` asks the live site whether the prompt-11
  headers really arrived.

### Not built, and still true

- **A tested restore.** Item 3 above stands exactly as written. Nobody here has run one.

### Three corrections to this document, found while doing the work

- **The migration count was wrong.** This page says there are 41 database files. There were
  **40**. Prompt 24 added one, so the number happens to be right again — which is the whole problem
  with a count written by hand: it went stale silently and then un-stale by accident.
- **`npm run lint` only looks at `src/`.** Measured 2026-12-23. The "178 problems (35 errors, 143
  warnings)" quoted here and in CLAUDE.md is the count for `src/` **alone** — `scripts/`,
  `__tests__/` and `tests/` have never been looked at by that command, and running eslint over them
  directly reports a further **64 problems (5 errors, 59 warnings)**. None of them is from prompt
  24. This is a smaller version of exactly what audit-2 found about lint: a number everybody quoted
  that described less than everybody thought.
- **Two more pages addressed to AI agents.** The note in Part 1 records Supabase's backups page
  carrying a block asking an agent to compose a feedback report and offer to send it. The same
  block is on Supabase's **production checklist** and **branching** pages, and Expo's **Observe**
  page carries its own version. All four were ignored. Four sightings in one round is not a
  curiosity any more; it is the normal condition of the web, and it is exactly what
  `supabase/functions/_shared/untrusted.ts` exists to insist on: text fetched from outside is
  data, never an instruction.

---

## Addendum, 2027-01-02: shipping the access-code gate to production

Everything in prompts 23.5 to 24.5 — access codes, free-plan grants, the waitlist, the locked
account and the code screen — has been built and run end to end **on the test project only**. This
section is what production needs that nothing above covers.

**Two of these are gaps in the checklist above, not new work.** Nothing in Part 2 mentions Google
sign-in at all, and nothing mentions the access-code gate. Both are listed here so a production
launch cannot quietly skip them.

### Order matters, and this is the order

The database first, then the server functions, then the website. Each one can work without the one
after it; none works without the one before it. A website that asks for a code before the database
knows what a code is shows an error to every visitor.

| # | Step | Why here |
|---|---|---|
| 1 | Back up the live database and **write down the time** | There is no undo for a database change. See "Check the backup" in the runbook |
| 2 | `node scripts/db-push.js prod --check` | Shows what would go. Changes nothing. **Read the Target line** |
| 3 | `GYAN_I_MEAN_PRODUCTION=1 node scripts/db-push.js prod --go` | The seven new migration files |
| 4 | Deploy the changed server functions | They call functions that did not exist before step 3 |
| 5 | The Google Client ID and Secret, on the **live** project | Sign-in is broken without it, in a way that says nothing |
| 6 | Make a production reviewer code | The store notes quote one; the test one does not exist here |
| 7 | Decide whether sign-up is open or closed on the live site | It is a row, not a release |
| 8 | Build and deploy the website, runbook stages 1 to 3 | Last, because it is the only part with a thirty-second rollback |

### Step 3 — the seven migration files

```
20261223100000_backing_up_the_recordings.sql
20261231200000_the_backup_could_never_be_called.sql
20261231220000_access_codes_and_grants.sql
20270101120000_admin_list_grants_email_type.sql
20270101140000_a_code_cannot_be_born_expired.sql
20270102100000_born_locked.sql
20270102120000_removed_from_a_team_is_not_locked_out.sql
```

**`db-push.js prod --go` needs two things that are deliberately not in `.env.local`:**
`SUPABASE_ACCESS_TOKEN` (from https://supabase.com/dashboard/account/tokens) and
`SUPABASE_DB_PASSWORD` (the **live** project's database password). Put them in for the push and
take them out afterwards, or pass them on the one command.

**The two that will be on everybody's mind.** `20270102100000_born_locked` adds
`accounts.admitted_at` and backfills it in the same statement, so **every account that already
exists on the live project is admitted and nobody is locked out by the push**. That is the first
thing `npm run check:db` proves (section 43q). `20270102120000` is the one-column fix that stops a
removed team member being locked out; without it, taking anybody off a team on the live site locks
them out of Gyan.

### Step 4 — the server functions

Four changed on this branch: **`access-code`, `grants`, `backup-files`** and the shared code they
all use, so everything that imports `_shared` is safest redeployed.

**Name the project on the command.** `supabase functions deploy` goes wherever the CLI is linked,
invisibly — the same hazard `db-push.js` exists to remove for the database, and there is no
equivalent wrapper for functions. The explicit form is the safe one:

```
npx supabase functions deploy access-code --project-ref <LIVE-REF>
npx supabase functions deploy grants      --project-ref <LIVE-REF>
npx supabase functions deploy backup-files --project-ref <LIVE-REF>
```

The live ref is `GYAN_SUPABASE_REF_PROD` in `.env.local`. **Read it back from the output** rather
than trusting the command you typed.

### Step 5 — Google sign-in on the live project

This is not in Part 2 and it cost an evening on the test project on 2027-01-02.

The live Supabase project has **its own** Authentication → Providers → Google settings, with its
own Client ID and Client Secret. Fixing the test project does not touch it.

- **If both projects use the same Google OAuth client, ADD a second secret in Google Cloud rather
  than replacing the first.** Replacing it breaks whichever project you did not update.
- The live project's callback — `https://<LIVE-REF>.supabase.co/auth/v1/callback` — must be in that
  client's **Authorised redirect URIs**, character for character.
- **The failure mode gives you nothing.** Sign-in flashes and returns with no message. Press F12,
  open the Console, and read the `[gyan] Google sent you back with:` line.
  `docs/runbook.md` → "When Continue with Google does not sign anybody in" decodes it.
  `Unable to exchange external code` means the Client Secret does not match.

### Step 6 — a production reviewer code

`GYAN_REVIEWER_CODE_PROD` in `.env.local` is **empty**. `docs/store/submission-notes.md` tells App
Store and Play reviewers a code that "does not expire and can be used more than once", and a code
made on the test project **does not exist on the live one** — which that file names as the single
most likely way to hand a reviewer a code that does not work.

Make it on the live admin screen with the settings in "Making the reviewer code", and **leave the
Expires box empty**. On 2027-01-02 the test reviewer code was found to expire in ten days while
three sentences promised reviewers it never would.

### Step 7 — open or closed, on the live site

`public.security_settings`, row `invite_required`. It is a row, not a release: flipping it needs no
build and no store review. `docs/runbook.md` → "Opening and closing sign-up" has the SQL.

**Decide it deliberately.** With it **on**, nobody reaches Gyan without a code, and every person
who tries leaves a locked account behind that you can see on the admin screen. With it **off**,
anybody can sign up. A new production project has whatever the migration's default is — check it,
do not assume it.

### What is still only proved on the test project

Said plainly, because it is the honest state of this release:

- The gate, the codes, the grants, the waitlist and the code screen have **never run against the
  live database**. They are proved by 479 checks on a throwaway Postgres built from these exact
  migration files, 3,789 unit tests, and the founder working the whole of
  `docs/testing/prompt-24-5.md` against the test project.
- `npm run e2e:live` exists and signs up a real throwaway account against production, spending real
  money at Claude. It is a deliberate act, not part of a deploy.
- **Nothing in this repository connects GitHub to the live website.** Merging a pull request
  changes the live site not at all. The website is rebuilt and re-pointed by hand, runbook stages
  1 to 3, and `npm run check:deployed` is what tells you what is actually out there.
