# Claude's screen drafts, 14 December 2026

Five phone frames drawn by Claude on 14 December, while Sleek was unavailable: **Home**, **a note's
Summary tab**, **New note**, and the **Record** screen in both its states (before it starts, and
while it is recording).

| File | What it is |
| --- | --- |
| `all-five.png` | All five frames side by side |
| `gyan.html` | The source. Open it in a browser to see the frames at full size |

## Why these exist

Sleek was asked for the same four screens first. The run was refused twice: once for credits, and
then because the account moved to the **Starter** plan, which does not include API access (see
`../sleek/briefs/README.md`). These were drawn by hand instead so there was something to look at.

## What they are, and are not

The same rule as the Sleek drawings: **pictures to copy from, not code to paste.** `gyan.html` is a
web page; Gyan is a phone app. Nothing here is wired to anything.

Three things in them are invented and must never reach the app:

1. **The numbers.** "3 of 5 meetings" and "40 minutes" are stand-ins. Real limits come from the
   `plans` table.
2. **The people.** Mariam, Priya and Northwind are made up, and so are the note titles.
3. **Nothing else is new.** The colours, type, radii, the five tabs and the consent wording are all
   taken from `CLAUDE.md`, `docs/product-spec.md` and `src/content/bot-consent.ts` as they stand.

## Three choices in them worth arguing about

1. **The five ways to add a note are not equals.** Record is given the weight and the glow; the
   other four sit smaller beneath it. Today all five are the same size.
2. **The record flow has no bottom tabs.** Recording is a focused thing, so the tab bar is dropped
   on both Record screens and kept everywhere else.
3. **The level meter is a ladder of segments, not a bar**, which is what
   `src/components/notes/level-meter.tsx` already argues for in its own comments.
