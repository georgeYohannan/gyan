# Prompt 25 — turning the integrations on in production

**Written 2026-12-30. Rewritten that evening, and corrected again on 2026-12-31**, after the founder said the Google app was
already verified and that the credentials had been added. Both of those changed the answer, and
one of them changed it a lot. The original version told you to make three new registrations from
scratch. **Do not do that.** What actually remains is in Part 0.

---

## What "integrations" means in Gyan today

There are **four**, and they are two different features that are easy to lump together:

| | What it does | Who it belongs to |
|---|---|---|
| **Google Calendar** | Reads your upcoming meetings so Gyan can send a notetaker to the ones you choose | feature 15 |
| **Outlook** | The same, for Microsoft calendars | feature 15 |
| **Slack** | Posts a finished note's summary into one Slack channel | feature 11 |
| **Microsoft Teams** | The same, into one Teams channel | feature 11 |

**Nothing else exists, and nothing else is in the spec.** No Zapier, no Notion, no HubSpot, no
Salesforce, no email-to-Gyan, no Slack huddles (the bot service has no huddle bot at all). If you
want any of those, that is a new feature and a change to `docs/product-spec.md` — ask me and I
will scope it.

---

## Part 0 — What is actually left, as of this evening

I asked the live project and all three vendors directly rather than assuming. Four things are
true and one of them is the reason nothing works yet.

### Already done, and verified

- **All 41 database files and all 26 server functions are in `gyan-prod`**, including `calendar`,
  `calendar-oauth`, `calendar-webhook`, `channels` and `channels-oauth` — and the three that must
  open without a login do.
- **The four addresses are right.** `CALENDAR_REDIRECT_URI`, `CHANNEL_REDIRECT_URI`,
  `GYAN_APP_URL` and `CALENDAR_APP_URL`, checked **by fingerprint, not by trust**, all match the
  address they should be character for character.
- **All six credentials are now live in `gyan-prod`** (31 December). Every one matches the value
  in `supabase/.env.prod`, fingerprint for fingerprint. **Part 2 is done.**
- **Google now accepts the production address.** It refused it on 30 December with
  `redirect_uri_mismatch` and accepts it now. **Part 3 is done.**
- **The Google app is verified** — branding and data access both. That verification is kept.

### What is left

**1. Slack does not know the production address.** Slack's own error page says so:

```
redirect_uri did not match any configured URIs.
Passed URI: https://adotbrpocokagswkekur.supabase.co/functions/v1/channels-oauth
```

Part 4, step 1. It is one paste and a Save.

**2. Microsoft may not know it either, and nothing here can tell you.** Check it by hand.
Part 4b.

**3. The calendars are still behind the lawyer.** Part 6. This is not a fault and not a setting,
and it is the likeliest reason a Connect button does nothing for you today.

> ## A correction, and the reason it is written down
>
> **On 30 December this document said Slack and Microsoft already accepted the production
> address. Both claims were wrong, and the founder found out from Slack's own error page.**
>
> The checking script asked each vendor, signed out, and read what came back. That works for
> Google, which checks the redirect address **before** it asks anybody to sign in. **Microsoft and
> Slack check it afterwards**, so a signed-out request gets an ordinary sign-in page whether the
> address is registered or not, and the script read "sign-in page" as "all is well".
>
> This was then **measured rather than argued about**: a deliberately wrong address,
> `https://definitely-not-registered.example.com/nope`, produced the same answer from both
> vendors as the real one. Slack's two replies differed by 44 bytes — the address being echoed
> back — and nothing else. **A test that cannot fail is not a test.**
>
> The script now says **CANNOT TELL** for those two and says why. A false green costs more than
> no test, because it stops you looking in the one place the answer was.

## Part 1 — Microsoft Teams (nothing to do, now or ever)

**There is no registration, no key and no secret for Teams, and that is not an oversight.**

Microsoft switched off Office 365 Connectors — the simple incoming webhook every older tutorial
describes — between 18 and 22 May 2026. So each customer makes their own **Workflows** webhook in
Teams and pastes the address into Gyan, which stores it encrypted with `CHANNEL_SECRET_KEY`.

Two things worth knowing before a customer asks:

- **Teams is four clicks for them where Slack is one.** In Teams: open **Workflows** from the apps
  on the left, search **"Send webhook alerts to a channel"**, pick the team and channel, press
  Save, copy the address. The Integrations screen walks them through exactly those steps.
- **Posts show under Microsoft's own "Workflows" name, not Gyan's.** Microsoft's doing, not ours,
  and it cannot be changed from our side. The screen says so, so nobody thinks it is a fault.

Teams works on the live site **today**. Nothing in Part 2 applies to it.

---

## Part 2 — Send the six credentials to the live project (about 3 minutes)

### First, one warning about which project you are talking to

The command line is **currently linked to gyan-prod**, so a command typed without a flag goes to
the **live** project. That is what we want here and is wrong for everything else. The command
below names the project on purpose, and when you go back to ordinary work, name the test project
the same way.

Every command prints `Target: project gyan-prod (adotbrpocokagswkekur) · production` before it
does anything. **Read that line before you press return again.**

### Check the file really is saved

```
cd /Users/georgeyohannan/Desktop/claude_code/gyan
grep -c . supabase/.env.prod
```

Every line should have something after its `=`. I checked this evening and all six credentials are
there with real values, so unless you have edited it since, it is ready.

**That file is ignored by git and is not tracked.** I checked. It cannot be committed by accident.

### Upload

```
npx supabase secrets set --env-file supabase/.env.prod --remote=adotbrpocokagswkekur
```

### Then check what actually arrived — this is the step that gets skipped

```
npx supabase secrets list --remote=adotbrpocokagswkekur
```

Supabase shows a **fingerprint** of each value, never the value itself. You are looking for one
thing:

> **`e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` is the fingerprint of
> nothing at all.** Any secret still showing that did not upload, whatever the command printed.

After the upload, these six must show something else:

```
GOOGLE_CALENDAR_CLIENT_ID        GOOGLE_CALENDAR_CLIENT_SECRET
MICROSOFT_CALENDAR_CLIENT_ID     MICROSOFT_CALENDAR_CLIENT_SECRET
SLACK_CLIENT_ID                  SLACK_CLIENT_SECRET
```

The four `BACKUP_S3_*` entries will still show it. That is a separate open item — the recordings
backup — and is not part of this document.

Nothing needs redeploying. Supabase hands the new values to the functions on their next call.

> **One thing I checked while I was in there, so you do not have to worry about it.**
> `SMTP_PASSWORD` is quoted in that file, because the password contains a `#`, which would
> otherwise start a comment and silently cut it short. The quotes are stripped correctly on
> upload: the value now live in production is the real password, not the password with quotes
> round it. Verified by fingerprint.

---

## Part 3 — Tell Google about the production address — **DONE, 31 December**

Google refused the production address on 30 December and accepts it now, so this part is
finished. It is kept because it says what was done and why, and because the catch at the bottom
is still ahead of you.

**Do not make a new Google Cloud project.** Verification is attached to the app you already had
verified. A new project would mean starting that review again, and it takes weeks.

1. Go to **https://console.cloud.google.com**, into the **existing, verified** Gyan project.
2. **APIs & Services → Credentials** → open the OAuth client the app already uses.
3. Under **Authorised redirect URIs** press **Add URI** and paste this, whole:

   ```
   https://adotbrpocokagswkekur.supabase.co/functions/v1/calendar-oauth
   ```

   **Check it starts with `https://` exactly once.** An address with it twice has cost us an
   afternoon already.

4. **ADD it. Do not replace the one that is there.** The existing address is what
   `gyan.expo.app` uses against the test project. Remove it and you break testing to fix
   production. A client can hold several, and they do not interfere.
5. **Save**, then wait a few minutes. Google is slow to apply this — their own docs say a change
   can take hours in the worst case. If the first attempt still says `redirect_uri_mismatch`, wait
   rather than changing anything.

### The catch, and it is milder than it sounds

Google's **"Changes to approved app"** page names **redirect URI** in the list of changes that
require brand verification again. So expect Google to re-check. The reassuring half is on the same
page, in their words: those changes **"do not trigger the unverified app screen or the 100-user
cap."**

In plain terms: **this is not the weeks-long first review, and nothing you have already earned is
taken away while it happens.** Nobody sees a scary warning, and the cap does not come back.

**One thing to watch, and it is the one that would hurt.** The same list includes the **homepage
link and the privacy policy link**. Those are presumably pointing at `gyan.expo.app` today, since
that is what was verified. The moment you move them to `gyan.gyantechai.com` you are asking for
the same re-check again. **So do both at once** — add the redirect address and settle the final
homepage and privacy policy addresses in one edit — rather than making Google look twice.

If those two pages still need writing, `docs/testing/prompt-15.md` step 48 spells out exactly what
Google checks for, including the four things it looks for by name about calendar data and the one
sentence most people get wrong. **I can draft both from what the code actually does.**

---

## Part 4 — Slack: the redirect address, then the switch (about 7 minutes)

The Slack app exists and its client id and secret are live in production. **Two things are
still off.** The first is why you saw "Something went wrong when authorizing gyan".

### 1. The redirect address (this is your error)

1. Go to **https://api.slack.com/apps** → the Gyan app → **OAuth & Permissions**.
2. Under **Redirect URLs** press **Add New Redirect URL** and paste this, whole:

   ```
   https://adotbrpocokagswkekur.supabase.co/functions/v1/channels-oauth
   ```

3. **Press Save URLs.** Slack does not save it until you do, and this is the step people miss.
4. **Add it, do not replace** the existing one — that is what `gyan.expo.app` uses against the
   test project.

**Check it starts with `https://` exactly once**, and that it ends `channels-oauth`, not
`calendar-oauth`. Those two differ by one word and go to different places.

### 2. Public distribution

5. Same app → **Manage Distribution** → work through the checklist → press **Activate Public
   Distribution**.

**Why this matters only now.** By default a Slack app can only be installed into the workspace
that owns it. In testing that was yours, so it always worked. A customer installing Gyan into
*their* workspace is refused by Slack until distribution is on. [Slack's own page](https://docs.slack.dev/app-management/distribution/)
says so.

6. While you are there, fill in the app's **display information** — icon, short description,
   background colour. That is what a customer sees on the install screen, and it is the first
   impression Gyan makes inside somebody else's company.

**You are not submitting anything to Slack.** Slack only reviews apps that want to be listed in
their Marketplace, and Gyan is not asking for that. Public distribution is a switch, not an
application.

**What Gyan can do in a Slack workspace, in case a customer's IT asks.** One permission,
`incoming-webhook`, write-only, to **one channel the customer picks on Slack's own screen**. Gyan
cannot read a message, list the channels, see who is in one, or post anywhere else.

---

## Part 4b — Check Outlook by hand (about 2 minutes)

**Nothing can check this for you from a script**, for the reason in the correction box above. It
takes two minutes to look.

1. Go to **https://portal.azure.com** → **App registrations** → the Gyan app.
2. **Authentication** → under **Web**, look at **Redirect URIs**.
3. This address must be listed:

   ```
   https://adotbrpocokagswkekur.supabase.co/functions/v1/calendar-oauth
   ```

4. If it is not there, **Add URI**, paste it, **Save**. Keep the existing one.

Microsoft requires no review for what Gyan asks, so once the address is listed, Outlook is ready
the moment Part 6 lifts.

---

## Part 5 — Tell the bot service where production is (about 5 minutes)

Recall.ai talks back to Gyan by **webhook** — it calls an address of ours when something happens.
Those addresses are per-project, and the ones in the Recall dashboard point at the **test**
project.

1. In the **Recall dashboard**, on the **production** key (the one whose value is already in
   `MEETING_BOT_API_KEY`, **US West**), go to **Webhooks → Add Endpoint** and add **both**:

   ```
   https://adotbrpocokagswkekur.supabase.co/functions/v1/bot-webhook
   https://adotbrpocokagswkekur.supabase.co/functions/v1/calendar-webhook
   ```

2. Each endpoint has a **signing secret** beginning `whsec_`. Gyan refuses any webhook whose
   signature does not match `MEETING_BOT_WEBHOOK_SECRET`, which is already set in production.
   **Check the two agree.** If they do not, nothing errors loudly: notes from bot meetings simply
   never arrive, which looks like the bot failing rather than a mismatched secret.

   To change it:
   ```
   npx supabase secrets set MEETING_BOT_WEBHOOK_SECRET=whsec_... --remote=adotbrpocokagswkekur
   ```

**A key from the wrong region is refused outright**, so if Recall says the key is invalid, check
the region before anything else.

---

## Part 6 — The gate in front of both calendars

Parts 2 and 3 make the calendars *work*. They do not make them *available*. One thing stands in
front, and it is not a command I can run.

Calendar auto-join sits behind the **same `meeting_bot` switch** as the meeting bot itself. That
switch is **off for every account** in production, can only be turned on by hand in the dashboard
one account at a time, and **the function that saves bot settings cannot write that field no
matter what it is handed** — so it cannot be switched on by a bug or by a request.

It stays off until a lawyer has read the consent wording, which is still marked **DRAFT** in
`src/content/bot-consent.ts` and says DRAFT on screen. `docs/legal-checklist.md` is what to take
to them.

**Until that switch is on, the Connect Google Calendar and Connect Outlook buttons are greyed out
and the screen says why.** That is the feature working correctly, not a fault.

### There is probably no row to edit, and that is the point

**A missing row means off.** `private.meeting_bot_enabled` ends in `coalesce(..., false)`, so an
account with no `meeting_bot` row has the bot switched off. Rows in `integrations` are written
**the first time a setting is saved**, not when an account is made, so a brand-new account has
none — and `save_bot_settings` copies the switch's *current* value rather than taking one, so
using the app can never create a row that is on.

So you do not edit a row. You **insert** one, by hand, in the SQL editor:

```sql
insert into public.integrations (account_id, kind, settings)
select am.account_id, 'meeting_bot', '{"enabled": true, "bot_name": null}'::jsonb
from public.account_members am
join auth.users u on u.id = am.user_id
where lower(u.email) = lower('YOUR EMAIL HERE')
  and am.role = 'owner'
on conflict (account_id, kind) do update set settings = excluded.settings;
```

Check it landed:

```sql
select kind, settings from public.integrations where kind = 'meeting_bot';
```

**Do this for your own account only.** One account at a time is the whole design, and it is what
keeps the DRAFT consent wording away from customers until a lawyer has read it.

### How every row in `integrations` gets there

The table holds one row per account per setting, and **all four kinds appear lazily** — the first
time somebody saves that setting. Nothing pre-creates them.

| `kind` | Written by | When |
|---|---|---|
| `recap_email` | `save_recap_settings` | Settings → Recap emails, on save |
| `sharing` | `save_sharing_settings` | Settings → Data, when sharing is allowed or blocked |
| `slack` / `teams` | `save_channel_connection` | when a channel is connected |
| `meeting_bot` | `save_bot_settings` | when the bot name is saved — **but never the switch** |

**No row means the default**, and for `meeting_bot` the default is off. That is why a fresh
production account shows only the `slack` row after Slack is connected, and why the calendar
buttons are grey.

**Slack and Teams are not behind this switch.** They are feature 11, not feature 15, and they can
go live while the lawyer is still reading.

---

## What can go live when

| | Blocked by | Realistic |
|---|---|---|
| **Teams** | nothing | **today** |
| **Slack** | Part 2 + Part 4 | **today**, about 10 minutes |
| **Outlook** | Part 2, then the lawyer | the day the consent wording is signed off |
| **Google Calendar** | Part 2, Part 3, then the lawyer | days, not weeks — the verification is already yours |

**Google Calendar moved from weeks to days this evening**, because the verification was already
done and nobody had written that down.

---

## Part 7 — How to check each one is really on

Do these on the live site, `https://gyan.gyantechai.com`, signed in as the account owner. Only the
owner can connect a channel; a team member sees it and cannot change it, which is deliberate.

### Slack
1. **Settings → Integrations → Connect Slack.**
2. You land on Slack's own screen, which asks for one permission and shows a **channel picker**.
   Pick a channel. Press Allow.
3. You come back to Integrations and it names the channel.
4. Open any note → **…** → **Post to Slack**. The post should carry the title, the date, the
   length, the overview, the open to-dos and a link — and **no recording and no transcript**.
5. **Leave automatic posting off** until you have seen a few posts you are happy with. It starts
   off, and reconnecting does not turn it back on.

### Teams
6. In Teams, make the workflow (Part 1), copy the address.
7. **Settings → Integrations → Microsoft Teams → paste the address**, give it a name, Save.
8. Post a note. Check it appears, under Microsoft's **Workflows** name.

### Calendars, once Part 6 is lifted
9. **Settings → Integrations → Connect Google Calendar** (or Outlook).
10. **Upcoming meetings** should list the next four weeks: title, time, platform, who is invited.
11. Turn **one** meeting on. It should show **Scheduled**.
12. Move the meeting in your calendar. The notetaker should move with it.
13. Press **Disconnect**. Gyan's access should be gone, and the Upcoming list empty.

**What a connected calendar costs you.** A meeting you switch on reserves **its own length**
against the plan's bot hours. Free is `bot_hours_per_month = 0`, so on Free nothing schedules at
all, and that is the plans table doing its job.

---

## If something goes wrong

- **`redirect_uri_mismatch`** at Google — Part 3, or Google has not applied it yet. Wait before
  changing anything.
- **"Something went wrong when authorizing Gyan"** at Slack, naming a `redirect_uri` — the address
  in the Slack app and `CHANNEL_REDIRECT_URI` are not identical. Gyan catches this before sending
  you to Slack and says which setting is wrong. It will not quietly repair it, because then it
  would fail somewhere you could not see.
- **`server_not_set_up`** from any calendar or channel screen — a secret is empty. Run the
  fingerprint check in Part 2. **This is what the live site says today**, before Part 2 is done.
- **The Connect buttons are greyed out** — Part 6. The switch is off. Working correctly.
- **A Slack install is refused for a customer** — Part 4. Distribution is off.
- **"Gyan could not do that just now"** — a function was not deployed. All 26 are deployed today;
  if this appears after someone deploys again, that is where to look.
- **A Slack post never arrives and nothing errors** — check automatic posting is on, if that is
  what you were relying on. It starts off for everybody.
- **Notes from bot meetings never arrive** — Part 5, step 2. A mismatched signing secret fails
  silently by design: saying *why* a signature failed tells an attacker how to forge one.

**Every calendar failure ends with three other ways to get a note**, and they all still work:
upload a recording, paste a transcript, or record the call yourself.

---

## How to check these claims yourself, without me

```
bash scripts/check-oauth-redirects.sh supabase/.env.prod
```

It reads the client ids out of `supabase/.env.prod` — client ids are public, every browser sees
them — and prints a verdict only: never a client id, never a secret, and it signs nobody in.

**It answers for Google and refuses to answer for Microsoft and Slack**, saying CANNOT TELL and
why. That refusal is the point. See the correction box in Part 0.
