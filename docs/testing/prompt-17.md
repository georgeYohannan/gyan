# Prompt 17 — The Record button works

**Record the people in the room with you.** Tap **New note → Record**, put the phone on the
table, and talk. You get a timer, a bar that moves when it hears something, Pause, Resume and
Stop — and then an ordinary Gyan note with a transcript, a summary and action items, exactly like
an upload.

**It keeps recording when you lock the screen.** That is what this round is really for, and it is
the one thing that cannot be tested without a real phone.

**It asks you to confirm, once.** The first time you ever record, four lines appear and you tick
a box. After that every Record screen carries one line: *Tell everyone in the room that you are
recording, before you start.*

**It cannot lose a recording to a bad connection.** The whole recording is kept on your phone
until Gyan has every piece of it. If the connection drops, it keeps trying by itself. If you
close Gyan, **Finish it** on Home sends the rest — and on a phone the whole recording is still
there, so nothing is lost at all.

This checklist takes about **an hour**, and most of that is waiting for two app builds. There is
one thing to buy: the **Apple Developer account at $99 a year**, and only for the iPhone half.
The Android half is free.

---

## What this costs

Nothing new. A phone recording costs exactly what an upload of the same length costs, because
after the file arrives it *is* an upload.

| What | Per hour-long recording |
|---|---|
| Deepgram, hearing the words | about 31 cents |
| Claude, writing the summary | 4 to 6 cents |
| OpenAI, making it searchable | about a sixth of a cent |
| Recording it on the phone | nothing |
| **Total** | **about 37 cents an hour**, the same as an upload |

**No new account and no new key this round.**

---

## Two things to know before you start

**1. Recording with the screen locked needs a real build of the app, not Expo Go.** Expo's own
docs say the settings that allow it "cannot be set at runtime and require building a new app
binary". In Expo Go you can record, pause, stop and get a note — but the recording stops the
moment you lock the screen. Steps 3 and 4 are what make the real test possible.

**2. If Gyan is killed while recording, that recording is lost.** The phone writes the audio into
one file and only finishes that file when you press Stop, so a half-written one cannot be played
or transcribed. This is why the app asks for the background permissions it does: they are what
stop the phone deciding to close Gyan while it is recording. A dead battery will still lose it.
Nothing can be done about that without a native audio library, and the help text says so plainly
rather than pretending otherwise.

---

## Step 1 — Push the database

```bash
cd ~/Desktop/claude_code/gyan
npx supabase db push --remote
```

**The `--remote` matters.** Without it the tool pushes to a copy of Postgres on your own Mac,
says "Local database is up to date", and changes nothing in the project the app talks to.

It should list one new file, `20261211100000_phone_recording.sql`.

## Step 2 — Deploy one function

```bash
npx supabase functions deploy join-recording
```

That is the only one. It is the function that puts the pieces of a recording back together, and
it now knows about phone recordings as well as browser ones.

## Step 3 — Build for Android

Free, and about fifteen minutes of waiting.

```bash
npx eas-cli@latest build --profile development --platform android
```

When it finishes it prints a link and a QR code. **Open that link on your Android phone** and
install what it gives you. (You will have to allow installing from the browser once — Android
asks.)

**If it ends with `adb executable doesn't seem to work` and `spawn adb ENOENT`, the build worked.**
Read the line above it: `✔ Successfully downloaded app`. What failed is the very last, optional
step — EAS offering to push the app onto a phone plugged into your Mac with a cable. That needs
Android Studio's tools, which you do not have and do not need. Install from the link instead.

If the link has scrolled off the screen, get it again:

```bash
npx eas-cli@latest build:list --platform android --limit 1
```

Or open **https://expo.dev/accounts/kygeorge/projects/gyan/builds** on the phone itself, tap the
newest Android build, and tap **Install**.

## Step 4 — Build for iPhone

This is the half that needs the **$99-a-year Apple Developer account**.

1. Go to **https://developer.apple.com/programs/enroll** and enrol. Apple takes anywhere from a
   few minutes to two days to approve it. Everything else can be done while you wait.
2. Register the iPhone you want to test on:
   ```bash
   npx eas-cli@latest device:create
   ```
   Choose **Website**, open the link it gives you on the iPhone, and install the profile Apple
   offers. This is Apple's way of saying "this phone is allowed to run your unreleased app".
3. Build:
   ```bash
   npx eas-cli@latest build --profile development --platform ios
   ```
   It will ask for your Apple ID and offer to make the signing certificates for you. Say yes to
   all of it.
4. Open the link it prints **on the iPhone** and install.
5. **Turn Developer Mode on.** The first time, the app will not open — the iPhone says
   *"'gyan' requires developer mode to run. Until developer mode has been enabled this app will
   not be available for use."* That is Apple's lock on unreleased apps, not a problem with the
   build. On the iPhone:
   - **Settings → Privacy & Security**, scroll to the bottom, **Developer Mode**, turn it on.
   - It asks to restart the phone. Restart it.
   - When it comes back it asks once more. Tap **Turn On** and enter your passcode.

   Gyan then opens normally. **You do this once, ever** — not once per build.

**If you would rather not buy the Apple account today**, skip this step. Do the whole of section
B on Android, and on the iPhone use Expo Go for everything except the screen-lock test:

```bash
npx expo start --go --clear
```

## Step 5 — Start the app

```bash
npx expo start --dev-client --clear
```

Scan the QR code with the **Gyan app you just installed** (not the Camera app, and not Expo Go).

---

## Now test it

### A. The confirmation comes first

1. Open Gyan on the phone, tap **New note**. **Record** is the first card and is no longer dimmed.
2. Tap **Record**.
3. You should see **Before Gyan records the room** and four paragraphs, a tick box, and a line
   saying the wording is a DRAFT a lawyer has not checked.
4. **There should be no Record button at all.** Not a greyed-out one — none.
5. Tick the box. The Record button appears.
6. Go back to New note and into Record again. **The four lines should be gone**, replaced by one
   line telling you to tell the room. That is the "asked once" working.

### B. A real recording, with the screen locked

This is the test this whole round exists for.

1. **New note → Record.** Give it a title if you like.
2. Say out loud to whoever is with you that you are recording. Tap **Record**.
3. Talk. Watch the timer and the bar — the bar should move with your voice and **Heard** should
   appear in green within a second or two.
4. Tap **Pause**. The timer should stop. Tap **Resume**. It should carry on from where it was,
   not from zero.
5. **Lock the phone.** Keep talking for a minute.
   - On **Android** you should see a notice saying **Recording audio** with a stop button, and
     you should not be able to swipe it away. That is on purpose.
   - On **iPhone** you should see an **orange dot** at the top of the screen.
6. Unlock. **The timer should have kept counting the whole time.** If it stopped at the moment
   you locked the screen, tell me — that is the one thing that would mean the build did not take.
7. Tap **Stop recording**. It should say it is sending, show a progress bar, and then open the
   note.
8. Wait. The note goes **Uploading → Queued → Transcribing → Summarizing → Ready**, and you get a
   transcript with speakers, a summary and action items.

**Please record at least two minutes, and lock the screen for at least one of them.**

### C. A bad connection

1. Start another recording.
2. After about twenty seconds, **turn on Aeroplane mode**.
3. Keep talking for another thirty seconds. **The timer should keep going.** The screen should say
   the recording is safe on your phone.
4. Turn Aeroplane mode off. Tap **Stop recording**.
5. It should send and make a note as normal. Nothing should be missing.

### D. Closing Gyan in the middle

1. Start a recording. Let it run twenty seconds.
2. Tap **Stop recording**, and then **immediately** swipe Gyan away / close it, before it finishes
   sending.
3. Open Gyan again and go to **Home**.
4. There should be a card at the top with an orange edge, saying **This recording stopped before
   you pressed Stop. The whole thing is still on this phone**, with a **Finish it** button.
5. Tap **Finish it**. It should send the rest and open the note.

### E. Saying no to the microphone

1. On the phone, go to **Settings → Gyan → Microphone** and turn it **off**.
2. Open Gyan, **New note → Record**, tap **Record**.
3. It should say *The microphone is switched off for Gyan. Open your phone's settings, turn the
   microphone on for Gyan, and come back.*
4. **Check Home.** There should be **no new note** sitting there saying Recording. Turn the
   microphone back on.

### F. The computer, too

1. Open **https://gyan.expo.app** in **Chrome** (or Edge, or Firefox).
2. **New note → Record → Record.** Allow the microphone when the browser asks.
3. Talk for twenty seconds, then **Stop recording**. You should get a note.
4. Open the same page in **Safari**. The Record card should be dimmed and say **Needs Chrome, Edge
   or Firefox**. That is correct: Safari cannot make a recording Gyan can put back together.

### G. The one thing only you can tell me

**How well does it tell speakers apart in a real room?**

Record three or four people talking around a table for five minutes, with some talking over each
other. Then read the transcript and tell me how often Speaker 1 and Speaker 2 are really the same
person, and how often one person is split across two speakers.

I have not claimed a figure anywhere, because one microphone hears a room as one sound and
nothing I can run measures that. Expect it to be worse than the meeting bot, which hears each
person on their own line. If it turns out to be bad enough to matter, the help text should say so
in numbers, and only your test can give me those numbers.

**ANSWERED, 2026-12-14: it separates speakers well with two people in the room.** That is good
news and it is also the whole of the evidence. Two voices is the easy case -- the help text already
says *"Two people usually come out right. Three or more, or people talking over each other, often
do not"*, and the second half of that sentence is still a guess rather than something you have
seen. So nothing in the help has been strengthened on the back of this. **Three or four people
round a table, interrupting each other, is still worth half an hour of your time one day**, because
that is the case where a transcript stops being usable, and it is the case a client call actually
is.

---

## If something goes wrong

| What you see | What it means | What to do |
|---|---|---|
| **`adb executable doesn't seem to work`, `spawn adb ENOENT`** | The build worked; only the optional "install over a cable" step failed | Nothing. Install from the build link on the phone, as step 3 says |
| **"'gyan' requires developer mode to run"** | Apple's lock on unreleased apps | iPhone **Settings → Privacy & Security → Developer Mode**, turn on, restart, confirm |
| **The timer stops when you lock the screen** | The app on the phone is Expo Go, or the build was made before this round | Check you scanned the QR with the **Gyan** app, not Expo Go. If you did, run the build in step 3 or 4 again |
| **The note sits at Queued saying "waiting for its turn"** | Step 1 did not reach the real project | Run `npx supabase db push --remote` again and watch for the `--remote` |
| **"Gyan saved your recording but could not put it together just now"** | Step 2 was not done | Run `npx supabase functions deploy join-recording` |
| **"Your phone is nearly full"** | Exactly that | Free up a couple of hundred megabytes and try again |
| **"Gyan cannot record without the microphone"** | You tapped Don't Allow | Try again and allow it |
| **"The microphone is switched off for Gyan"** | The phone will not ask again | Phone Settings → Gyan → Microphone |
| **A phone call stopped it** | A call took the microphone | Nothing. What was recorded is safe and is written up by itself |
| **"Your plan allows 60 minutes in one note, so Gyan stopped there"** | The Free plan's limit | Not a failure — you keep the hour. A bigger plan allows longer |
| **The note Fails saying it is too long** | A recording over your plan's limit got as far as Deepgram | Expected on a long one. The transcript was paid for; the note does not count |

---

## Two things this does not do yet, and one for the stores

**A recording is uploaded after you stop it, not while it happens.** On a computer the browser
sends a piece every five seconds; a phone cannot, because the file it writes is only readable once
the recorder closes it. So the recording lives on your phone until you press Stop. This is why a
bad connection costs nothing and why **Finish it** can recover everything.

**The longest recording is your plan's limit.** 60 minutes on Free. Above about three hours the
file would outgrow the 50 MB the storage allows, so the code stops at 3 hours 15 regardless — but
no plan Gyan sells gets near that, so the limit you will ever meet is your plan's own. Note also
that a recording of about an hour or more can still fail while Deepgram is answering, because the
server stops a job after 150 seconds. That limit is from November and is not fixed here.

**Before either app store, two forms.** Google Play needs a *Foreground service permissions
declaration* for the microphone, with a short video showing the feature — their review can take
weeks. Apple sometimes rejects apps that record in the background under guideline 2.5.4, and what
works is review notes plus a screen recording of it working. Neither affects your own testing.
Both go on the launch list.

---

**2,615 unit tests, 241 live database checks and 509 browser scripts pass** — all of them, in one
run — and 25 of those browser scripts are new and drive the real microphone, the real recorder
and the real uploads.
**What none of them can do is lock a phone**, which is why section B is the whole point of this
page.

**Nothing here can break an existing note.** Every change is either a new file, a new column with
a default, or one word added to a list. The functions that make, transcribe and summarise notes
behave exactly as they did for uploads, bots and browser recordings.
