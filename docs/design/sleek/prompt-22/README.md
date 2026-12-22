# Prompt 22 in Sleek

The screens for Slack and Teams, the action item hub and reminders were designed in
[Sleek](https://sleek.design) before any of them was built. This folder is the record, so the
design this round was built from lives in the repo rather than only in somebody's account.

**Project:** `tWmySNLIkTd` ("Gyan"), the one made on 2026-11-18 — not a new one. That matters:
a Sleek project holds **one style direction**, and this one already held Gyan's navy-and-glass
look. So the three runs sent **no style direction and no `referenceId`**, because a reference
carries a full style guide of its own and would have overwritten the look that was already there.

## The three runs

| Run | What was asked for | Target |
|---|---|---|
| 1 | Three new screens: the action item hub, Settings → Reminders, and the Post to a channel sheet | none — Sleek decomposed it |
| 2 | Add Slack and Microsoft Teams to the existing Integrations screen | `screenId PjrSzlGKh1n` |
| 3 | Add the things-to-do card to the top of Home | `screenId 1M9wHj7tQY1` |

Cost: roughly 150 of the Pro plan's 20,000 monthly credits.

## What is in here

- `*.html` — the component code Sleek returned, at the version that was active when it was
  fetched (hub, reminders and post-channel at version 1; integrations and home at version 2,
  because those two screens already existed and were edited).
- `*-review.png` — **full-height** renders. These are what the build was checked against. A
  user shot is phone-shaped and crops everything below the fold, which is the wrong framing for
  judging whether a screen is right.
- `*-user.png` — the phone-shaped renders.

## How much of this is in the app

**Sleek decided** structure, hierarchy, spacing, what goes above the fold, and the wording of
the empty states. **`src/constants/theme.ts` decided** every colour, radius, typeface and motion
value — the HTML in this folder inlines Sleek's own theme and **none of it was ported**, because
CLAUDE.md names Gyan's values and the app has one token module every screen reads from.

**Four things Sleek asked for were refused**, each with a reason, written up in
`docs/decisions.md` under 2026-12-21:

1. The hub's five pills as a row that scrolls sideways — it breaks `expectNoSideScroll`.
2. Cancel as a full-size button under Post — two buttons side by side say the answers are
   equally likely.
3. Vendor logos as Iconify icons — Gyan ships no icon package, and adding one means a new phone
   build.
4. The privacy line under a full preview — it contradicted the thing directly above it.

One thing in `integrations.html` is **not in the real app at all**: a "Meeting platforms" list of
five Connect buttons. That is the November mockup's own invention. Only the new "Post summaries
to a channel" section was taken from it.
