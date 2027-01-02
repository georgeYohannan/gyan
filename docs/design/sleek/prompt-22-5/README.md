# Prompt 22.5 in Sleek

Access codes, free plan grants and the waitlist were designed in [Sleek](https://sleek.design)
before any of them was built. This folder is the record.

**Project:** `tWmySNLIkTd` ("Gyan"), the one made on 2026-11-18 — not a new one, for the reason
`prompt-22/README.md` gives: a Sleek project holds **one style direction**, and this one already
holds Gyan's navy-and-glass look. So every run sent **no style direction and no
`referenceId`**, because a reference carries a full style guide of its own and would overwrite it.

## The six runs

| Run | What was asked for | Target |
|---|---|---|
| 1 | Two new screens: Waitlist (with its submitted state) and Admin | none — Sleek decomposed it |
| 2 | Add the access code field to the existing Sign Up screen | `screenId pPeC9HJzCaI` |
| 3 | Add the grant panel and the "Have a code?" box to Plan and billing | `screenId 7Rr1Upd5ie7` |
| 4 | Add the "Expires in (days)" box to Admin's make-codes panel | `screenId KBWr3NfKdmo` |
| 5 | A new screen: Enter your access code, with its wrong-code state | none, then `screenId CeW2HNsLJ1T` |
| 6 | Add the "Waiting for a code" panel to Admin | `screenId KBWr3NfKdmo` |

### Run 4, on 1 January 2027

The founder was working through `docs/testing/prompt-22-5.md` and found step 4 describing an
**Expires** field that did not exist: the database had carried expiry since the first migration,
the code list already said "never expires", and the form had no box to set one. Given the choice
between deleting the row from the checklist and building the field, the founder chose to build it,
and chose **a number of days** over a date.

Sleek put the box on **its own full-width row** under How many / Uses per code rather than making
a third column of the row above — three number boxes side by side are each too narrow to read at
390 pixels. The hint under it, *"Leave empty and it never expires"*, is Sleek's wording and is
kept word for word: a blank box that quietly means "forever" is the kind of thing somebody
discovers a year later.

**One thing taken from run 4 that was not asked for.** Sleek drew the code list saying
*"0 of 5 used · **expired** 1 Jun"* in the past tense for a code whose date has gone by, where the
built screen said "expires" for every code whatever its date. That is better and is now in the
code: "expires" in front of last month's date reads as though the code still works, and the list
is what the founder scans when looking for a code to send somebody. The renders are
`admin-expires-user.png` and `admin-expires-review.png`, and the component HTML at version 2 is
`admin-v2.html`.

Run 1 also made a variant for the waitlist's submitted state; runs 2 and 3 each made a variant for
an error or near-expiry state. Those are the `*-sent`, `*-wrong-code` and `*-ending-soon` files.

### Runs 5 and 6, on 2 January 2027

The gate moved. An account with no code is no longer refused; it is born locked, and a new
screen stands in front of the whole app asking for one. `docs/decisions.md` has the reasoning;
the short version is that a code cannot be carried through a Google round trip, but an account
can be left locked on the other side of one.

**Run 5 took two goes, and the first was wrong in a way worth recording.** Sleek drew the screen
with the field and the button loose on the navy background, with no panel at all. It looked fine
on its own and was wrong in context: it would have been the only screen in Gyan with no glass
panel on it, and next to the Sign Up screen — which it sits a few seconds after — it read as a
different app. The second message asked for the field, its error and the button to go inside a
glass panel, with the heading and the wordmark staying above it, exactly as Sign Up does. That
is the version that was built.

**Sleek kept the tone right without being asked twice.** The brief said this is not an error
screen — these are invited people who have not typed their code yet, and some of them are App
Store reviewers — and "One last step" with the line under it does that better than anything in
the brief. The wording on the screen is Sleek's and is kept word for word.

**Run 6** put "Waiting for a code" at the bottom, below Live grants, so the make-codes panel did
not move. The empty state is Sleek's and is the one worth having: *"Nobody is waiting. Everybody
who signed in had a code."* — which says what a zero MEANS, rather than just showing a zero.

## What is in here

- `*.html` — the component code Sleek returned, at the version active when it was fetched.
  Waitlist and Admin at version 1; Sign Up at version 2 and Plan and billing at version 3, because
  those two screens already existed and were edited.
- `*-review.png` — **full-height** renders. These are what the build is checked against. A user
  shot is phone-shaped and crops everything below the fold, which is the wrong framing for judging
  whether a screen is right. The Admin page is long and the review shot is the only honest view of it.
- `*-user.png` — the phone-shaped renders.

## What Sleek decided, and what it did not

**Sleek decided** structure, hierarchy, spacing, what sits above the fold, and the wording of the
empty and error states. **`src/constants/theme.ts` decides** every colour, radius, typeface and
motion value. The HTML here inlines Sleek's own theme and **none of it is ported**.

### Six things in these pictures are invented and must NOT be copied into the app

The same warning as `README.md` one folder up, because Sleek invents plausible content and some of
it contradicts what Gyan actually is today.

1. **Every number on Plan and billing.** "$12 per month", "9 of 10", "up to 30 minutes", "1 h 12
   min". The real limits come from the `plans` table — hard rule 3. The Free plan is 5 meetings a
   month and 60 minutes today.
2. **The whole Billing section** — "Payment method · Visa ending 4242", "Past invoices", "Renews
   1 Jul". **Gyan cannot take money at all.** There is no payment method, there are no invoices,
   and nothing renews. None of this is built.
3. **"Upgrade to Pro" as a live button.** The real one is greyed out and reads "Upgrade — coming
   soon". Sleek drew it enabled and glowing.
4. **The header saying "Free plan" above a Pro grant panel.** A contradiction Sleek did not
   notice. In code the subtitle reads the *effective* plan, so a granted account says Pro.
5. **The people, emails and codes.** Ada Lovelace, `grace@example.com`, `GYAN-7QX4M2KP9D` — all
   invented, and the dates sit in the past relative to the day this was drawn.
6. **The dot meter on Plan and billing** mixes brand blue with the record orange `#C2410C`. Orange
   is a fill for the record button and highlights, not a "you are nearly out" colour.

### One thing changed from the design on purpose

Sleek drew the **"Revoke"** links on the Admin page, and the "No code? Join the waitlist" link, in
brand blue `#0066FF`. CLAUDE.md is explicit: *"Never use it as body text on navy. Use #99CBFF for
blue text and links."* The code uses `#99CBFF`. The renders here show the blue because that is what
Sleek returned, and the difference is deliberate rather than a drift.

## What was taken, and it is most of it

- The access code field sitting in **its own block above the email field**, with the hint and the
  waitlist link under it, so that removing the block leaves the form correct when sign-up is open.
- The error replacing the hint rather than appearing beside it, and saying only *"That code did not
  work. Check it and try again."* — which never reveals whether a code exists.
- The Admin page's order: the reviewer warning first, then make codes, then the code list, then the
  waitlist, then live grants.
- A revoked code shown **dimmed and struck through** rather than hidden, so revoking is visibly
  different from deleting.
- The grant panel as a quiet statement of fact near the top, and the code box as an action at the
  very bottom — two different things that must not look like one.

## What the build changed, and why

Three differences between these pictures and the screens that shipped. Each is written down so
the two do not quietly drift apart.

1. **Admin lives under Settings, not on its own.** Sleek drew it as a standalone screen and the
   code puts it at `/settings/admin` with a "‹ Settings" link at the top. This is not a change of
   mind about what it is — it is about what the app can draw. Gyan's navigation is five **native
   tabs** with five named triggers, and a sixth route beside them renders into a tab that is never
   shown: the screen exists, loads, and is invisible. It was built that way first and the browser
   script caught it. Settings is already a stack of pages behind one tab, which is the shape this
   needs. The row that opens it is drawn only for an admin.
2. **The grant panel says one sentence more than Sleek drew.** The design has the plan, the date,
   "Given by Gyan, not paid for" and the days left. The code adds *"When it ends this account goes
   back to the Free plan. Every note stays, and everybody on the account keeps their login."*
   Somebody reading "3 days left" assumes they are about to lose their work, and the answer
   belongs on the screen rather than in a help page they have to go and find.
3. **Links are `#99CBFF`, not brand blue.** Covered above; repeated here because it is the one
   difference somebody comparing a render to a screenshot will notice first.

The Sleek project still holds the designs as drawn. These three are the record of where the built
screens knowingly differ, which is what the Screens section of CLAUDE.md asks for.
