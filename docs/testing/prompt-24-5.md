# Prompt 22.5 — letting people in, and giving away paid plans

> **Your brief asked for this to be `prompt-22-5.md`, and that is what it is.** Worth knowing
> though: `prompt-22.md` is Slack, Teams and reminders, and the test-and-live environments you
> mentioned were **prompt 24**, not 22. Nothing was overwritten. Also, `prompt-23.md` already
> exists and is the whole-app review — so where your brief says "billing is prompt 23", billing
> actually has no number yet. The work is the same either way.

This checklist takes about **fifty minutes**. Part A is setup and only you can do it. Parts B to
G need nobody but you, and none of them costs anything or sends a real email unless it says so.

---

## Part A — what you have to do before you can test (6 things, steps 1 to 6)

### 1. Make yourself an admin (two minutes, free, and do it in BOTH projects)

Nothing in Gyan can do this for you, on purpose: no migration ever sets `is_admin` and the app
cannot write it, so in a brand new project nobody is an admin at all.

Open the Supabase dashboard → SQL editor, **on the test project first**, and run:

```sql
update public.profiles set is_admin = true
where id = (select id from auth.users where email = 'your@email.com');
```

Put your own address in. Then run the same thing on the live project later, when you are ready.

**Check it worked:** the query should say `UPDATE 1`. If it says `UPDATE 0`, the address does not
match an account in that project — they are separate databases.

### 2. Push the database changes to the test project (one minute, free)

```sh
npm run db:push:test:check    # shows what would happen, changes nothing
npm run db:push:test          # actually applies it
```

**I could not run this for you, and the reason is deliberate.** `scripts/db-push.js` needs
`SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD`, and neither is in `.env.local`. So nothing I
do can reach either of your real projects. Everything else in this round is already done and
checked on a throwaway database.

**What you should see:** four migrations applied — `20261231220000_access_codes_and_grants.sql`,
`20270101120000_admin_list_grants_email_type.sql`,
`20270101140000_a_code_cannot_be_born_expired.sql` and `20270102100000_born_locked.sql`.

> **If you already pushed, push again.** Three of those files came out of you testing it: one
> fixed the Live grants panel, which could not load and made the whole admin screen look empty;
> one came with the new Expires box; and `born_locked` is the one that makes "type a code, press
> Continue with Google" work. Running `npm run db:push:test` again applies only the files it has
> not done yet — Supabase remembers the rest, so nothing is repeated.

> **`born_locked` cannot lock you out.** Its second statement admits every account that already
> exists, before it replaces a single function that could refuse one. That is checked rather
> than claimed: `npm run check:db`, section 43q.

### 3. Deploy the two new server functions (two minutes, free)

> **Deploy `access-code` again even if you did it on 31 December.** It changed on 2 January: the
> email address is now optional, so the code box can be used with Continue with Google on its
> own. Without this redeploy the sign-up screen will say a perfectly good code did not work.

```sh
npx supabase functions deploy access-code --no-verify-jwt
npx supabase functions deploy grants
```

**The `--no-verify-jwt` on the first one is not optional and not a shortcut.** Everybody that
function serves is signed out — somebody on the sign-up screen has no account yet. It is the
seventh function in Gyan that opens without a login, and the argument for it is written out in
`__tests__/env-safety-test.ts` beside the other six.

### 4. Make a reviewer code (three minutes, free)

Open the app, go to Settings, and open `/admin` in the address bar. Fill the form in exactly like
this:

| Field | Value |
|---|---|
| How many | 1 |
| What the code does | Sign up, and a plan free for some months |
| Plan | Pro |
| Free months | 24 |
| Uses per code | 50 |
| Expires in (days) | **leave empty** |
| What is this batch for | App Store and Play review |

**Leaving the Expires box empty is the important one.** Empty means the code never expires, and a
reviewer code that dies on its own is how an app gets rejected weeks after you forgot about it.
Put a number in only for a code you want to stop working by itself — a tester batch good for a
fortnight, say. The box takes a number of days from today, up to 730, and nothing else.

Press **Make codes**, and **copy the code straight away** — it is shown as a block to copy once.

Put it in `.env.local` as `GYAN_REVIEWER_CODE_TEST`. **Do not put it in
`docs/store/submission-notes.md`**, which is committed to GitHub; that file carries a placeholder
and you paste the real one in at the moment you submit.

### 5. Add the cron job for the warning emails (optional — skip it for now)

`docs/runbook.md`, under "Warning people before a free plan ends", has the exact SQL.

**It is not two minutes on a fresh project, and that is why it is marked skip.** Three things
have to be turned on by hand first — the `pg_cron` extension, the `pg_net` extension, and a Vault
secret holding that project's service key. None of them is created by Gyan's database files, and
the test project has none of them today, which is why

```
ERROR:  42P01: relation "cron.job" does not exist
```

is what the check answers there. `docs/runbook.md`, under "Before any scheduled job will work",
lists all three and where each one lives. Do it when you want the warning emails, not before.

**This one genuinely does not matter for correctness and I want to be clear about that.** A grant
ends because its end date passed, and the limits are worked out from that date every single time
they are read. If you never create this job, every limit is still exactly right and nobody loses
anything — you just do not get the warning email. It is built that way on purpose, because the
recordings backup spent over a week copying nothing after its job was never created.

### 6. Set the SMTP password on the test project, if it is not already (one minute)

Only needed if you want to see the waitlist confirmation email really arrive. Everything else
works without it.

---

## Part B — the one test that matters (5 minutes, steps 7 to 11)

**The claim: with the switch on you cannot sign up without a code, and with one you can.**

7. In the Supabase SQL editor on the **test** project, close the door:

   ```sql
   update public.security_settings set switched_on = true where kind = 'invite_required';
   ```

8. Open the web app in a **private browsing window** (so you are signed out) and go to Sign up.
9. **There is now a box at the top called "Access code"**, with the line *"Gyan is invite-only
   while we are testing."* under it and a link reading *"No code? Join the waitlist"*.
10. Type any nonsense into it — `GYAN-NOTAREALCODE` — fill in an email and a password, and press
    Sign up.
11. Now put your reviewer code in instead, and press Sign up again.

**What you should see:** at step 10, *"That code did not work. Check it and try again."* and no
account made. At step 11, the account is created and you land on Home.

**What to check beyond that:**
- The message at step 10 **never says why**. Not "no such code", not "expired", not "used up". All
  four cases say the same sentence, on purpose — the difference between those sentences is a map
  of which codes exist.
- **You are still logged in on your ordinary account in your normal browser window.** Closing the
  door locks nobody out who already has an account.
- After step 11, open Settings → Plan and billing. **It says Pro, free until a date two years
  out**, because the reviewer code grants as well as admits.

---

## Part C — Continue with Google, with no email address at all (3 minutes, steps 12 to 14)

**This is the part most worth your time, and it is the part that went wrong on you twice.**

12. Still in a private window with the switch on, go to **Sign up**.
13. Put a **good, unused code** in the code box. **Leave Email and Password completely empty.**
    Press **Continue with Google** and pick any Google account you like.
14. When Gyan comes back, you should simply be **in** — on Home, with your notes, on whatever
    plan the code carried.

**What you should see:** no code screen, no error, no second step. Straight in.

**Why it is built this way, and what it cost.** Google never touches Gyan's sign-up form: the
page goes to Google, Google hands the account to Supabase, and Supabase creates it. At that
moment the only thing Gyan's database can see about you is your email address — there is no way
to carry a code through. So until 2 January the code was held against whatever you typed in the
Email box and then checked against whichever Google account you picked. **Two strings that had
to match**, and `george.k@gmail.com` and `georgek@gmail.com` are one inbox and two strings.

Now the account is made and left **locked**, and the code you typed is carried across in the
browser and spent the instant you land. You never see it happen.

**To see the locked state on purpose (optional, step 14b):** sign up with Google in another
private window and **leave the code box empty**. You will get in, and be met by a screen saying
**"One last step"** with a code box, and nothing else — no tabs, no notes, no settings. Type a
good code there and it lets you in. That account also appears in **Waiting for a code** at the
bottom of the admin screen until it does.

> **The honest cost of this.** With the switch on, anybody with a Google account can now leave a
> locked, empty account behind. Before 2 January they could create nothing at all. They can do
> nothing with it — no notes, no recording, no chat, no bot, no team — and you can see every one
> of them on the admin screen. Removing one is a Supabase dashboard job, not something the app
> can do. This is the trade you chose in exchange for a sign-up that works.

---

## Part D — a grant changes the limits, and ending one keeps everything (10 minutes, steps 15 to 21)

> **The ordinary account has to be one you OWN, not one you joined.** A grant code changes a whole
> workspace's plan, so only the owner of that workspace can apply one. If the email you pick has
> accepted a team invite at some point, it no longer owns a workspace — accepting an invite gives
> up your own and moves you onto theirs — and Plan and billing will tell you so instead of taking
> the code. Your code is not spent when that happens; Gyan stops before it even reads it.
>
> On the test project, the solo test account owns its own workspace and the teammate test account
> is a member of the owner test account's team. Use the first one for this Part. (This caught the
> founder on 2027-01-01.)

15. On your ordinary account, open Settings → Plan and billing. **Note the number in the meter** —
    it will say something like "2 of 5".
16. On the admin screen, make a code with **What the code does** set to *"An existing account gets
    a plan free for some months"*, Plan **Pro**, Free months **3**, Uses per code **1**. Copy it.
17. Back on Plan and billing, scroll to the bottom to **"Have a code?"**, paste it, press **Apply
    code**.

**What you should see:** *"Done. This account is on Pro."* and **the meter changes on the same
screen, immediately** — "2 of 50" rather than "2 of 5". A panel appears near the top saying **Pro
/ Free until (a date three months out) / Given by Gyan, not paid for**.

18. Count your notes. Write the number down.
19. In the SQL editor, make the grant end a minute ago:

    ```sql
    update public.plan_grants
    set starts_at = now() - interval '4 months', ends_at = now() - interval '1 minute'
    where account_id = (select account_id from public.account_members
                        where user_id = (select id from auth.users where email = 'your@email.com'));
    ```

20. Reload Plan and billing.
21. Open Home and count your notes again.

**What you should see:** the plan is back to Free, the meter says "of 5" again, and the grant
panel is gone. **Every note is still there** and the number matches step 18.

**What to expect and not worry about:** nothing ran to make that happen. There is no job that ends
grants and there never will be — the date is read every time the plan is asked for, which is why
this works instantly and works even if you never set the cron job up.

**If you have somebody else on your account:** they are still on it, and can still see every note.
A smaller plan means you cannot add **another** person, not that the ones you have are removed.

---

## Part E — the waitlist (5 minutes, steps 22 to 25)

22. In a private window with the switch on, go to Sign up and tap **"No code? Join the waitlist"**.
23. Put in an address you can read, write a sentence in the "Why would you like Gyan?" box, and
    press **Join the waitlist**.
24. On the admin screen, scroll to **Waitlist**.
25. Press **Invite** on that row.

**What you should see:** at step 23 the form is **replaced** by "You are on the list" naming the
address. At step 24 the person is listed with their reason and how long they have waited. At step
25, *"A code is on its way to …"*, and the row moves to the bottom marked as invited.

**What to check beyond that:** the email that arrives carries a code in a big monospaced block.
Use it in a private window — it should let you sign up, once.

**If the email does not arrive** but the screen said the code was made: that is the message doing
its job. It tells you the code was made anyway and shows it to you, so you can send it by hand —
better than a second code being made on the next press.

---

## Part F — the locks (8 minutes, steps 26 to 29)

26. Sign in as a **different** account that is not an admin (or set `is_admin = false` on yourself
    for a moment) and go to `/admin`.
27. Look at the admin screen while the switch is **on**.
28. Turn the switch off and reload the admin screen.

**What you should see:** at step 26, a screen that says this account cannot open it, and **no
codes, no waitlist and no grants anywhere on it**. At step 27, a warning panel saying Apple and
Google reviewers need a working code. At step 28, that warning is replaced by a plain line saying
sign-up is open.

**Why the screen being hidden is not the protection:** every door it knocks on checks
`profiles.is_admin` in the database and refuses. Somebody who types the address gets a screen that
cannot load anything.

### 29. Take somebody off your team and make sure they can still get in

This step exists because exactly this was broken for one day, on 2027-01-02, and nothing anybody
could have clicked would have shown it. Do it in this order:

1. Settings → **Team**. Next to the teammate test account (or whoever is on your team), press
   **Remove**.
2. Sign out, and sign in as **that** person.

**What you should see:** their own Home screen, empty, with the meter reading **0 of 5**. They are
the owner of a brand new workspace of their own.

**What you must NOT see:** the **"One last step — enter your access code"** screen. That is the
bug. They have never been sent a code and nobody would ever send them one, so that screen is a
dead end with only a Sign out button on it.

**Do this with the invite-only switch OFF as well as on.** It made no difference to the bug, which
is the part that was most surprising: a workspace is locked or not by one column, and nothing about
that column looks at the invite-only switch.

**Two things that are meant to happen and can look wrong:**

- **The notes they made stay with your account, not with them.** Their new workspace is empty. That
  is your decision from November and it is what the help page promises.
- **Their side-chat history goes with them** and is gone from your account, because only ever they
  could read it.

---

## Everything above was run on 2027-01-02, and what the project showed afterwards

Parts A to F were all worked through by the founder on the test project. Where the database could
confirm it independently, it was asked rather than taken on trust:

| Part | What the project showed afterwards |
|---|---|
| **A** (setup) | reviewer code `GYAN-REVIEWER01`: `access_grant`, Pro, 24 months, 0 of 50, **never expires**. The one before it died on 2027-01-11 while the store notes promised reviewers three times that it never expires. |
| **B** (a code signs somebody up) | ✅ founder |
| **C** (Google with no email typed) | ✅ founder — and it only worked after the Google **Client Secret** in Supabase was corrected. Nothing in Gyan was wrong. |
| **D** (a grant changes the limits) | `GYAN-GRANTCODE1` read **1 of 1 used** afterwards, so the grant was applied rather than the screen merely saying so. No live grant remains on that account, which is step 19 having been done. |
| **E** (the waitlist) | a fresh test address joined at 02:26 with a reason, was invited at 02:27, and the code it was sent, `GYAN-WAITLIST01`, now reads **1 of 1 used**. The whole chain, in the data. |
| **F** (the locks, 26–28) | ✅ founder |
| **F** (step 29, removal) | the teammate test account was removed from the team and now **owns** account `17daa4ae…`, `am_admitted` **true**, Free, 0 of 5. Before `20270102120000` that workspace would have come out locked. |

**Left over from my own probing, and visible on your admin screen.** Five throwaway accounts, all
`@example.com`, sit in the **Waiting for a code** and live-grant panels; they also account for one
use of `GYAN-OLDREVIEW1` and two of `GYAN-EXAMPLE123`. They are mine, not yours, and
`docs/runbook.md` has the safe way to clear them out.

---

## Part G — the things only you can answer

- **Is "invite-only while it is being tested" the message you want on the waitlist screen?** It
  promises no date anywhere, because there is no date — you invite people when you are ready. If
  you would rather promise something, tell me and I will put it in, but it then has to be true.
- **Should the reviewer code grant Pro for 24 months, or longer?** It never expires on its own, so
  the months only decide how long a reviewer's account stays on Pro.
- **Do you want the code box on the phones?** You chose yes, and it is built. If an App Store
  reviewer ever objects, one row in the dashboard takes it off the phones with no new build — the
  SQL is in `docs/runbook.md`.
- **21 help pictures are still generated and shown in no help entry** (from prompt 23). Still
  waiting on you.
- **What I can and cannot check on your test project**, said plainly, because the first version of
  this line said "I could not run any of this against your test project" and that was too strong.
  I can sign in as `TEST_USER_A`, `B` and `C` from `.env.local` and call the real functions — which
  is how the "Only the account owner" answer on 2027-01-01 was settled (that email is a team member
  and owns no workspace) and how Part D was confirmed afterwards (the code really did go to 1 of 1
  used). What I **cannot** do is push migrations: `scripts/db-push.js` needs `SUPABASE_ACCESS_TOKEN`
  and `SUPABASE_DB_PASSWORD`, and neither is in `.env.local`, by design. So **`npm run db:push:test`
  is always yours to run**, and until you do, a database change exists only on my machine. The proof
  behind this round is **479 checks on a throwaway Postgres with your real migration files**, which
  tries every door on a locked account rather than reading the code, plus 3,788 unit tests and 55
  browser scripts on these screens. What no test here can reach is Google itself: there is no real
  Google in any of them. **Part C is the part only you can do.**

---

## If something goes wrong

**"That code did not work" on a code you just made.** Check which project you made it in. The test
and live databases are separate and a code made in one does not exist in the other — this is the
single most likely way to hand a reviewer a code that does not work.

**The code box does not appear at all.** The switch is off in that project, or the `access-code`
function is not deployed. If the function cannot be reached the screen deliberately shows no box
— it fails **open**, because hiding the box from somebody who has a code is the worse mistake, and
the gate still holds either way.

**Sign up fails with something vague after a good code.** On the **email and password** path you
have half an hour from putting the code in to finishing; after that the hold expires and you
start again. On the **Google** path there is no half hour and no hold — the code is carried in
the browser and spent when you land.

**You signed in with Google and landed on "One last step" when you had typed a code.** The
browser did not keep it. That happens in a private window that blocks storage, or if you
finished in a *different* browser from the one you started in. Type the code on that screen; it
does exactly the same thing.

**"That code did not work" on the sign-up screen for a code you know is good.** Deploy the
`access-code` function again (step 3). It changed on 2 January to let the email box be empty,
and the old copy answers a different question.

**Continue with Google flashes and comes back, whatever you do.** Press F12, open the
**Console**, and try again. One line tells you the real reason:
`[gyan] Google sent you back with: ...`. `docs/runbook.md` has a section on what each reason
means. The commonest, and the one that cost 2 January, is **`Unable to exchange external
code`** -- which is not Gyan at all: it is the Google **Client Secret** in Supabase not matching
the one in Google Cloud.

**Somebody is shown "One last step" who never asked for a code.** This entry used to read *"You
locked yourself out. You cannot. The gate only runs when an account is created, so your own
account is untouched."* The first half is still true — turning the switch on cannot reach an
account that already exists, and the backfill proved it. The rest was too strong, and on
2027-01-02 it was wrong: **`remove_member` creates an account too**, for somebody being taken off
a team, and for one day that account came out locked. A sentence saying "you cannot" is how a
thing like that goes unlooked-at, so the honest version is: being locked is one column,
`accounts.admitted_at`, and anything that makes an account can get it wrong.

`docs/runbook.md` → **"When somebody cannot use Gyan and has no idea why"** has the query that
lists every locked workspace with its owner's address, and the one line that admits one by hand.
The admin screen shows the same list in its **Waiting for a code** panel.

**If you have no account in that project at all**, turn the switch off in the SQL editor.

---

## How to check these claims yourself, without me

```sh
npm run check        # 3,788 unit tests and the typecheck
npm run check:db     # 479 checks on a throwaway database, including 66 in section 43 for access codes and the gate
npm run e2e          # every browser script, including tests/33-access-codes.spec.ts
```

`npm run check:db` is the one that really proves the gate. It creates accounts, checks that one
made without a code comes out **locked**, then tries every door on it in turn -- making a note,
asking the chat, adding a person, recording, sending a bot -- and is turned away at all five. It
then uses a code, watches the same account come to life, watches a grant raise the limit and
then end, and counts the notes afterwards. It needs Docker running and throws the database away
when it finishes.

**What none of them answers:** whether a real email arrives in a real inbox, and whether Apple or
Google accept the review notes. Those are Parts A and E, and only you can do them.
