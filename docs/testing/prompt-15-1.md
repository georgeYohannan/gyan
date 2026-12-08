# Prompt 15.1 — Bot hours, fixed

This is the checklist for the fix to **"You have used all your meeting bot hours this month"**,
which you hit on 3 December after turning on four meetings. It takes about ten minutes and needs
nobody else.

**What was wrong, in one sentence:** turning a meeting on held **three hours** of your ten-hour
allowance, whatever the meeting's real length, from the moment you pressed the switch until the
meeting ended — so four half-hour meetings used a whole month having recorded nothing.

Three things change. Each is small on its own and they all have the same cause.

| | Before | Now |
|---|---|---|
| A 30-minute meeting holds | 3 hours | **1 hour** (its own length plus half an hour) |
| A meeting booked for next Tuesday counts against | **today's** 2-hour cap | Tuesday's |
| A notetaker that never finished | held its hours for ever | is let go, and the hours come back |
| A booking made on Thursday for Monday shows as | **Joining**, all weekend | **Scheduled** |

Nothing about how a bot behaves in a real call has changed, and nothing you have recorded is
touched.

---

## Part 1 — Put it on (about 3 minutes)

1. Get the new code:
   ```
   cd ~/Desktop/claude_code/gyan
   git pull
   npm install
   ```

2. Send the database change and the one server function that changed:
   ```
   supabase db push --remote
   supabase functions deploy calendar
   supabase functions deploy retention
   ```
   **`--remote` matters.** Without it, `db push` only updates the throwaway copy on your own
   laptop and says *"local database is up to date"*, which sounds like success. That is what went
   wrong on 3 December.

   It will list one file, `20261204100000_bot_hours.sql`, and ask you to confirm. **It adds two
   columns and deletes nothing** — no note, no recording, no row of yours is removed or changed.

3. Restart the app:
   ```
   npx expo start --web
   ```

---

## Part 2 — Watch it work (about 5 minutes)

4. **Your old hours should come back by themselves.** Go to **Settings → Plan and usage** and look
   at the meeting-bot hours meter. Any notetakers left stuck from earlier testing are released the
   next time you book anything, so the number may still look high until step 5. That is expected.

5. Go to **Upcoming meetings** and turn on **four** meetings, the way you did before. All four
   should go on. Before today the fourth was refused.

   If one is still refused, the account really is out of hours. Switch some older ones off, or
   raise the number: Supabase dashboard → Table editor → `plans` → the `Pro` row →
   `bot_hours_per_month`. It is a stand-in number with *"not a real plan"* written on it.

6. Go to **Home**. Each meeting you turned on should have a note, and each should say
   **Scheduled** — not Joining. The grey wording is deliberate: nothing is happening yet.

7. **Leave that tab open for a minute and watch one of those notes.** It should sit completely
   still. Before today it showed a progress animation and Gyan asked the server for news about it
   every few seconds, for as long as the meeting was away.

8. Turn one of them **off** again. The note should become **Failed**, saying you cancelled it, and
   its hours should be free immediately — turn a different meeting on to prove it.

9. **The second thing you spotted.** When you ran out of hours on 3 December, the row read
   *"Not recording: you turned this meeting on"* beside a switch saying **Off**. Both halves were
   true and together they said nothing you could act on — and the **Off** was wrong, because your
   choice really had been saved and the next calendar sync would have sent a notetaker to that
   call with the screen still showing Off.

   To see the new behaviour, run yourself out of hours (step 10 below does it anyway) and turn one
   more meeting on. You should get:

   - the refusal at the top, in the same words;
   - the switch staying **On**, because that is what the database now holds;
   - the row saying *"Turned on, but Gyan could not book a notetaker yet…"*;
   - a **Try now** button, for when you have freed up hours and do not want to wait for your
     calendar to change.

   Turning the switch off still wins over everything, as it always has.

---

## Part 3 — The one that still has to say no (about 2 minutes)

10. **The month really is capped.** On the stand-in Pro plan you have 10 hours and each half-hour
   meeting holds 1, so turn on meetings until Gyan refuses. It should take **ten**, not four, and
   the eleventh should say *"You have used all your meeting bot hours this month."*

   That refusal is the system working. It is the only thing standing between a broad auto-join
   rule and a bill.

11. **A busy single day is still capped too.** Turn on three meetings that are all on the **same**
    future day. The third should be refused with *"This account has used its meeting bot time for
    today"* — two hours is the daily cap, and three one-hour holds do not fit. Spread across three
    different days, all three go on.

---

## If something goes wrong

| What you see | What it means |
|---|---|
| `supabase db push` says "local database is up to date" | You left off `--remote`. See step 2. |
| Still "all your meeting bot hours" after four meetings | The database change has not landed. Run `supabase migration list --remote` — `20261204100000` should have a date in both columns. |
| A note still says **Joining** days early | The old note. Only meetings turned on after step 2 get the new word; the ones booked before it keep what they were given. Turn them off and on again. |
| A row says "waiting" and never books | Gyan only tries again when your calendar next changes, which could be days. Press **Try now** on the row. If it refuses again, you are still out of hours. |
| A note you expected to be released is still stuck | The sweep is deliberately slow to act: it waits for the meeting's own time, plus the longest the plan would let a bot record, plus six hours, so a bot really sitting in a long call is never killed. Give it until tomorrow. |

## What I could not test

- **Nothing here has met a real calendar.** Every number above was proved against a real Postgres
  database (`npm run check:db`, 165 checks) and in the browser against a fake calendar. The real
  Google Calendar end of it is still step 32 of `docs/testing/prompt-15.md`, and still yours.
- **I have not watched a scheduled booking actually become a recording in the wild.** The
  database proves the state moves on correctly, and the browser proves the screens show it. A real
  bot joining a real call at a time nobody pressed anything is what Part 5 of prompt 15 is for.
