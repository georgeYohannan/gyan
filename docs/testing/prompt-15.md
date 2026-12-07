# Prompt 15 — Connect a calendar

This is the checklist for testing **Integrations** and **Upcoming meetings**: connecting Google
Calendar or Outlook, and letting Gyan send a notetaker to meetings by itself. Follow it in order.

**It splits into two halves, and you can stop after the first.** Parts 1 to 6 take about forty
minutes and test everything, using your own Google account as a test user. Part 7 is Google's
review, which has to be done before anybody other than you can connect Google Calendar, and which
Google says takes up to ten days. Outlook needs no review at all and works for everybody from the
first day.

**Before you start, the one thing to know:** while the Google project is still set to
**Testing**, **a Google connection stops working after seven days.** That is Google's own rule for
that setting, not a fault in Gyan. When it happens the Integrations page says so and offers
*Connect again*, which gives you another week. Outlook does not do this. The seven days stop the
moment you press **Publish app** (step 59) — which is sooner than the review coming back.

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

   Those two addresses are placeholders that get you through parts 1 to 6. **Google's review will
   not accept them** — they are about a different product. Step 48 says what has to replace them.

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

**Everything above works now. None of it waits for this part.** But while the project is set to
Testing, only the addresses on your Test users list can connect Google Calendar, and their
connection dies after seven days. And until Google has reviewed the app, everybody who connects
sees a *"Google hasn't verified this app"* warning first, and no more than **100 people** can ever
connect. Outlook has no such gate.

**There are two separate switches here, and they are easy to confuse.** *Publishing* is you
pressing a button, takes a second, and ends the seven-day expiry and the Test users list.
*Verification* is Google reviewing you, takes weeks, and ends the warning and the 100-person cap.
Publishing comes first — Google will not review an app that is still in Testing.

48. **Give Gyan its own page, and its own privacy policy, on gyantechai.com.** A person at Google
    reads both by hand, and they are the two commonest reasons a submission comes back. **This is
    the only part of Part 7 that is real work** — the video is twenty minutes, this is not.

    **Where it stands today.** gyantechai.com is a page about a different product: AI voice agents,
    chatbots and consulting for home services. Gyan the note-taker is not on it. And
    `gyantechai.com/privacy` says nothing about calendars at all — it names Google once, for
    Analytics, and its list of outside services does not include the one that holds the calendar
    connection. Submitted as it stands, this is a refusal. Google's wording is not vague:
    - the homepage "must accurately represent and identify you app or brand" and "fully describe
      your apps functionality to users", and a rejection reason Google lists by name is *"My
      application name on the homepage is not the same as the one on the OAuth consent screen."*
      The consent screen says **Gyan**.
    - the privacy policy "must comprehensively disclose how your app accesses, uses, stores, or
      shares Google user data", and must not be "a template, example, or sample privacy policy".

    **What has to go live.** Two pages, on the domain you already own and will verify in step 49:

    - **A home page for Gyan** — say `https://gyantechai.com/gyan`. A real page: what Gyan is, that
      it records and transcribes meetings, that it can send a notetaker to a meeting from your
      calendar, and why it therefore asks to read your calendar. It **cannot be only a sign-in
      page**, it **cannot redirect** to another address, and it must carry a link to the privacy
      policy below.
    - **A privacy policy for Gyan** — say `https://gyantechai.com/gyan/privacy`. It can sit
      alongside the company's existing one. What it cannot be: the same address as the home page, a
      PDF, or a policy shown inside an iframe. Google's reader cannot open any of those.

    Whichever two addresses you choose, **go back to the consent screen and put those exact
    addresses in the Application home page and Application privacy policy boxes** — step 3 had you
    put the company homepage there. The privacy policy link on the home page and the one on the
    consent screen have to be the same link, character for character.

    **What the privacy policy has to say about the calendar.** Google checks for four things by
    name: what is read, how it is used, who else sees it, and how long it is kept. Gyan's honest
    answers are unusually good ones:
    - **What it reads:** your upcoming events — titles, times, video links and who is invited — and
      only for as long as the Upcoming meetings screen is in front of you.
    - **What it keeps:** almost none of that. The mailbox address you connected, the calendar
      service's own reference for your calendar, and — for a meeting you switched on — the event's
      id and its start time. **The calendar records hold no event titles, no guest lists, no
      descriptions and no meeting links.** The start time is stored for one reason only, so the
      row can be deleted once the meeting is past. This is not a promise about intentions: it is
      what the tables can physically hold, and `20261203100000_calendar.sql` says so in the table
      itself.
    - **The one exception, which has to be said out loud.** A meeting you actually record becomes
      a note **named after that meeting**, and its meeting link is stored while the recording is
      being arranged (`start_calendar_bot_note` in the same migration). That is the note you asked
      for, and it lives and dies with your notes — but it does mean "Gyan never stores event
      titles" would be false, and a privacy policy must not say it.
    - **Who else sees it:** this one has to be said plainly, and it is the thing most likely to be
      missed. The Google connection is passed straight to **Recall.ai**, the meeting-recording
      service, which is what holds it and what reads the calendar on Gyan's behalf. Gyan never
      keeps the connection itself. Recall.ai is **not** on the current privacy policy and has to be
      added to it.
    - **How it ends:** **Disconnect** takes Gyan's access away and deletes which meetings you
      chose; the stored start times are purged after the meeting has passed.
    - Plus a **Limited Use** paragraph: that Gyan uses Google calendar data only to provide these
      features, does not sell it, does not use it for advertising, and does not use it to train
      general-purpose AI models. Google's user data policy applies that requirement to sensitive
      permissions, and this is one.

    **Tell me when you want these two pages drafted.** I can write both from what the code actually
    does, which is the part of a privacy policy that is hard to get right and easy to get wrong.
    Putting them on the website is your side.

49. **Verify the domain in Google Search Console.** Go to
    **https://search.google.com/search-console**, add `gyantechai.com` as a property, and follow the
    verification. Use the same Google account the Cloud project is on, or the verification will not
    count.

### Before you record anything (about ten minutes)

50. **Check which grade of permission you are asking for.** In the Cloud console open the page that
    lists Gyan's permissions — **APIs & Services → OAuth consent screen → Data access**, which the
    newer console calls **Google Auth Platform → Data access**. Find
    `calendar.events.readonly`. It should be marked **Sensitive**.

    **This is good news, and worth understanding before you start.** Google has two grades of
    permission that need a review. **Sensitive** needs a person at Google to look at it: a video, a
    written reason, a verified domain, and a wait. **Restricted** needs all of that *and* a yearly
    security audit by an outside firm Google appoints, which costs thousands of dollars. Gmail and
    Drive are restricted. **Calendar is not** — there is no Calendar permission anywhere on
    [Google's list of restricted ones](https://support.google.com/cloud/answer/13464325). Gyan only
    ever asks for the sensitive one. So: no audit, no fee, no third party. Just this part.

51. **Take Gyan's access off your own Google account before you film.** Go to
    **https://myaccount.google.com/connections** and remove **Gyan** if it is listed. If you did
    step 46 it is already gone.

    **Why this matters more than it sounds.** If the account you film with has already said yes to
    Gyan, Google will not show the consent screen a second time — it signs you straight in. The
    consent screen is the single most important thing in the video. Film with an account that has
    never connected, or you will record a video with the main scene missing.

52. **Where you are filming from. This is done.** Gyan's web app is deployed and live at
    **https://gyan.expo.app**. Film there, not on `localhost:8081`. A reviewer seeing `localhost`
    in the address bar is being shown a developer's laptop, not the app; a real address removes
    that doubt.

    Moving the app to a new address needs **two** secrets, not one. Both are already set:
    ```
    supabase secrets set CALENDAR_APP_URL=https://gyan.expo.app
    supabase secrets set GYAN_APP_URL=https://gyan.expo.app
    ```
    The first is where the browser is sent back to after the sign-in. The second is the list of
    websites the server will answer at all -- and **without it every server call from the new
    address fails**, with `blocked by CORS policy` in the browser console and
    *"Gyan could not disconnect that calendar"* on screen. It was missed the first time and found
    by testing Disconnect on the deployed app. `GYAN_APP_URL` also builds the links inside team
    invite and recap emails, which until now pointed at `app.gyantechai.com` -- an address that
    does not exist.
    That is where the browser is sent back to after the sign-in, and it was checked end to end:
    the `calendar-oauth` function now answers with a redirect to
    `https://gyan.expo.app/settings/integrations?calendar=...`.

    **Nothing in the Google console changes because of this.** What Google was given is
    `CALENDAR_REDIRECT_URI`, which is the Supabase function's own address, and that did not move.

    **Two things to know.** First, connecting a calendar from `localhost:8081` now finishes on the
    deployed app rather than your local one, because that secret holds a single value. Switch it
    back with the same command whenever you want to work locally again. Second, the deployed build
    has the test-only plan switch compiled out, so do not go looking for it there; it is still in
    your local build.

    The address is `gyan.expo.app`, not `app.gyantechai.com`, because a custom domain is a paid
    feature on Expo's hosting (Starter, $19/month, checked 2026-12-04) and the free plan has no
    custom domain. Google never sees this address -- it is only what shows in the video -- so the
    branded address is a launch decision, not a review one.

53. **Put the consent screen into English.** Google asks for this in writing. The small language
    chooser at the **bottom left of the consent screen** has to say **English** in the video. If
    your Google account is set to another language, change it before you film.

### Record the video (about twenty minutes, most of it retakes)

**Print `prompt-15-filming-card.md` first, or open it on your phone.** The recording captures your
whole screen, so this document cannot be open while you film. The card is these steps on one page.


54. **Start the screen recorder.** On a Mac press **Shift + Command + 5**, choose **Record Entire
    Screen**, press **Record**. Stop it afterwards from the small ■ in the menu bar; the file lands
    on your Desktop.

    Before you press record: **close every other browser tab**, and anything showing your personal
    mail, messages or bank. The reviewer sees your whole screen. Keep the browser window wide
    enough that a long web address is readable end to end.

55. **Film this, in this order, in one go.** The whole thing is about two minutes. **Do not edit it
    afterwards** — Google wants one unbroken run from start to finish.

    | Roughly | What you do on screen | Why Google needs it |
    |---|---|---|
    | 0:00 | Gyan open at **Settings → Integrations**, showing the name **Gyan** and the logo | proves the video is the app you submitted. Google checks the name and logo against the Branding page |
    | 0:10 | Press **Connect Google Calendar**. Then **stop touching the mouse for five seconds** while the address bar shows `accounts.google.com/o/oauth2/...` | this is the only moment the **client ID** is on screen. Click once into the address bar so the whole address shows |
    | 0:25 | Choose your Google account. The **"Google hasn't verified this app"** page appears → press **Advanced**, then **Go to Gyan** | shows it is this unverified app being reviewed, not some other one |
    | 0:40 | **The consent screen. Hold still for five seconds.** It must show **Gyan**, the logo, the one permission line, and **English** at the bottom left | the shot that matters most. Google checks the permissions here are exactly the ones you submitted |
    | 0:55 | Press **Continue**. You land back in Gyan and Integrations says the calendar is connected | the end of the sign-in, which Google calls the grant |
    | 1:10 | Go to **Upcoming meetings** and let your real list appear, with titles and times | this is what the permission is actually *for*. Without this shot the video fails |
    | 1:30 | Turn one meeting's **Record** switch to **On**, so the row says *A notetaker is booked for this meeting* | shows the person choosing one meeting, which is the whole argument in your written reason |
    | 1:45 | Back on Integrations, press **Disconnect** and let the box list what goes | not required. It shows access can be taken away again, and reviewers like seeing it |

56. **Say what you are doing out loud while you film.** An earlier version of this document said no
    narration is needed. That was wrong in a way worth fixing: Google's own page says *"Voice or
    text narration highlighting the points above can greatly help facilitate our review."* A silent
    video is still accepted — a spoken one is read faster. Six lines is plenty, and you do not have
    to be smooth:

    > This is Gyan, an AI note-taker. I am connecting Google Calendar.
    > This is the consent screen for Gyan, asking to read my calendar events.
    > The permission is: see the events on all my calendars.
    > Now I am back in Gyan, and these are my upcoming meetings, read from that calendar.
    > I am turning the notetaker on for this one meeting.
    > And this is disconnecting, which takes Gyan's access away again.

57. **Put it on YouTube as Unlisted.** Go to **https://youtube.com/upload**, drag the file in, then:
    - Title: **Gyan — Google Calendar OAuth demo**
    - Choose **No, it's not made for kids**
    - Visibility: **Unlisted**. **Not Private.**
    - Copy the link.

    **Unlisted and Private are not the same thing, and this is the commonest way a submission
    stalls with no explanation.** Unlisted means anybody with the link can watch but it is not
    searchable. Private means only accounts you name can watch — so the reviewer opens your link
    and sees nothing. Check it yourself: open the link in a private browsing window where you are
    not signed in to YouTube, and make sure it plays.

### The written reason, and sending it

58. **Write the justification.** On the **Data access** page, next to `calendar.events.readonly`,
    there is a box asking how Gyan uses it. Google's own example starts with the words *"My app
    will use..."*, so start the same way and then say this in your own words:

    > Gyan is an AI note-taker. It reads the user's upcoming calendar events so the user can choose
    > which meetings a notetaker should join and record. Read-only access to events is the narrowest
    > scope that works: Gyan needs the event's start time, its video conferencing link and its
    > attendees to schedule and label a recording, and it never creates, modifies or deletes
    > anything in the calendar. A narrower scope limited to events the user owns is not sufficient,
    > because users are frequently invited to meetings organised by other people and those are
    > exactly the meetings they want recorded.

59. **Publish first, then submit — in that order.** This is the opposite of what this document used
    to say, and the old order does not work: Google's page says plainly that apps still in testing
    *"are not applicable for verification."* So:

    1. On the consent screen (**Audience** in the newer console), press **Publish app** and
       confirm. The status changes from **Testing** to **In production**.
    2. Press **Prepare for Verification**. Read the summary of what you are sending, then **Save
       and Continue**.
    3. Paste the **YouTube link** from step 57 and the **justification** from step 58.
    4. Press **Submit for Verification**.

    **What publishing does and does not do.** It does not make Gyan look approved. Until the review
    is finished people still see the *"Google hasn't verified this app"* warning, and no more than
    **100 people in total** can ever connect. What it does fix is the seven-day problem — see step
    61.

60. **Wait, and watch the gyan@gyantechai.com mailbox.** Google's help pages do not say how long it
    takes, so plan for weeks rather than days, and expect at least one email asking for something:
    a clearer video, a line added to the privacy policy, a homepage that is more than a sign-in
    page. Answer it the same day you get it — the clock starts again with every round.

    **Check which mailbox that email goes to.** Google writes to the project's owners and editors,
    which is the Google account you made the Cloud project with, not necessarily the support
    address you typed on the consent screen. If that is an account you do not read, add
    gyan@gyantechai.com as an owner of the project now.

61. **The seven-day expiry ends the moment you press Publish, not when the review comes back.** The
    seven-day rule is about the **Testing** status, not about being unverified. Once Gyan is **In
    production**, a connection keeps working while the review is still outstanding.

    So on the day you submit: **connect your calendar again, and write "check Gyan's calendar is
    still connected" in your diary for eight days later.** If it is still connected then, that
    problem is behind you and you did not have to wait for the approval email to find out. If it
    has disconnected, the publish did not take — tell me and send me the publishing status on the
    consent screen.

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
| "Your calendar has disconnected" on Google | Google's seven-day rule, which applies while the project is set to **Testing**. Press **Connect again**. It stops happening once you press **Publish app** (step 59). |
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
