# Prompt 16 — Mind maps, searching by meaning, and Ask that understands you

Three things landed together.

**Every note can have a mind map.** Open a note, tap **Mind map**, and press **Draw the map**.
You get the meeting's topics as boxes you can drag, zoom, open up and fold away — and tapping
any topic shows you the words behind it and takes you to that moment in the transcript.

**Search has two kinds now.** **Words** is what it has always done. **Meaning** finds the parts
of your notes that are *about* what you typed, even when nobody used those words. Searching for
"cost" now reaches a meeting that only ever said "pricing".

**Ask understands you the same way.** It used to pick four notes by the words in your question.
It now finds the best passages across everything, by meaning and by words together.

This checklist walks you through setting it up and testing it. Follow it in order. It takes
about twenty minutes, and about fifteen of those are waiting for the backfill.

---

## What this costs

Almost nothing, and it is worth knowing the shape of it before you put a card in.

| What | Per hour-long meeting |
|---|---|
| Deepgram, hearing the words | about 31 cents |
| Claude, writing the summary | 4 to 6 cents |
| Claude, drawing a mind map | about 3 cents — **only when you ask for one** |
| OpenAI, making it searchable | **about a sixth of a cent** |
| OpenAI, one search or one question | a hundredth of a cent |

Indexing all 433 notes on your test project should cost well under a dollar.

---

## Step 1 — Make an OpenAI account and get a key

This is the only new account this round needs.

1. Go to **https://platform.openai.com** and sign up (or sign in).
2. **Billing → Add payment method.** There is no useful free tier for this.
3. **Billing → Limits → set a monthly budget.** Put **$5** in. At Gyan's size this should cost
   cents a month, and the limit is what turns a bug into a small bill rather than a large one.
   This is the same thing you did for Claude.
4. **API keys → Create new secret key.** Name it `gyan test`. Copy it — you only see it once.

**Why OpenAI and not somebody cheaper.** Voyage AI would have been free at your size and claims
to be better on other languages. Its own pages say you have to go and find a switch to stop them
storing and training on what you send — which is exactly the thing we found Deepgram doing on
21 November — and its terms and security pages are both missing, so there was no way to check
whether they would sign a healthcare agreement. OpenAI's pages say the opposite of all three.
The difference in price is a sixth of a cent a meeting. The full comparison is in
`docs/security/vendors.md`.

**What OpenAI will and will not see.** Passages of your transcripts, and whatever you type into
Search or Ask. **Never a recording** — Deepgram turns audio into words and only words go here.
Never a summary, never an answer: Claude still writes all of those.

---

## Step 2 — Put the key on the server

In a terminal, in the gyan folder. Paste your real key in place of `sk-...`:

```
npx supabase secrets set OPENAI_API_KEY=sk-...
```

Then put it in `.env.local` too, so you have a record of it:

```
EXPO_OPENAI_KEY=sk-...
```

That line is **only** so you can find it again. The app never reads it, and `.env.local` is
never committed.

---

## Step 3 — Push the database

```
npx supabase db push --remote
```

**The `--remote` matters.** Without it the CLI pushes to a copy of Postgres on your own machine,
says "Local database is up to date", and changes nothing in the project the app talks to.

This adds two files. The first makes mind maps writable; the second creates the `chunks` table —
the one that has been promised in `docs/data-model.md` since the first week and has been waiting
a month for this decision.

---

## Step 4 — Deploy the functions

```
npx supabase functions deploy mind-map
npx supabase functions deploy embed
npx supabase functions deploy summarize
npx supabase functions deploy chat
```

Four, and each one for its own reason: `mind-map` is new, `embed` is new, `summarize` now hands
each finished note to `embed`, and `chat` now finds passages by meaning.

---

## Step 5 — Index the notes you already have

New notes index themselves from now on. The 433 notes already on your test project do not, so
they need one command, once.

```
curl -X POST "https://ofnspnobzesxmyqjxzad.supabase.co/functions/v1/embed" \
  -H "Authorization: Bearer YOUR_SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  --data '{"backfill": true, "limit": 20}'
```

Your service role key is in the Supabase dashboard under **Project Settings → API**. It is the
secret one. Never put it in the app or in a file that gets committed.

It answers something like:

```
{"ok":true,"looked":20,"done":18,"failed":0,"chunks":241,"tokens":38210,"more":true}
```

- **`more: true`** means there are more waiting. **Run the same command again.** Keep going
  until `more` is `false` and `looked` is `0`.
- **`failed`** should be `0`. A note with no words in it is not a failure and is not counted
  as one.
- It is **safe to run as many times as you like**. It asks the database what is still missing
  each time, so stopping half way and starting again simply picks up where it left off.

Most of your notes are the `[test]` ones made for the speed measurements, so this should take
about ten runs and a few minutes.

---

## Step 6 — Restart the app

Stop it and start it again, so it picks up the new screens:

```
npx expo start --go --clear
```

---

## Now test it

### A. The mind map

1. Open any finished note and tap the **Mind map** tab.
2. It says **No mind map yet** and explains what the button will do. Press **Draw the map**.
3. It says **Drawing the map**. Wait a few seconds — you can leave the page.
4. The map appears. **The main topic is on the left**, its branches to the right, and top to
   bottom is the order things came up.
5. **Tap the little circle** on a branch. The number in it is how many topics are hidden.
   They appear. Tap it again and they fold away.
6. **Drag the map** around. Use **−**, **+** and **Reset**. On a phone, pinch.
7. **Tap a topic.** A panel shows when it first came up and the lines that were said about it.
8. Press **Open in the transcript**. You land on the Transcript tab with that line outlined
   in blue.
9. Go back to Mind map. It opens instantly now — the map is saved and costs nothing to reopen.
10. Press **Draw it again**. It asks first, and says your note, summary, to-dos and chat are
    not touched.

### B. Searching by meaning

1. Tap **Search**. There are two tabs: **Words** and **Meaning**.
2. Stay on **Words** and search for something nobody said in any note. Nothing found.
3. Tap **Meaning** and search the same thing — **in your own words, describing what a meeting
   was about rather than quoting it.** Something like *what did we decide about money* or
   *problems people had with the app*.
4. You should get passages from notes that never use those words. Each one shows the note,
   the date, the moment and the words themselves.
5. **Tap one.** It opens that note at that moment, with the line outlined in blue.
6. Press **Filters** and narrow it by date or status. The filters work on both tabs now, which
   they never did on this screen before.
7. **Copy the web address and open it in a new tab.** It opens the same search, in the same
   tab, with the same filters.

### C. Ask

1. Tap **Ask**.
2. Ask something **in words your notes do not use**. If a meeting talked about "pricing", ask
   about "cost". If one talked about "the sign up screen", ask about "onboarding".
3. The answer should name the notes it used and carry small numbers.
4. **Tap a number.** It opens that note at that line.
5. Ask something your notes genuinely cannot answer. It should say *I could not find that in
   your notes* and suggest something better, rather than inventing an answer.

### D. The one thing only you can tell me

**Does it work in Malayalam?**

No vendor publishes anything about how well their model handles Malayalam, Tamil, or the other
Indian languages Gyan offers. Not OpenAI, not Voyage, not Google. They all say "100+ languages"
and none of them shows a number. I have not claimed it works and I cannot.

So: take one of your Malayalam notes, go to **Search → Meaning**, and ask for something in
Malayalam using **different words from the ones in the note**. Then try asking in English about
a Malayalam note. Tell me what happens either way. That is the only real answer, and it is the
same way the five platform badges were earned.

---

## If something goes wrong

| What you see | What it means | What to do |
|---|---|---|
| **Searching by meaning is not switched on yet** | The `OPENAI_API_KEY` secret is missing or wrong | Redo steps 1 and 2. Searching by words still works meanwhile |
| **Nothing about that**, for everything | Those notes are not indexed yet | Run step 5 again until `more` is `false` |
| Ask still finds notes by words only | Same thing | Same thing. Ask falls back on purpose rather than failing |
| **Gyan cannot draw mind maps yet** | `ANTHROPIC_API_KEY` is missing | It is the same key summaries use, so if summaries work this should not happen |
| **Gyan is already drawing a map for this note** | Two taps, or one still running | Wait three minutes and try again |
| **The map could not be drawn**, every time, after a long wait | The writing service refused the request | Check **Edge Functions → mind-map → Logs**. A line reading `refused with status 400` means the shape Gyan asks for was rejected; `429` means too busy, so wait a minute. This was a real bug, fixed on 10 December — if you see it again the log now names the number |
| `backfill` answers `failed` above 0 | Something real went wrong | Check the function log in the Supabase dashboard: **Edge Functions → embed → Logs**. The key is never in it |
| **You have searched a lot in the last hour** | The hourly cap in `security_settings` | It is 120 a person an hour. Raise it in the dashboard if that is genuinely in your way |
| A new note is not findable by meaning | Indexing runs after the note is Ready | Give it a minute. If it never happens, check the `embed` function log |
| **We could not search your notes**, every single time, straight away | See the note below | Check the `embed` log for a message about `p_embedding` |

**The one thing I could not prove on my own machine.** Everything else here is tested: 2,435
tests, 219 checks that really run the new SQL against a throwaway database, and browser scripts
that drive the real screens. The one step that only exists against the real project is handing a
list of 1024 numbers from the server function to the database **through Supabase's web layer**.
Everything on both sides of that handover is tested; the handover itself is not, because it needs
a real Supabase in the middle. It is the documented way to do it and I expect it to work. If
searching by meaning fails immediately and the log mentions `p_embedding`, that is what it is —
tell me and it is a small fix in one file.

**None of this can break a note.** A note that cannot be indexed is still Ready, still has its
summary, its transcript, its to-dos and its chat, and is still found by searching for its words.
That is held down by the database rather than by good intentions, and it is proved by the live
checks in `npm run check:db`.
