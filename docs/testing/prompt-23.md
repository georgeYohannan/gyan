# Prompt 23: the whole-app check, before anything goes live

This round had no new features in it. It was a **review**: security, privacy, cost, permissions,
speed and accessibility, across everything built since the first audit in November — the meeting
bot, calendars, recording, sharing, exports, templates, speaker names, follow-up emails, Slack and
Teams, the action item hub and reminders.

**Twenty-eight problems were found and twenty-one are fixed.** The twenty-eighth is the one
you found yourself on 23 December, posting to Teams -- see Q13 in `docs/security/audit-2.md`.
The three worth knowing:

1. **The reminder sweep could have emailed every customer twice** — and you were about to be told
   to put it on an hourly timer.
2. **The checklists told you to paste your project's master key into a scheduled job**, where it
   sits in plain text anybody with dashboard access can read.
3. **Three things the record of what happened claimed to record were never recorded** — deleting a
   note, and turning two-factor on or off.

Three new documents came out of it:

- `docs/security/audit-2.md` — the full review, with everything still open.
- `docs/launch-checklist.md` — what has to be different in production.
- `docs/legal-checklist.md` — the list to take to a lawyer.

One small thing for you to decide, in Part D: **21 help pictures are generated on every test run
and shown in no help entry** — the Home filters, the dates, select mode, and the Arabic, Hindi and
Japanese translations among them. Nothing is deleted; it is your call whether to put them into the
help or stop taking them.

This checklist takes about **forty minutes**. Part A is setup. Parts B to G need nobody but you.

> **A note on the numbering.** Your prompt asked for this to be `prompt-21.md`. That file already
> exists and holds the checklist for templates, speaker names and follow-up emails, and
> `prompt-22.md` holds Slack, Teams and reminders. So this is **23**, and nothing was overwritten.

---

## Part A — what you have to do before you can test (4 things)

### 1. Deploy the server functions

**The database file is already on the test project.** `20261222120000_the_review_round.sql` was
pushed during this round, and `npx supabase migration list --remote` lists it as applied. Running
the push again is harmless -- it will simply say there is nothing to do -- but you do not need to:

```
npx supabase db push --remote     # already done; safe to run, will report nothing pending
```

Then **seven functions**, because they all changed:

```
npx supabase functions deploy reminders embed translate join-recording bot bot-webhook calendar-webhook
```

**`reminders` must be deployed with this database file, not before or after.** The function that
writes a reminder down gained a seventh argument and the six-argument version is gone, so the old
code and the new database do not fit together. Deploy them in one sitting.

### 2. Nothing else to set, and one thing to take away

No new keys. **One setting to add on the test project only**, in the Supabase dashboard under
Edge Functions → Secrets:

```
GYAN_ALLOW_LOCALHOST = 1
```

This used to be the other way round — localhost was allowed unless you said otherwise — and the
name was in no checklist, so a production project would have answered pages running on somebody's
laptop. It is opt-in now. **Do not set it on a production project, ever.**

### 3. Make a third test login, for the permission test

The permission test needs three people: an owner, somebody on their account, and a complete
outsider. You have two. Make a third:

1. Sign up in Gyan with any address you can receive mail at — a `+` address works, like
   `you+gyanc@gmail.com`.
2. Confirm the email.
3. Add it to `.env.local`:
   ```
   TEST_USER_C_EMAIL="you+gyanc@gmail.com"
   TEST_USER_C_PASSWORD="whatever you chose"
   ```
4. On your main test account, go to **Settings → Team** and invite that address, so C is a
   **member** of your account while B stays an outsider.

> **Get C's email AND password exactly right in `.env.local`.** On 2026-12-23 both were wrong:
> the email read `@hotmail.com` where the account was `@gmail.com`, and the password did not
> match the account at all. A and B logged in; C did not, which blocked the member half of the
> automated permission test. To check all three in one second:
> ```
> GYAN_REQUIRE_LIVE_RLS=1 npx jest supabase-rls edge-doors
> ```
> A failure that says a user "could not log in" is a wrong email or password in `.env.local`, not
> a bug in Gyan — see the memory note on stale test passwords.

> **If the confirmation email does not arrive -- read this before retrying.** It happened on
> 2026-12-23 and the project's own auth log explained it:
>
> | Your clock | What | Result |
> |---|---|---|
> | 12:47:14 | `POST /signup`, confirmation requested | **200**, took 1.7 seconds |
> | 12:47:57 | the same sign-up again, 43 seconds later | **429** `over_email_send_rate_limit` |
>
> **The 429 is not the fault.** A second email to the same address inside **60 seconds** is
> refused on purpose, and the app says *"Too many tries. Wait a few minutes, then try again."*
> Pressing Sign up again is the one thing that cannot help.
>
> 1. **Look in Spam and Promotions**, not just the inbox. The domain publishes SPF and DMARC but
>    **no DKIM** -- see the email section of `docs/launch-checklist.md`.
> 2. **You do not need the email at all to finish this step.** In the Supabase dashboard, go to
>    **Authentication → Users**, find the address, and confirm it by hand. The account is already
>    made; only the confirmation is missing.
> 3. To read the log yourself:
>    `npx supabase logs --remote --service auth --since 1h`

**What is already proved without it:** every table and every rule, three ways, against a real
Postgres — 411 checks, no gaps. What C is for is the layer above that: the screens and the server
functions over HTTP. Until C exists, that half is parts F and G of this checklist, done by hand.

### 4. If you ever made a cron job with your key pasted in, redo it

If you followed step 8 of `docs/testing/prompt-22.md` or the retention note in `prompt-11.md`,
your secret key is sitting in `cron.job` as plain text. Both documents now use Supabase Vault.
**Make the jobs again that way, then rotate the key.**

---

## Part B — the reminder that must not go out twice (10 minutes)

**This is the most important part of this checklist.** It is the thing that nearly went wrong.

1. Open **Settings → Reminders** and turn on *"When something is due soon or overdue"*.
2. Set the hour to **the hour it is now**, in your own time zone.
3. Make sure you have at least one to-do that is overdue. The action item hub (the card at the top
   of Home) will tell you.
4. In the Supabase dashboard, call the sweep as a **dry run** first — no `confirm`:
   ```
   {"kind": "due_soon"}
   ```
   - [ ] It answers `"dryRun": true` and `"considered": 1` or more, and **no email arrives**.
5. Now send it for real:
   ```
   {"kind": "due_soon", "confirm": true}
   ```
   - [ ] One email arrives.
   - [ ] The answer says `"sent": 1` and `"mailboxFull": false`.
6. **Now run the exact same thing again, immediately.** This is the whole point.
   - [ ] **No second email arrives.**
   - [ ] The answer says `"considered": 0`.
7. Tomorrow, at the same hour, run it once more.
   - [ ] An email arrives, because the block is a window and not a permanent mark.

**If a second email arrives at step 6, stop and tell me.** That is the fault this round existed to
fix and it would mean the fix is not deployed.

---

## Part C — the things that changed, and should look like nothing changed (10 minutes)

Each of these is a fix. None of them should be visible. **That is the test.**

- [ ] **Slack or Teams still works.** Settings → Integrations → the channel section. It still shows
      which channel is connected, and the automatic-posting switch still reads correctly. *(The
      table behind it is no longer readable from the app at all, so if this screen had been
      reading it directly, it would now be blank.)*
- [ ] **A note still posts to a channel.** Open a Ready note → More → Post to a channel → Post.

> **If Teams says "Posted" and nothing arrives.** This happened on 23 December and it is open
> item 17. **Slack and Teams are not the same promise.** Slack's webhook answers only after it has
> posted, so "Posted" is true. A Teams Workflows address answers that it has *accepted* the
> request, and Microsoft documents neither the status code nor whether it waits for the flow to
> run — so Gyan genuinely cannot tell you whether the message arrived.
>
> Gyan's side has been checked and is working: the address passes the check, the request is sent,
> Microsoft takes it (the `channels` function answered 200 every time), the card is far under
> Microsoft's 28 KB limit, and the "Open in gyan" link is a real address. One mismatch was found
> and fixed — the attachment was missing `contentUrl: null`, which Microsoft's own schema calls
> required. **Redeploy `channels` and try once more before anything else:**
>
> ```
> npx supabase functions deploy channels
> ```
>
> If it still does not arrive, everything left is in **your** Workflows app, where Gyan cannot see:
>
> 1. In Teams, open **Workflows → Home → Your workflows**. Is the flow **switched on**?
> 2. Does it still have an owner? Microsoft warns a workflow "can become orphan flows in the
>    absence of an owner."
> 3. Open the flow and look at its **run history** — that is the only place the actual error is.
> 4. Check the flow posts to **the channel you are watching**. A workflow is tied to its owner,
>    not to a team, so it is easy to create one against a different channel than you expect.
> 5. Re-copy the address from the step called **"When a Teams webhook request is received"**. An
>    address from a different or deleted flow still looks right to Gyan and still answers.
- [ ] **A browser recording still finishes.** New note → Record meeting → record for two minutes →
      Stop. It should go all the way to Ready. *(Joining the pieces no longer spends your
      transcription allowance, which it used to, up to 24 times for one recording.)*
- [ ] **Asking a question about a note still works**, and so does the retry button under an answer.
- [ ] **Translating still works.**
- [ ] **Two-factor still works.** Settings → Security. Turn it off and on again if you have it.
- [ ] **THE ONE I COULD NOT CHECK MYSELF: play a recording and listen to it.** Open a note with a
      recording, press play, and watch the time move and the transcript line light up as it goes.
      The browser on this machine stopped being able to play an audible sound part way through the
      round — proved with a bare two-second file of its own, which moved 0.064 seconds at full
      volume and ran perfectly the moment it was muted — so the two scripts that need the audio to
      really move now say that plainly instead of blaming the player. **Nothing suggests the
      player is broken** (it was fully loaded, unpaused and error-free while it sat still), but
      nothing proved it working today either, and you can hear the answer in five seconds.

---

## Part D — the things that are new, and are all invisible (5 minutes)

- [ ] **Two help buttons that were missing.** There is now a **?** beside *"Post summaries to a
      channel"* in Settings → Integrations, and beside *"Post to a channel"* on a note. Open both.
      The help text has existed since prompt 22 and **nothing in the app could open it**.
      *(If you use a screen reader: the new one says "Help with Slack and Teams" rather than just
      "Help", because the Integrations screen now has two of them and two buttons with the same
      name is no use to anybody. The note screen still has that problem and it is written down.)*
- [ ] **Deleting a note is written down now.** Delete a note you do not want, then go to
      **Settings → Security** and look at the record of what happened. It should say so. *(Only the
      account owner sees this. A member cannot, by design.)*
- [ ] **Turning two-factor on or off is written down now.** Same screen. `docs/security/audit-1.md`
      said this was recorded. It was not. It is now.

---

## Part E — the unsubscribe page, with a screen reader (5 minutes, and worth it)

This is the one page in Gyan a complete stranger lands on, and until this round it had **no
screen-reader labels at all**.

> **If that link gives you "Unmatched Route" — the site, not the code.** This happened on
> 23 December. Nothing connects GitHub to `gyan.expo.app`: merging changes the live site not at
> all, and it is rebuilt by hand. The site was the 21 December build, so the three screens
> prompt 22 added — **Reminders settings, the action item hub, and this unsubscribe page** — were
> not on it, while the server function behind this page was live all along. Deployed and verified
> on 23 December; there is now a one-second check for it:
>
> ```
> npm run check:deployed
> ```
>
> It asks the live site for every screen this code has and prints PRESENT or MISSING for each.

1. Find any reminder email Gyan has sent you and click **"Turn these off"** at the bottom.
2. Turn on VoiceOver (iPhone: Settings → Accessibility → VoiceOver) or your computer's screen
   reader, and open that link again.
   - [ ] It says something while it is working, rather than nothing.
   - [ ] It reads out the answer when it arrives, without you having to go looking for it.

**Why this matters more than it looks:** the whole page happens with no button to press, so without
a live region a blind person following an unsubscribe link is told they are unsubscribed **by a
silence**.

---

## Part F — the permission test by hand (10 minutes, needs TEST_USER_C)

Sign in as **C** (the member) in one browser, and as **B** (the outsider) in a private window.

As **C, the member**, on your account:

- [ ] Home shows the account's notes. *(Right: that is what an account is for.)*
- [ ] **Settings → Security shows no record of what happened**, or says it is owner-only. *(Right:
      a member seeing every move their colleagues made is a privacy problem of its own.)*
- [ ] **Settings → Team** cannot invite or remove anybody.
- [ ] **Settings → Integrations** cannot connect or disconnect a channel.
- [ ] A note the owner made has **no Delete button**, and the row says why.
- [ ] A follow-up draft the owner started is **not visible**.

As **B, the outsider**:

- [ ] Home is empty. No note of yours appears.
- [ ] Paste the web address of one of your notes — `/note/<its id>` — straight into the address bar.
      - [ ] It does not open. B should see nothing about it, not even that it exists.
- [ ] A **share link** you made still opens for B, because that is what a share link is for — and
      it shows no recording, no mind map and no chat.
- [ ] Turn that share link off, then reload B's page. - [ ] It stops working **at once**.

---

## Part G — the five minutes on a phone

Nothing in this round was tested on a real phone. There is no Mac toolchain here and the cloud
iPhone is not enabled on your account, so **everything phone-specific in this round is reasoned
from the code and from tests that run this project as an iPhone — not from a screen anybody
watched.** These five are the ones only you can do:

- [ ] Open a note. It opens, with all its tabs.
- [ ] Open the **More** menu and pick each item in turn. Nothing should freeze.
- [ ] Record a note on the phone and let it finish.
- [ ] Open the new **?** button on a note's "Post to a channel" panel.
- [ ] Follow a reminder email's unsubscribe link **on the phone**, with VoiceOver on.

---

## What I could not do, said plainly

- **The HTTP half of the permission test** needs `TEST_USER_C` and is parts F and G above. The
  database layer is proved; the layer above it is not, by me.
- **Nothing was tested on a real phone**, as above.
- **No penetration test.** Nobody attacked the running system from outside.
- **The restore steps in `docs/launch-checklist.md` have never been run by anybody here.** They are
  read off Supabase's own pages.
- **Note detail was not measured with a long transcript.** The longest on the test project is 56
  lines; a real hour-long meeting is several hundred. One query, so it should be fine — but
  "should be" is not "measured".
- **I could not watch a recording play.** Part way through the round this machine's test browser
  stopped being able to run an audible sound at all, which I proved with a bare file of its own
  rather than assuming. Every control around the player is still checked; the needle moving is
  the one thing I had to hand back to you, and it is the first box in Part C.

---

## The numbers from this round

| What | Result |
|---|---|
| Type check | clean |
| Unit tests | **3,499 → 3,630**, all passing (the jump since the review is the deploy check and the attacker-pass tests) |
| Live database checks | **374 → 411**, all passing |
| Browser scripts, **both widths in one run** | **1,328 passed, 54 skipped, 0 failed**, in 2.0 hours -- 691 scripts at 1280 x 720 and the same 691 at 390 x 844 |
| Why 54 skipped | 50 are the recording scripts, which this machine's test browser cannot run because it has no microphone and cannot capture a tab's sound. 4 are the two audio-player scripts at each width -- see Q12 in `docs/security/audit-2.md`. **None is a failure, and none has ever run on this machine.** |
| Running at phone width at all | **done for the first time in this project's life.** Four scripts failed, **none of them an app bug**, all four fixed -- see Q11 in `docs/security/audit-2.md` |
| Home, first ten notes, **with 1,000 notes** | **199 ms** (it was 148 ms with 433, so paging is doing its job) |
| Searching one word, with 1,000 notes | **143 ms** |
| The action item hub, 458 open to-dos | **126 ms** |
| Opening one note | **127–131 ms** |
| **The dearest hour of meeting Gyan can buy** | **about $2.09**, with everything used once |

Nothing was slow. The fake notes were made on the test project and **taken away again** — it is
back to the 9 it had before.

---

## The four questions only you can answer

1. **Does the reminder in Part B go out exactly once?** Everything else in this round is
   housekeeping next to that one.
2. **Do you want the two sweeps on a timer now?** They are safe to switch on, with Vault.
   `docs/launch-checklist.md` has the SQL.
3. **Is the unsubscribe page usable with a screen reader?** I cannot hear it.
4. **Having read `docs/launch-checklist.md`, Part 1 — do you want to pay for backups now?** Gyan
   is on the free plan, which has **none**, and **Supabase never backs up recordings on any plan**.
   That is the one item on the whole list that cannot be fixed after the fact.
