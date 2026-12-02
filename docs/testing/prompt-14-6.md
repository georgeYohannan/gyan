# Prompt 14.6 — Record meeting (no bot)

This is the checklist for testing **Record meeting**: recording a call from your own browser, with
no bot in it. Follow it in order. It takes about twenty minutes, and you need one other person for
ten of them.

**Before you start, the one thing to know:** this only works in **Google Chrome or Microsoft Edge
on a computer.** Not Safari, not Firefox, not your phone. That is a limit of the browsers, not of
Gyan — Safari and Firefox refuse to hand over a tab's sound at all, and no phone browser can
capture another app's sound. Gyan says so on screen rather than letting you find out.

---

## Part 1 — Set it up (about 5 minutes)

1. Get the new code and install anything new:
   ```
   git pull
   npm install
   ```
   No new packages were added, but the lock file may have moved.

2. Push the new database file to the **test** project:
   ```
   supabase db push
   ```
   This adds one table (`browser_recordings`), widens the list of allowed note sources to include
   `browser`, and adds five functions. It changes nothing that already existed.

3. Deploy the one new server function:
   ```
   supabase functions deploy join-recording
   ```

4. **No new keys and no new secrets.** Nothing here talks to an outside service. If you are asked
   for a key, something has gone wrong — stop and tell me.

5. Start the app:
   ```
   npx expo start --web
   ```
   Open it in **Chrome or Edge**.

---

## Part 2 — The things you can check on your own (about 5 minutes)

6. Go to **New note**. You should see five choices now:
   - Record — still *Coming soon* (that is recording people in the room with you, not built yet)
   - **Record meeting** — new
   - Upload
   - Paste text
   - Meeting link

7. Press **Record meeting**. The first thing on the screen should be **Before Gyan records**, with
   four lines. Read them. They should say, in plain words:
   - nobody else in the call will see a notetaker
   - telling the other people is your job
   - some places need everyone's permission, and Gyan does not know which law applies to you
   - and then the line you are confirming

   **There should be no Start button yet.** Not greyed out — not there at all. That is deliberate:
   nothing can record before you have ticked the box.

8. Under the box it should say **DRAFT wording: a lawyer has not checked these words yet.** It
   should say that until a lawyer has read it. If you ever see that line disappear without a
   lawyer having signed off, that is a bug.

9. Tick the box. Now a numbered list appears, **What the browser will ask**, and a **Start
   recording** button. Read the five steps and check they match what Chrome actually shows you in
   step 13 below. **If the wording is wrong, tell me** — I could not check it, because the box is
   drawn by Chrome outside the page and no test can see it.

---

## Part 3 — The one you will get wrong on purpose (about 2 minutes)

10. Open any website that plays sound in **another tab** of the same browser — a YouTube video is
    easiest.

11. Back in Gyan, press **Start recording**. When Chrome asks what to share:
    - choose **Chrome Tab**
    - pick the tab with the video
    - **leave the "Also share tab audio" box UNTICKED**
    - press Share

12. Gyan should stop immediately and say: *You shared the tab, but not its sound.* It should tell
    you to press Start again and turn the audio box on.

    **This is the most important check in this document.** Without it, you would record an hour of
    silence and only find out at the end. Nothing was recorded and nothing was counted against
    your plan.

---

## Part 4 — A real call with a real person (about 10 minutes)

13. Start a **Google Meet** call and get one other person into it. Keep it in **another tab of the
    same browser** as Gyan.

14. In Gyan: New note → **Record meeting** → tick the box → type a title → **Start recording**.

15. When Chrome asks: **Chrome Tab**, then the Meet tab, and **this time turn "Also share tab
    audio" ON**. Press Share.

16. Gyan now listens for about three seconds and shows two meters, **You** and **The meeting**.
    - Say something. The **You** meter should move and say *Heard*.
    - Ask the other person to say something. **The meeting** meter should move and say *Heard*.
    - The timer does not start until both have been heard.

17. Talk to each other for **two minutes**. Take turns, and at some point talk over each other on
    purpose — that is the hardest case for telling speakers apart and it is worth knowing how it
    behaves.

18. **Look at the line under the meters.** It reads something like **Saved so far: 1:55 of 2:00.**

    Two numbers, on purpose. The first is how much has reached Gyan. The second is what the clock
    says. **About five seconds behind is normal and permanent** — Gyan sends the recording one
    five-second piece at a time, so the newest piece is always still on its way. A much bigger gap
    means your connection is not keeping up; nothing is lost, it is just behind, and it catches up.

    Your screenshot showed 0:35 saved against a clock reading 1:04, and there was no way to tell
    from the screen whether that was normal or not. I could not reproduce that gap here — on this
    machine it stays at exactly five seconds — so **if you see it again, tell me both numbers.**
    That is why the second number is now on the screen.

19. While it is recording, press **Tell the meeting**. The button should change to **Copied**.
    Paste it into the Meet chat and check the sentence reads like something a person would send.

20. **Check that no bot appeared in the call.** There should be no extra participant, no
    "gyan Notetaker", nothing. You are the only one recording.

21. Press **Stop recording**. Gyan sends the last pieces, puts them together, and opens the note.
    Wait for it to reach **Ready**.

22. Read the note. You should have a transcript with speakers, a summary, and action items — the
    same as any upload.

---

## Part 5 — The thing I could not test, and need you to tell me

23. **Look at the speaker labels in the transcript and write down what you find, here:**

    ```
    How many speakers did Gyan find?            ______
    Were they mostly right?            yes / no / mixed
    What happened when you talked over each other?
    ______________________________________________
    ```

    **Why I am asking rather than measuring.** A bot gets each person as a separate audio stream,
    so who-said-what is known. Recording from your browser produces **one mixed track**: your
    microphone and the other person's voice coming out of your speakers, added together. The
    speakers then have to be told apart by the sound of their voices alone.

    What I expect: two people, one of them you on a clear microphone, should be mostly right,
    because your voice is close and loud and theirs is not. Three or more remote people will be
    worse. Talking over each other is the worst case and may come out as one speaker.

    **I have never run this against a real call.** I cannot join a Meet, speak in it, or hear it.
    So the number above is yours to fill in, and until you do, nothing in Gyan claims an accuracy
    figure for it.

---

## Part 6 — Losing the recording on purpose (about 3 minutes)

24. Start another recording the same way, and let it run for **about a minute**.

25. **Close the Gyan tab.** Chrome asks first:

    > **Leave site?**
    > Changes you made may not be saved.

    Press **Leave**.

    **Those are Chrome's words, not Gyan's, and here they are backwards.** Chrome shows that same
    sentence on every website on the internet, and a website is *not allowed* to change it — the
    browser deliberately refuses to let a page write that box, so that no page can scare or
    mislead you in the browser's own voice. The cost is that it cannot tell you the truth either.

    The truth is that your recording **has** been saved, in five-second pieces, the whole time you
    were in the call. So Gyan says that in its own words on the recording screen, just above the
    **Stop recording** button:

    > If this tab closes, Gyan keeps every piece it has already saved. Finish the note from Home.

    Read Chrome's box, press Leave, and trust the line on Gyan's screen. (This document used to
    tell you the browser would say *Gyan is still recording*. It never could, and you were right
    to flag it.)

26. Open Gyan again and go to **Home**. At the top you should see a panel with an **orange edge**,
    the note's title, *This recording stopped before you pressed Stop*, and how much of it Gyan
    has. Press **Finish it**.

27. The note should be made from the pieces that had already been uploaded, and reach **Ready**.

    **What this proves:** the recording was being uploaded in five-second pieces while you were
    still in the call, so closing the tab cost you the last few seconds rather than the whole
    meeting.

---

## Part 7 — Where it should not be offered

28. Open Gyan in **Safari** (or Firefox) on the same computer, go to New note. The **Record
    meeting** card should be there but **greyed out**, saying **Needs Chrome or Edge**. Pressing it
    should do nothing.

29. **Open Gyan on your phone.** There are two ways, and the quick one is all this check needs.

    **The quick way — the web app, on your phone's browser.** Leave this running on your computer:

    ```
    npx expo start --web
    ```

    Then, on your phone, open its browser and go to your **computer's address on your home wifi**:

    ```
    http://192.168.86.47:8081
    ```

    The phone has to be on the same wifi as the computer. That address was correct when this was
    written; if it has changed, get the new one with:

    ```
    ipconfig getifaddr en0
    ```

    **The slow way — the real app on your iPhone.** Only if you want it. `npx expo start` on its
    own **will not work**: Gyan has `expo-dev-client` installed, so that command prints a QR code
    holding a `gyan://` address, your iPhone's Camera has no app for it, and it says *"No usable
    data found."* That is what you hit. Use this instead:

    ```
    npx expo start --go
    ```

    which prints an `exp://192.168…` address, and needs **Expo Go** installed from the App Store
    first. Be warned: **Gyan has never been run on a real phone.** It builds for iOS and Android,
    but nobody has opened it on a device, so if something looks broken there it is a new and
    separate thing, not this feature. Item 30 is answered fully by the web app, so do the quick
    way.

30. Either way, go to **New note**. The **Record meeting** card should **not be there at all** —
    four choices, not five. The Record card should say it is for recording the people in the room
    with you.

    **Why it is hidden rather than greyed.** On a computer, Safari and Firefox get the dimmed card
    saying *Needs Chrome or Edge*, because installing Chrome genuinely fixes it. On a phone,
    nothing fixes it: no phone browser of any make can capture another app's sound, and Chrome for
    iPhone is Safari underneath, so telling you to install Chrome would send you to do something
    pointless. Until 2 December the phone web app got the dimmed card and that wrong advice. It
    now gets no card, which is what this document said all along and what the code now does.

---

## One thing worth knowing about the automatic tests

Nine of the twenty browser scripts for this feature need the test browser to make a sound, and
Chromium's fake microphone is not dependable: partway through building this it went silent, and
those scripts **skipped themselves, saying so with the number they measured**, rather than
passing quietly. After your machine restarted it came back and all twenty ran.

If you ever see "skipped" against them, that is what it means. It is about the test browser, not
about Gyan. The eleven that need no sound run everywhere.

**Part 4 of this document is still the real test**, and it is the one that matters.

## If something goes wrong

| What you see | What it means |
|---|---|
| "You shared the tab, but not its sound" | The audio box was unticked. Press Start again. |
| "Gyan can hear you, but nothing from the meeting tab" | The call is muted, or you picked the wrong tab. Press **Check again**. |
| "Gyan can hear the meeting, but not you" | Say something, or your microphone is muted. |
| "Needs Chrome or Edge" | You are in Safari or Firefox. They cannot do this. |
| No Record meeting card at all | You are on a phone. It cannot work there. |
| "Gyan saved your recording but could not put it together" | The pieces are safe. Open the note from Home and press Retry. |
| "Gyan did not get any sound" | Nothing was recorded, and nothing was counted against your plan. |
| "You have used all your meetings this month" | The monthly limit. It is checked **before** you record, not after. |

## What counts against your plan

- One browser recording counts as **1 meeting**, the same as one upload — and only once the note
  reaches **Ready**, so a failed recording is free.
- **Meeting bot hours are not touched.** Those exist because a bot costs money at an outside
  service; this costs nothing extra.
- Your plan's **longest meeting** (60 minutes on Free) applies here too. Gyan warns you five
  minutes before, then stops and writes up what it has. It does not fail the note.
