# Legal checklist: what to take to a lawyer before launch

> ## THIS IS A LIST FOR A LAWYER. IT IS NOT LEGAL ADVICE.
>
> Nothing in this document is legal advice, and nobody who wrote it is qualified to give any. It
> is a list of the documents and decisions a lawyer will need to look at, written by the person
> who built the software, so that the first meeting is about your actual situation instead of
> about what Gyan does.
>
> **Every item needs a lawyer's review.** Where this page suggests wording or says something
> "should" be a certain way, read that as *a question to ask*, not as an answer.

**Written 2026-12-22**, alongside `docs/security/audit-2.md`.

---

## The one-paragraph summary to hand over

Gyan records conversations — in person, uploaded, or by sending a notetaker into a video call —
turns them into transcripts and summaries with AI, and lets people search and share them. It runs
on the web, iPhone and Android. The first market is the United States. It holds recordings,
transcripts, email addresses and names. It sends data to five outside companies. **It is not
selling to healthcare and no BAA is signed with anybody.** Everything Gyan says about itself says
*"built to support HIPAA and GDPR requirements, pending legal review"* and never *compliant* — a
test in the codebase refuses the other wording.

---

## 1. Recording consent — the one that is specific to this product

**This is the item to start with.** Every other product on this list has a privacy policy; not
every product records other people's conversations.

Gyan asks for consent in **four different situations**, with four different pieces of wording, and
**all four are marked DRAFT in the code and say "DRAFT wording: a lawyer has not checked these
words yet" on the screen.** They live in one file, `src/content/bot-consent.ts`.

| # | When | What it says, in short | Why it is worded differently |
|---|---|---|---|
| 1 | **Sending a notetaker into a call** | Three things the person confirms: they have the right to record, they will tell the people in the call, and the bot will say in the chat that it is recording. | Everybody in the call can see a participant called "gyan Notetaker (Sam Carter)". Nothing is recorded in secret. |
| 2 | **Sending a notetaker into a GoTo Meeting call** | Four lines instead of three, because **GoTo does not let a bot write in the meeting chat at all**, so the bot cannot announce itself. Its name in the participant list is the only notice. | The founder chose on 2026-12-08 to allow the platform with a louder warning rather than refuse it. A lawyer should look at this one hardest. |
| 3 | **Recording a meeting from your own browser** | Four lines, asked **before every single recording**: nobody else in the call sees a notetaker, telling them is your job, some places need everyone's permission, and I have the right to record this. | **There is no bot and therefore no notice to anybody.** This is the weakest position Gyan puts a customer in, which is why the wording is the strongest and is not remembered. |
| 4 | **A calendar rule that joins meetings by itself** | Five lines, asked once before any broad rule can be chosen: a rule will pick up meetings you have forgotten about, a single meeting can always be turned off, a skip word keeps one out, and everybody sees the notetaker by name. | It covers **meetings that do not exist yet**, rather than one in front of the person. |
| 5 | **Recording the room on a phone** | Four lines, asked **once per person** and then a one-line reminder on every Record screen: Gyan records everyone the microphone can hear, some places need everyone's permission, teammates can read it, and I will tell the people in the room. | "Once" rather than "every time" was the founder's choice on 2026-12-11, argued on the grounds that the phone is on the table in front of everybody. **A lawyer may disagree, and that is a real question.** |

### What to ask about each

- **Is the wording enough, in the states Gyan will actually be used in?** The United States has
  both one-party and all-party consent states. The wording says "some places require everyone's
  permission" and does not name them, because Gyan does not know where anybody is sitting.
- **Is "I confirm I have the right to record this" sufficient to put the obligation on the
  customer**, or does Gyan carry some of it anyway?
- **Is the GoTo case (number 2) acceptable at all**, given the bot cannot announce itself?
- **Is "once per person" (number 5) acceptable**, or must it be every recording?
- **Is a calendar rule (number 4) acceptable at all**, given it records meetings nobody chose
  individually? This was excluded from version 1 on consent grounds and then built on the
  founder's instruction; the argument on both sides is written down in `docs/decisions.md` under
  2026-11-21 and 2026-12-03.
- **What has to be kept as evidence?** Gyan already stores, for every single recording, which
  version of the wording was agreed to, a fingerprint of the exact words, and when. A recording
  cannot exist without one — the server checks the pair before a note is ever made.

**Until a lawyer signs off, the meeting bot stays switched off for every account.** That is
enforced in the database, not by a habit.

---

## 2. Privacy policy — does not exist

Needs to say, at minimum, and this list is not exhaustive:

- What is collected: recordings, transcripts, summaries, names, email addresses, and **the names
  of people who were in a meeting but are not Gyan customers** — which is the unusual part.
- Who it is sent to. See section 5.
- How long it is kept: the account owner chooses for ever, 30, 90 or 365 days.
- How to get it out: Settings → Data and privacy → Download a copy of everything.
- How to delete it: one note, or the whole account.
- **Two promises already built into the product that the policy can safely make**, because they
  are enforced in the database rather than by intention:
  - **Gyan stores no calendar content at all** — not a meeting title, not an attendee, not the
    meeting link, and not the refresh token. There is no column for any of them.
  - **A share link never carries the recording**, and the function behind it returns no file path,
    no note id and no account id.

---

## 3. Terms of service — does not exist

Worth raising specifically:

- **Who owns a transcript**, and who owns a recording of a conversation several people were in.
- **What Gyan does if a recording is subpoenaed**, or if somebody in a recording who is not a
  customer asks for it to be deleted.
- **AI output is not warranted.** A summary is written by a model and can be wrong; a mind map and
  a chat answer likewise. Everything is regenerable in one tap, and every translation is labelled
  "Translated by AI" with a way back to the original.
- **Acceptable use** — the obvious one being recording people unlawfully.
- Limitation of liability, and what happens to data when somebody stops paying.

---

## 4. Agreements with the five companies that see customer data

The full register, with what each one sees and what was verified against their own pages, is
`docs/security/vendors.md`. It marks every line **Verified**, **Not found** or **Could not
check**, and the difference matters more than the content. **Nothing from it should go into a
customer answer or a security questionnaire without checking the link yourself.**

| Vendor | What it sees | Data agreement | BAA |
|---|---|---|---|
| **Supabase** | Everything: notes, transcripts, recordings, logins | **Verified** one exists | **Verified** — needs Team or Enterprise. Gyan is on Free. |
| **Deepgram** | Every recording, and the transcript | **Verified** one exists, on request | **Not found.** Not public. You would have to ask. |
| **Anthropic** | Transcripts, and the summaries and answers | **Verified**, automatic with the terms | **Verified** for the API |
| **OpenAI** | Passages of transcripts, and what people type into search. **Not recordings** | **Verified** | **Verified** |
| **Hostinger** | Recap, invite, follow-up and reminder emails, including the summary unless switched off | — | **Not found** |
| **Recall.ai** | **The whole meeting**: everybody in it, what they say, the recording. And, for a connected calendar, titles, times and every invitee's address | — | **Could not check** — their security page will not load |
| **Slack** | Only what Gyan posts into one channel. It can read nothing | — | **Not found** |
| **Microsoft Power Automate** | The same post, relayed through the customer's own tenant | n/a | n/a |

**Two emails are still unsent and have been since November**, and they are questions only the
vendor can answer:

- **Deepgram:** what happened to recordings sent before Gyan opted out of their training? They
  kept and may have trained on everything by default, and Gyan was not opting out until
  2026-11-21.
- **Recall.ai:** will they sign a BAA, and do they train on recordings?

---

## 5. Does any customer need a BAA?

**Today, no, and that is a decision rather than an oversight.** `docs/security/hipaa-checklist.md`
records it: build the technical baseline now, do not sell to healthcare yet, sign no BAA with
anybody.

A lawyer should confirm what counts. The questions worth asking:

- **Does a therapist, a clinic or an insurer recording their own meetings make Gyan a business
  associate?** Not every meeting at a healthcare company is about a patient.
- **Does a single healthcare customer drag the whole product into it**, or can it be scoped?
- **What would Gyan have to turn off** for such a customer? The honest list is already written:
  Supabase on a paid plan with a BAA, a BAA with Anthropic, **an answer from Deepgram** (and if it
  is no, the transcription step has to change, which is a big change), recap emails set to link
  only because Hostinger appears to offer no BAA, and three technical items still open.

**"SOC 2" appears nowhere in the whole project.** That is not a claim problem — it is the opposite
— but it is the question a buyer asks straight after HIPAA, and there is no prepared answer. Worth
deciding what that answer is before somebody asks.

---

## 6. The paperwork nobody has started

From `docs/security/hipaa-checklist.md`, Part 2. **None of it is started**, and that is the right
state for a product that has decided not to sell to healthcare yet — the point of doing the
technical work first is that none of it has to be retrofitted.

- A written security policy
- A breach plan a lawyer has read — `docs/security/incident-plan.md` exists and is **marked a
  draft**
- A named person responsible for security. For now that is you.
- A written risk assessment — `audit-1.md` and `audit-2.md` are most of a technical one, and
  neither is a formal risk assessment
- Staff training, written down — applies when somebody else works on Gyan
- Agreements with anybody who helps, including contractors with access
- A schedule for re-checking vendors. `vendors.md` says when; nothing enforces it.

---

## 7. Two things about the app itself a lawyer should see

- **Email footers.** Every recap and reminder says why it arrived and carries a way to turn it
  off. The reminder unsubscribe link works **without signing in**, because a link read in an inbox
  months later cannot ask for a password; that door can only ever turn reminders OFF, takes no
  other argument and reads nothing, which is why its token never expires. Whether that satisfies
  US bulk-email rules is a question for a lawyer, not a claim.
- **Children.** There is no age gate anywhere in Gyan, and nothing asks how old anybody is.

---

## What to bring to the first meeting

1. This document.
2. `docs/security/vendors.md` — who sees what, with what was verified and what was not.
3. `docs/security/hipaa-checklist.md` — what is code and what is paperwork.
4. `docs/security/audit-2.md` — the technical review, including everything still open.
5. `src/content/bot-consent.ts` — the actual DRAFT wording, all five variants.
6. `docs/security/incident-plan.md` — the draft breach plan.
