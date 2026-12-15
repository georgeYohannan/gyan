# Sleek drawings of every screen, 14 December 2026

Twenty screens drawn in [Sleek](https://sleek.design) from the three briefs in `../briefs/`, pasted
into Sleek's own chat in a browser (the account's Starter plan has no API). Live project:
https://sleek.design/project/tWmySNLIkTd

| File | Screen |
| --- | --- |
| `home.png` | Home, the note list |
| `note-summary.png` `note-transcript.png` `note-chat.png` | A note's three built tabs |
| `search.png` `ask.png` | Search, and Ask across all notes |
| `new-note.png` | The five ways to add a note |
| `record.png` `recording.png` | Recording the room: consent, then recording |
| `record-meeting.png` | Recording a call playing in a browser tab |
| `meeting-link.png` `upcoming-meetings.png` | Sending the notetaker to a call |
| `settings.png` `profile.png` `integrations.png` `recap-emails.png` | Settings and its pages |
| `plan-and-billing.png` `team.png` | Plan, and seats |
| `sign-up.png` `log-in.png` | Getting in |

## Pictures to copy from, not code to paste

Sleek draws web pages; Gyan is a phone app. Each screen is rebuilt by hand with the pieces in
`src/components/ui`. Three things in these drawings are invented and must never reach the app:

1. **Every number.** "18 of 25 meetings", "$12 per month", "Plus plan", "3 hours", "1 Jul". Real
   limits and prices come from the `plans` table. The Free plan is 5 meetings a month today.
2. **Every person.** Priya Raman, Tom Okafor, Dev Arora, Northwind, Acme.
3. **The consent wording.** This is the important one. Sleek rewrote the consent lines on
   `record.png` and `meeting-link.png` into its own words, and they are NOT the app's. The real
   lines live in `src/content/bot-consent.ts` and are the ones that ship. Copy the layout from
   these drawings; keep the words from the code.

## All twenty have now been read against the live screens

Finished on 2026-12-14. Six screens changed; the rest were compared and left alone. What was
taken, what was turned down, and why, is in `docs/decisions.md` under the entries dated
2026-12-14. Two of the drawings' ideas are open questions for the founder rather than decisions:
searching inside a transcript, and the fact that Gyan has no "forgot password" at all.

These drawings are now a record of a comparison that has happened. A new one should be drawn
against the app as it is, not against these.
