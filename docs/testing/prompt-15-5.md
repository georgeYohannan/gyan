# Prompt 15.5 — More meeting platforms, and honest failures

Gyan can now send a notetaker to **five** kinds of call instead of three. Webex and GoTo Meeting
are new. And the list of platforms has moved out of the code and into a table you control, so you
can switch one off yourself if it starts misbehaving.

This checklist walks you through setting it up and testing it. Follow it in order.

**Done, on 2026-12-09.** You held a real meeting on Google Meet, Microsoft Teams, Webex and GoTo
Meeting and got a note back from every one. Webex and GoTo now say **Tested** in the app, which
is a word only you can hand out.

**Zoom is the one left.** It was not among the four, so it still says **Beta**. It is also the
platform with the most left to go wrong — the only one where recording needs the host to answer
a prompt inside about sixty seconds. Part 5 is where you would test it.

The rest of this page is kept as the record of what was set up and what to do if it breaks.

---

## If you already tested on 2026-12-09

Your two GoTo tests found **four real bugs**. All four are fixed, and all four need pushing and
deploying again before you try once more:

```
npx supabase db push --remote
npx supabase functions deploy bot
npx supabase functions deploy bot-webhook
npx supabase functions deploy calendar
```

Stop and restart the app afterwards, as in step 1.

**What was wrong, in order:**

1. **The note said "In waiting room" while the notetaker was sitting in your meeting.** There is
   now a stage between In waiting room and Recording, called **In the call**. The bot had got in;
   Gyan had nowhere to write that down, so it threw the news away.

2. **It never recorded.** This is the big one. The bot service waits, by default, until it
   *notices a person* in the call before it starts recording. GoTo is the newest platform it
   supports, and it never noticed you. Gyan now tells it to record **from the moment the bot is
   in the call**, on every platform. Nothing to detect, nothing to go wrong.

3. **Stop recording said "That bot has already finished"** while the bot was plainly still there.
   This was the worst of the four: Gyan refusing to get a notetaker out of your meeting when you
   asked it to. The list that decides which bots can be told to leave is written back-to-front —
   as the ones it refuses rather than the ones it allows — so it was the one list missed when the
   new stage went in that morning.

4. **The failed note blamed the waiting room.** You watched the bot in your participant list and
   were then told nobody had let it in. "In the meeting and never recorded" is now its own reason
   with its own words.

A fifth thing, not a bug but worth knowing: a bot that is in a call and not recording now gives
up after **five minutes** instead of the service's default of an hour. If it happens again you
will find out during the meeting, and it will cost five minutes of your allowance, not sixty.

**On Zoom the new stage is the one that matters.** That is where Zoom asks the HOST to allow
recording, and gives them about a minute. The note now says so, with the orange edge that means
"this needs you".

---

## Part 1 — What I need you to do first (about 10 minutes)

**There are no new keys and no new accounts.** Webex and GoTo both work with the bot service
account you already have. That is the good news from the research: neither one needs you to create
a developer app, an integration or a secret.

1. **Restart the app.** In the terminal window where the app is running, press `Ctrl` and `C`,
   then start it again:

   ```
   npx expo start --web --go
   ```

   Then in the browser, hold `Shift` and press the reload button, which throws away the old copy
   of the page.

   This sounds like fussing and it is not. The app server that was running on 2026-12-09 had been
   up since **4 December** — before any of this was written. It was still handing the browser the
   old app, which only knew Zoom, Google Meet and Teams, so a perfectly good Webex link came back
   as "not a meeting link". **If the message you get names only three platforms, you are looking
   at the old app, whatever the database says.** The new one names five.

2. Push the database change to the **test** project. **The `--remote` matters:**

   ```
   npx supabase db push --remote
   ```

   **Without `--remote` it goes to a local copy of Postgres on your own machine and says
   "Local database is up to date".** That looks like success and changes nothing in the project
   the app actually talks to. It cost an hour on 2026-12-09: a perfectly good Zoom link was
   refused with a 400 because `meeting_platforms` did not exist in the real project.

   The CLI tells you which one it is picking, on the first line of its output. Read that line.
   It should name `gyan`, not `local stack`.

   This adds two tables (`meeting_platforms` and `bot_attempts`) and one column
   (`meeting_bots.failure_code`). It changes no existing data.

3. Deploy the two server functions that changed:

   ```
   npx supabase functions deploy bot
   npx supabase functions deploy bot-webhook
   ```

4. Deploy the calendar functions too, because they now read the same platform table:

   ```
   npx supabase functions deploy calendar
   npx supabase functions deploy calendar-webhook
   ```

   If any of those says it cannot tell which project to use, add `--project-ref gyan`'s id, which
   the `db push` line above prints for you.

5. In the Supabase dashboard, open **Table Editor**, then **meeting_platforms**. You should see
   **five rows**: Google Meet, Microsoft Teams, Zoom, Webex and GoTo Meeting. All five have
   `enabled` ticked.

   Have a look at the columns. `maturity` is the one that says Tested or Beta. `notes` is yours —
   anything you want to remember about a platform goes there and is never shown in the app.

6. Open the **Recall.ai dashboard** and look for anything about a **Webex Service app**. Their
   error list mentions re-authorising one, so there may be a button there. **Tell me what you
   see.** I could not verify this from their pages, and it is the one thing about Webex I am
   unsure of.

7. Make sure the Meeting link switch is still on for your test account, the same way as before:
   **Table Editor**, then **integrations**, the row where `kind` is `meeting_bot`.

Nothing else. No new secret, no new vendor account, no new permission.

---

## Part 2 — The things you can check on your own (about 8 minutes)

8. Open the app, go to **New note**, then **Meeting link**.

9. Paste a Webex link. Any one of these shapes will be recognised even if the meeting is not
   real — the screen reads the link, it does not ring Webex:

   ```
   https://acme.webex.com/meet/sam.carter
   https://acme.webex.com/acme/j.php?MTID=m1234567890
   ```

   The screen should say **Gyan joins your Webex call as gyan Notetaker (...)** with a green
   **Tested** badge beside it, since 2026-12-09. Paste a Zoom link to see the other one: a grey
   **Beta** badge and a line saying nobody has tested it against a real call yet.

10. Under that, there should be a short list headed **Worth knowing about Webex**, with three
   lines: a PIN or password stops it, webinars stop it, and speaker names can come back missing.

11. Now paste a GoTo Meeting link:

    ```
    https://app.goto.com/meeting/123456789
    ```

    **Look at the confirmation underneath.** It should be **four lines, not three**, and the third
    of the usual lines — "Gyan will also say so in the meeting chat when it joins" — should be
    gone. In its place it should say that this kind of call will not let Gyan write in the chat,
    that everybody will still see it in the list of people, and that telling them is your job.

    This is the thing you decided on 2026-12-08. **Read those four lines properly and tell me
    whether you are happy with them**, because they are the only protection the people in a GoTo
    call get.

    Are those four lines enough?   yes / no

    Anything you would change:
    ______________________________________________________________

12. Paste something that is not a meeting link at all:

    ```
    https://acme.slack.com/huddle/T01/C02
    ```

    It should say **Gyan could not read that as a meeting link**, then name the five platforms it
    can join, and offer **Upload a recording** and **Paste a transcript** underneath. Nothing
    should be sendable.

    (Slack huddles are not a mistake or an oversight. The bot service has no huddle bot at all.)

13. Paste a Google Meet link and check it still says **Tested**, not Beta. Four of the five say
    Tested now; only Zoom says Beta.

---

## Part 3 — Turning a platform off, which is the thing you asked for (about 5 minutes)

14. In the Supabase dashboard, **Table Editor**, **meeting_platforms**, find the **webex** row and
    untick `enabled`. Save.

15. Back in the app, reload the Meeting link screen and paste a Webex link again.

    It should now say **Gyan has Webex switched off just now. It still joins a ...** and the
    Send the bot button should stay dimmed.

    That message is deliberately different from "that is not a meeting link". The first is a thing
    about this week; the second is a thing about Gyan.

16. Paste a GoTo link. It should still work. Turning one platform off changes nothing about the
    others.

17. Tick `enabled` back on for webex. Reload. The Webex link should work again.

**This is the promise of this round:** you can turn a platform off without me, without a release,
and without waiting for Apple. It takes effect on the next screen somebody opens, and the server
refuses it too — so it is not just the screen being polite.

---

## Part 4 — How to see how often a bot actually works (about 3 minutes)

18. In the Supabase dashboard, open **SQL Editor** and run:

    ```sql
    select * from private.bot_success_by_platform;
    ```

    You will get one row per platform: how many bots were attempted, how many actually recorded,
    how many nobody let in, and the success rate as a percentage.

    It will be mostly empty until you have done Part 5. Come back to it after a few real meetings.

19. If you want the raw list instead, run:

    ```sql
    select platform, result, reason_code, at
    from public.bot_attempts
    order by at desc
    limit 50;
    ```

    **There is nothing from inside any meeting in that table.** No title, no link, no transcript,
    no names, no email addresses. Four facts: which platform, what happened, why, and when. That
    was deliberate, and there is a test that fails if anybody ever adds a column for more.

---

## Part 5 — The real test, with real meetings (about 30 minutes)

> **Done on 2026-12-09 for Webex and GoTo Meeting. Both passed, and both are Tested now.**
> What is written below is kept because Zoom has still never been tested against a real call, and
> these are the steps for doing it. Use a plain Zoom meeting link — the `/j/` kind — not a
> webinar registration link. Watch for the moment the note says **In the call**: that is Zoom
> asking you to allow recording, and you have about a minute to answer it.

This is the part that decides whether Webex and GoTo move from **Beta** to **Tested**. Nothing I
can run will decide it. **Do not skip it, and do not let me mark anything Tested until you have
done it.**

### Webex

20. Start a Webex meeting from your own account. **Do not put a password or a PIN on it** — Webex
    will not let a notetaker into one that has either, and that is a limit at their end, not a bug.

21. Copy the join link out of the invitation.

22. In Gyan: New note, Meeting link, paste it, tick the confirmation, **Send the bot**.

23. Watch the Webex meeting. Within a minute or so you should see a participant called
    **gyan Notetaker (your name)** asking to be let in. Admit it.

24. Watch for the chat message. It should say in the meeting chat that it is recording, and name
    you as the person who asked for it.

    Did the chat message appear?   yes / no

25. Say a few sentences out loud. Leave it a minute. End the meeting.

26. Back in Gyan, the note should go through **Getting the recording**, **Transcribing**,
    **Summarizing** and land on **Ready**, with a transcript of what you said.

    Did the transcript have your name on it, or did it say Speaker 1?   name / Speaker 1

    (If it says Speaker 1, that is the free-Webex-plan limit I warned about in the help. Worth
    knowing, not worth fixing.)

### GoTo Meeting

27. Start a GoTo Meeting from your own account, again **with no password**.

28. Send a bot to it the same way. **Read the four-line confirmation again before you tick it** —
    this is the platform where you have to tell the room yourself.

29. **Tell the people in the call out loud that you are recording.** On GoTo, nothing else will.

30. Check: does the notetaker appear in the list of participants, under its own name? That is the
    only notice the other people get on this platform, so it matters that it is really there.

    Is the notetaker visible by name in the participant list?   yes / no

31. Say a few sentences. End the meeting. Check the note goes to Ready with a transcript.

### Tell me

32. Write down, for each of the two, whether the bot joined, whether it recorded, and whether the
    note arrived. Send me that and I will move the ones that worked from **Beta** to **Tested**,
    and only those.

---

## Part 6 — The ones where it has to say no (about 10 minutes)

33. Start a Webex meeting **with a password on it this time**. Send a bot to it.

    The note should fail with: **That Webex meeting needs a password, and Gyan cannot join a
    meeting that has one.** Under it should be the three other ways to get a note.

34. Start a Google Meet, send a bot, and then **do not let it in**. Leave it. After about ten
    minutes Google closes the waiting room by itself.

    The note should fail with **Nobody let Gyan into the meeting**, and under it:
    **You can still get a note of this meeting**, with Upload a recording, Paste a transcript, and
    Record the call yourself.

35. Press **Upload a recording** on that failed note. It should take you straight to the upload
    box, already open, not to a screen where you have to find it again.

36. Go back and press **Paste a transcript**. Same thing: straight to the paste box.

37. On that failed note, press the **?** button on the panel. The help should explain what each
    failure means and what each of the three choices is for.

    Does the failed note give you enough to go on?   yes / no

    What would you want it to say instead:
    ______________________________________________________________

---

## One thing worth knowing about the automatic tests

There are now **2,210 unit tests** and **415 browser scripts**, and all of them pass. They cover:

- every style of link each of the five platforms issues, and a list of near-miss addresses that
  must never send a bot anywhere (`notwebex.com`, `webex.com.evil.example`, and so on)
- a platform switched off in the table being refused, in the screen AND in the database
- every failure message, and the three ways on under each one
- GoTo asking for the different confirmation, and a request carrying the wrong confirmation being
  refused by the server
- the master switch still blocking everything, whatever is in the platform table

**No automatic test ever sends a real bot.** They run the web app against a made-up address with
every call intercepted, so the real bot service is never reached. Every "Recall event" in them is
made up.

What they cannot do is tell you whether a real Webex meeting will let a real notetaker in. **Part
5 is still the real test**, and it is the one that matters.

---

## If something goes wrong

| What you see | What it means |
| --- | --- |
| The notetaker is in the call but the note never reaches **Recording** | Fixed on 2026-12-09, and it needs `npx supabase functions deploy bot`. Gyan now records from the moment the bot is in the call instead of waiting for the service to notice somebody. If it still happens, the note will say so within five minutes rather than at the end. |
| **Stop recording** says "That bot has already finished" while the bot is still in the call | Fixed on 2026-12-09; needs `npx supabase db push --remote`. If it happens again, you can always remove the notetaker from the meeting yourself, the same way you would remove any guest. |
| The failed note says **nobody let Gyan in**, but you saw it in the call | Fixed on 2026-12-09; needs `npx supabase functions deploy bot-webhook`. It should now say Gyan was in the meeting and never managed to start recording. |
| The note says **In waiting room** while you can see the notetaker in the meeting | Fixed on 2026-12-09, but the fix has to be deployed: `npx supabase db push --remote` and `npx supabase functions deploy bot-webhook`. The note should say **In the call**. |
| On Zoom, the note says **In the call** with an orange edge | That is right, and it needs you. Zoom is asking you to allow recording and only waits about a minute. Switch to Zoom and press Allow. |
| "Gyan could not read that as a meeting link. Paste the whole link to a **Zoom, Google Meet or Microsoft Teams** call." | **Three platforms named means you are looking at the old app.** Stop the app server, start it again, and reload the browser holding `Shift`. Step 1. This is not a database problem and your link is almost certainly fine. |
| "Gyan could not read that as a meeting link" for a link you know is right, and the message names **five** platforms | Now it really is the link shape. Send it to me — do not edit the patterns in the table yourself, they are the one fiddly part of it. |
| "Gyan has Webex switched off just now" | The `enabled` box is unticked on that row in `meeting_platforms`. Tick it. |
| "That Webex meeting needs a password" | Webex will not let a notetaker into a meeting with a password or a PIN. Hold the meeting without one. |
| "Gyan could not join that call. This one is ours to put right, not yours." | Something at our end — usually our bot service account. Tell me, and check the balance on the Recall dashboard. |
| "Nobody let Gyan into the meeting" | Somebody in the call has to admit the notetaker. On Google Meet that has to be somebody signed in to the host's Workspace. |
| The notetaker joins GoTo but says nothing in the chat | That is correct. GoTo does not let a bot write in the chat at all. Its name in the participant list is the notice, and telling the room is your job. |
| "Meeting link is coming soon" | The master switch is off for that account. `integrations`, the row where `kind` is `meeting_bot`. |
| Five rows are missing from `meeting_platforms` | `npx supabase db push --remote` has not been run against this project. Without `--remote` it pushes to a local copy on your own machine and reports success. |
| "Gyan cannot send a bot to any kind of call just now. This is a problem at our end, not with your link." | The same thing: `meeting_platforms` is not in the project the app is talking to. Your link is fine. |
| A 400 in the browser console when you press Send the bot | Open the Supabase dashboard, Edge Functions, `bot`, then Logs. It prints the refusal and, when the bot service refused, their own words. That is always faster than guessing. |

---

## What counts against your plan

- A bot that **records** uses meeting bot hours, by the minute, exactly as before. Waiting-room
  time counts too — the bot is running while it waits.
- A bot that **never records** costs nothing at the bot service and does not use up one of your
  meetings.
- **Every platform costs the same.** Webex and GoTo are not more expensive than Zoom. There is one
  price, by the hour, whichever kind of call it is.
- A note that fails still does not count toward your monthly meetings. That has not changed.
