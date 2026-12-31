# Who else sees your customers' data

**Checked on 2026-11-21**, by reading each company's own pages. Nothing here is from memory. **Google and Microsoft added, and the Recall.ai section brought up to date for calendars, on 2026-12-03. OpenAI added on 2026-12-09, when it was chosen to turn passages of notes into numbers for searching by meaning. Slack and Microsoft Power Automate added on 2026-12-21, when Gyan learned to post a summary into a channel.**

**Re-read on 2026-12-22** by the second security audit (`docs/security/audit-2.md`). **No new
vendor arrived**, which is worth saying out loud: reminder emails, the newest thing that leaves
Gyan, go through the Hostinger mailbox that recaps, invites and follow-ups already use, so there
is no new company seeing anything. What changed is below. **Nothing in the per-vendor sections was
re-verified against the vendors' own pages on that date**, so every Verified / Not found / Could
not check mark still carries the date beside it and not this one.

### What changed on 2026-12-22

| What | Why it matters here |
|---|---|
| **Hostinger now sees a fourth kind of email**: reminders about to-dos, as well as recaps, invites and follow-ups. | The privacy setting reaches it, like the others: with summaries kept out of email, a reminder says how many things are waiting and names none of them. |
| **The mailbox's 1,000-a-day ceiling is enforced at last.** It was a number in a comment that said itself that nothing enforced it. | Four senders shared it and nothing counted. Going past it does not cost money; it gets the mailbox throttled, which silently stops the emails that matter. |
| **A reminder could have gone out twice** to every person, because the sweep had no check against what it had already sent. | More email than anybody agreed to, from a mailbox whose standing with Hostinger is the whole delivery route. Fixed before the hourly job was ever switched on. |
| **Supabase: two facts worth adding here**, read from their own pages on 2026-12-22. | **Their backups do not cover Storage**, on any plan — "Database backups do not include objects you store via the Storage API". So recordings sit with Supabase and are backed up by nobody. And Gyan is on the **free** plan, which their pricing page lists as "Automatic backups: Not included". See `docs/launch-checklist.md`, Part 1. |

**Two emails are still unsent, and both have been since November.** They are the only questions on
this page that nobody here can answer:

1. **Deepgram** — what happened to recordings sent before Gyan opted out of their training?
2. **Recall.ai** — will they sign a BAA, and do they train on recordings? Their security page
   still will not load.

Gyan is **built to support HIPAA and GDPR requirements, pending legal review.** That is not
the same as being HIPAA compliant or GDPR compliant, and nobody should write that anywhere
until a lawyer has said so in writing.

## How to read this

Every line is marked one of three ways, and the difference matters more than the content:

- **Verified** — I read it on the company's own page and have quoted it.
- **Not found** — I read the page where it should be, and it is not there.
- **Could not check** — the page would not load, or there is no public page.

A gap you know about is safer than a claim you cannot back up. **Nothing here should go into
a customer answer or a security questionnaire without you checking the link yourself**, because
these pages change.

## The short version

| Vendor | What it sees | BAA for HIPAA? | Trains on your data? |
|---|---|---|---|
| **Supabase** | Everything: notes, transcripts, summaries, recordings, logins | **Yes**, on Team or Enterprise | No |
| **Deepgram** | Every recording, and the transcript it makes | **Not found** | **Yes, by default.** Now switched off — see below |
| **Anthropic** | Transcripts, and the summaries and answers it writes | **Yes**, for the API | **No**, not by default |
| **OpenAI** | Passages of transcripts, and whatever you type into a search or into Ask. **Not recordings** | **Yes**, for the API | **No**, not by default |
| **Hostinger** | Recap and invite emails, including the summary unless switched off | **Not found** | n/a |
| **Resend** | Nothing any more. Left here because its DNS records still exist | n/a | n/a |
| **Recall.ai** | **The whole meeting**: everybody in the call, what they say, and the recording. **Since prompt 15, also the calendar**: titles, times and the email address of everybody invited | **Could not check** | **Not found** |
| **Google** | Nothing of yours. Gyan READS a little of your Google Calendar, read only | Not applicable | Not applicable |
| **Microsoft** | Nothing of yours. Gyan READS a little of your Outlook calendar, read only | Not applicable | Not applicable |
| **Slack** | Only what gyan POSTS into one channel: a note's title, date, overview and to-dos. It can read nothing at all | **Not found** | **Not found** |
| **Microsoft Power Automate** | The same post, relayed through your customer's OWN Microsoft tenant rather than through an account of yours | Not applicable | Not applicable |

**Signed status is left blank on purpose.** That column is yours to fill in.

---

## 0. OpenAI — turning passages of notes into numbers

**Added 2026-12-09**, when the embedding model was chosen. Read on their own pages that day.

**What it sees:** passages of about ninety seconds of a transcript, and the words you type into
the Search screen or into Ask. **It never sees a recording** -- Deepgram turns audio into words
and only the words go here -- and it never sees a whole note in one request.

**Why it is here at all.** Finding a passage that MEANS the same thing as your question needs
the words turned into numbers first, and nobody Gyan already pays does that. Anthropic sells no
embedding model.

**Why this one, and not the cheaper one.** This is the whole reason it was chosen, so it is
worth writing down plainly. Voyage AI is cheaper (free, at Gyan's size) and claims better
quality on languages other than English. Its FAQ describes an opt-out from "Voyage storing and
using their data for future model training", which is the same shape Deepgram's default had on
2026-11-21 -- data kept and trained on unless somebody goes and finds the switch. Its terms of
service page and its security page both returned **404**, so whether it will sign a BAA could
not be checked at all. OpenAI's own page says the opposite of all three things, and the price
difference is about a sixth of a cent per hour-long meeting, against 31 cents for Deepgram on
that same hour. Being cheap is not worth being surprised.

**Trains on your data?** **Verified: no, not by default.** Their enterprise privacy page says
"We do not train our models on your data by default", and that API Platform data "isn't used for
training our models, unless you have explicitly opted in". Gyan has not opted in.

**How long is it kept?** **Verified: up to 30 days.** "OpenAI may securely retain API inputs and
outputs for up to 30 days to provide the services and to identify abuse." **Zero data retention
can be asked for** on eligible endpoints, for a qualifying use case -- worth doing before any
healthcare customer, and not done.

**BAA for HIPAA?** **Verified: yes.** "We are able to sign Business Associate Agreements (BAA)
in support of customers' compliance." Not signed, like every other one.

**What you still have to do:**

1. Make an OpenAI account and **set a monthly spend limit**, the same as the Claude one. At
   Gyan's size this should cost cents a month, and a limit is what turns a bug into a small bill
   rather than a large one.
2. Keep a **separate key for test and for live**, as with Anthropic.
3. Before any healthcare customer: ask for zero data retention, and ask for the BAA.

---

## 1. Supabase — the database, the logins, and the files

**What it sees:** everything. Notes, transcripts, summaries, to-dos, chats, recordings,
uploaded files, email addresses, and every password (stored hashed, never readable).

| | |
|---|---|
| **BAA for HIPAA** | **Verified.** "Supabase is HIPAA compliant. You can store Protected Health Information (PHI) on our hosted platform once you enter into a Business Associate Agreement (BAA) with us." Enterprise and Team customers can request to sign it on the dashboard. (supabase.com/security) |
| **GDPR agreement** | **Verified** that one exists, at supabase.com/legal/dpa, version 1 dated 1 August 2026, with Supabase Pte. Ltd. Accepting the terms counts as signing the standard clauses. **Not found:** whether it is click-through or on request. |
| **Where data sits** | **Verified.** "Supabase offers regions across the US, EU, and Asia Pacific", and "Projects hosted in EU regions keep your primary database data in-region." You choose when you create a project. |
| **Retention you control** | **Verified** in the agreement: kept "for the duration of the Agreement, unless earlier deletion is requested by the Customer", and deleted after a 30-day window once it ends. **Not found:** how long backups are kept. |
| **Sub-processors** | **Verified** that a list exists at supabase.com/legal/customer-resources/subprocessor-list, as PDFs. Subscribers get 30 days' notice of changes. I did not open the PDFs. |
| **Agreement needed** | A BAA **only if you sell to healthcare.** The data agreement, yes, either way. |
| **Signed** | |

**Worth knowing:** Gyan is on the free plan. The BAA needs Team or Enterprise, so going after a
healthcare customer means paying for Supabase first.

---

## 2. Deepgram — turning recordings into words

**What it sees:** **every recording anybody uploads**, and the transcript it makes from it.
This is the most sensitive relationship Gyan has, because audio is the raw thing.

| | |
|---|---|
| **BAA for HIPAA** | **Not found.** Their security page (deepgram.com/security) returns an error, and neither their privacy policy nor their data-security page mentions HIPAA or a BAA. **This does not mean they do not offer one** — it means it is not public, and you would have to ask. |
| **GDPR agreement** | **Verified** that one exists: "We enter into data processing agreements with our customers", including the standard clauses for sending data to the US. It can be requested from security@deepgram.com. |
| **Where data sits** | **Verified** only as far as "including to our servers in the United States and other jurisdictions". **Not found:** any way to choose a region on an ordinary plan. |
| **Retention you control** | **Not found.** Their policy says data is kept "for the length of time needed to fulfill our business purposes" and gives no number. |
| **Trains on your data** | **VERIFIED, AND THIS WAS A REAL PROBLEM.** See below. |
| **Sub-processors** | **Verified**: about 50 companies at deepgram.com/privacy/subprocessors. Two are other AI companies that can see audio or text: **Anthropic and OpenAI.** |
| **Agreement needed** | A data agreement, yes. A BAA if you sell to healthcare — and you would have to ask whether they do one at all. |
| **Signed** | |

### The thing that was wrong, and is now fixed

Deepgram's own documentation says requests **"participate in the Model Improvement Program
(MIP) by default, and Deepgram retains them"** — the audio *and* the transcript.

Gyan set no opt-out. **So every recording uploaded before 21 November 2026 was kept by
Deepgram and may have been used to improve their models.**

Fixed the same day: every transcription request now carries `mip_opt_out=true`, which
Deepgram says means data is "Retained only for the duration needed to process the request."

**Two things still for you:**

1. **This changes nothing about recordings already sent.** Only Deepgram can say what they
   still hold. If any real meetings went through, it is worth asking them.
2. **Ask them to switch opt-out on for the whole account.** Their own docs suggest this
   instead of relying on a flag per request, and their pages do not say whether the flag
   works on every plan. You can confirm it is working in their console under **Usage → Logs**,
   where `mip_opt_out` shows as `true`.

**Deepgram is the weakest link in this list**: no public BAA, trains by default, no region
choice I could verify, and no stated retention period.

---

## 3. Anthropic — writing the summaries, answers and translations

**What it sees:** the transcript of a note (or the text somebody pasted) when a summary,
chat answer or translation is made. Not the audio.

| | |
|---|---|
| **BAA for HIPAA** | **Verified.** "Anthropic provides a BAA covering our HIPAA-ready services, such as use of our first-party API". The account owner signs it, then asks them to switch it on. Some features are **not** covered, including the Batch and Files APIs — Gyan uses neither. |
| **GDPR agreement** | **Verified**, and automatic: the data addendum "is incorporated into these Terms by reference", and the standard clauses "will be deemed to have been executed by the parties". Nothing to sign separately. |
| **Where data sits** | **Verified**: traffic may go to the US, Europe, Asia and Australia, and **"data is stored in the US."** |
| **Retention you control** | **Verified**: "we automatically delete inputs and outputs on our backend within 30 days". Flagged content can be kept up to 2 years. Zero retention is possible but needs their approval. |
| **Trains on your data** | **Verified, and the answer is no.** The terms say "Anthropic may not train models on Customer Content", and their policy says "By default, we will not use your inputs or outputs from our commercial products... to train our models." |
| **Sub-processors** | **Could not check.** Their trust centre pages returned nothing when read. |
| **Agreement needed** | A BAA **only if you sell to healthcare.** The data agreement is already in place by accepting the terms. |
| **Signed** | |

---

## 4. Hostinger — sending gyan's email

**What it sees:** every recap and invite email. **A recap carries the summary of a meeting**,
unless the account has switched that off under Settings → Data and privacy.

| | |
|---|---|
| **BAA for HIPAA** | **Not found.** Neither their privacy policy nor their data agreement mentions HIPAA or a BAA. |
| **GDPR agreement** | **Verified**, and automatic: accepting their terms "is deemed to have signed these EU Standard Contractual Clauses". Email is explicitly a covered service. |
| **Where data sits** | **Partly verified**: the UK, the Netherlands, Lithuania or Cyprus, with some servers outside the EU. **Not found:** where mailbox contents specifically sit. |
| **Retention you control** | **Verified** for deletion after you leave: "thirty (30) days following Termination Date". **Not found:** a mailbox retention setting. |
| **Sub-processors** | **Verified**, listed in their agreement: AWS, Google Cloud, Cloudflare, MailChannels, Proofpoint, Anthropic Ireland, and others. |
| **Agreement needed** | A data agreement, already accepted. A BAA is **not available as far as their pages say.** |
| **Signed** | |

**Worth knowing:** if you ever sell to healthcare, **the privacy setting that keeps summaries
out of email matters more than anything else on this page** — it is the difference between an
email provider with no BAA seeing a meeting's contents and seeing only a link.

---

## 11. Sentry — telling you when Gyan breaks

**Added 2026-12-23** (prompt 24). Until that day **nothing watched Gyan at all**, which
`docs/security/audit-2.md` called "the biggest single gap in this document".

**What it sees, and this list is the whole list:** a fixed error message, which part of Gyan it
came from, a stack trace, and the SHAPE of the address — `/note/[id]`, never `/note/8f3c…`.

**What it never sees:** no transcript, no summary, no chat question, no action item, no email
address, no name. And **no share link.** That last one is the reason the shape-not-the-address
rule exists: a share link's sixty-four characters **are** the password to somebody's meeting,
openable by anybody with no login, and every browser error reporter in the world sends the page
address by default. Sending it would have put live share links into a third party's log for ever.
`__tests__/monitoring-test.ts` holds that rule to account, and `_shared/sentry.ts` types the
`extra` field so narrowly that a whole database row cannot be passed to it by accident.

**How it is wired:** by plain HTTPS to their documented endpoint, not with their library. The
reason is the phone — `@sentry/react-native` contains native code, so it would mean rebuilding
both apps, it breaks the Expo Go workflow this project is run with day to day, and a native
package imported at the top of a file has already taken a whole screen down on both phones once
here. A tool whose job is to tell you when the app breaks must not be the thing that breaks it.

**So the phones are not watched.** Only the website and the server functions. That is a real gap,
it is written down in `docs/runbook.md` with a named next step, and it is not pretended otherwise.

**What it costs:** nothing. 5,000 errors a month on their free plan, 30 days of history, email
alerts. Slack alerts are not on the free plan.

**Still for you:** confirm a real alert email actually arrives. Part C5 of
`docs/testing/prompt-24.md`. An alert nobody has ever received is a belief, not an alert.

---

## 12. Cloudflare R2 — where the recordings are copied

**Added 2026-12-23** (prompt 24), for the gap at the very top of `docs/launch-checklist.md`:
Supabase's own backups page says, of every plan they sell including Enterprise, that *"Database
backups do not include objects you store via the Storage API."* So until this existed, **no
recording in Gyan was backed up by anybody**, and a restore would have brought back a list of
meetings whose audio was gone.

**What it holds:** a copy of every file in the `notes-files` bucket — so every recording and every
uploaded file. In other words, **this vendor holds the same private meeting audio Supabase does.**
It belongs on this list for that reason, and not because of anything it does cleverly.

**What it can do:** nothing but store. It is reached by signed requests from one server function,
with a key that is not in the database and not in the app. `supabase/functions/backup-files` has
no code path that deletes anything, anywhere, and `__tests__/backup-files-test.ts` checks that as
a promise rather than as a habit.

**What it costs:** nothing at Gyan's size. 10 GB free, then about $0.015 a GB a month, and
Cloudflare does not charge for taking data back out — which matters, because the one day this is
used is the day a lot of it comes back at once.

**Still for you:**
- Make the bucket **private**. A public one would make every customer recording downloadable by
  anybody who guessed a path.
- Decide how long copies are kept, and whether a customer deleting a note should delete the copy
  too. **Today it does not** — the backup never deletes anything. That is right for a backup and
  wrong for a promise about deletion, and the two have to be reconciled before Gyan tells a
  customer their recording is gone for good. See `docs/legal-checklist.md`.
- Ask whether a BAA is available, the same question that is open with Deepgram and the bot service.

---

## 5. Resend — no longer used

Gyan used Resend to send email until 19 November 2026, then moved to the Hostinger mailbox.

**It sees nothing now.** It is listed because **the DNS records for it still exist** on
`send.gyantechai.com` and `resend._domainkey.gyantechai.com`. They are harmless and were left
alone deliberately rather than deleted without asking. If Resend is never coming back, removing
them is tidier — one fewer thing able to send email that looks like it came from you.

---

## 6. Recall.ai — sending the bot into the meeting

**Checked on 2026-11-25, and the platform list re-read on 2026-12-08.** This vendor is now built,
behind a switch that is off for every account until you turn it on by hand.

**Five platforms since prompt 15.5, and the two new ones need nothing from you.** Their own pages
say Zoom, Google Meet, Microsoft Teams, Webex and Go-To Meeting (which they mark Beta), and that is
the whole list. **Webex and GoTo both say "no setup required"** — no developer account, no
integration to create, no secret to store, so the vendor list below is unchanged by adding them.
**Nor is the price**: it is one rate per bot-hour whatever kind of call it is. Slack huddles are
NOT supported by their bots at all — only by their desktop recorder, which Gyan does not use — so
that is a thing that cannot be built rather than a thing left out.

**Two per-platform facts worth having in a security answer.** On **GoTo Meeting** a bot cannot send
chat messages, so Gyan's "this call is being recorded" notice cannot be said there; the bot is
still visibly in the participant list under its own name, and the person sending it confirms
different, blunter wording that says telling the room is their job. On **Webex**, Cisco caps
concurrent bot registrations at 100 across the whole of Gyan, and a Webex administrator can block
bot domains org-wide under Control Hub (the domain to allow is `appid.ciscopark.com`).

**Still to ask them about the two new platforms:** nothing specific. The questions below cover
every platform equally, because the data they see is the same.

**What it sees: more than anybody else on this page, and since prompt 15 it is more again.** It is
not given a file after the fact —
**it sits inside a live meeting with everybody in it**, as a participant, for as long as the call
lasts. It hears what a person in the room hears, including the parts before and after the bit
anybody meant to record, and including people who never used Gyan and never agreed to anything.

**And now it also reads the calendar.** A connected calendar means Recall holds the refresh token
for somebody's Google or Outlook account and syncs their meetings: titles, times, video links, and
the name and email address of everybody invited. Gyan keeps none of that (docs/decisions.md,
2026-12-03) — but Recall does, for up to 88 days, and that is not configurable. **So connecting a
calendar hands this vendor the contact details of people who have never heard of Gyan.** That is
the honest shape of the feature, and it is the strongest reason the questions below are worth an
email.

| | |
|---|---|
| **BAA for HIPAA** | **Could not check.** Their security page still returns an error. Nothing on their public pages mentions HIPAA or a BAA. As with Deepgram, that does not mean they do not offer one — it means you would have to ask. |
| **GDPR agreement** | **Could not check.** No public data processing agreement was reachable. |
| **Where data sits** | **Verified.** Four completely separate deployments: US West (`us-west-2`), US East (`us-east-1`), EU Frankfurt (`eu-central-1`) and Asia Tokyo (`ap-northeast-1`). **Gyan is on US West (`us-west-2`)** — the account was made there on 2026-11-30. The region is fixed when the account is made: "Pay-as-you-go customers who want a different region must create a new account in that region." **So recordings of your customers' meetings sit in the United States**, same as Supabase and Anthropic. |
| **Retention you control** | **Verified, and set.** `recording_config.retention` takes `{"type": "timed", "hours": N}`. Gyan sets **24 hours**, and deletes their copy itself within seconds of storing its own. Their own default if you say nothing is worse than it sounds: "After June 12, 2025: Recording media is retained indefinitely." |
| **Trains on your data** | **Not found.** Nothing on their public pages says either way. Worth asking, because this is a vendor that hears whole meetings. |
| **Sub-processors** | **Could not check.** No public list was reachable. |
| **Agreement needed** | A data agreement, yes — and you would have to ask for it. A BAA if you ever sell to healthcare, and you would have to ask whether they do one at all. |
| **Signed** | |

### What Gyan does to keep it to a minimum

- **Audio only.** No video is recorded (`video_mixed_mp4` is switched off) and **no transcript is
  ever asked for** — Deepgram does that job, so the words are never made at Recall.
- **Their copy is deleted as soon as Gyan has its own**, by calling their delete endpoint, with
  the 24 hour retention as the backstop if that call fails.
- **The meeting link is thrown away** from Gyan's own database the moment the bot starts
  recording. A meeting link lets anybody join the call, and once the bot is in there is no reason
  to keep one.
- **Everybody in the call is told.** The bot joins under a name that says what it is and whose it
  is ("gyan Notetaker (Sam Carter)"), and it posts a message in the meeting chat saying it is
  recording — once when it joins, and again to each person who arrives afterwards.
- **Nobody can send one without confirming** they have the right to record and will tell the
  people in the call. That confirmation is stored against the meeting it was given for.

### Four things still for you

1. **Ask them for a BAA and a data processing agreement.** Neither is public. This is the vendor
   with the broadest view of your customers' data, so it is the one worth the email.
2. **Ask whether they train on recordings.** Their pages do not say.
3. **Ask what they keep of a calendar, and whether the 88 days can be shortened.** New since
   prompt 15, and the question with the most people behind it: the addresses they hold are not your
   customers' — they belong to whoever your customers meet.
4. ~~**Zoom needs a Zoom Marketplace app, submitted and approved by Zoom.**~~ **Wrong, and
   corrected on 2026-11-30.** Recall's own Zoom pages say a bot "only require[s] a meeting URL"
   with "no additional setup or configuration needed"; the error text that suggested otherwise is
   about accounts supplying their own Zoom app, which Gyan does not. The real catch on Zoom is
   different: a Zoom bot records by asking the HOST for local recording permission, and the host
   has about 60 seconds to accept. Google Meet and Teams have nothing like that.

---

## What I could not check at all

Being straight about the edges:

- **Deepgram:** whether a BAA exists; any retention period; any choice of region.
- **Anthropic:** their sub-processor list and security certifications — their trust centre
  returned nothing. Also whether a Team plan is covered by a BAA, as opposed to the API.
- **Supabase:** how the data agreement is signed; how long backups are kept.
- **Hostinger:** where mailbox contents sit specifically.
- **Recall.ai:** whether a BAA exists; whether they train on recordings; what they keep of a
  calendar and for how long; their data processing
  agreement; their sub-processor list. Their security page still will not load.
- **Slack:** whether a BAA covers a third-party app posting into a channel; whether they train
  on message content; where a posted message sits. None of this is public, and all three are
  about the CUSTOMER'S Slack rather than about an account of yours.

## When to check this again

- Before signing anything with a healthcare customer.
- ~~Before switching the meeting bot on.~~ Done on 2026-11-25, as far as their public pages
  allow. The four questions above are still open and need an email, not a web page.
- **Before Google's verification is submitted**, to check the scope list in section 7 still matches
  what the code asks for. Google rejects a submission whose scopes do not match exactly.
- **Before a customer connects a channel for anything sensitive.** A posted message is outside
  every retention setting gyan has, and gyan cannot delete one.
- If a vendor is added, removed, or changes plan.
- Otherwise every six months. These pages change, and nothing here warns you when they do.


---

## 9. Slack — posting a summary into a channel

**Checked on 2026-12-21**, by reading Slack's own developer pages. Built in prompt 22.

**What it sees: only what gyan deliberately posts, and nothing else at all.** This is the
narrowest relationship on this page and it is worth being precise about why, because "connect
your Slack" sounds like a far bigger ask than it is.

gyan's Slack app requests **one** permission, `incoming-webhook`. Slack's own page says it
"triggers a user-facing channel picker in the OAuth 2.0 installation sequence", and that the
resulting address is "specific to a single user and a single channel". So:

- **The customer picks the channel**, on Slack's screen, not in gyan.
- gyan **cannot read a message**, cannot list channels, cannot see who is in one, and cannot
  post anywhere except the one channel they picked.
- gyan **cannot delete a message it has sent**. A webhook has no such call. That is said on the
  disconnect confirmation, because people assume otherwise.

| | |
|---|---|
| **BAA for HIPAA** | **Not found** on the pages read. Slack sells HIPAA-eligible plans to its own customers; whether that covers a third-party app posting into a channel is a different question and is not answered publicly. **If you ever sell to healthcare, the honest answer is that a meeting summary in a Slack channel is a copy of that meeting in somebody else's system** — the privacy setting below matters more than the paperwork. |
| **App review** | **Verified: none needed.** Their distribution page says you click "Activate Public Distribution" and other workspaces can install it. Review applies to being LISTED in the Slack Marketplace — "apps listed in the Slack Marketplace are reviewed against our requirements & guidelines" — which gyan is not asking for. **Worth knowing:** a workspace admin can still require approval before anybody installs an app, which is theirs to set. |
| **Where data sits** | **Could not check** for a posted message specifically. It sits wherever that customer's Slack workspace sits, which is their arrangement with Slack rather than yours. |
| **Retention you control** | **None, and this is the sharpest edge on this page.** A posted message stays in that channel until somebody in that workspace deletes it. gyan's own retention setting — delete notes after 30, 90 or 365 days — **does not reach it**. Deleting a note in gyan does not remove a summary already posted. |
| **Trains on your data** | **Not found.** Worth asking if you ever post anything sensitive. |
| **Agreement needed** | A data agreement would be between gyan and Slack only if Slack processed data on gyan's behalf, and it does not: gyan hands a message to the customer's own workspace. |
| **Signed** | |

### What gyan does to keep it to a minimum

- **One permission, write only.** `__tests__/channel-oauth-test.ts` names every wider scope that
  was rejected (`channels:read`, `channels:history`, `users:read`, `chat:write`, `files:read`,
  `im:history`) so widening one is a deliberate act with a failing test in front of it.
- **Never the recording and never the transcript.** A post carries the title, the date, the
  length, the overview, the open to-dos and a link. Nothing else can be put in one.
- **The privacy setting reaches it.** With `account_privacy.email_summaries` off, a post carries
  the title, the date and a link, and nothing that was said — the same rule recap emails follow.
  That is applied in one place (`channels/message.ts`) so there is no second path that forgets.
- **The webhook address is stored encrypted**, with the key in Supabase's function secrets and
  not in the database, so a dump of the `integrations` table decrypts to nothing.
- **Nothing is posted without somebody pressing Post**, unless the account owner has turned
  automatic posting on — which starts off and is not turned back on by reconnecting.

### Two things still for you

1. **Decide whether a channel post is acceptable for the customers you want.** This is a product
   question, not a code one. A summary in a Slack channel is readable by everybody in that
   channel, for ever, and gyan cannot take it back.
2. **If a healthcare customer ever asks**, point them at the privacy setting first. It is the
   difference between a channel holding the contents of a meeting and holding a link to it.

---

## 10. Microsoft Power Automate (Teams Workflows) — the same post, into Teams

**Checked on 2026-12-21, and corrected on 2026-12-22**, by reading Microsoft's own pages. Built
in prompt 22.

### Where the address lives, and the thing that was missed

**Verified on 2026-12-22.** Microsoft's troubleshooting page says: *"Starting on November 30,
2025, Power Automate flows with HTTP triggers or Teams Webhook triggers that have
`logic.azure.com` in the URL move to a new URL"*, and *"Starting on November 30, 2025, the old
URLs stop working and flows don't trigger."*

**gyan shipped on 21 December accepting only `logic.azure.com`** — a host Microsoft had switched
off thirteen months earlier. The first real address anybody pasted was refused. The retirement of
Office 365 Connectors was checked carefully; **where the replacement's address lives was not**,
because the Workflows page that was read describes making the connection and not the shape of
what it hands back.

**Could not find.** Microsoft does **not** document the new host anywhere I can find. Their page
says only that the new address is *"displayed in the trigger card of your flow's designer"* and
never writes one out. The host gyan now accepts,
`<tenant>.<unit>.environment.api.powerplatform.com`, rests on **a real address from a real
tenant**, corroborated by community reports — not on a Microsoft page. If it ever needs changing
again there is no page to check it against, so the refusal message names the host it was given,
and that message is how we would find out.

**Both hosts are accepted**, and the old one is deliberately not refused as dead: the same
Microsoft page says *"If your environment is Self Host MultiTenant (MTA), you're not affected"*,
so a `logic.azure.com` address is still live for some tenants.

**One more change already announced.** The same page says that from **2 June 2026** the callback
URL carries a scale unit identifier (`/direct/cu/20/workflows/...` instead of
`/direct/workflows/...`), and that *"the old URL will continue to work."* gyan checks **only the
host and never the path**, so this costs nothing — which is the reason not to add a path rule.

**Read this first, because the obvious answer no longer exists.** Every tutorial about posting
to Teams describes an "Incoming Webhook" connector. Microsoft **retired those**: their developer
blog says Office 365 Connectors were "progressively disabled" between **18 and 22 May 2026**, and
that "After these dates, Office 365 Connectors will no longer function."

**This is a different shape of relationship from every other row on this page, and the difference
is the point.** gyan has no account with Microsoft for this, registers nothing, and asks for no
permission. The customer makes a **Workflows** connection inside their own Microsoft tenant and
hands gyan the address it produces. gyan then posts to that address.

| | |
|---|---|
| **What gyan holds** | One web address, encrypted, that posts into one channel. Nothing else. No token, no account, no permission on anybody's Microsoft. |
| **Licence needed** | **Verified: none beyond Microsoft 365.** Their page says "Using these templates and the Teams webhook trigger does not require a premium license." |
| **App review** | **Verified: none.** There is nothing to submit, because there is no app. |
| **Whose name the post carries** | **Verified, and it shows on every message.** Microsoft's blog says "Messages posted via Workflows webhooks will display with the default Workflows bot (Flow bot) identity", and custom names and icons are not available. So a gyan post in Teams appears under Microsoft's own Workflows name. |
| **Where data sits** | The customer's own Microsoft tenant, under their own arrangement with Microsoft. |
| **Retention you control** | **None**, exactly as with Slack, and for the same reason. A posted message is theirs. |
| **Agreement needed** | **None with Microsoft on gyan's behalf**, because Microsoft is not processing anything for gyan here. |
| **Signed** | |

### The route gyan did NOT take, and why it is worth knowing

Microsoft Graph can post a channel message: `POST /teams/{id}/channels/{id}/messages`. Its page
lists `ChannelMessage.Send` as a **delegated** permission only — a signed-in person — and the
application permission is `Teamwork.Migrate.All`, about which the same page says "Application
permissions are only supported for [migration]". So a service posting on its own behalf is not
what Graph is for. Taking that route would need an Azure app registration, an Azure Bot, a Teams
app package and a tenant admin's consent, plus Teams Store submission for other companies to
install it easily — weeks of work, a review, and the same message in the same channel.

### One thing still for you

1. **The address a customer pastes is a credential.** Anybody holding it can post into that
   channel. gyan stores it encrypted and never shows it again, and the secret scanner now refuses
   to let one into a commit — but if a customer ever pastes one into an email or a support
   ticket, they should delete that workflow in Teams and make a new one.

---

## 7. Google — reading your Google Calendar

**Checked on 2026-12-03.** Built in prompt 15, behind the same switch as the meeting bot.

**What it sees: nothing of yours. This one is the other way round.** Google is not given your
customers' data — Google *has* the data, and Gyan is asking to read a little of it. The row that
matters here is what GYAN can see of a Google account, and what Google requires before letting the
public hand it over.

| | |
|---|---|
| **What Gyan may read** | **Verified.** Two permissions and no more: `https://www.googleapis.com/auth/calendar.events.readonly` ("View events on all your calendars") and `https://www.googleapis.com/auth/userinfo.email`. Read only. **Nothing Gyan asks for can create, change, move or delete anything in anybody's calendar**, and `__tests__/calendar-oauth-test.ts` names every wider scope that was rejected so that widening one is a deliberate act with a failing test in front of it. |
| **Review before the public may use it** | **Verified, and it is a real gate.** Google classes calendar reading as a *sensitive* scope. Their sensitive-scope page says an app "probably needs to complete the verification process" before it is "publicly available for the first time". Needed: a public homepage on a domain verified in Google Search Console, a privacy policy on that same domain linked from the consent screen, a written justification for the scope, and an unlisted YouTube demo video showing the grant. Their page says "up to 10 days". **Until that is done, only accounts added as test users can connect.** |
| **Annual security assessment (CASA)** | **Not found, and this matters for cost.** Google's restricted-scope page says the annual third-party assessment applies to *restricted* scopes. No page I could read lists a Calendar scope as restricted, and the sensitive-scope page is the one that names "reading events stored in Google Calendar". So the expectation is verification but no CASA. **I could not read Google's full restricted list** — the FAQ page truncated before it — so confirm it on the Data access page of the Cloud Console before budgeting for it. A CASA assessment is the expensive one. |
| **Token lifetime** | **Verified, and it will look like a bug.** An app in "Testing" publishing status "is issued a refresh token expiring in 7 days". That is Google's documented behaviour, not a fault. So a connection made before the app is published dies after a week and the screen says "Connect again" and says why. Google also expires a refresh token that has not been used for six months, and allows 100 per Google Account per client. |
| **What Gyan keeps** | **Verified, and it is nothing.** There is no column for a refresh token anywhere in Gyan's database (`supabase/migrations/20261203100000_calendar.sql`). The OAuth callback swaps the code for it, hands it to Recall.ai and drops it, in one function call, and it is never written to a log — not even on a failure. Meeting titles and attendees are read live for the length of one screen draw and forgotten. |
| **Agreement needed** | Google's API Terms of Service, accepted with the Cloud project. No separate data agreement, because Google is not processing anything on Gyan's behalf. |
| **Signed** | |

### Two things still for you

1. **Start the verification, and do the homepage and privacy policy first.** The domain has to be
   verified in Search Console and the privacy policy has to be on the same domain as the homepage.
   Both are a prerequisite, not part of the submission. `docs/testing/prompt-15.md` walks through it.
2. **Confirm on the Cloud Console's Data access page that `calendar.events.readonly` is sensitive
   and not restricted.** If it is restricted, there is an annual paid security assessment and the
   review takes weeks rather than days.

---

## 8. Microsoft — reading your Outlook calendar

**Checked on 2026-12-03.** Built in prompt 15, behind the same switch as the meeting bot.

**What it sees: nothing of yours**, for the same reason as Google above.

| | |
|---|---|
| **What Gyan may read** | **Verified.** `offline_access openid email https://graph.microsoft.com/Calendars.Read` — their own wording for the last one is "Allows the app to read events in user calendars". Read only. `Calendars.ReadWrite` and `Calendars.Read.Shared` were both rejected; the second reaches other people's delegated calendars and nothing in Gyan reads those. `offline_access` is what makes Microsoft issue a refresh token at all. |
| **Review before the public may use it** | **Verified: there is none.** Publisher verification exists and is optional; it gives a blue badge on the consent prompt and needs a Microsoft AI Cloud Partner Program account. There is no Microsoft-run pre-launch review. **So Outlook works for the public from the first day, and Google does not.** One caveat: if a tenant admin has turned on "risk-based step-up consent", their users cannot consent to a newly registered multi-tenant app that is not publisher verified. That is per-tenant and not something Gyan controls. |
| **Admin consent** | **Verified: not required.** Microsoft's permissions reference marks every delegated Calendars permission as "AdminConsentRequired: No". A regular work account can consent by itself. A tenant admin can still block user consent entirely, which is their choice to make. |
| **Token lifetime** | **Verified.** Refresh tokens default to 90 days and replace themselves on use. Revoked by a password change, by the user, or by an admin. No seven-day rule and nothing like Google's testing status. |
| **Client secret expiry** | **Verified, and it is a diary note.** A client secret lasts at most 24 months. When it expires Microsoft refuses the refresh with `AADSTS7000222` and every connected Outlook calendar disconnects at once. A certificate avoids this and can be valid much longer. Gyan uses a secret today. |
| **What Gyan keeps** | **Verified, and it is nothing.** Same as Google above. |
| **Agreement needed** | The Microsoft APIs Terms of Use, accepted with the app registration. No separate data agreement. |
| **Signed** | |

### One thing still for you

1. **Put the client secret's expiry date in your diary, two months before it falls due.** When it
   expires, every Outlook connection stops at the same moment and every person has to reconnect.
   Replacing the secret with a certificate is the fix if that ever becomes a real risk.
