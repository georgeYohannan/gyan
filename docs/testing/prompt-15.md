# Prompt 15 — Connect a calendar

This is the checklist for testing **Integrations** and **Upcoming meetings**: connecting Google
Calendar or Outlook, and letting Gyan send a notetaker to meetings by itself. Follow it in order.

**It splits into two halves, and you can stop after the first.** Parts 1 to 6 take about forty
minutes and test everything, using your own Google account as a test user. Part 7 is Google's
review, which has to be done before anybody other than you can connect Google Calendar, and which
Google says takes up to ten days. Outlook needs no review at all and works for everybody from the
first day.

**Before you start, the one thing to know:** while Google's review is outstanding, **a Google
connection stops working after seven days.** That is Google's own rule for an app it has not
reviewed, not a fault in Gyan. When it happens the Integrations page says so and offers *Connect
again*, which gives you another week. Outlook does not do this.

---

## Part 1 — What I need you to set up (about 25 minutes)

Everything in this part is you clicking around in Google's and Microsoft's own websites. None of it
is Gyan. **Do not paste any key or secret into our chat** — every one of them goes straight into
Supabase with the commands below, which never show you the value back.

### Google

1. Go to **https://console.cloud.google.com** and make a new project. Call it **Gyan**.

2. In that project, go to **APIs & Services → Library**, search for **Google Calendar API**, and
   press **Enable**.

3. Go to **APIs & Services → OAuth consent screen**. Choose **External**. Fill in:
   - App name: **Gyan**
   - User support email: **gyan@gyantechai.com**
   - App logo: the Gyan logo
   - Application home page: **https://gyantechai.com**
   - Application privacy policy link: **https://gyantechai.com/privacy**
   - Developer contact: **gyan@gyantechai.com**

   **Leave the publishing status as Testing for now.** Part 7 is where it is published.

4. Still on the consent screen, under **Test users**, press **Add users** and add **your own Google
   address**. Only the addresses on that list can connect until Google has reviewed the app.

5. Go to **APIs & Services → Credentials → Create credentials → OAuth client ID**.
   - Application type: **Web application**
   - Name: **Gyan web**
   - Under **Authorised redirect URIs**, press **Add URI** and paste this, with your own project
     id in place of `YOUR-PROJECT`:
     ```
     https://YOUR-PROJECT.supabase.co/functions/v1/calendar-oauth
     ```
     Your project id is in the Supabase dashboard address bar. **It has to be character for
     character the same** or Google refuses the sign-in with `redirect_uri_mismatch`.
   - Press **Create**. Google shows you a **Client ID** and a **Client secret**. Leave that window
     open; step 11 needs both.

### Microsoft

6. Go to **https://portal.azure.com** and search for **App registrations**. Press **New
   registration**.
   - Name: **Gyan**
   - Supported account types: **Accounts in any organizational directory and personal Microsoft
     accounts**
   - Redirect URI: choose **Web** and paste the same address as step 5.
   - Press **Register**.

7. On the app's **Overview** page, copy the **Application (client) ID**. Step 11 needs it.

8. Go to **Certificates & secrets → New client secret**. Description **Gyan**, expiry **24
   months**. Press **Add** and copy the **Value** immediately — Azure never shows it again.

   **Put the expiry date in your diary now, two months early.** When that secret expires, every
   Outlook calendar disconnects at the same moment and everybody has to reconnect.

9. Go to **API permissions → Add a permission → Microsoft Graph → Delegated permissions**. Tick
   **Calendars.Read** and **offline_access**. Press **Add permissions**. You do **not** need to
   press "Grant admin consent" — these two do not require it.

### Tell Gyan the keys, without them going through chat

10. Get the new code:
    ```
    git pull
    npm install
    ```

11. Set the six secrets. Run each line on its own, and **paste the value in place of the dots**:
    ```
    supabase secrets set GOOGLE_CALENDAR_CLIENT_ID=...
    supabase secrets set GOOGLE_CALENDAR_CLIENT_SECRET=...
    supabase secrets set MICROSOFT_CALENDAR_CLIENT_ID=...
    supabase secrets set MICROSOFT_CALENDAR_CLIENT_SECRET=...
    supabase secrets set CALENDAR_REDIRECT_URI=https://YOUR-PROJECT.supabase.co/functions/v1/calendar-oauth
    supabase secrets set CALENDAR_APP_URL=http://localhost:8081
    ```
    The last one is where the browser is sent back to after a sign-in. `http://localhost:8081` is
    right while you are testing on your own machine; it becomes the real web address at launch.

12. Make one more secret, which is Gyan's own and comes from nobody:
    ```
    supabase secrets set CALENDAR_STATE_SECRET=$(openssl rand -base64 48)
    ```
    **What this is for.** The sign-in comes back from Google as an ordinary browser visit, carrying
    nothing that proves who it belongs to. This secret is what Gyan signs that proof with. Without
    it, somebody could craft a web address that attached their Google calendar to your Gyan
    account, or yours to theirs.

13. Push the database and deploy the functions:
    ```
    supabase db push --remote
    supabase functions deploy calendar
    supabase functions deploy calendar-oauth --no-verify-jwt
    supabase functions deploy calendar-webhook --no-verify-jwt
    supabase functions deploy bot-webhook --no-verify-jwt
    supabase functions deploy bot
    ```
    The `--no-verify-jwt` on two of them is on purpose and explained in `supabase/config.toml`.
    `bot` and `bot-webhook` are redeployed because one bot can now feed more than one note.

    **`--remote` matters.** From Supabase CLI 3.x, a bare `supabase db push` means the throwaway
    database on your own laptop, not your real project — and it says *"local database is up to
    date"*, which sounds like success. `--remote` is what reaches gyantechai's database. The
    `functions deploy` and `secrets set` lines need no flag; they already go to the real project.
    The older checklists in this folder still show the bare command, from when that was the
    default.

14. In the **Recall dashboard**, go to the **Webhooks** tab and press **Add Endpoint**. Paste:
    ```
    https://YOUR-PROJECT.supabase.co/functions/v1/calendar-webhook
    ```
    This is the second webhook address — the first, for bot status, is already there from prompt 14.
    Leave both.

15. **Check the switch is still on for your account.** Supabase dashboard → Table editor →
    `integrations` → the row where `kind` is `meeting_bot`. Its `settings` should read
    `{"enabled": true, "bot_name": null}`. If it is false, nothing in this document will work, and
    that is the feature behaving correctly.

16. Start the app:
    ```
    npx expo start --web
    ```

---

## Part 2 — Connecting, and the things you can check on your own (about 5 minutes)

17. Go to **Settings**. There should be **seven** rows now, not six. The new one is
    **Integrations**, under *How Gyan works*, and it should say *Connect Google Calendar or Outlook
    so meetings join by themselves.*

18. Press it. You should see two buttons, **Connect Google Calendar** and **Connect Outlook**, and
    a paragraph saying what Gyan will be able to see.

    Read that paragraph. It should say Gyan can see the title, the time, the video link and who is
    invited, and that it keeps none of it. **That is true and it is the point**: nothing about a
    meeting is stored in Gyan's database except which ones you turn on.

19. Press **Connect Google Calendar**. Google asks you to pick an account and then shows what Gyan
    is asking for.

    **Check what Google says Gyan wants.** It should be two things and no more:
    - *See the events on all your calendars*
    - *See your primary Google Account email address*

    **If Google asks for anything else — anything about changing, creating or deleting — stop and
    tell me.** Gyan asks for read-only permission and nothing else, and that is the one thing on
    this page I cannot check for you.

20. Press **Continue**. You should land back on Integrations, with a line at the top saying **Your
    calendar is connected**, and under *Your calendar* a panel reading **Google Calendar** with
    your own email address under it and *Gyan can read your meetings but not change them.*

21. You should now see three rules under **When Gyan joins by itself**. **Check that the first one
    is the one selected**: *Only meetings I turn on*. That is deliberate — a calendar you have just
    connected records nothing by itself.

---

## Part 3 — The one I want you to read properly (about 3 minutes)

22. Press the third rule, **Every meeting with a video link**.

    A panel appears headed **Before Gyan joins by itself**, with five lines and a tick box. **Read
    all five.** They should say, in plain words:
    - Gyan will join meetings you have not looked at one by one, including ones you had forgotten
    - you can turn any single meeting off, and that beats the rule
    - any meeting whose title has one of your skip words is never joined
    - everybody in the call sees the notetaker by name, and it says in the chat that it is recording
    - and then the line you are confirming

23. **Nothing should have been saved yet.** The rule shows as selected, but until you tick that box
    nothing is stored and nothing will be scheduled. Press **Only meetings I turn on** again — the
    panel should disappear and that should save straight away, because the safe rule needs no
    confirmation.

24. Under the box it should say **DRAFT wording: a lawyer has not checked these words yet.** It
    should say that until a lawyer has read it, exactly like the bot's and the browser recording's
    wording. If you ever see that line go without a lawyer having signed off, that is a bug.

25. **This part is the one I want your opinion on, not just a tick.** This feature reverses a
    decision we wrote down on 21 November against auto-join, on consent grounds. You chose to build
    it anyway, and these five lines are the only place in Gyan where that is said out loud to the
    person it affects. **Are they enough? Write what you think here:**

    ```
    Do the five lines say enough about what a rule will pick up?   yes / no
    Anything you would add or change:
    ______________________________________________________________
    ______________________________________________________________
    ```

26. Now press **Every meeting with a video link** again and **tick the box**. You should see
    **Saved**, and the panel should disappear for good.

---

## Part 4 — Upcoming meetings (about 5 minutes)

27. Press **Upcoming meetings** on the Integrations page. You should also find it on **New note**,
    as a sixth card, which appears only now that a calendar is connected.

28. At the top, before any meeting, there should be a line saying **everybody in the meeting sees
    the notetaker by name, and it says in the chat that it is recording.** It should not be
    dismissible. Check it is there.

29. The list should show your real meetings for the next four weeks. Each row should have:
    - when it is, at the top and in small quiet type (*Today, 3:00 pm* or *Thursday, 10:30 am*)
    - the title, as the biggest thing on the row
    - a line with the platform, how many people are invited and how many are from outside, and
      *You set it up* if you did
    - a **Record** switch
    - a sentence saying whether Gyan will record it and why

30. **Check the counting is right on one meeting you know.** Pick a meeting with somebody from
    outside your company in it. The row should say something like *3 people, 1 outside*. If that
    number is wrong, tell me which meeting and what it said.

31. **A meeting with no video link should not be in the list at all.** Lunch, a reminder, a
    focus-time block: none of those should appear. If your calendar is mostly those, the list may
    be short, and that is correct.

---

## Part 5 — The real test, with a meeting you make (about 15 minutes)

32. In **Google Calendar**, make a new event:
    - Title: **Gyan test call**
    - Time: **ten minutes from now**, for 30 minutes
    - Press **Add Google Meet video conferencing**
    - Invite **one other person** — a colleague, or your own second email address
    - Save it

33. Go back to Gyan's **Upcoming meetings** and reload the page. **Gyan test call** should appear
    in the list, at the top, saying *Today* and the time.

    If it is not there after a minute, reload again. Gyan asks the calendar service for the list
    each time you open the screen, and the service can take a moment to pick up a brand new event.

34. Press its **Record** switch. It should move to **On**, the row should get an orange left edge,
    and the sentence should change to **A notetaker is booked for this meeting.** A **Cancel the
    notetaker** button should appear.

35. **Now move the meeting.** In Google Calendar, drag *Gyan test call* to **twenty minutes from
    now** and save. Reload Upcoming meetings in Gyan.

    The row should show the **new** time and should still say a notetaker is booked. **This is the
    check that matters most in this part** — the booking has to follow the meeting, and because of
    how the booking key is built, moving a meeting means the old booking has to be taken off and a
    new one made. If the time is wrong, or the booking has gone, tell me both times.

36. **Join the meeting a minute before it starts**, with your other person, and wait.

37. At the start time, **the notetaker should join by itself**. You did nothing. You should see:
    - a participant called **gyan Notetaker (your name)** asking to be let in
    - let it in
    - a message in the meeting chat saying it is recording

    **Somebody has to let it in.** On Google Meet that has to be somebody signed in to the host's
    Workspace, so it is usually the host. If nobody does, the note will fail saying so, which is
    the right answer.

38. Talk for **two minutes**. Then leave the call, both of you.

39. Go to **Home** in Gyan. There should be a note called **Gyan test call**, moving through
    *Joining → Recording → Getting the recording → Transcribing → Summarizing → Ready*.

40. Open it when it is Ready. You should have a transcript with speakers, a summary and action
    items — the same as any other note.

    **This is the whole feature.** You made a calendar event, turned one switch on, and a note
    appeared without you doing anything else.

---

## Part 6 — The ones where it has to say no (about 8 minutes)

41. **Cancel a booking.** Make another event ten minutes out with a Meet link, turn it on in Gyan,
    then press **Cancel the notetaker**. The switch should go back to **Off** and the sentence
    should change. Wait for the start time: **nothing should join the call.**

42. **Cancel the meeting instead.** Make a third event, turn it on in Gyan, then **delete the event
    in Google Calendar**. Reload Upcoming meetings: it should be gone from the list. Wait for the
    time it would have started: **nothing should join anything.**

43. **The skip words.** On Integrations, in **Skip meetings whose title contains**, type
    `test` and click away from the box. You should see **Saved**.

    Now go to Upcoming meetings. Any meeting with *test* in its title should say **Not recording:
    the title contains "test".** Turn one of them on by hand anyway — it should work. A skip word is
    a rule, not a veto: a meeting you looked at and said yes to is still recorded.

    Clear the box again afterwards.

44. **Switch the whole thing off.** In the Supabase dashboard, set the `meeting_bot` row's settings
    to `{"enabled": false, "bot_name": null}`. Reload Gyan.
    - **Settings → Integrations** should say *Meeting bot is switched off for this account*, and the
      Connect buttons should be greyed out.
    - **Upcoming meetings** should refuse to show the list.
    - **New note** should have no *Upcoming meetings* card.

    **This is the most important check in this document.** The switch is what stands between this
    feature and an accident, and it has to stop everything, not just the obvious part. Turn it back
    on when you have seen it.

45. **Disconnect.** On Integrations, press **Disconnect**. It should ask first, and list exactly
    what goes:
    - Gyan can no longer read your meetings
    - Which meetings you turned on is deleted
    - Notes already made are kept

    Press **Disconnect**. The page should go back to offering the two Connect buttons, and
    **Upcoming meetings** should say no calendar is connected.

46. **Check it really is disconnected at Google's end too.** Go to
    **https://myaccount.google.com/connections**. **Gyan** should no longer be in the list of apps
    with access to your account.

    **If it is still there, tell me.** Gyan asks the calendar service to drop the connection, and
    the service's own pages say it may take a few hours to be reflected at Google — so give it a few
    hours before deciding it is a bug. You can always remove it yourself from that page.

47. **Check the record.** Go to **Settings → Security** and look at the list at the bottom. There
    should be a line for connecting a calendar and a line for disconnecting it. It should say which
    service, and it should **not** say your email address — the record deliberately holds no contact
    details.

---

## Part 7 — Google's review, before anybody but you can connect

**Everything above works now. None of it waits for this part.** But until Google has reviewed the
app, only the addresses on your Test users list can connect Google Calendar, and their connection
dies after seven days. Outlook has no such gate.

48. **Put the homepage and the privacy policy live first.** Google checks both, and they have to be
    on the same domain:
    - `https://gyantechai.com` — a real page about Gyan, not a holding page
    - `https://gyantechai.com/privacy` — a privacy policy that says in plain words what Gyan does
      with Google Calendar data: that it reads events to find meetings, that it keeps no calendar
      content, and that disconnecting removes its access

49. **Verify the domain in Google Search Console.** Go to
    **https://search.google.com/search-console**, add `gyantechai.com` as a property, and follow the
    verification. Use the same Google account the Cloud project is on, or the verification will not
    count.

50. **Record the demo video.** Google wants an unlisted YouTube video. It has to show, on screen:
    - the consent screen with **Gyan** as the app name
    - the **client ID** visible in the browser's address bar during the sign-in
    - what the permission is actually used for — so: connect the calendar, then show the Upcoming
      meetings list, then turn one meeting on

    Two or three minutes is plenty. No narration is needed.

51. **Write the justification.** On the OAuth consent screen, next to
    `calendar.events.readonly`, say in your own words:

    > Gyan is an AI note-taker. It reads the user's upcoming calendar events so the user can choose
    > which meetings a notetaker should join and record. Read-only access to events is the narrowest
    > scope that works: Gyan needs the event's start time, its video conferencing link and its
    > attendees to schedule and label a recording, and it never creates, modifies or deletes
    > anything in the calendar. A narrower scope limited to events the user owns is not sufficient,
    > because users are frequently invited to meetings organised by other people and those are
    > exactly the meetings they want recorded.

52. **Submit it**, then press **Publish app** on the consent screen. Google's own page says up to
    ten days.

53. When it comes back approved, **connect again and make a note in your diary for eight days
    later**. If the connection is still working then, the seven-day expiry is gone and the review
    really did land.

---

## One thing worth knowing about the automatic tests

The browser scripts for this feature never touch a real calendar and never send a real bot. They
run the app against a made-up Supabase address with every call intercepted, so the server function
that talks to Google never runs. The sign-in is not followed either: a Connect press is answered
with the address the app *would* open, and the script checks that address rather than going there.

Three things a browser cannot check are checked in the unit tests instead, which is the stronger
place for them: that the signed sign-in proof cannot be tampered with (tried eleven ways, with real
keys), that the request to the bot service carries the whole configuration including the consent
notice, and every branch of what happens when a meeting moves or is cancelled.

**Part 5 of this document is still the real test**, and it is the one that matters.

## If something goes wrong

| What you see | What it means |
|---|---|
| `redirect_uri_mismatch` from Google | The address in step 5 does not match `CALENDAR_REDIRECT_URI` exactly. Compare them character by character. |
| "Gyan has not verified this app" | Expected, until part 7. Press **Advanced → Go to Gyan**. Only works for an address on your Test users list. |
| "This sign-in could not be checked" | `CALENDAR_STATE_SECRET` is not set, or the sign-in took more than ten minutes. Start again. |
| "Gyan could not finish connecting that calendar" | The sign-in worked but the calendar service refused. Check the Recall dashboard has credit, then send me the `calendar-oauth` function log. |
| "Your calendar has disconnected" on Google | Google's seven-day rule, until part 7 is done. Press **Connect again**. |
| "Your calendar has disconnected" on Outlook | The client secret has expired (step 8), or you changed your Microsoft password. |
| "Gyan could not check your calendar settings" on Integrations | The database half of step 13 never ran. `supabase db push` **without** `--remote` only updates the copy on your laptop and reports success. Run `supabase db push --remote`, then reload the page. |
| "Meeting bot is switched off for this account" | Step 15. The switch is off. |
| "You have used all your meeting bot hours this month" | Your switched-on meetings add up to more than `plans.bot_hours_per_month`. Switch some off to get the hours back, or raise the number on the `Pro` row of the `plans` table — it is a stand-in. Bots abandoned during earlier testing used to hold hours for ever; they are now released automatically the next time you book. |
| "This account has used its meeting bot time for today" | Two hours of meetings are already booked **for that same day**. It is a safety cap, in `security_settings`. |
| "Confirm the auto-join notice" | A broad rule has been chosen without the box being ticked. Part 3. |
| No meetings in the list at all | Either none of them has a video link, or they are more than four weeks away. Both are correct. |
| A meeting is missing | Gyan reads **one** calendar — the main one on the account you connected. A meeting on a second calendar will not appear. |
| The bot joined but recorded nothing | Nobody let it in. Somebody already in the call has to admit it. |

## What counts against your plan

- A meeting joined from the calendar counts as **1 meeting**, exactly like a pasted link, and only
  once the note reaches **Ready** — so a meeting nobody let the bot into is free.
- It uses **meeting bot hours**, because a bot really did sit in a call. The same four caps as
  prompt 14 apply: `plans.bot_hours_per_month` (0 on Free), the monthly meeting limit, and the two
  safety caps of 2 hours per account per day and 6 hours for all of Gyan per day.
- **Turning a meeting on holds hours straight away**, before it has happened, so Gyan cannot
  promise more bots than your plan can pay for. It holds **the meeting's own length plus half an
  hour**: a 30-minute call holds 1 hour of the 10 on the stand-in Pro plan. Cancelling gives them
  straight back. Until 2026-12-04 it held three hours whatever the meeting was, which is why you
  ran out after four meetings — fixed in `20261204100000_bot_hours.sql`.
- **The two daily caps are about the day the MEETING is on**, not the day you pressed the switch.
  Turning on ten meetings for next week spends nothing today.
- **Reading the calendar itself costs nothing.** The calendar part of the service is free; only the
  bots cost money.
- **A broad rule can spend your bot hours without you pressing anything.** That is what it is for,
  and it is why the caps exist. If you turn on *Every meeting with a video link* and have a busy
  week, the daily cap of 2 hours will bite — and it biting is the system working, not failing.
