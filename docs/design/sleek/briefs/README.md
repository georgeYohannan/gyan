# Sleek briefs, for pasting into sleek.design by hand

## Why by hand

Gyan's Sleek account is on the **Starter** plan. Starter includes the Sleek website and 3,000 AI
credits a month, but **not** the REST API, so Claude cannot drive Sleek from this repo. (The free
trial did allow API calls; the paid Starter plan does not. API access starts at Pro.) Everything
below is done in your browser instead, and the result comes back here as pictures.

## What it costs

A new screen costs roughly 30 credits. The three briefs come to about 19 screens, so about
**570 of your 3,000 monthly credits**. Editing a screen afterwards costs 5 to 30.

## Steps

1. Open the project: **https://sleek.design/project/tWmySNLIkTd** (sign in first).
2. Open `1-core.txt` in this folder. Select all of it, copy it, paste it into Sleek's chat, send.
3. Wait for it to finish. Only one run at a time - sending a second while the first is going is
   refused.
4. Do the same with `2-capture.txt`, then `3-account.txt`.
5. Download each finished screen as a PNG and put the files in `docs/design/sleek/main-screens/`.
   Name them so the screen is obvious, e.g. `home.png`, `note-summary.png`.
6. Tell Claude they are there. Claude reads them from disk, and rebuilds the real screens by hand
   with the pieces in `src/components/ui`.

## What these drawings are, and are not

The same rule as November, in `../README.md`: **pictures to copy from, not code to paste.** Sleek
draws web pages; Gyan is a phone app. Three things in any drawing are invented and must never reach
the app:

1. **The numbers.** Meeting limits and prices come from the `plans` table, never from code.
2. **The people.** Names, emails and note titles are stand-ins.
3. **Anything that contradicts `docs/product-spec.md`.** The spec wins.

`_house-rules.txt` is the pinned look - colours, type, radii, the five tabs. It is already appended
to the bottom of each of the three briefs, so you do not need to paste it separately.
