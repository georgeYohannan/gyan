# Prompt 14: checking the meeting bot

Gyan can now send a notetaker into a Zoom, Google Meet or Microsoft Teams call. You paste the
link, somebody in the call lets it in, it records, and when the call ends you get an ordinary
Gyan note — transcript, summary, action items, chat, all of it.

**It is switched off for every account, including yours.** Turning it on is something only you
can do, by hand, in the Supabase dashboard, and it stays off for real customers until a lawyer
has read the words Gyan shows people about recording.

This round needs more from you than most, because it is the first feature with an outside
service you do not yet have an account with. **Part 1 is about twenty minutes of setting up.**
Part 2 is ten minutes of checking on your own machine. Part 3 is clicking around. Part 4 is the
real test, with a real Google Meet call you make yourself. Part 5 is what is deliberately not
built, and the things I could not check.

---

## Part 1: what you need to do once

### 1. Your Recall.ai account — **done, and Gyan now points at US West**

You have made the account on the **Pay As You Go** plan, in the **US West (`us-west-2`)** region.

**Gyan was originally pointed at US East, and that is now fixed.** It mattered: Recall runs four
completely separate services, and a key made in one region is simply refused by another. Had it
been left, every call would have come back refused and **nothing on the screen would have said
why** — the feature would have looked built and been dead. It was one line in one file, which is
exactly what the rest of this feature was shaped to make easy.

**The region cannot be changed later.** If you ever need a different one, it means a new Recall
account and a new key — so stay on this one.

Nothing for you to do here. Carry on at step 2.

**The one page you do NOT need.** The "Platform setup" screen in the Recall dashboard, which
lists Google Meet and Microsoft Teams and says no setup is required, is a different thing from
the key. It is telling you the truth and there is nothing to do on it — a link is enough for all
three platforms. The key and the webhook secret live under **Developers**, not under platforms.

**What it costs:** $0.50 for each hour a bot is in a call, billed by the second. Your first
**5 hours are free**. There is no monthly minimum. Worth asking them about: they offer a startup
rate of $0.25 an hour for the first 10,000 hours, which would halve it.

### 2. Give Gyan the key, without it ever going through chat

**Two values come FROM Recall. They both go INTO Supabase.** Nothing is "set up" at Recall
beyond copying them out — Recall gives you the values, and two terminal commands put them where
Gyan reads them. (The exception is the webhook *address*, in step 3, which really is typed into
Recall.)

**Where the key is:**

<https://us-west-2.recall.ai/dashboard/developers/api-keys>

That is the US West dashboard, which is the one your account is on. In the sidebar it is
**Developers → API Keys & Secrets**.

You have put the key in `.env.local`. **Nothing reads that file for this** — it is only a safe
place to keep the value while you copy it. The thing that is actually read is a **server secret**,
which lives at Supabase and never comes near the app.

In your terminal, in the project folder:

```
supabase secrets set MEETING_BOT_API_KEY=paste-your-key-here
```

**You should see** `Finished supabase secrets set.`

**One tidying-up job, optional.** You called the line in `.env.local` `EXPO_RECALL_KEY`. Every
other key in that file is named for the *job* rather than the company — `EXPO_DEEPGRAM_KEY`,
`EXPO_SMTP_PASSWORD` — and `.env.example` now calls this one **`EXPO_MEETING_BOT_KEY`**. Renaming
your line to match costs you one word and means the two files agree the next time you look. It
changes nothing either way, because nothing reads it.

The server secret's name is deliberately not "RECALL" either: it says what the key is *for*, so
if Gyan ever moves to a different bot service, nothing about your setup has to change.

### 3. Make the webhook secret, and tell Recall where to send events

Recall tells Gyan what the bot is doing by calling a web address of ours. Two things to set up.

**First, the secret.** On the SAME page as the key:

<https://us-west-2.recall.ai/dashboard/developers/api-keys>

Scroll to **Getting your verification secrets** and press **Create Workspace Secret**. Copy what
it gives you — it starts with `whsec_`.

```
supabase secrets set MEETING_BOT_WEBHOOK_SECRET=whsec_paste-it-here
```

(In `.env.local`, the matching holding place is `EXPO_MEETING_BOT_WEBHOOK_SECRET`.)

**Second, the address.** This is a different page:

<https://us-west-2.recall.ai/dashboard/webhooks/>

Press **Add Endpoint** on the right, paste the address below, and press **Create**. There is no
list of events to tick — Recall sends everything for the workspace, which is what Gyan wants.

```
https://ofnspnobzesxmyqjxzad.supabase.co/functions/v1/bot-webhook
```

(That is your test project. The whole address is also printed by `supabase functions list`.)

**You should see** the endpoint listed as active.

**If you skip the secret**, every message from Recall is refused and no note ever moves past
"Joining". That is deliberate: the signature is the only thing proving a message really came from
Recall, so no signature means no.

### 3b. Put a card on the Recall account

A Pay As You Go account spends from a **prepaid balance**, and their billing page says plainly:
"You will not be able to deploy new bots ... until you add credits."

In the Recall sidebar: **Billing → Payment Method**, then **Billing Portal**, which opens Stripe.
Adding a card turns on automatic top-up, and it may charge a small starting amount straight away.

**Whether the advertised "first 5 hours free" works with no card at all is not documented
anywhere**, and neither is the message a bot request comes back with when the balance is empty.
So: if your very first bot is refused and nothing else explains it, **look at Billing → Payment
Method before looking anywhere else.**

### 4. Push the database and the functions

```
supabase db push
supabase functions deploy bot
supabase functions deploy bot-webhook --no-verify-jwt
supabase functions deploy transcribe
supabase functions deploy summarize
```

**You should see** one new migration applied (`20261125120000_meeting_bot.sql`) and five
functions deployed.

**`--no-verify-jwt` on that one function only.** Every other door in Gyan is opened with a
Supabase login. Recall does not have one, so that door is opened by the signature instead. It is
the only function in the whole project like this, and `supabase/config.toml` now says so in
writing.

`transcribe` and `summarize` are redeployed because a bot note arrives with nobody sitting there
waiting for it, so those two steps had to learn to carry on by themselves.

### 5. Turn the switch on, for your account only

In the Supabase dashboard → **Table editor** → **integrations** → **Insert row**:

| Column | What to put |
|---|---|
| `account_id` | your account's id (Table editor → `accounts` → the row where `owner_id` is you) |
| `kind` | `meeting_bot` |
| `settings` | `{"enabled": true, "bot_name": null}` |

**You should see** the Meeting link card on New note stop being dimmed.

**Nothing in the app can do this.** The function that saves bot settings reads `enabled` out of
the row that is already there and writes it back unchanged, whatever it is sent — so "only you can
turn this on" is a rule the database keeps, not a habit the app follows.

### 6. Give your account some bot hours

**This step catches everybody.** The Free plan has **0** bot hours a month, on purpose, so a free
account can never send a bot. Your test account is on Free.

The easiest way: in the app, go to **Settings → Plan and usage**, scroll to the builders' switch
at the bottom, and press **Pro**. That stand-in plan has 10 hours. (If you do not see the switch,
your `.env.local` needs `EXPO_PUBLIC_GYAN_TEST_TOOLS=1` and your profile needs `is_admin` set to
true — that is step 6 of `docs/testing/prompt-10.md`.)

**Or**, if you would rather keep Free: Table editor → `plans` → the Free row → set
`bot_hours_per_month` to `2`. That is worth doing once anyway, because it proves the thing this
round promises: **changing that one number changes what the app allows, with no new code.**

---

## Part 2: checking it on your own machine

### 7. Run the type check and every test

```
npm run check
```

**You should see:** `Tests: 1675 passed, 1675 total` and no type errors. (It was 1450 before this
round.)

### 8. Run the live database checks

```
npm run check:db
```

Needs Docker running. It builds a throwaway Postgres on your own machine, really runs every
migration, and then tries to break the new rules.

**You should see:** `All 91 checks passed.` (It was 58 before this round.) Among them, tried for
real rather than read: the switch off refuses a bot, 0 hours on the plan refuses a bot, no consent
refuses a bot, a stranger cannot send or stop a bot on your account, a status event that arrives
late cannot move a bot backwards, a recording cannot be written into another account's folder,
the daily caps refuse, **the app cannot turn the switch on**, and a 90-minute recording is refused
on a 60-minute plan while a 30-minute one is not.

### 9. Run the browser scripts

```
npm run e2e
```

**You should see:** `289 passed` in about 28 minutes. (It was 261 before this round.)

**Only one copy at a time.** Two runs together rewrite the same help pictures at the same moment
and neither wins; it fails in a way that looks like real bugs. If you have `npx expo start`
already running, use `GYAN_E2E_PORT=8082 npm run e2e`.

**No real bot is ever sent by any of these.** They run the web app against a made-up Supabase
address with every call intercepted, so the real server function never runs and Recall is never
reached. A fake walks a note through joining, the waiting room, recording, ended and failed.

---

## Part 3: clicking around, with no real bot

All of this works before you have spent a penny at Recall.

10. **With the switch off**, open New note. **Meeting link should be dimmed and say "Coming
    soon".** Then type `/meeting-link` into the address bar yourself: you should get a screen that
    says it is coming soon and gives you nothing to press. The dimmed card is the polite half; the
    screen refusing is the real one.

11. **Turn the switch on** (step 5) and reload. The card should be pressable.

12. Open **Meeting link** and paste some rubbish — "hello", or a link to a news site. **You should
    see** "Gyan could not read that as a meeting link", and **Send the bot** stays unpressable.

13. Paste a real Google Meet link. **You should see** the screen change: it names the platform,
    says what the bot will be called, and tells you who has to let it in.

14. **Do not tick the box.** Send the bot should still be unpressable, and under it: "Tick the box
    to confirm, and Gyan will send the bot."

15. Read the three things you are confirming, and the line under the button saying **DRAFT
    wording: a lawyer has not checked these words yet.** That line is there on purpose and should
    not come off until one has.

16. Look at the bottom: **hours left this month** and **the longest one call may be**. Both come
    out of the plans table. Change `bot_hours_per_month` in the dashboard and reload — the number
    on the screen should follow it.

17. Press the **?** at the top right and read the help entry.

---

## Part 4: the real test, with a real meeting

This is the one that spends money — a few pence.

18. **Make a Google Meet call.** In your own Google Calendar, make an event now, with a Meet link,
    and join it from your laptop. You are the host, which matters: you need to be able to let the
    bot in.

19. In Gyan, **Meeting link → paste the link → tick the box → Send the bot.** Gyan takes you
    straight to the new note.

20. **You should see** the note say **Joining**, then within about half a minute, **In waiting
    room** — with an orange edge and "Let gyan Notetaker (Your Name) in".

21. **In Google Meet, admit the bot.** A box appears asking you to let somebody in. It will be
    called **gyan Notetaker (Your Name)**.

22. **You should see**, in the Meet chat, a message from the bot saying it is recording and who
    asked for it. **Check it really arrived** — that message is the whole of Gyan's promise that it
    never records a meeting without telling the people in it. If it is missing, tell me, because it
    is the one part of this I could not test without a real call.

23. In Gyan, the note should say **Recording**.

24. **Talk for a minute.** Say a couple of things worth summarising — a decision and a to-do, so
    you can check the summary found them.

25. **End the meeting.** (Or press **Stop recording** in Gyan, which makes the bot leave
    immediately — worth trying once, on a second call.)

26. **You should see**, over the next two or three minutes: Recording → Transcribing →
    Summarizing → **Ready**. Nothing to press, and the page updates by itself.

27. Open the note. **You should see** a transcript with speaker labels, a summary, and any action
    items. Check the names and numbers you said came through correctly.

28. Go to **Settings → Plan and usage**. **Meeting bot hours this month** should have gone up by
    about the length of your call.

### If it says "Gyan could not join that call"

That sentence means **Recall refused the request before any call was joined.** It is not proof
that the link is wrong, and it is not proof that the meeting ended. Recall sent back a reason and,
until 2026-11-30, Gyan threw that reason away and showed you a guess. It no longer does: the
reason now goes into the function log, in Recall's own words.

To read it:

1. Deploy the fixed function: `supabase functions deploy bot`
2. Try the meeting link again, so it fails once more with the logging in place.
3. Open **Supabase dashboard → Edge Functions → bot → Logs**.
4. Look for a line beginning **`bot service refused sending a bot: HTTP`**. Everything after the
   number is Recall's own wording.

The log line is the whole answer. Some of what it may say:

| What the log says | What it means |
|---|---|
| `HTTP 402` | Recall's balance is empty. Add a card — step 3b. |
| `HTTP 401` | The key is wrong, missing, or from a different region. Step 2. |
| `HTTP 400` and a field name | Gyan is sending Recall something it does not accept. Mine to fix — send me the line. |
| `HTTP 507` | Recall has no bot free this second. Try again. |

**Found this way on 2026-11-30:** every bot was refused with
`{"chat":{"on_participant_join":{"exclude_host":["This field is required."]}}}`. Recall's own
documentation lists `exclude_host` as an ordinary optional parameter and never says it is
required. Fixed, and pinned by a test so it cannot be dropped again.

**The key is never in that log.** It travels in the request Gyan sends, never in the reply Recall
sends back, so the log line is safe to paste to me.

#### If the note fails saying nobody let Gyan in

That is not a bug. The bot reached the waiting room, nobody admitted it, and the call ended around
it. Recall's record of such a bot goes `joining_call → in_waiting_room → call_ended → done` with an
empty list of recordings, and Gyan now says so in those words.

**Watch out for two bots with nearly the same name.** If a test bot was sent by hand as well as by
Gyan, the admit box shows both, and admitting the wrong one leaves Gyan's own bot waiting outside.
Gyan's bot is the one with your name in brackets: **gyan Notetaker (Your Name)**.

#### A free check that the key and the region are right

This asks Recall for a list of your bots. It sends no bot and costs nothing. Run it in your
terminal, in the gyan folder:

```bash
KEY=$(grep -m1 '^EXPO_RECALL_KEY=' .env.local | cut -d= -f2- | tr -d '\r\"')
curl -s -o /dev/null -w 'HTTP %{http_code}\n' \
  -H "Authorization: Token $KEY" \
  'https://us-west-2.recall.ai/api/v1/bot/?limit=1'
```

**HTTP 200** means the key is good and the region is right. **HTTP 401** means one of those two is
wrong. The command prints only the number, never the key.

### Things worth trying once each

29. **Send a bot and never let it in.** After ten minutes it gives up, and the note ends as
    **Failed** saying "Nobody let Gyan into the meeting."

30. **Send a bot to a Zoom call you host.** This is genuinely untested, so it is worth doing
    early. Expect to do **two** things, not one: let the bot in from the waiting room, and then
    **accept Zoom's pop-up asking to allow recording** — you have about a minute. If no pop-up
    appears, your Zoom account may have local recording switched off, and the note will say so.

31. **Set `bot_hours_per_month` to 0** on your plan in the dashboard and try again. You should be
    refused with a friendly message, with no code change anywhere. **That is the promise this
    round makes about every limit.**

32. **Set `max_meeting_minutes` to 1** on your plan, then upload a recording longer than a minute.
    It should be refused, naming the limit. Set it back to 60 afterwards.

---

## Part 5: what is deliberately not built, and what I could not check

**Zoom: I told you this would not work, and I was wrong.** Recall's own Zoom pages say a bot
"only require[s] a meeting URL" with "no additional setup or configuration needed", so a Zoom
link should work like the other two. I had reasoned from an error code about Zoom app approval
instead of from the page about Zoom, and a failure mode is not a default. Corrected on
2026-11-30.

**The real catch on Zoom is different, and I had missed it.** A Zoom bot records by asking the
**host** for local recording permission — a pop-up the host has **60 seconds** to accept. Google
Meet and Teams have nothing like that. So on Zoom there are two moments somebody has to act: let
the bot in, and then allow it to record. If the host ignores the second one, the bot sits in the
call recording nothing and the note ends as Failed saying so.

**Still untested against a real Zoom call.** That is the docs' word, not mine. Step 30 is you
finding out.

**No calendar auto-join.** Still a written decision (2026-11-21): a bot that joins by default
records people who never agreed to it, and the person running it often does not realise which
meetings it picked up.

**No live notes during a call.** The bot records; Deepgram writes the transcript afterwards,
exactly as it does for an upload.

**Record on a phone or in the browser is still "Coming soon".** The longest-meeting limit is ready
for it the day it is built.

### Things I could not verify, and you may hit

- **What a Recall recording actually looks like.** Their own documentation does not name the key
  their mixed audio arrives under, and does not say what container their "raw" format is. Gyan
  asks for MP3 and **looks** for the audio rather than trusting a name, so it should be fine — but
  the very first real call is the first time this has ever run against the real thing. If the note
  fails with "The call finished but Gyan could not get the recording", that is this, and it is a
  small fix.
- **How long Google Meet keeps a bot in the waiting room.** Three of Recall's own pages say three
  different things (never, ten minutes, and a ten-minute cap on the setting). Gyan sets ten
  minutes, which is valid under all three readings.
- **Whether Recall trains on recordings, and whether they will sign a BAA or a data agreement.**
  Their security page still will not load and nothing public says. **This is worth an email**, and
  it is written down in `docs/security/vendors.md` as three questions for you.
- **A very long call.** A Supabase function is stopped after 150 seconds, and moving a big
  recording from Recall into our bucket happens inside one. The 60-minute limit makes this
  unlikely, and the bucket refuses anything over 50 MB with a plain message either way. A
  four-hour call has never been tried.
- **The in-meeting chat message**, on each of the three platforms. Recall says Teams can refuse it
  if the meeting is a channel meeting or the tenant blocks chat from guests. Step 22 is you
  checking it for real.

### Why a long meeting costs so much more than a short one

Worth knowing before you set the limits.

Every part of the bill is **by the minute, and they stack.** A bot in a call costs $0.50 an hour
for as long as it sits there, whether anybody is talking or not. Deepgram then charges for every
minute of audio. Claude then reads the **whole** transcript to write the summary.

A one-hour meeting costs a few pence end to end. A four-hour meeting costs four times that to
make — and then it **keeps** costing more, because every chat question about it, and every
translation of it, reads the whole thing again. That is why `max_meeting_minutes` exists, why the
Free plan gets 60 minutes, and why there is a cap on bot hours per day as well as per month: at
$0.50 an hour, a bug that sent bots in a loop could run up a real bill overnight. The caps are 2
hours per account per day and 6 hours for all of Gyan per day, both in the `security_settings`
table, both yours to raise once you trust it.
