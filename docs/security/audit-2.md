# Security audit 2

**Date:** 2026-12-22
**Who did it:** Claude Code, reading every database file, every server function, every screen and
every document in the project.
**Database checked:** the TEST project `ofnspnobzesxmyqjxzad`, plus a throwaway Postgres 17 built
on this machine. **The live project still does not exist.**

Gyan is **built to support HIPAA and GDPR requirements, pending legal review.** That sentence is
deliberate. It is not the same as saying Gyan is HIPAA compliant or GDPR compliant, and nobody
should write that anywhere until a lawyer has said so in writing.

---

## Why there is a second audit

`docs/security/audit-1.md` was written on 2026-11-20, at prompt 11. Its own closing section says,
in plain words, **"The meeting bot is not covered, because it is not built and its switch is
off."** Since then the following shipped, and none of it has been through one review as a whole:

- the meeting bot, its webhook, and five meeting platforms
- calendar sign-in for Google and Microsoft, and rules that join meetings by themselves
- recording a meeting from a browser, and recording a room on a phone
- mind maps, and searching by meaning — which brought **a new vendor**, OpenAI
- the audio player, highlights, **public share links**, and exporting a note
- meeting templates, real speaker names, follow-up email drafts
- **posting into Slack and Teams, the action item hub, and reminder emails**
- the phone app itself, now installed on a real iPhone and a real Android

The shape of the system changed in ways that matter for security, not just in size:

| | At audit 1 | Today |
|---|---|---|
| Tables | 17 | **37** |
| Server functions | 7 | **26** |
| Functions that answer **with no login at all** | **0** | **6** |
| Kinds of email Gyan sends | 1 | **4** |
| Paid vendors | 2 | **5** |
| Things Gyan encrypts itself | 0 | 1 (a channel webhook) |

Six doors that open without a Supabase login is the single biggest change. They are
`bot-webhook`, `calendar-webhook`, `calendar-oauth`, `channels-oauth`, `unsubscribe` and
`share-view`, and each is justified by name in `supabase/config.toml` — which is itself a good
sign: the list exists so a copy-paste cannot quietly add a seventh.

---

## The short version, for the founder

**Nothing found in this audit could have let one customer read another customer's notes.** That
is the thing that would end the business, and it is the thing that is strongest.

**Twenty-eight problems were found. None is severe. Twenty-one are fixed.** Twenty-seven came out
of the review itself; **the twenty-eighth was found by the founder on 2026-12-23**, working
through the manual checklist, when a post to Teams said "Posted" and never arrived. That one is
Q13, and finding it that way is the argument for the checklist. Three of the twenty-seven are
about this round's own work rather than Gyan's: a fix of mine put two buttons
with the same name on one screen, running the browser scripts at phone width for the first time
broke four more, and two scripts blamed the audio player for something the test browser could not
do. They are written up at Q10, Q11 and Q12 rather than quietly corrected. The three worth knowing about:

1. **The reminder sweep could have emailed every customer twice** — and you are about to be told
   to put it on an hourly timer. Fixed.
2. **The checklists told you to paste your project's master key into a scheduled job**, where it
   sits in plain text that anybody with dashboard access can read. The documents are fixed; the
   key itself is yours to rotate if you have already used it.
3. **Three things the record of what happened claimed to record were never recorded** — deleting
   a note, and turning two-factor sign in on or off. Worse, audit-1 says in so many words that
   two-factor changes are written down. They were not. Fixed, and this is a finding against that
   document as much as against the code.

And one that is not a bug but is the biggest gap on the page: **nothing watches Gyan.** There is
no error monitoring of any kind — no Sentry, no `expo-observe`, nothing — so the first you hear of
a problem is a customer telling you. That is in `docs/launch-checklist.md` as a launch blocker.

---

## Part 1. What is strong, said first and on purpose

A list of problems reads as though everything is broken. It is not, and the half that is right is
load-bearing. Every line here was checked, not assumed.

| What | How it was checked |
|---|---|
| **All 37 tables have row security on.** No exceptions, and a set-difference of "tables" against "tables with it on" is empty. | Read from the catalogue, not from a list somebody typed. |
| **All 203 `security definer` functions pin their lookup path shut**, every one to the empty string, which is the strictest form. | Counted: 203 definitions, 216 `set search_path` lines, zero unpinned. |
| **Nothing at all is granted to the public.** `grant ... to anon` appears zero times across 40 database files. | Grep, then confirmed against the live catalogue. |
| **Not one table can be written to from the app.** Every write goes through a function that checks who you are first. The only exception is seven named columns on your own profile row. | Section 41 of the behaviour checks reads this out of `information_schema` rather than naming tables, so a new table is checked the day it arrives. |
| **Nobody can make themselves a Gyan admin.** `is_admin` has no write grant. | Named check, because it is the one that would hand somebody the builders-only plan switch. |
| **The record of what happened cannot be edited or deleted by anybody**, the project's own master key included. A rule could not do that, so a trigger does. | Tried for real, as the server, against a real database. |
| **No calendar refresh token is stored anywhere.** There is no column for one, and there never will be. The token exists for the length of one function call. | Read every line of the calendar path. |
| **No secret reaches the app.** Only four `EXPO_PUBLIC_` names exist and all four are addresses or switches. | A test refuses the rename that would publish one. |
| **Exports live in a bucket with no rules at all**, so nobody can reach one through the app by any path. | Unchanged since audit-1, re-read. |
| **The AI has no tools.** The worst a completely successful prompt injection can do is produce wrong words on a page. | A test watches the whole project to keep it that way. |
| **Path traversal, open redirect, SSRF through a pasted webhook, and email header injection** are each closed, with the reasoning written down at each site. | Re-read all four. The Teams host check's leading-dot subtlety is correct. |
| **No log line anywhere carries a meeting's words, an address or a key.** | Enforced by a test that reads every server file. |
| **No user-facing string anywhere in the app mentions HIPAA, GDPR or a BAA.** | Grepped the whole repo; see Part 4. |
| **An outsider with a valid login cannot reach another account's note through any function**, including the ones that take a note id in the body. | Tried live on 2026-12-23 as B against a real note of A's: chat 403, four more 400, and export returns only B's own account. See Part 3, the attacker pass. |

---

## Part 2. What was found, one by one

Severity is **my own judgement** and is labelled as such. Nothing here is hidden, minimised, or
left out because it was embarrassing.

### S1 — The encrypted channel webhook could be read out of the REST API *(low — fixed)*

`supabase/migrations/20261221100000` says, in a comment on the function that reads channel
settings:

> THE CIPHER NEVER COMES BACK OUT THROUGH THE APP'S DOOR. `get_channel_settings` is built from
> named fields rather than by handing back settings, because handing back a blob is how a secret
> escapes the day somebody adds a field.

That was true of the **function** and untrue of the **table**. `select` on `integrations` was
still granted to a signed-in person, with an "Owner reads integrations" policy still live — so an
account owner could ask for `integrations?select=settings` and be handed `webhook_cipher` and
`webhook_iv`.

**How bad it was, honestly: not very.** It is ciphertext, the key is a function secret and is not
in the database, and the person who could read it is the person who connected the webhook and can
read the real address in Slack whenever they like. What makes it worth fixing is not the blast
radius. It is that **the comment described a system that did not exist**, and the failure it names
— "the day somebody adds a field" — had already happened.

**Fixed.** The policy is dropped and the read grant revoked. Every real read already went through
a function that names its fields, so nothing in the app changed; a behaviour check proves both
halves, and putting the grant back makes it fail.

**And it is now proved on the real test project, not only on a throwaway database.** The live
privacy test used to list `integrations` among the tables where a stranger is shown an empty list;
after the fix it is **refused outright** — *"permission denied for table integrations"* — because
Postgres now stops at the grant and never reaches the rules about rows. That is a stronger answer,
so the test was rewritten to ask for the refusal by name rather than loosened to accept either.

### S2 — The checklists put your master key into a table in plain text *(low-medium — documents fixed; the key is yours)*

`docs/testing/prompt-22.md` and `docs/testing/prompt-11.md` both tell you to schedule a sweep like
this:

```sql
headers := jsonb_build_object('Authorization', 'Bearer <your secret key>')
```

`cron.job.command` is stored as plain text and is readable from the SQL editor by anybody with
dashboard access. That key is exactly what `isOurOwnServer` accepts, and `reminders` and
`retention` are gated on nothing else — so it is the key that **can email every one of your
customers and delete every note in Gyan**.

**What saves it today is that nothing is scheduled yet**, which was itself a deliberate decision
(a job that deletes customer work should be switched on knowingly). Both documents now use
Supabase Vault instead. **If you have already created either job with the key pasted in, rotating
that key is on your list** — it is in `docs/launch-checklist.md`.

### S3 — A webhook could be replayed *(low — fixed)*

The bot service signs every delivery with an id, a timestamp and an HMAC, and Gyan has always
checked all three. What it never did was **remember the id**, so inside the five-minute freshness
window the same event could be sent again and again and each time be believed.

**The interesting part of the fix is which events are claimed, and it is deliberately not all of
them.** A phase event — "the bot is joining", "the bot is recording" — is **not** claimed, because
the phase branch answers 500 on a failed write *on purpose* so the service tries again, carrying
the same delivery id. Claim it and that retry is refused as a replay, and the note it was trying
to rescue sits on "Joining" for ever with nothing to say why. That is worse than the thing being
prevented, and replaying a phase event changes nothing anyway, because the phase only ever moves
forwards.

A **recording-finished** event is claimed, because that branch answers 202, which the service
reads as success and never retries. There is no legitimate second delivery, and a second one costs
a download and an upload racing the first to write the same file. The same asymmetry is applied to
the calendar webhook, where a sync is the expensive half.

**It costs no money either way** — the bot service charges for the call, not for our fetching of
it. This is about two copies of the same work.

**Fixed.** A new `seen_webhooks` table, a `claim_webhook` function that inserts and reports
whether a row landed (one step, decided by the primary key — asking "is it there?" and then
writing it is two steps with a gap that two deliveries arriving together would both walk through),
and a weekly tidy-up. An event with **no** id at all is let through rather than refused: this is a
guard against a repeat, not a new way for every webhook to break.

### S4 — Localhost was allowed unless somebody remembered to switch it off *(low — fixed)*

```ts
if (Deno.env.get('GYAN_ALLOW_LOCALHOST') !== '0') { /* allow localhost:8081 and three more */ }
```

The default was the wrong way round, and the name appeared **in no checklist and not in
`.env.example`** — which is the file anybody setting up a new project actually works from. So a
brand new production project would have shipped answering web pages running on somebody's laptop,
without anybody having chosen that.

**Keeping the proportion straight:** this is depth, not the lock. These functions are opened with
a bearer token rather than a cookie, so a page on somebody's machine has nothing to send. What it
would have bought an attacker is the ability to **read an answer** if a token ever leaked onto such
a page — the second thing that turns a small leak into a real one.

**Fixed.** It is opt-in now: `GYAN_ALLOW_LOCALHOST=1` or nothing is allowed. It is in
`.env.example` and in the launch checklist, and the test is written to fail if the default is ever
put back.

### S5 — The OAuth `state` is not single use *(informational — recorded, not fixed)*

Both callbacks check an HMAC and a ten-minute expiry, and neither keeps a nonce, so one state
string is replayable inside its window. This is bounded to near-zero by the authorization **code**
being single-use at Google, Microsoft and Slack — Slack even has a named error for it. The
signature is doing the security-relevant work. **Recorded and accepted.**

### S6 — Three things the record of what happened promised and never delivered *(medium for honesty, low for risk — fixed)*

`audit_log`'s own check constraint has allowed `note_delete`, `two_factor_on` and
`two_factor_off` since the table was built on 2026-11-21. **Nothing had ever written one of the
three.** `note_export` was in the same state for a month and was fixed in prompt 20; these are the
rest of it.

**This is a finding against audit-1 as much as against the code.** That document says, of
two-factor sign in: *"Turning it on and off is written to the audit log."* It was not true when it
was written. A security document containing a sentence like that is worse than one that says
nothing, because somebody will rely on it in a customer answer.

**Fixed.**
- **Deleting a note** is written inside `delete_note` and `delete_notes`, which is the stronger
  place than the app: the row cannot be forged, cannot be forgotten by a caller, and is written
  **before** the delete so it outlives the thing it describes.
- **Two-factor on and off** go through `record_my_action`, for the same reason exporting does:
  Supabase's own login service turns it on, so there is no server call of ours to hang it off.
  The interesting part is telling the two jobs apart — one function both switches it on and signs
  people in with it afterwards, so writing "turned on" every time it succeeded would have meant
  every sign-in for the rest of somebody's life claiming they had just turned it on. A factor
  waiting to be confirmed is `unverified`, which the library already reports, so the question is
  answerable inside the library and no screen had to be told which job it was doing.

**Still not recorded, and accepted:** sending or stopping a bot, joining a recording,
transcribing, summarizing, and sending a follow-up email. The first and last are the ones worth
adding next — sending a bot into a meeting and emailing a draft to colleagues are both things an
owner would want to see — and they are on the open list below rather than done, because this round
had bigger things in it.

### S7 — The two OAuth callbacks each have one lock, not two *(low — fixed)*

`channels-oauth` checks the return path at the moment it **uses** it (`safeReturnPath`, added
2026-12-22 after a real bug). `calendar-oauth` had no such check and relied instead on the
`calendar` function restricting it to a two-entry allow-list at the moment it **signed** it.

Both are closed today. **Neither had both halves** — and the asymmetry is the exact shape of the
bug that bit on 22 December, where `channels` signed a whole address while `channels-oauth` put
the site address in front of whatever came out, each half defensible on its own, which is
precisely why nothing caught the pair.

**Fixed.** `calendar-oauth` now uses the same function, from the same file rather than a second
copy of a regular expression that has to stay in step with it — two escapers drifting apart is a
mistake this project has already made once. The tests describe **the join**, not either half.

### C1 — The reminder sweep could email everybody twice *(the most serious finding — fixed)*

`reminders_due` decided who to email by one condition and one only:

```sql
where extract(hour from p.local_now)::int = p.reminder_hour
```

"Is it their hour?" — with nothing anywhere asking **"and have they already had this one?"**. Call
the sweep twice inside that hour with `{"confirm": true}` and every eligible person is emailed
again. Nothing in the function, in the server function, or at the mailbox would have noticed.

**Why this is not theoretical:**

- You are being told, in `docs/testing/prompt-22.md`, to create an **hourly** cron job that calls
  it with confirm true. A job that overlaps, or is created twice, or is run by hand while it is
  also scheduled, sends everything twice.
- The obvious thing to do when a sweep looks like it did not work is to run it again. That is
  exactly what happened on 22 December, three times, while four separate faults were being found
  — and it was harmless **only because the sweep was broken and sent nothing**.
- `security_settings` has carried a `reminder_send` row (20 a person an hour, 200 an account)
  since the day reminders were built, and **nothing had ever read it**.

The ceiling it runs into is not a bill. It is the mailbox: 1,000 a day shared with recaps, invites
and follow-ups, and a throttled mailbox stops delivering the emails you cannot afford to lose.

**Fixed, in SQL and not in the server function**, because whatever decides who gets an email has
to be the same thing that decides who has already had one, or the two answers can disagree. The
window is 20 hours for the daily email and 6 days for the weekly digest — comfortably under 24 and
7 so tomorrow and next week still go out, comfortably over 1 so a double-fire is blocked. **A send
the mail server refused blocks nothing**, because the person was never told. The log had to learn
to tell the two reminders apart, or a Monday digest and that Monday's due-soon email would each
block the other; the word is pinned inside the logging function rather than trusted from the
caller, because a typo there would show up as everybody being emailed twice. The `reminder_send`
row is read at last, as a backstop that skips one person rather than stopping a whole sweep.

Eight behaviour checks cover it against a real Postgres, and removing the fix makes the right one
fail.

### C2 — The mailbox's own daily limit enforced nothing *(medium — fixed)*

`_shared/sender.ts` has carried this since recaps were built, and said so itself:

```ts
export const MAILBOX_DAILY_LIMIT = 1_000;
// Nothing in the code enforces it; it is written down here so the number is somewhere
// when sends start being refused.
```

Four senders shared a ceiling nothing counted towards. Going past it costs no money; it costs
**deliverability**, which is worse.

**Fixed.** The ceiling lives in `security_settings` under `mailbox_send`, is counted in
`rate_limits` under a new `service` scope with a **daily** window, and is asked about before every
single send rather than once per batch, so the count matches what really went.

**It deliberately does not fail open**, which is the opposite of every other limit in Gyan, and the
difference is argued rather than assumed: there is nothing behind it, what it protects is the
mailbox's standing with Hostinger rather than a bill, and being throttled breaks a password reset
or an invite, not the emails you could afford to lose.

When it runs out the sweep **stops** rather than carrying on and failing everybody: a person
skipped is still due their reminder and the next sweep picks them up, while a person written down
as "failed" reads like a bad address for ever.

### C3 — The one paid path with no limit at all *(medium — fixed)*

`embed`'s **indexing** path was gated by `isOurOwnServer` and nothing else — and `summarize` fires
it automatically for every note that becomes Ready, up to eight paid OpenAI requests a note, with
no per-account ceiling of any kind. The **search** path has always had one.

**Fixed.** It is counted against the note's own account (there is no person on that path — a note
indexes itself), and counted **before** the work is handed to the background, because once it is
handed over the answer has already gone back and there is nothing left to refuse with. Over the
limit, **the note is left alone rather than failed**: it is Ready, it has its transcript and its
summary, and keyword search still finds it — exactly what happens when there is no embedding key
at all.

### C4 — Cap hits were invisible in the one place built to show them *(low — fixed)*

`bot_attempts` has had a `result` of `refused` since prompt 15.5, and a view counts it — but
`record_bot_phase` never wrote one, so **the refusal dashboard read zero for ever**. The caps are
the whole reason the bot cannot run up a bill, and nobody could see them working.

**Fixed, and it had to be fixed outside SQL**, which is the part worth knowing: every refusal comes
out of `private.assert_bot_allowed` **raising**, and a row written inside the transaction that
raised goes away with it. The only place left is the server function, after the refusal has come
back. The word written down is Gyan's own vocabulary and never the database's raw error text,
because an error message is the one place a meeting's title could leak into a table whose standing
promise is that no words from any meeting ever reach it — there is a test for exactly that.

### C5 — Every hourly limit fails open at once if the counter is unreachable *(low — recorded, partly addressed)*

`underRateLimit` lets a request through when it cannot reach its counter, and says so. That is the
right call for availability, and its comment argues the monthly and daily caps still hold — which
is **true for meetings and bot hours and not true** for translate, mind-map, follow-up,
summary-template or embed, none of which has a second line of defence.

**Recorded, not changed.** Failing open is still right; what is wrong is the absence of a second
lock behind five of them. It is on the open list.

### C6 — Two smaller leaks *(low — fixed)*

- **Translate's internal door never set the account**, so every translation bought by the recap
  path counted the person's half of the hourly limit and left the account's half — 200 an hour —
  counting nothing at all. **Fixed**, reading the account from the note rather than from the
  request, because naming an account would be a way to spend somebody else's allowance.
- **A chat retry did not count against the day's questions.** After the day's twenty were used
  up, every one of those twenty could be retried, and each retry paid Claude again; the hourly
  limit was the only thing in the way. **Fixed as a refusal, not a charge**: a retry still does not
  use up a question — you should not lose one because the first answer came back wrong — but you
  cannot retry at all once the day is spent, which is the sentence asking a fresh question has
  always given.

### C7 — A long recording ate the hour's transcription allowance before paying for anything *(low — fixed)*

`join-recording` counted every call against `transcribe`, which is 30 a person an hour — and a
long recording calls it **up to 24 times**, once per block of five-second pieces. So one two-hour
meeting could eat eighty per cent of that person's transcription allowance before a single second
of audio had been sent anywhere, and the next thing they tried would be refused with "Gyan is
catching up".

Joining costs nothing. It reads pieces out of Gyan's own bucket and writes one file back. The paid
step is the transcription at the end, which the `transcribe` function counts itself — so the old
arrangement charged a paid allowance for free work, up to twenty-four times over. **Fixed:** its
own `join_recording` kind, 150 a person an hour, which is six full-length recordings.

### C8 — Payments do not exist *(not a bug — for the launch checklist)*

RevenueCat and Stripe appear in the spec and in one comment. There is no SDK, no webhook and
nothing to verify — so **the one webhook surface that will need a signature check is unbuilt**, and
Upgrade is greyed out. Noted so that it is a known gap rather than a surprise.

### Q1 — `npm run lint` has never actually run *(low — partly fixed)*

`expo lint` is wired up and listed in CLAUDE.md as a command whose warnings are "known". There is
**no eslint config and eslint is not installed**, while source files carry
`eslint-disable-next-line` comments for a linter that is not there. See Part 5 for what happened
when it was finally run.

### Q2 — A whole help page nobody can open *(low — fixed)*

The `channels` help entry — "Slack and Teams", 48 lines, four generated screenshots — has no
`helpId="channels"` anywhere in the app. Prompt 22's newest feature shipped with help nobody could
reach. `HelpButton` returns nothing for an unknown id, which is also how `helpId="transcript"`
pointed at a help entry that never existed for weeks before prompt 20 caught it.

### Q3 — A public, logged-out page with no screen-reader labels at all *(low)*

`unsubscribe/[token].tsx` is a hundred real lines reached from an email link by somebody who has
never signed in, with no accessibility props. `ask.tsx` and `design.tsx` are also at zero. See the
accessibility section of `docs/testing/prompt-23.md`.

### Q4 — Twenty-one help pictures nobody looks at *(cosmetic)*

All 21 are generated on every run and cited by no help entry, because the specs photograph both
widths while the entry names one. The `home` entry is the clearest case: the filters, the dates,
select mode, deleting and searching are all photographed at both widths, and the entry cites three
pictures in total.

**A correction to an earlier draft of this document, recorded rather than quietly fixed.** It said
`recap-email-translated-390.png` was "a true orphan, produced by nothing". That was wrong:
`tests/08-recap-email.spec.ts:128` makes it. The draft had been checked against
`tests/screenshots.spec.ts` alone, which is where almost every help picture is made -- and
"almost" was doing the work. It is the same kind of mistake this audit criticises audit-1 for,
caught in this document before it was committed rather than a month later, and it is why the claim
now reads "cited by no entry" instead of "made by nothing": one of those is checkable in one place
and the other is not.

**Nothing is deleted.** CLAUDE.md says to ask before deleting anything, and a generated picture is
cheap to keep. Whether to cite them or stop taking them is the founder's call, and it is in
`docs/testing/prompt-23.md`.

### Q5 — No performance test of any kind *(low — recorded)*

`measure:home` is a manual script needing real credentials, so Home's timing can drift with
nothing to say so. The figures measured this round are in `docs/testing/prompt-23.md`.

### Q6 — A phone uploads whole video files *(known limit — recorded)*

`audio-extract.ts` returns nothing on a phone, so video is never shrunk there, against a 50 MB
bucket cap. Written down as a limit rather than left to be discovered.

### Q7 — One raw colour in a screen *(cosmetic — fixed)*

`'#FFFFFF'` behind the two-factor QR code. Defensible — a QR needs a true-white quiet zone — but
`Colors.heading` is the same value. Token discipline is otherwise intact across all 40 screens.

### Q8 — "SOC 2" appears nowhere in the project *(not a claim problem — the opposite)*

It is the question a buyer asks straight after HIPAA, and there is no prepared answer. A line for
`docs/legal-checklist.md`.

### Q9 — The data model said 35 tables and there were 36 *(cosmetic — fixed)*

`reminder_rules` arrived with reminder emails and the count line was not updated. Found by
counting the rows against the migrations. The real guard is the test that asserts the exact list,
which is what caught the table added this round; the sentence is the human copy and has now
drifted once, so the document says to trust the test over it.

### Q10 — Several help buttons on one screen all announce themselves as "Help" *(accessibility — partly fixed)*

**Found by this round's own fix breaking a test, which is the honest way to describe it.** Making
the Slack and Teams help reachable (Q2) put a second "?" button on Settings → Integrations, beside
the one the page already had in its header. Both carried `accessibilityLabel="Help"`, so:

- a screen reader reads out two buttons with the same name and no way to tell them apart, and
- `tests/09-settings.spec.ts` could no longer say which button it meant, and stopped with
  *"strict mode violation: resolved to 2 elements"*.

The test was right and the screen was wrong. `HelpButton` now takes an optional `label`, the two
channel buttons say **"Help with Slack and Teams"**, and the settings test asks for the page's own
button *exactly* so the two cannot be confused again. A new check asserts that no two help buttons
on the Integrations screen share a name.

**What is NOT fixed, and predates this round.** The note screen has had the same clash since
highlights were built: the page's help button and the Highlights section's help button are both
called "Help", and the dialogs (export, share, recap, follow-up, speakers) each add another on top
of the page's. The suite already works around it — `tests/06-translate.spec.ts:333` and
`tests/07-recap.spec.ts:320` both reach for `.last()` rather than naming what they want, which is
the symptom written down in test code. Renaming all forty page-level buttons is a change of its
own and is not being done at the end of a review round. It is listed in Part 6.

### Q11 — Four browser scripts had only ever been run in a wide window *(test quality — fixed)*

Running the whole suite a second time at 390 × 844, which had never been done, failed four
scripts. **None was a bug in the app.** Each was a script that had written a desktop layout down
as a fact:

| Script | What it assumed | What is true |
|---|---|---|
| `06-translate.spec.ts:105` | clicking the dimmed backdrop closes the More sheet | it does — but the backdrop covers the whole window, so its *centre*, where a plain click lands, is under the sheet at phone width. The top-left corner is bare at both widths. |
| `18-calendar.spec.ts:696` | the same, for the help panel | the same |
| `28-speaker-names.spec.ts:140` | the same, for the speaker panel | the same; this one happened to still pass, and was fixed with the others rather than left as a trap |
| `20-mind-map.spec.ts:112` | a map opens at 100% and one press of + makes it 125% | a map opens at the size that **fits** the space it has, so a narrow window starts at 83% and + makes it 108%. What is promised is a step of 25 points, which is what the script now checks. |

The app behaves correctly at phone width in all four cases: the sheets can be closed by tapping
the bare strip above them, by the Close button inside them, or by Escape on the web, and the map
fits itself to the screen and then steps. What this says about the suite is worth saying plainly:
**690 scripts had only ever proved the app works in a 1280-pixel window**, and the phone-width
project added this round is what turned that from an assumption into a measurement.

The measurement, with the round's final code: **1,328 passed, 54 skipped, 0 failed, in 2.0 hours**
-- 691 scripts at 1280 x 720 and the same 691 at 390 x 844. Of the 54 skipped, 50 are the
recording scripts and 4 are the audio-player pair at each width; neither group has ever run on this
machine, for the reasons in Q12, and the skips are declared by the scripts rather than silent.

### Q12 — Two tests blamed the audio player for something the browser could not do *(test quality — fixed)*

Late in the round the two scripts that need a recording to really **play** began failing, on the
machine they had passed on hours earlier. The player said "Pause", the file's length was read
correctly as 2:00, and the position sat at 0:00.

**It was measured rather than guessed at**, because an audio player that has stopped working is
worth being sure about:

- The audio element was inspected mid-failure: fully loaded (`readyState` 4, all two minutes
  buffered), `paused` false, no error, volume 1 — and `currentTime` stuck at 0 after three seconds.
- Every one of this round's code changes was taken away with `git stash` and the scripts run
  again. **They failed in exactly the same way**, so it was not this round and not the app.
- A bare audio element of the test's own, playing two seconds of silence and touching nothing
  Gyan wrote, was played three ways on that machine:

| How it was played | How far it moved in 1.5 seconds |
|---|---|
| **volume 1, not muted** — what the app does | **0.064 s, which is a stop, not slowness** |
| volume 0 | 1.436 s |
| muted | 1.434 s |

So `chrome-headless-shell` on that machine **could not start an audible output at all**, and the
instant a sound is silenced it runs perfectly. Nothing was wrong with Gyan.

**What was wrong was the scripts.** `tests/22-record.spec.ts:106` has coped with exactly this
unreliability from the other direction since it was written — it measures whether the fake
microphone makes any sound and **skips with a sentence** when it does not. On the run that found
this, 25 recording tests skipped for that reason while these two failed, because these two had
never been given the same guard. They have it now, and it probes **at full volume and unmuted**:
the first version of the probe politely muted itself and therefore reported that everything was
fine on the very machine where nothing was.

**What this does not do is hide a bug.** The probe plays its own sound, not Gyan's. If a bare
element at full volume will not move, no player could; if it does move and Gyan's player still
sits at zero, the test fails, which is the reason for keeping it. The honest residue is that
**on this machine the player could not be observed working today**, which is why
`docs/testing/prompt-23.md` asks for it to be confirmed by hand — it takes five seconds and a
person can hear the answer.

### Q13 — "Posted to Teams" is a claim Gyan cannot check *(found in testing — one half fixed)*

Found on 2026-12-23, while the founder was working through Part C: a post to Slack arrived, the
same post to Teams said **"Posted to gyan"** and no message appeared in the channel.

**What was established, from the project's own logs rather than from reasoning.** All four
`channels` calls answered **200**, which means `postToChannel` saw a 2xx from Microsoft: the
address passed `isTeamsWebhook`, the request was sent, and Microsoft took it. The card is also not
too big — `fit()` caps a post at 3,500 characters against Microsoft's documented 28 KB limit — and
`GYAN_APP_URL` is set, so the card's "Open in gyan" link is a real `https` address rather than the
bare `/note/<id>` that an unset variable would have produced.

**The one real mismatch, now fixed.** Microsoft's connector reference gives the trigger's request
body as a table, and the row for `contentUrl` reads *"yes | string | Value should always be null"*
— required, and required to be null. **Gyan omitted the field entirely.** Their own JavaScript
sample sends `"contentUrl": null`; one of their Base64 examples omits it, which is presumably why
Gyan did too and why nothing caught it. It is now sent, with a test, and reverting the fix makes
that test fail. **This is not proven to have been the cause** — it is the only difference between
what Gyan sent and what Microsoft documents, which is a different and weaker claim.

**The half that is not fixed is the honest one.** Slack's webhook answers 200 after it has posted,
so "Posted" is true. For Teams, **Microsoft documents neither the status code their trigger
returns nor whether it answers before or after the flow runs** — checked on 2026-12-23 across the
support page, the connector reference and the incoming-webhook page; the Power Automate page that
would say is a 404. So a 2xx from a Workflows address cannot be read as "the message arrived", and
Gyan says "Posted" on the strength of one anyway. Everything after that acceptance — whether the
flow is switched on, whether it still has an owner (Microsoft warns that workflows "can become
orphan flows in the absence of an owner"), whether its run failed — is invisible to Gyan and
visible only in the customer's own Workflows app.

That is a wording problem rather than a bug, and it is **not** fixed in this round: changing what
that message says is a screen change, and this round is a review. Open item 17.

---

## Part 3. The permission test: owner, member, outsider

The founder asked for three accounts and every screen and every server function tested against
each. It was done in two layers.

**The database layer** — `npm run check:db`, on a throwaway Postgres 17 built on this machine,
with real people signed in and the rules really tried. **No live data is touched and no key is
needed.** It went from 374 checks to **411**, and the new ones are deliberately written so that
**nobody wrote the list of tables**: the sweep asks the catalogue what exists and holds each table
to the same rules, so the next table added to Gyan is checked on the day it arrives.

| Question | Answer |
|---|---|
| Can a signed-in person write to any table directly? | **No.** Not one of the 37. |
| Which columns can they write? | Seven, all on their own profile row. Not `is_admin`. |
| Which tables are shut to the app completely? | Four: `rate_limits`, `seen_webhooks`, `integrations`, `export_log`. All four have row rules on as well, so a stray grant later is not enough on its own. |
| **Can an outsider see anything of another account?** | **No.** Asked of **31 tables**, scoped to that account's id, as a real signed-in outsider. Two of the four refuse outright rather than answering nothing. |
| Is any table tied to no account at all? | **No.** Every one is either reference data, personal, server-only, or carries an account — and a table in none of those categories makes the check fail **by name**. |
| Can a member read the account's notes? | **Yes**, which is the point of an account. |
| Can a member read the account's history? | **No.** Owner only, by rule. |
| Can a member read a colleague's private chats or unsent follow-up drafts? | **No.** |
| Can a member see what the AI has cost the account? | **Yes, and that is on purpose** — the plan screen shows usage to everybody on the account and there are no words from any meeting in that table. Written down here so it is a decision somebody made rather than a thing nobody looked at. |

**Two things this sweep learned the hard way**, both kept in the comments because they would waste
somebody's afternoon otherwise:

1. **The outsider has their own work.** The sign-up trigger gives every person an account, so the
   first version of the sweep counted the outsider's own notes as a leak and reported five
   tables as broken. The question is never "can they see rows" — it is "can they see **that**
   account's rows".
2. **`information_schema.tables` is filtered by privilege.** As a signed-in person it does not
   list the four tables that grant nothing, so a sweep driven from it silently skips exactly the
   tables most worth checking — and reports that none of them refused anything. The list comes
   from `pg_catalog.pg_class` instead.

**The HTTP and screen layer is not done, and that is stated rather than implied.** It needs a
third real login on the test project, which the founder is creating by hand as
`TEST_USER_C_EMAIL` / `TEST_USER_C_PASSWORD`. Until then, what is proved is the database layer —
which is where the rules actually live — and the HTTP half is written up as numbered steps in
`docs/testing/prompt-23.md` rather than reported as a pass nobody got.

### The attacker pass, added 2026-12-23 at the founder's request

The founder asked for "fake penetration testing with fake data" after finishing the by-hand
checklist. This is **not** a penetration test of the running service by an outside party — nobody
attacked the infrastructure, and Supabase's own layers were not touched. It is Gyan's own doors,
tried from the outside with forged and borrowed credentials, on the test project, against made-up
data. Every attempt was turned away, and every attempt is now a standing test in
`__tests__/edge-doors-test.ts` (24 door checks) and the IDOR block beside them (7 more), so a guard
that is weakened later fails a test rather than going unnoticed.

What was tried, and what came back:

| Tried | Answer |
|---|---|
| `bot-webhook` and `calendar-webhook` with no signature, and with a forged one | **401**, every time |
| `calendar-oauth` and `channels-oauth` with a forged `state` | **302 to `…=rejected`** — the forged state is never trusted |
| `unsubscribe` with a made-up token | **400 `bad_token`**, and it does not say whose |
| `share-view` with 64 random hex | **200 `not_found`** on purpose (a 404 would reveal whether a link exists), carrying no note |
| the nine login-only functions with no token | **401** `UNAUTHORIZED_NO_AUTH_HEADER` |
| `reminders` and `retention` with the **publishable** key as a bearer token | **403 `not_allowed`** — the key printed into every phone buys nothing |
| `select *` on `meetings`, `profiles`, `accounts`, `integrations`, `audit_log`, `security_settings`, `plans` with the anon key | **401 `42501` permission denied** — refused at the grant, not shown an empty list |
| the deployed site asked for a source map, `.env`, and a directory listing | **404 / 403** — nothing served |

**The one worth dwelling on, because it is the classic finding: IDOR.** Several functions take a
`meeting_id` in the request body. As **B, a complete outsider**, each was handed a **real note of
A's** (read as A, so nothing was seeded):

- `chat` → **403 `not_allowed`**, no content. It reads the note through the caller's own login, so
  row-level security hides it and the function refuses.
- `follow-up`, `mind-map`, `summarize`, `channels` → **400 `bad_request`**, no content.
- `export` → **200**, and this is the one that needed looking at rather than trusting: `export`
  takes no note id at all, it exports the *caller's* account. The injected id changed nothing. The
  file it produced was fetched and read: it landed in **B's own folder**, held B's own id and
  email, and contained **no trace of A's account or A's note**. The 200 is correct, not a leak.

No cross-account read succeeded by any route. The account a function acts on comes from the
caller's token, never from the body, and the one function that takes an id uses it only to look
the note up under the caller's own login.

**Found on the way, and now resolved:** `TEST_USER_C` in `.env.local` could not log in. Two
faults, one after the other — the email was `@hotmail.com` where the account the founder actually
made is `@gmail.com` (fixed here, since an email is not a secret and the project's auth log settled
which was real), and then the **password** stored there did not match either, the exact failure the
memory note *"test user password goes stale in .env.local"* describes. The founder put the right
password in on 2026-12-23, and all three now log in. With C working, the **member-role positive
control is automated too**: C, a member of A's account, *can* read A's note under RLS — the proof
that the boundary lets a teammate through rather than being a wall. The full live suite is
**80 checks** (`supabase-rls`) plus **32** (`edge-doors`), and it passes in strict mode
(`GYAN_REQUIRE_LIVE_RLS=1`), which turns a missing login from a quiet skip into a failure.

---

## Part 4. Where the words HIPAA and GDPR appear

The founder asked for every place these words appear in the app, on screens, or in documents, and
whether any of them claims compliance. **None does.**

**In the app, on any screen, in any help text: zero.** No user-facing string anywhere in `src/app`
or `src/components` mentions HIPAA, GDPR, SOC 2, compliance or a BAA. The only mention in shipped
code is a comment in `src/content/bot-consent.ts`: *"Nothing here is legal advice and nothing here
may be presented as compliance with anything."*

**In the database files: three mentions, all non-claiming**, in `20261120100000_security_baseline`
and two notes about which vendors offer a BAA.

**In the documents: 73 mentions**, concentrated in `vendors.md` (31),
`security-docs-test.ts` (24) and `hipaa-checklist.md` (17). Every one is either the agreed
sentence, a quote from a vendor about **themselves**, or an explicit statement that Gyan is not
compliant.

**It is policed by a test, not by care.** `__tests__/security-docs-test.ts` scans the whole project
for eight forbidden phrasings — the obvious ways of claiming the two certifications, which are
listed in that file and are deliberately not written out again here — requires the agreed sentence
to be present, and requires `hipaa-checklist.md` to keep saying that no BAA is signed with any
vendor. It carves out exactly one legitimate pattern: a quote from Supabase about Supabase.

**That test earned its keep while this very document was being written.** An earlier draft of this
section quoted three of the forbidden phrasings as examples of what is forbidden, and the test
refused the whole document for it. It was right to: a scanner cannot tell a quotation from a
claim, and neither can somebody skim-reading a security document for a sentence to paste into a
customer answer. The phrasings stay in the test file, where they belong, and this paragraph says
where to find them instead.

**"SOC 2" appears nowhere at all**, which is not a claim problem but is a gap in a different
direction: it is the second question any buyer asks. It is in `docs/legal-checklist.md`.

---

## Part 5. The security review of this round's own work

`/security-review` was run over everything built this round. Part 5 of audit-1 exists because that
command found a serious hole in code written two hours earlier, which is the most useful result a
review of your own work can have.

**This time it found nothing at reportable confidence**, which is a weaker result than audit-1's
and is reported as such rather than as a clean bill of health: a round that mostly closes doors
has less new surface to find holes in than a round that builds a feature.

It was pointed at eleven specific questions about this round's own code, and every one came back
clean. The three worth recording:

- **Whether revoking the read on `integrations` broke something that fails open.** It enumerated
  all twenty database functions that read that table and confirmed every one is
  `security definer`, that no row rule anywhere references it, and that no TypeScript queries it
  directly. A permission error raises rather than returning a permissive default, so it cannot
  fail open.
- **Whether the new reminder de-duplication could be used to suppress somebody else's reminders.**
  It would need an `email_log` row carrying another person's id, the right kind and
  `result = 'sent'`. `email_log` grants a signed-in person **select only**, all four writer
  functions are server-only, and the one that takes a free-text kind hardcodes the recipient to
  null — so it cannot be aimed at a person. No path.
- **Whether the delivery id is attached before or after the signature is checked.** After, in both
  webhook paths, with the failure returning before the event is even parsed.

### The one real thing it confirmed, which was mine and not a vulnerability

`claim_webhook` cut the delivery id to 200 characters before storing it. **Two different ids
sharing their first 200 characters would therefore have collided**, and the second — a real event
— would have been thrown away as a replay.

It is **not reachable**: the id is inside the HMAC-signed string, so only the service can choose
one, and its ids are about 27 characters. Suppressing a future event would also mean guessing a
future id. So this was never a hole.

**It is fixed anyway, because there was no reason to cut it at all**, and a latent trap in an
idempotency guard is exactly the kind of thing that becomes a bug the day a vendor changes an id
format. The id is stored whole; an absurd one (over 500 characters) is **let through rather than
stored**, because a btree index has its own size limit and hitting it raises — and this guard must
never become a new way for a real event to be dropped. Two behaviour checks cover it: two long ids
sharing a prefix are told apart, and a 4,000-character one does not break the insert.

**The honest limit of this section**, the same one audit-1 states: a review of your own work by
the same kind of tool that wrote it is worth having and is not a substitute for somebody attacking
the running system. Nobody has done that.

---

## Part 6. What is still open

Nothing here is hidden. Items marked **yours** cannot be fixed in code.

| # | What | Why it matters | Whose |
|---|---|---|---|
| 1 | **Nothing watches Gyan.** No error monitoring, no alert on a burst of failed sign-ins, nothing reading the audit log. | The first you hear of a problem is a customer telling you. HIPAA expects this; so does any buyer. **The biggest single gap in this document.** | Mine, next round |
| 2 | **Nothing runs the two sweeps on a timer.** Retention and reminders are built, tested and switched off. | Deliberate — a job that deletes customer work or emails your customers should be switched on knowingly. Now safe to switch on, with Vault. | Yours |
| 3 | **If you pasted the master key into a cron job, rotate it.** | See S2. | Yours |
| 4 | **Five paid paths have one lock, not two.** Translate, mind-map, follow-up, summary-template and embed rely on the hourly limit alone, which fails open. | A database hiccup removes all five ceilings at once. | Mine, next round |
| 5 | **Sending a bot and sending a follow-up email are not in the record of what happened.** | Both are things an owner reading their history would expect to see. | Mine, next round |
| 6 | **No penetration test.** Nobody has attacked the running system from outside. | Everything in this document was found by reading and by trying things against a database we control. | Yours, eventually |
| 7 | **Changing a password still does not check the old one.** Gyan asks; Supabase does not verify unless the project is told to. Tested, not assumed. | Open since audit-1. One project setting. | Yours |
| 8 | **Getting back in after losing a phone is a manual step.** | Fine at today's size, not fine at a thousand customers. Both self-service routes are still marked experimental by Supabase. | Blocked |
| 9 | **Web sign-in tokens live in the browser's own storage.** | Unchanged and unchangeable with this client. Covered indirectly by the content policy, by never rendering text as HTML, and by the 30-minute sign-out. | Accepted |
| 10 | **Payments are unbuilt**, including the webhook that will need a signature check. | See C8. | Mine, later |
| 11 | **A phone uploads whole video files.** | 50 MB bucket cap; a long video is refused. | Mine, later |
| 12 | **No review of any vendor's own security.** | See `docs/security/vendors.md`, and its Verified / Not found / Could not check rule. | Yours |
| 13 | **No legal review.** The consent wording is still `DRAFT` in four places and says so on screen. | See `docs/legal-checklist.md`. | Yours |
| 14 | **Several help buttons on one screen are still all called "Help."** Fixed on Settings → Integrations; still true of the note screen and every dialog on it. | A screen reader reads out two or three identical buttons. The browser scripts already work around it with `.last()`. See Q10. | Mine, next round |
| 15 | **The Supabase CLI calls the only project `production`.** `supabase migration list --remote` prints *"Target: project gyan · production"* — that is Supabase's own label on the single project, not a second one. | Nothing is wrong today, but the moment a real production project exists, the CLI's linked project is still this one, and `db push --remote` would go to the wrong place. See the launch checklist. | Yours, at launch |
| 16 | **The domain publishes SPF and DMARC but no DKIM**, so every email Gyan sends -- sign-up confirmations, password resets, recaps, invites, reminders -- leans on SPF alone at Gmail and the rest. Checked on 2026-12-23: `gyantechai.com` answers `v=spf1 include:_spf.mail.hostinger.com ~all` and `_dmarc` answers `v=DMARC1; p=none`, while **twelve selectors returned nothing**, including Hostinger's own `hostingermail1/2/3`. Supabase's SMTP page asks plainly for all three: *"Work with your email sending service to configure DKIM, DMARC and SPF for your sending domain. This will significantly increase the deliverability of your messages."* | Found the way these things are always found: a confirmation email to a new Gmail did not arrive. DMARC still passes on SPF alignment, so this is deliverability rather than a hole -- but a confirmation email nobody receives is a customer who cannot sign up, which is the same launch blocker found on 2026-12-15 wearing different clothes. | Yours, before launch |
| 17 | **Gyan tells people a Teams post succeeded when it only knows Microsoft accepted it.** Slack answers after posting; the Workflows trigger's status code and timing are undocumented. See Q13. | A customer sees "Posted" and nothing arrives, and nothing in Gyan can tell them why. The fix is a sentence that says what is actually known, plus somewhere to look. | Mine, next round |

### What is explicitly NOT covered by this audit

- **No penetration test**, as above.
- **No review of Supabase's, Deepgram's, Anthropic's, OpenAI's, Recall's, Slack's, Microsoft's or
  Hostinger's own internal security.**
- **No legal review.**
- **Nothing was tested on a real phone.** There is no Mac toolchain here and no cloud simulator on
  this account, so everything phone-specific is reasoned from the code plus the tests that run
  this project as an iPhone — **labelled as reasoned, not as observed**.
- **No review of your own computer or accounts.** The strongest database rules do not help if a
  laptop with the dashboard open is left unlocked. Two-factor on your Supabase login matters more
  than most of this document.
