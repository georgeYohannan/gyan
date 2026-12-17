# Prompt 20 — Listen to a note, mark it, share it, export it

Four things this round, and they all live on a note.

**You can hear it.** A bar at the bottom of every note with a recording: play, pause, fifteen
seconds either way, and five speeds. **The transcript walks along with the talking**, and tapping
any line jumps the audio to that moment.

**You can mark it.** A star on every transcript line. On a computer you can also drag across a few
words and mark just those. Everything you mark appears in one list at the top of the note, and you
can write a note on each one.

**You can show one note to somebody who has no Gyan account.** A view-only link, with an expiry
date you choose, an option to hide the transcript, and a way to turn it off at any moment. **The
recording is never on a share link.**

**You can get a note out as a file.** PDF, Word or Markdown, made on your own device.

This checklist takes about **twenty minutes**. There is nothing to buy and no new account.

---

## What this costs

**Nothing.** Not one of these four features calls an AI, a transcription service or anything else
that is paid for. Playing a recording reads a file you have already paid to store. Exporting builds
the file on your own phone or laptop. A share link is a row in the database.

| What | Cost |
|---|---|
| Playing a note back | nothing |
| Marking a line | nothing |
| A share link, made and opened | nothing |
| An export, any format | nothing |

---

## Three things to know before you start

**1. The PDF arrives differently on a computer and on a phone.** On a phone you get a PDF file and
the usual Share sheet. On a computer the note opens in a new tab and your browser's **Print** box
appears: choose **Save as PDF** as the destination. That is not a shortcut — it is the only way the
PDF reads correctly in Hindi, Arabic, Japanese and Chinese, because those languages need letters
that join or stack and only a real print engine does that properly. **Word and Markdown download
as ordinary files on every device**, and are correct in every language with no extra step.

**2. Exporting on a phone needs a new build of the app.** It uses two new Expo packages
(`expo-print` and `expo-sharing`), and packages with native code are not in a build that was made
before them. **Expo Go works straight away** — everything in this round can be tested there. Your
existing development build will do the player, the highlights and the sharing, but the Export
buttons will not work until you make a new build. Nothing about the web app needs a build.

**3. Dragging across words to mark part of a line only works on a computer.** React Native gives an
app no way to read what you have selected on a phone, so on a phone the **star** is how you mark a
line. The help says this in words rather than leaving you to wonder.

---

## Step 1 — Push the database

In the project folder:

```
npx supabase db push --remote
```

**The `--remote` matters.** Without it the command changes a copy of Postgres on your own laptop,
prints "Local database is up to date", and changes nothing in the project the app talks to. That
has cost an afternoon before.

It adds two tables (`highlights` and `share_links`), the functions that write to them, three new
words for the record of what has happened on your account, and one row in `security_settings`.

## Step 2 — Deploy the one new server function

```
npx supabase functions deploy share-view --no-verify-jwt
```

**The `--no-verify-jwt` is the whole point of this function.** It is the page behind a share link,
and the person opening it has no Gyan account, so there is no login to check. Without that flag
every share link answers "not signed in" and nothing says why. `supabase/config.toml` already says
the same thing, so a plain deploy does the right thing too — the flag is written here so the
command works either way.

This is the **fourth and last** function in Gyan that opens without a login. The other three are
the two meeting-bot webhooks and the calendar sign-in, and all four are listed in `config.toml`
with the reason beside each.

## Step 3 — Deploy the web app

```
npx expo export -p web
npx eas-cli@latest deploy --prod
```

A share link is only any use at a real address, so the live site needs this build before you can
send one to anybody. **Production, not a preview**: a preview is deleted after 30 days on the free
plan.

While exporting, make sure `EXPO_PUBLIC_GYAN_TEST_TOOLS` is **not** 1 in `.env.local`, or the
builders-only plan switch goes into the public build. Check the shipped file for
`testToolsOn=function(){return!1}` afterwards, which is what `docs/decisions.md` asks for.

---

## Now test it

### A — Playing a note back (about 5 minutes)

1. Open a note that has a recording — any note you uploaded or recorded. A **bar appears at the
   bottom of the screen**, above the navigation.
2. Press **play**. The time starts counting and the total length is shown beside it.
3. Go to the **Transcript** tab. **The line being spoken has a blue edge and the page scrolls to
   keep it in view.** This is the thing to look at hardest: does it keep up with the words?
4. Scroll somewhere else by hand while it is playing. The page should **stop following** — and a
   quiet **Follow the audio** button appears above the bar to turn it back on.
5. **Tap any transcript line.** The audio should jump to that moment and start playing.
6. Press **−15** and **+15**. Press the speed button: it goes 1×, 1.25×, 1.5×, 2×, 0.75×, 1×.
7. Open a **pasted-text** note. There should be **no bar at all** — there is nothing to play.
8. If you have a note made from a **video**, open it: the bar says *This note is a video. Gyan
   plays the sound only.*

> **The one thing worth knowing:** the address Gyan uses to play a recording lasts ten minutes, and
> it renews itself at eight. If you listen to a meeting longer than ten minutes straight through,
> that renewal is what keeps it playing. If it ever stops dead, the bar says *That playing link
> timed out. Press play to start it again.* Tell me if you see that line.

### B — Marking what matters (about 3 minutes)

1. On the **Transcript** tab, press the **star** on any line. It fills in.
2. Go to the **Summary** tab. There is now a **Highlights** list at the top of the note, with the
   words, the moment, and a **?** beside the heading.
3. Press **Add a note** on it, write something, and save. It appears under the words.
4. Tap the words themselves: it takes you to that line in the transcript, marked, and plays from
   there.
5. Press the star again on that line. The highlight goes.
6. **On a computer only:** drag across a few words inside one line. A button appears above the
   player saying **Highlight "…"**. Press it, and just those words are marked.
7. Try dragging across **two** lines. Nothing should be offered — a highlight belongs to one
   moment, so Gyan will not take half of each.

> **Worth knowing, and said on the screen:** a highlight is a quote from the transcript, so a share
> link that hides the transcript **still shows the lines you have highlighted**. That is right, and
> it is the sort of thing it is better to be told than to discover.

### C — Sharing one note (about 6 minutes)

1. Open a finished note, press **More**, then **Share a link**.
2. Choose how long it should work and whether to include the transcript. Press **Make the link**.
3. Press **Copy the link**.
4. **Open it in a private window** — this matters, because a normal window still has your login in
   it and would not prove anything. You should see the note, read only, with no Gyan navigation
   anywhere and no way to reach another note.
5. Check what is on it: the summary, the action items, the highlights, and the transcript only if
   you ticked it. **There is no player** — a share link never carries the recording.
6. Go back to the note, press **More → Share a link** again, and press **Turn it off**.
7. **Reload the private window.** It should say *This link has been turned off by its owner*,
   straight away.
8. Make another link, then go to **Settings → Data and privacy → Sharing notes by link** and press
   **Switch sharing off**. **Reload the private window again**: the link should stop working too,
   even though you never turned that one off.
9. Switch sharing back on and reload once more: that link works again, because turning the account
   switch off is not the same as turning one link off.
10. Open **Settings → Security**. The record should show *You made a share link*, *Somebody opened
    a share link* and *You turned off a share link*. **It never says who opened it** — Gyan keeps
    nothing about them, not an address and not a country.

> **Expiry.** The shortest link you can make lasts a day, so you cannot watch one expire inside
> twenty minutes. Expiry is proved instead by a live database check that pushes a link's date into
> the past and then tries to open it — `npm run check:db`, section 30. If you want to see it with
> your own eyes, make a link, then change its `expires_at` in the Supabase Table Editor to
> yesterday and reload.

### D — Getting a note out as a file (about 6 minutes)

1. On a note, press **More → Export**.
2. Leave **Include the transcript** ticked and press **Markdown**. A `.md` file downloads. Open it
   in any text editor: the title, the summary, the to-dos, the highlights and the transcript.
3. Press **Word**. A `.docx` downloads. **Open it in Word, Pages or Google Docs.** Headings should
   be headings.
4. Press **PDF**. On a computer the note opens in a new tab with a yellow line at the top telling
   you what to do; choose **Print**, then **Save as PDF**. The yellow line is not on the saved
   page. On a phone you get a PDF file and the Share sheet.
5. Untick **Include the transcript** and export again. The transcript should be gone and everything
   else still there.
6. **The one I want your eyes on.** Switch Gyan to **Hindi** (Settings → Profile), open a note
   whose summary has been written in Hindi, and export it **all three ways**. Then do the same in
   **Arabic** if you have one. Tell me:
   - does the **Word** file read correctly?
   - does the **PDF** read correctly — do the Hindi letters stack and the Arabic letters join?
   - does the Arabic PDF read **right to left**?

   This is the question this whole design was built around, and it is the one I cannot answer from
   here. Word and Markdown should be perfect. The PDF is made by your own device's print engine
   precisely so that it should be too.

7. An export has **the note's own words, not a translation**. A translation in Gyan always comes
   with "Translated by AI" and a Show original beside it, and a file has nowhere to put a toggle,
   so a translation is deliberately not exported. The panel says so.

---

## What to tell me afterwards

1. **Does the transcript keep up with the talking?** The one thing that makes this feature worth
   having.
2. **Did the Hindi and Arabic PDFs come out right?** See D6.
3. Anything that said something untrue.

## Still outstanding from earlier rounds, unchanged

- The meeting bot and the calendar stay switched off until a lawyer has read the consent wording.
- The phone app icon is still the upscaled one until you send a 1024×1024 export.
- Nothing runs the nightly tidy-up on a schedule; it is still a dry run unless asked out loud.
